import { Popup, PopupCard } from '@/components/popup';
import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useButtonRowFit } from '@/hooks/use-button-row-fit';
import { useSpeak } from '@/services/agentName';
import { AgentAutonomy, AgentPatience, AgentSettings, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Wand2 } from 'lucide-react-native';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { PATIENCE_LABEL } from './agent-format';
import { useBudgetGuide } from './agent-budget-hint';

// "Use recommended" (docs/AI_CUSTOMER_AGENT_DESIGN.md §22): for customers who
// won't set everything themselves. One tap fills in the whole set-up — Book
// for me, spending limits from prices near them, quotes and added work
// accepted within those limits, an undo window, replies to the provider,
// quiet hours — then every value is on one sheet they can change right there.
// Nothing is saved, and nothing is spent, until they tap Save.

const QUIET = [
  { label: 'Off', from: null, to: null },
  { label: '9pm–7am', from: 21 * 60, to: 7 * 60 },
  { label: '10pm–7am', from: 22 * 60, to: 7 * 60 },
  { label: '11pm–8am', from: 23 * 60, to: 8 * 60 },
];
const UNDO = [5, 10, 30];
const MAX_LIMIT = 5000;
const zone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
};
const parse = (t: string) => {
  const n = Number(t.replace(/[^0-9.]/g, ''));
  return t.trim() && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

type Rec = {
  mode: 'SUGGEST' | 'HIRE'; patience: AgentPatience; minRating: number | null; quiet: number;
  perJob: number | null; monthly: number | null; undo: number;
  quotes: boolean; extra: boolean; answer: boolean;
};

interface Props {
  settings: AgentSettings;
  autonomy: AgentAutonomy | null;
  disabled?: boolean;
  onSaved: (kept: AgentSettings) => void;
  /** Book for me's limits changed: the screen reads them again. */
  onAutonomySaved: () => void;
  onMessage: (kind: 'success' | 'error', title: string, message: string) => void;
}

export function AgentRecommended({ settings, autonomy, disabled, onSaved, onAutonomySaved, onMessage }: Props) {
  const speak = useSpeak();
  const fit = useButtonRowFit();
  const guide = useBudgetGuide();
  const [rec, setRec] = useState<Rec | null>(null);
  const [saving, setSaving] = useState(false);
  const canBook = !!autonomy?.available;
  const start = guide?.starting;

  const open = () => {
    // Their own limits stay; missing ones come from prices near them (or starter amounts).
    const perJob = autonomy?.per_job_limit != null ? Number(autonomy.per_job_limit) : start ? Math.round(Number(start.per_job)) : null;
    const monthly = autonomy?.monthly_limit != null ? Number(autonomy.monthly_limit)
      : start ? Math.max(Math.round(Number(start.monthly)), perJob ?? 0) : null;
    setRec({
      mode: canBook ? 'HIRE' : 'SUGGEST', patience: 'BALANCED', minRating: 4, quiet: 2,
      perJob, monthly, undo: autonomy?.undo_minutes && autonomy.undo_minutes > 0 ? autonomy.undo_minutes : 10,
      quotes: true, extra: true, answer: true,
    });
  };

  const problem = !rec ? null
    : rec.mode !== 'HIRE' ? null
      : rec.monthly == null ? 'Set a monthly limit. Without one, it will only make suggestions.'
        : (rec.perJob ?? 0) > MAX_LIMIT || rec.monthly > MAX_LIMIT ? `Limits cannot exceed $${MAX_LIMIT.toLocaleString()}.`
          : rec.perJob != null && rec.perJob > rec.monthly ? 'The per-job limit cannot exceed the monthly limit.' : null;

  const save = async () => {
    if (!rec || !autonomy && rec.mode === 'HIRE') return;
    setSaving(true);
    try {
      // Limits first, Book for me last: if a step fails, it never books
      // without the limits they reviewed.
      if (rec.mode === 'HIRE' && autonomy) {
        await SkoFyApi.agent.updateAutonomy({
          per_job_limit: rec.perJob, monthly_limit: rec.monthly, undo_minutes: rec.undo,
          accept_quotes: rec.quotes, accept_extra_work: rec.extra, answer_providers: rec.answer,
          contact_name: autonomy.contact_name, contact_phone: autonomy.contact_phone,
          contact_agreed: autonomy.contact_agreed, text_codes: autonomy.text_codes,
          nobody_home_default: !!autonomy.nobody_home_default,
        });
        onAutonomySaved();
      }
      const q = QUIET[rec.quiet];
      await SkoFyApi.agent.setQuietHours({ quiet_from: q.from, quiet_to: q.to, timezone: zone() });
      const kept = await SkoFyApi.agent.updateSettings({
        ...settings, enabled: true, default_mode: rec.mode, patience: rec.patience, min_rating: rec.minRating,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSaved(kept);
      setRec(null);
      onMessage('success', 'Recommended settings saved', 'You can adjust any of them below at any time.');
    } catch (err: any) {
      onMessage('error', 'Not saved', err?.message ?? 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const set = (patch: Partial<Rec>) => setRec((r) => (r ? { ...r, ...patch } : r));
  const fromWhere = start?.source === 'NEARBY' ? 'Based on local job prices' : 'Starter amount, as local data is still limited';

  return (
    <>
      <TouchableOpacity style={s.card} onPress={open} disabled={disabled} accessibilityRole="button">
        <View style={s.icon}><Wand2 size={18} color="#111827" /></View>
        <View style={{ flex: 1 }}>
          <ThemedText style={s.cardTitle}>Use recommended settings</ThemedText>
          <ThemedText style={s.muted}>
            {canBook ? 'A complete set-up, including Book for me and its limits. Review, adjust and save.'
              : 'A complete set-up prepared for you. Review, adjust and save.'}
          </ThemedText>
        </View>
      </TouchableOpacity>

      <Popup closeOn={saving ? 'none' : 'back'} visible={!!rec} transparent animationType="fade" onClose={() => setRec(null)}>
        {rec && (
          <KeyboardAvoidingView behavior="padding" style={s.overlay}>
            <PopupCard style={s.sheet}>
              <View style={s.head}>
                <View style={s.icon}><Wand2 size={20} color="#111827" /></View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={s.title}>Recommended set-up</ThemedText>
                  <ThemedText style={s.muted}>{speak('The set-up most customers choose for your agent. Adjust anything here; nothing is saved or charged until you confirm.')}</ThemedText>
                </View>
              </View>
              <ScrollView style={{ maxHeight: 460 }} keyboardShouldPersistTaps="handled">
                <Line label="Your agent"><ThemedText style={s.value}>On</ThemedText></Line>
                {canBook && (
                  <Choice label="Mode" value={rec.mode} onChange={(mode) => set({ mode })}
                    options={[{ label: 'Book for me', value: 'HIRE' }, { label: 'Suggest only', value: 'SUGGEST' }]}
                    note={rec.mode === 'HIRE' ? 'Hires the best applicant and pays with your saved card, within your limits.' : 'Recommends an applicant; you confirm the hire.'} />
                )}
                {rec.mode === 'HIRE' && (
                  <>
                    <Line label="Limit per job" note={autonomy?.per_job_limit != null ? 'Your current limit' : fromWhere}>
                      <Money value={rec.perJob} onChange={(perJob) => set({ perJob })} label="Limit per job" />
                    </Line>
                    <Line label="Limit per month" note={autonomy?.monthly_limit != null ? 'Your current limit' : fromWhere}>
                      <Money value={rec.monthly} onChange={(monthly) => set({ monthly })} label="Limit per month" />
                    </Line>
                    <Line label="Pays with">
                      <ThemedText style={[s.value, !autonomy?.has_card && s.warn]}>
                        {autonomy?.has_card ? 'Your saved card' : 'No card saved; you’ll be asked'}
                      </ThemedText>
                    </Line>
                    <Choice label="Undo window" note="Cancel with a full refund" value={rec.undo}
                      options={UNDO.map((m) => ({ label: `${m} min`, value: m }))} onChange={(undo) => set({ undo })} />
                    <Toggle label="Accepts quotes" note="Within your limits; anything above needs your approval" value={rec.quotes} onChange={(quotes) => set({ quotes })} />
                    <Toggle label="Approves added work" note="Within your limits" value={rec.extra} onChange={(extra) => set({ extra })} />
                    <Toggle label="Replies to your provider" note="Uses your house notes; labeled as AI" value={rec.answer} onChange={(answer) => set({ answer })} />
                  </>
                )}
                <Choice label="Patience" value={rec.patience} onChange={(patience) => set({ patience })}
                  options={(['FAST', 'BALANCED', 'BEST'] as AgentPatience[]).map((p) => ({ label: PATIENCE_LABEL[p], value: p }))} />
                <Choice label="Minimum rating" value={rec.minRating ?? 0} onChange={(v) => set({ minRating: v || null })}
                  options={[{ label: 'Any', value: 0 }, { label: '4.0★ +', value: 4 }, { label: '4.5★ +', value: 4.5 }]} />
                <Choice label="Quiet hours" note="Notifications are held and sent as one morning summary" value={rec.quiet}
                  options={QUIET.map((q, i) => ({ label: q.label, value: i }))} onChange={(quiet) => set({ quiet })} last />
              </ScrollView>
              {problem ? <ThemedText style={s.problem}>{problem}</ThemedText>
                : <ThemedText style={s.muted}>Your preferences and any job-type settings remain unchanged.</ThemedText>}
              <View style={[s.actions, fit.row]}>
                <TouchableOpacity style={[s.secondary, fit.button]} onPress={() => setRec(null)} disabled={saving} accessibilityRole="button">
                  <ThemedText onTextLayout={fit.onLabelLayout} style={s.secondaryText}>Not now</ThemedText>
                </TouchableOpacity>
                <TouchableOpacity style={[s.primary, fit.button, !!problem && { opacity: 0.5 }]} onPress={save}
                  disabled={saving || !!problem} accessibilityRole="button">
                  {saving ? <ActivityIndicator color="#111827" /> : (
                    <ThemedText onTextLayout={fit.onLabelLayout} style={s.primaryText}>Confirm and save</ThemedText>
                  )}
                </TouchableOpacity>
              </View>
            </PopupCard>
          </KeyboardAvoidingView>
        )}
      </Popup>
    </>
  );
}

function Line({ label, note, children, last }: { label: string; note?: string; children: React.ReactNode; last?: boolean }) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <View style={{ flex: 1 }}>
        <ThemedText style={s.label}>{label}</ThemedText>
        {!!note && <ThemedText style={s.note}>{note}</ThemedText>}
      </View>
      {children}
    </View>
  );
}

function Toggle({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Line label={label} note={note}>
      <Switch value={value} onValueChange={onChange} trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
        accessibilityLabel={label} />
    </Line>
  );
}

function Choice<T extends string | number>({ label, note, value, options, onChange, last }: {
  label: string; note?: string; value: T; options: { label: string; value: T }[]; onChange: (v: T) => void; last?: boolean;
}) {
  return (
    <View style={[s.choice, !last && s.rowLine]}>
      <ThemedText style={s.label}>{label}</ThemedText>
      {!!note && <ThemedText style={s.note}>{note}</ThemedText>}
      <View style={s.chips}>
        {options.map((o) => (
          <TouchableOpacity key={String(o.value)} style={[s.chip, value === o.value && s.chipOn]} onPress={() => onChange(o.value)}
            accessibilityRole="button" accessibilityState={{ selected: value === o.value }}>
            <ThemedText style={s.chipText}>{o.label}</ThemedText>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function Money({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <View style={s.moneyBox}>
      <ThemedText style={s.dollar}>$</ThemedText>
      <TextInput style={s.moneyInput} value={text} keyboardType="decimal-pad" placeholder="—" placeholderTextColor="#9CA3AF"
        accessibilityLabel={label} onChangeText={(t) => { setText(t); onChange(parse(t)); }} />
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18,
    backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A',
  },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFCE48' },
  cardTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, padding: 20, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.poppinsBold, color: '#111827' },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  choice: { paddingVertical: 10, gap: 6 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  label: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  note: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280' },
  value: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
  warn: { color: '#B45309' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#fff' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  moneyBox: {
    flexDirection: 'row', alignItems: 'center', width: 104, borderWidth: 1, borderColor: '#E5E7EB',
    borderRadius: 10, paddingHorizontal: 8, backgroundColor: '#F9FAFB',
  },
  dollar: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280' },
  moneyInput: { flex: 1, paddingVertical: 7, paddingHorizontal: 4, fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  problem: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
  actions: { flexDirection: 'row', gap: 10 },
  secondary: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  secondaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  primary: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
