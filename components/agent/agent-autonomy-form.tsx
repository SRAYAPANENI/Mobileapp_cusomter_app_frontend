import { useSpeak } from '@/services/agentName';
import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentAutonomy, AgentAutonomyUpdate, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { CreditCard, MessageCircle, ShieldCheck, Sparkles, Undo2, Wallet, Wrench } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import { AgentBudgetHint, useBudgetGuide } from './agent-budget-hint';
import { AgentTrustedContact } from './agent-trusted-contact';
import { money, setAutonomy } from './use-autonomy';

const UNDO_CHOICES = [0, 5, 10, 30];
const MAX_LIMIT = 5000;
const MAX_NOTES = 1000;

// What the agent may do alone (docs/AI_CUSTOMER_AGENT_DESIGN.md §13): its money
// limits, the undo window after it hires, quotes, and someone who gets a job's
// code (agent-trusted-contact.tsx). Held until "Save", like the rest of the
// settings — but for asking that person, which happens straight away.

interface Draft {
  perJob: string;
  monthly: string;
  undo: number;
  quotes: boolean;
  /** Added work mid-job, approved like a quote (§18). */
  extra: boolean;
  /** Replies to the provider in chat: from the notes and the job, lateness, questions passed on (§18, §20). */
  answer: boolean;
  notes: string;
  contactName: string;
  /** Their number (E.164) as saved — agreed, waiting for YES, or still to ask; '' for none. */
  contactPhone: string;
  textCodes: boolean;
  /** Usually out: jobs that can be done with nobody home start with it on. */
  nobodyHome: boolean;
}

const asText = (v: string | null) => (v == null ? '' : String(Number(v)));

const draftOf = (a: AgentAutonomy): Draft => ({
  perJob: asText(a.per_job_limit), monthly: asText(a.monthly_limit), undo: a.undo_minutes,
  quotes: a.accept_quotes, extra: !!a.accept_extra_work,
  answer: !!a.answer_providers, notes: a.house_notes ?? '', contactName: a.contact_name ?? '', contactPhone: a.contact_phone ?? '',
  textCodes: a.text_codes, nobodyHome: !!a.nobody_home_default,
});

