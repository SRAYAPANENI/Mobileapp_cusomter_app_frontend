import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentAutonomy, AgentAutonomyUpdate, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Check, CreditCard, KeyRound, ShieldCheck, Undo2, Wallet } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import { money, setAutonomy } from './use-autonomy';

const UNDO_CHOICES = [0, 5, 10, 30];
const MAX_LIMIT = 5000;

// What the agent may do alone (docs/AI_CUSTOMER_AGENT_DESIGN.md §13): its money
// limits, the undo window after it hires, quotes, and someone who gets a job's
// code. Held until "Save", like the rest of the settings.

interface Draft {
  perJob: string;
  monthly: string;
  undo: number;
  quotes: boolean;
  contactName: string;
  contactPhone: string;
  agreed: boolean;
  textCodes: boolean;
}

const asText = (v: string | null) => (v == null ? '' : String(Number(v)));

const draftOf = (a: AgentAutonomy): Draft => ({
  perJob: asText(a.per_job_limit), monthly: asText(a.monthly_limit), undo: a.undo_minutes,
  quotes: a.accept_quotes, contactName: a.contact_name ?? '', contactPhone: a.contact_phone ?? '',
  agreed: a.contact_agreed, textCodes: a.text_codes,
});

const amount = (text: string): number | null => {
  const n = Number(text.replace(/[^0-9.]/g, ''));
  return text.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** What's wrong before it's sent, in words the customer can act on. */
function problemWith(d: Draft): string | null {
  const perJob = amount(d.perJob);
  const monthly = amount(d.monthly);
  if ((d.perJob.trim() && perJob == null) || (d.monthly.trim() && monthly == null)) return 'Enter the limits in dollars.';
  if ((perJob ?? 0) > MAX_LIMIT || (monthly ?? 0) > MAX_LIMIT) return `Limits go up to $${MAX_LIMIT.toLocaleString()}.`;
  if (perJob != null && monthly != null && perJob > monthly) return "The limit per job can't be more than the limit a month.";
  if (d.textCodes && !(d.contactPhone.trim() && d.agreed)) return "Add their number and confirm they agreed to get texts.";
  return null;
}

export type AutonomyDraft = ReturnType<typeof useAutonomyDraft>;

export function useAutonomyDraft(autonomy: AgentAutonomy | null) {
  const [draft, setDraft] = useState<Draft | null>(autonomy ? draftOf(autonomy) : null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setDraft(autonomy ? draftOf(autonomy) : null); setError(null); }, [autonomy]);

  const saved = useMemo(() => (autonomy ? draftOf(autonomy) : null), [autonomy]);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (patch: Partial<Draft>) => { setDraft((d) => (d ? { ...d, ...patch } : d)); setError(null); };
  const undo = () => { setDraft(saved); setError(null); };

  /** Saves if changed. Throws with the reason, shown under the section. */
  const save = async (): Promise<AgentAutonomy | null> => {
    if (!draft || !dirty) return null;
    const problem = problemWith(draft);
    if (problem) { setError(problem); throw new Error(problem); }
    const body: AgentAutonomyUpdate = {
      per_job_limit: amount(draft.perJob), monthly_limit: amount(draft.monthly), undo_minutes: draft.undo,
      accept_quotes: draft.quotes, contact_name: draft.contactName.trim() || null,
      contact_phone: draft.contactPhone.trim() || null, contact_agreed: draft.agreed, text_codes: draft.textCodes,
    };
    try {
      const kept = await SkoFyApi.agent.updateAutonomy(body);
      setAutonomy(kept);
      return kept;
    } catch (err: any) {
      setError(err?.message ?? 'Not saved — please try again.');
      throw err;
    }
  };

  return { autonomy, draft, set, dirty, undo, save, error };
}

/** What it may do alone: limits, undo, quotes, someone at home. Shown under
 *  the main choice while "Book for me" is in use anywhere. */
