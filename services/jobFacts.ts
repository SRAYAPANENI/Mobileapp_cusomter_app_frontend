import { JobFact, SkoFyApi } from './api';

// What Dodorez checked on a job (the rating form's facts), fetched once and
// kept a few minutes: the job's screen asks while it loads, so the rating
// form opens with them already there instead of jumping when they arrive.

const KEEP_MS = 3 * 60 * 1000;
const known = new Map<string, { at: number; facts: JobFact[] }>();
const asking = new Map<string, Promise<JobFact[]>>();

/** The facts if already fetched (no network). */
export function peekJobFacts(jobId: string | undefined | null): JobFact[] | null {
  if (!jobId) return null;
  const hit = known.get(jobId);
  return hit && Date.now() - hit.at < KEEP_MS ? hit.facts : null;
}

/** Fetches (or reuses one fetch already on its way). Never throws: none on failure. */
export function loadJobFacts(jobId: string): Promise<JobFact[]> {
  const ready = peekJobFacts(jobId);
  if (ready) return Promise.resolve(ready);
  const pending = asking.get(jobId);
  if (pending) return pending;
  const p = SkoFyApi.jobs.facts(jobId)
    .then((r) => {
      const facts = Array.isArray(r?.facts) ? r.facts : [];
      known.set(jobId, { at: Date.now(), facts });
      return facts;
    })
    .catch(() => [] as JobFact[])
    .finally(() => { asking.delete(jobId); });
  asking.set(jobId, p);
  return p;
}