const amount = (text: string): number | null => {
  const n = Number(text.replace(/[^0-9.]/g, ''));
  return text.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** What's wrong before it's sent, in words the customer can act on. */
function problemWith(d: Draft, saved: AgentAutonomy): string | null {
  const perJob = amount(d.perJob);
  const monthly = amount(d.monthly);
  if ((d.perJob.trim() && perJob == null) || (d.monthly.trim() && monthly == null)) return 'Enter each limit as a dollar amount.';
  if ((perJob ?? 0) > MAX_LIMIT || (monthly ?? 0) > MAX_LIMIT) return `Limits cannot exceed $${MAX_LIMIT.toLocaleString()}.`;
  if (perJob != null && monthly != null && perJob > monthly) return 'The per-job limit cannot exceed the monthly limit.';
  if (d.notes.length > MAX_NOTES) return `Notes must be ${MAX_NOTES.toLocaleString()} characters or fewer.`;
  if (d.textCodes && !(d.contactPhone && d.contactPhone === saved.contact_phone && saved.contact_agreed)) {
    return 'Your contact must reply YES to our text first.';
  }
  return null;
}

export type AutonomyDraft = ReturnType<typeof useAutonomyDraft>;

/** Limits filled in for the customer (not typed): which ones, and from what.
 *  Shown as "Suggested" until they change it, and in the review before saving. */
export interface SuggestedLimits { perJob: boolean; monthly: boolean; source: 'NEARBY' | 'STARTER' }

export function useAutonomyDraft(autonomy: AgentAutonomy | null) {
  const [draft, setDraft] = useState<Draft | null>(autonomy ? draftOf(autonomy) : null);
  const [error, setError] = useState<string | null>(null);
  const [suggested, setSuggested] = useState<SuggestedLimits | null>(null);
  const saved = useMemo(() => (autonomy ? draftOf(autonomy) : null), [autonomy]);
  // New from the server (saved, or their person confirmed): what they changed
  // and haven't saved stays, the rest is taken as it now is.
  const savedBefore = useRef(saved);
  useEffect(() => {
    const before = savedBefore.current;
    savedBefore.current = saved;
    setDraft((d) => {
      if (!d || !before || !saved) return saved;
      const next = { ...saved };
      (Object.keys(d) as (keyof Draft)[]).forEach((k) => { if (d[k] !== before[k]) (next as any)[k] = d[k]; });
      return next;
    });
    setError(null);
  }, [saved]);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setError(null);
    // A limit they typed is theirs, not a suggestion any more.
    if ('perJob' in patch || 'monthly' in patch) {
      setSuggested((g) => {
        if (!g) return g;
        const next = { ...g, perJob: g.perJob && !('perJob' in patch), monthly: g.monthly && !('monthly' in patch) };
        return next.perJob || next.monthly ? next : null;
      });
    }
  };
  /** Book for me turned on with limits missing: those filled in (null:
   *  left as they are), to review and save. */
  const prefill = (perJob: string | null, monthly: string | null, source: SuggestedLimits['source']) => {
    if (perJob == null && monthly == null) return;
    setDraft((d) => (d ? { ...d, perJob: perJob ?? d.perJob, monthly: monthly ?? d.monthly } : d));
    setSuggested({ perJob: perJob != null, monthly: monthly != null, source });
    setError(null);
  };
  /** Book for me switched off again: amounts filled in for it (not typed)
   *  go back to what's saved — never saved unseen behind the review. */
  const dropSuggested = () => {
    if (!suggested) return;
    setDraft((d) => (d && saved ? {
      ...d, perJob: suggested.perJob ? saved.perJob : d.perJob, monthly: suggested.monthly ? saved.monthly : d.monthly,
    } : d));
    setSuggested(null);
  };
  const undo = () => { setDraft(saved); setSuggested(null); setError(null); };
  /** Their person was asked, or said yes: kept already, so the draft takes it as saved. */
  const adoptContact = (kept: AgentAutonomy) => {
    setDraft((d) => (d ? { ...d, contactName: kept.contact_name ?? '', contactPhone: kept.contact_phone ?? '', textCodes: kept.text_codes } : d));
    setAutonomy(kept);
  };

  /** Before the review: false (the reason shown under the section) when
   *  saving would be refused, so the review never shows limits that can't be. */
  const check = (): boolean => {
    const problem = draft && autonomy && dirty ? problemWith(draft, autonomy) : null;
    setError(problem);
    return !problem;
  };

  /** Saves if changed. Throws with the reason, shown under the section. */
  const save = async (): Promise<AgentAutonomy | null> => {
    if (!draft || !dirty || !autonomy) return null;
    const problem = problemWith(draft, autonomy);
    if (problem) { setError(problem); throw new Error(problem); }
    const body: AgentAutonomyUpdate = {
      per_job_limit: amount(draft.perJob), monthly_limit: amount(draft.monthly), undo_minutes: draft.undo,
      accept_quotes: draft.quotes, contact_name: draft.contactName.trim() || null,
      contact_phone: draft.contactPhone || null, contact_agreed: autonomy.contact_agreed, text_codes: draft.textCodes,
      nobody_home_default: draft.nobodyHome, accept_extra_work: draft.extra,
      answer_providers: draft.answer, house_notes: draft.notes.trim(),
    };
    try {
      const kept = await SkoFyApi.agent.updateAutonomy(body);
      setSuggested(null);
      setAutonomy(kept);
      return kept;
    } catch (err: any) {
      setError(err?.message ?? 'Could not save. Please try again.');
      throw err;
    }
  };

  return { autonomy, draft, set, dirty, undo, save, error, adoptContact, suggested, prefill, dropSuggested, check };
}

/** Letting providers in — someone at home, nobody home — without the spending
 *  limits: shown under the main choice while it only suggests. These are
 *  about the door, not money, so they're never hidden while the agent is on. */
export function AgentHomeAccess({ a, disabled }: { a: AutonomyDraft; disabled?: boolean }) {
  const { autonomy, draft, error } = a;
  if (!autonomy?.available || !draft) return null;
  return (
    <View style={s.wrap}>
      <AgentTrustedContact a={a} disabled={disabled} />
      {error && <ThemedText style={s.error}>{error}</ThemedText>}
    </View>
  );
}

/** What it may do alone: limits, undo, quotes, someone at home. Shown under
 *  the main choice while "Book for me" is in use anywhere. */
