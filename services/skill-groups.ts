import { InCare, JobSkill, SkillPricing, Where, caresOf, formPricing, notBookable } from './job-shape';

// Which chosen skills can share one job — the server's rules
// (skofy-backend/app/domain/skill_groups.py; keep the two alike, the server
// refuses anything else):
//   - priced the same way: set prices add up, time is charged at the highest;
//   - a quoted skill with ones priced by the visit or the hour: the provider
//     quotes the whole job (not a stay, nor a trip);
//   - by the hour with ones by the visit: charged by time, the visit-priced
//     ones added on top once;
//   - and at least one place all of them are done.
// Anything else is a job of its own: posted together, booked separately.

export interface SkillGroup {
  /** Its first skill's id: what its answers are kept under. */
  key: string;
  skills: JobSkill[];
  /** As the server names it. */
  pricing: string | null;
  places: Where[];
}

const CODE: Record<string, Where> = { C: 'MY_PLACE', P: 'THEIR_PLACE', O: 'ONLINE', R: 'MY_PLACE' };
const ANYWHERE: Where[] = ['MY_PLACE', 'THEIR_PLACE', 'ONLINE'];
const elsewhere = (places: Where[]) => places.filter((p) => p !== 'THEIR_PLACE');

function placesOf(skill: JobSkill, hosting: boolean): Where[] {
  const done = [...new Set((skill.venues ?? '').split(',').map((c) => CODE[c.trim()]).filter(Boolean))];
  const places = done.length ? done : ANYWHERE;
  // Hosting off: their place isn't a choice, unless it's the only one (which is explained).
  return !hosting && elsewhere(places).length ? elsewhere(places) : places;
}

/** A quote is given after seeing the job, so never at the provider's place. */
const bookable = (pricing: string | null, places: Where[]) =>
  (pricing === 'QUOTE' ? elsewhere(places) : places).length > 0;

function pricingOfBoth(a: string | null, b: string | null): { pricing: string | null } | null {
  if (a === b || b === null) return { pricing: a };
  if (a === null) return { pricing: b };
  // A quote takes over work it can price after seeing the job.
  const other = a === 'QUOTE' ? b : b === 'QUOTE' ? a : null;
  if (other === 'VISIT' || other === 'HOUR') return { pricing: 'QUOTE' };
  // Charged by time, what's priced by the visit added on top once.
  return [a, b].sort().join() === 'HOUR,VISIT' ? { pricing: 'HOUR' } : null;
}

function join(group: SkillGroup, skill: JobSkill, places: Where[]): SkillGroup | null {
  const both = pricingOfBoth(group.pricing, skill.pricing);
  if (!both) return null;
  // A quoted job leaves nothing in care (the server: QUOTE_WITH_CARE).
  // Only when two different kinds meet, as on the server (skill_groups._join).
  if (both.pricing === 'QUOTE' && group.pricing && skill.pricing && group.pricing !== skill.pricing
    && (skill.cares_for || group.skills.some((s) => s.cares_for))) return null;
  const shared = group.places.filter((p) => places.includes(p));
  if (!shared.length) return null;
  if (!bookable(both.pricing, shared) && (bookable(group.pricing, group.places) || bookable(skill.pricing, places))) return null;
  return { ...group, skills: [...group.skills, skill], pricing: both.pricing, places: shared };
}

/** The jobs these skills make, in the order they were chosen. */
export function groupSkills(skills: JobSkill[], hosting = true): SkillGroup[] {
  const groups: SkillGroup[] = [];
  for (const skill of skills) {
    const places = placesOf(skill, hosting);
    const at = groups.findIndex((g) => join(g, skill, places) !== null);
    if (at >= 0) groups[at] = join(groups[at], skill, places)!;
    else groups.push({ key: skill.id, skills: [skill], pricing: skill.pricing, places });
  }
  // Then jobs that can be one (the server's merge pass): the order the skills
  // were picked in mustn't decide how many jobs there are.
  for (let merged = true; merged && groups.length > 1;) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        let both: SkillGroup | null = groups[i];
        for (const skill of groups[j].skills) both = both && join(both, skill, placesOf(skill, hosting));
        if (both) { groups[i] = both; groups.splice(j, 1); merged = true; break; }
      }
    }
  }
  return groups;
}

const WHERE_CODE: Record<Where, string> = { MY_PLACE: 'C', THEIR_PLACE: 'P', ONLINE: 'O' };

/** What the form asks by (services/job-shape.ts). */
export const groupPricing = (g: SkillGroup): SkillPricing | null => formPricing(g.pricing);
export const groupVenues = (g: SkillGroup): string | null => (
  g.skills.every((s) => !s.venues) ? null : g.places.map((p) => WHERE_CODE[p]).join(','));
export const groupNotBookable = (g: SkillGroup, hosting: boolean) => notBookable(g.pricing, groupVenues(g), hosting);

export const groupName = (g: SkillGroup) => g.skills.map((s) => s.name).join(', ');

/** What the job's skills look after: answered for the customer (job-shape-picker). */
export const groupCares = (g: SkillGroup): InCare[] => caresOf(g.skills);

/** How one job's price is made up, when it has several skills. */
export function groupPriceNote(g: SkillGroup): string | null {
  if (g.skills.length < 2) return null;
  switch (g.pricing) {
    case 'QUOTE': return g.skills.some((s) => s.pricing && s.pricing !== 'QUOTE')
      ? 'One quote covers everything here — the provider prices it all after seeing the job.' : null;
    case 'VISIT': return 'Each skill’s price is added up. Only providers who do all of these can take it.';
    case 'HOUR': {
      const byVisit = g.skills.filter((s) => s.pricing === 'VISIT').map((s) => s.name);
      if (byVisit.length) {
        return `The time is charged once, at the provider’s price for whichever skill costs the most; ${byVisit.join(', ')} ${byVisit.length === 1 ? 'is' : 'are'} priced per visit and added on top. Only providers who do all of these can take it.`;
      }
      return 'Not added up: charged once, at the provider’s price for whichever of these skills costs the most. Only providers who do all of these can take it.';
    }
    case 'DAY': case 'NIGHT':
      return 'Not added up: charged once, at the provider’s price for whichever of these skills costs the most. Only providers who do all of these can take it.';
    default: return null;
  }
}