export function AgentAutonomyForm({ a, handsOff, disabled }: { a: AutonomyDraft; handsOff: number; disabled?: boolean }) {
  const { autonomy, draft, set, error } = a;
  if (!autonomy?.available || !draft) return null;
  const monthly = amount(draft.monthly);
  const spent = Number(autonomy.spent_this_month || 0);
  const used = monthly ? Math.min(1, spent / monthly) : 0;
  // The month is the hard ceiling: without it nothing is booked. A job's own
  // limit can stand in for the usual one per job.
  const limitsMissing = handsOff > 0 && monthly == null;

  return (
    <View style={s.wrap}>
      <ThemedText style={s.section}>Your limits for Book for me</ThemedText>
      <View style={s.card}>
        <View style={s.head}>
          <Wallet size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Spending limits</ThemedText>
            <ThemedText style={s.muted}>
              It pays from your saved card, never past these. Each job can have its own limit too — it suggests one from what the job costs nearby. Over a limit, it asks you.
            </ThemedText>
          </View>
        </View>
        <View style={s.limits}>
          <LimitField label="Usual per job" value={draft.perJob} onChange={(t) => set({ perJob: t })} disabled={disabled} />
          <LimitField label="A month" value={draft.monthly} onChange={(t) => set({ monthly: t })} disabled={disabled} />
        </View>
        {monthly != null && (
          <View style={s.meterWrap} accessibilityLabel={`${money(spent)} of ${money(monthly)} used this month`}>
            <View style={s.meter}><View style={[s.meterFill, { width: `${Math.round(used * 100)}%` }, used > 0.85 && s.meterHigh]} /></View>
            <ThemedText style={s.hint}>{money(spent)} of {money(monthly)} used this month</ThemedText>
          </View>
        )}
        {limitsMissing && <ThemedText style={s.warn}>Set a monthly limit — until then it only suggests.</ThemedText>}
        {!autonomy.has_card && (
          <View style={s.note}>
            <CreditCard size={15} color="#92400E" />
            <ThemedText style={s.noteText}>
              No saved card yet. Your card is saved the first time you pay in the app — until then it asks you to pay.
            </ThemedText>
          </View>
        )}
      </View>

      <View style={s.card}>
        <View style={s.head}>
          <Undo2 size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Undo after it hires</ThemedText>
            <ThemedText style={s.muted}>Free, with everything refunded, until the provider sets off.</ThemedText>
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
              It checks each quote against the job first. Anything odd, or over your limit, comes to you. Added work and tips are always yours.
            </ThemedText>
          </View>
          <Switch value={draft.quotes} onValueChange={(v) => set({ quotes: v })} disabled={disabled}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Accept quotes for me" />
        </View>
      </View>

      <View style={s.card}>
        <View style={s.head}>
          <KeyRound size={18} color="#111827" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>Someone at home</ThemedText>
            <ThemedText style={s.muted}>
              {"Your agent never answers a job's code — it proves someone you trust is there. Name a person and they're texted the code when the provider arrives."}
            </ThemedText>
          </View>
        </View>
        <TextInput style={s.input} value={draft.contactName} onChangeText={(t) => set({ contactName: t })}
          placeholder="Their name" placeholderTextColor="#9CA3AF" maxLength={80} editable={!disabled}
          accessibilityLabel="Their name" />
        <TextInput style={s.input} value={draft.contactPhone} onChangeText={(t) => set({ contactPhone: t, agreed: false })}
          placeholder="Their mobile number" placeholderTextColor="#9CA3AF" keyboardType="phone-pad" maxLength={20}
          editable={!disabled} accessibilityLabel="Their mobile number" />
        <TouchableOpacity style={s.agree} onPress={() => set({ agreed: !draft.agreed })} disabled={disabled}
          accessibilityRole="checkbox" accessibilityState={{ checked: draft.agreed }}>
          <View style={[s.box, draft.agreed && s.boxOn]}>{draft.agreed && <Check size={13} color="#111827" />}</View>
          <ThemedText style={s.agreeText}>They agreed to get texts from Dodorez about my jobs.</ThemedText>
        </TouchableOpacity>
        <View style={[s.switchRow, s.divider]}>
          <ThemedText style={[s.title, { flex: 1 }]}>{"Text them every job's code"}</ThemedText>
          <Switch value={draft.textCodes} onValueChange={(v) => set({ textCodes: v })}
            disabled={disabled || !(draft.contactPhone.trim() && draft.agreed)}
            trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff" accessibilityLabel="Text them every job's code" />
        </View>
        <ThemedText style={s.hint}>{"Or choose job by job, from each job's card."}</ThemedText>
      </View>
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
  divider: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 10 },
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
  chips: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  input: {
    borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827',
  },
  agree: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: '#9CA3AF', alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: '#111827', backgroundColor: '#FFCE48' },
  agreeText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppins, color: '#374151' },
});