export function AgentAutonomyForm({ a, handsOff, disabled }: { a: AutonomyDraft; handsOff: number; disabled?: boolean }) {
  const speak = useSpeak();
  const { autonomy, draft, set, error, suggested } = a;
  const guide = useBudgetGuide();
  // Book for me chosen with no limits saved or typed: both filled in, once
  // per visit (cleared by hand, they stay cleared). Nothing is spent until
  // they review and save them (agent-review-sheet.tsx).
  const filledIn = useRef(false);
  useEffect(() => {
    if (filledIn.current || !handsOff || !autonomy?.available || !draft || !guide?.starting) return;
    filledIn.current = true;
    const start = guide.starting;
    // Each one missing (not saved, not typed) is filled in; one of their own stays.
    const perJobMissing = autonomy.per_job_limit == null && !draft.perJob.trim();
    const monthlyMissing = autonomy.monthly_limit == null && !draft.monthly.trim();
    const ownPerJob = amount(draft.perJob);
    const ownMonthly = amount(draft.monthly);
    // Never a month below the per-job limit they chose, nor a job above their month.
    const monthly = Math.max(Number(start.monthly), ownPerJob ?? 0);
    const perJob = Math.min(Number(start.per_job), ownMonthly ?? Number.POSITIVE_INFINITY);
    a.prefill(perJobMissing ? asText(String(perJob)) : null, monthlyMissing ? asText(String(monthly)) : null, start.source);
  }, [a, autonomy, draft, guide, handsOff]);
  if (!autonomy?.available || !draft) return null;
  const monthly = amount(draft.monthly);
  const spent = Number(autonomy.spent_this_month || 0);
  const used = monthly ? Math.min(1, spent / monthly) : 0;
  // The month is the hard ceiling: without it nothing is booked. A job's own
  // limit can stand in for the usual one per job.
  const limitsMissing = handsOff > 0 && monthly == null;

  return (
    <View style={s.wrap}>
      <ThemedText style={s.section}>Book for me limits</ThemedText>
      <View style={s.card}>
        <View style={s.head}>
          <Wallet size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Spending limits</ThemedText>
            <ThemedText style={s.muted}>
              Payments are made from your saved card and never exceed these limits. Each job can also have its own limit, suggested from local prices. Anything above a limit needs your approval.
            </ThemedText>
          </View>
        </View>
        {suggested && (
          <View style={s.suggested} accessibilityRole="text">
            <Sparkles size={14} color="#1D4ED8" />
            <ThemedText style={s.suggestedText}>
              {suggested.source === 'NEARBY'
                ? 'Suggested from typical job prices in your area.'
                : 'Starter limits. There isn’t enough local job data yet to suggest amounts.'}
              {' '}Adjust them as needed; you’ll review everything before it’s saved.
            </ThemedText>
          </View>
        )}
        <View style={s.limits}>
          <LimitField label="Per job" value={draft.perJob} onChange={(t) => set({ perJob: t })} disabled={disabled} />
          <LimitField label="Per month" value={draft.monthly} onChange={(t) => set({ monthly: t })} disabled={disabled} />
        </View>
        <AgentBudgetHint guide={guide} perJob={draft.perJob} onUse={(v) => set({ perJob: v })} disabled={disabled} />
        {monthly != null && (
          <View style={s.meterWrap} accessibilityLabel={`${money(spent)} of ${money(monthly)} used this month`}>
            <View style={s.meter}><View style={[s.meterFill, { width: `${Math.round(used * 100)}%` }, used > 0.85 && s.meterHigh]} /></View>
            <ThemedText style={s.hint}>{money(spent)} of {money(monthly)} used this month</ThemedText>
          </View>
        )}
        {limitsMissing && <ThemedText style={s.warn}>Set a monthly limit. Until then, it will only make suggestions.</ThemedText>}
        {!autonomy.has_card && (
          <TouchableOpacity style={s.note} onPress={() => router.push('/payment-methods' as any)}
            accessibilityRole="button" accessibilityLabel="Add a card">
            <CreditCard size={15} color="#92400E" />
            <ThemedText style={s.noteText}>
              No saved card yet. Until you add one, you’ll be asked to pay for each booking.{' '}
              <ThemedText style={s.noteLink}>
                Add a card
              </ThemedText>
            </ThemedText>
          </TouchableOpacity>
        )}
      </View>

      <View style={s.card}>
        <View style={s.head}>
          <Undo2 size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Undo window after hiring</ThemedText>
            <ThemedText style={s.muted}>How long you have to cancel a hire at no charge, with a full refund. It closes early once the provider sets off.</ThemedText>
          </View>
        </View>
        <View style={s.chips}>
          {UNDO_CHOICES.map((m) => {
            const on = draft.undo === m;
            return (
              <TouchableOpacity key={m} style={[s.chip, on && s.chipOn]} disabled={disabled}
                onPress={() => { Haptics.selectionAsync().catch(() => {}); set({ undo: m }); }}
                accessibilityRole="radio" accessibilityState={{ selected: on }}>
                <ThemedText style={s.chipText}>{m ? `${m} min` : 'None'}</ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={s.card}>
        <View style={[s.head, s.switchRow]}>
          <ShieldCheck size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Accept quotes for me</ThemedText>
            <ThemedText style={s.muted}>
              Each quote is checked against the job first. Anything unusual, or over your limit, is sent to you for approval.
            </ThemedText>
          </View>
          <Switch value={draft.quotes} onValueChange={(v) => set({ quotes: v })} disabled={disabled}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Accept quotes for me" />
        </View>
        <View style={s.divider} />
        <View style={[s.head, s.switchRow]}>
          <Wrench size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Approve added work for me</ThemedText>
            <ThemedText style={s.muted}>
              If your provider finds additional work during the job, it confirms the work is relevant and fairly priced, then pays within your limits. Tipping is always left to you.
            </ThemedText>
          </View>
          <Switch value={draft.extra} onValueChange={(v) => set({ extra: v })} disabled={disabled}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Approve added work for me" />
        </View>
      </View>

      <View style={s.card}>
        <View style={[s.head, s.switchRow]}>
          <MessageCircle size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Reply to my provider for me</ThemedText>
            <ThemedText style={s.muted}>
              {speak("If you don't reply within a minute, your agent responds using the job details and your notes. It acknowledges delays and lets you know, and forwards anything only you can answer. Every reply is labeled as your agent (AI). It never agrees to changes in scope, price or schedule.")}
            </ThemedText>
          </View>
          <Switch value={draft.answer} onValueChange={(v) => set({ answer: v })} disabled={disabled}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Reply to my provider for me" />
        </View>
        <TextInput
          style={s.notes} value={draft.notes} onChangeText={(t) => set({ notes: t })} editable={!disabled}
          multiline maxLength={MAX_NOTES} textAlignVertical="top" placeholderTextColor="#9CA3AF"
          placeholder={'Optional notes for providers, e.g. Please park in the driveway. The side gate is open. The dog is friendly. Apartment 4B, second floor.'}
          accessibilityLabel="Notes for providers" />
        <ThemedText style={s.hint}>
          Shared only with providers you hire. Please don’t include phone numbers or email addresses; providers contact you through the app.
        </ThemedText>
      </View>

      <AgentTrustedContact a={a} disabled={disabled} />
      {error && <ThemedText style={s.error}>{error}</ThemedText>}
    </View>
  );
}

function LimitField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (t: string) => void; disabled?: boolean }) {
  return (
    <View style={s.limit}>
      <ThemedText style={s.limitLabel}>{label}</ThemedText>
      <View style={s.limitBox}>
        <ThemedText style={s.dollar}>$</ThemedText>
        <TextInput style={s.limitInput} value={value} onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))}
          keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#9CA3AF" maxLength={7} editable={!disabled}
          accessibilityLabel={`Limit ${label.toLowerCase()}`} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10 },
  section: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', marginTop: 10, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  warn: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#B45309' },
  error: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626', marginLeft: 4 },
  limits: { flexDirection: 'row', gap: 10 },
  limit: { flex: 1, gap: 4 },
  limitLabel: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#374151' },
  limitBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12 },
  dollar: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280' },
  limitInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 6, fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  meterWrap: { gap: 6 },
  meter: { height: 6, borderRadius: 3, backgroundColor: '#F3F4F6', overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3, backgroundColor: '#FFCE48' },
  meterHigh: { backgroundColor: '#F97316' },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: '#FFFBEB', borderRadius: 12, padding: 10 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#92400E' },
  suggested: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: '#EFF6FF', borderRadius: 12, padding: 10 },
  suggestedText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#1E3A8A' },
  noteLink: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#92400E', textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', gap: 8 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#E5E7EB' },
  notes: {
    minHeight: 84, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  chip: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
});
