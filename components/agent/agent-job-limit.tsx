import { TextInput } from '@/components/scaled-text';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { type AgentJobLimit as JobLimitInfo, JobAgent, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Sparkles, Wallet } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { money } from './use-autonomy';

interface Props {
  agent: JobAgent;
  onChanged: (next: JobAgent) => void;
  onError: (message: string) => void;
}

const MAX_LIMIT = 5000;
const num = (v: string | null | undefined) => (v == null ? null : Number(v));

// One "Book for me" job's own spending limit (docs/AI_CUSTOMER_AGENT_DESIGN.md §13).
// Most customers don't know what a job costs, so it offers a figure — from what
// jobs like it cost nearby — that they take with one tap or change. Without
// one, their default per job applies; the monthly limit always caps it.
export function AgentJobLimit({ agent, onChanged, onError }: Props) {
  const [info, setInfo] = useState<JobLimitInfo | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    SkoFyApi.agent.jobLimit(agent.job_id)
      .then((v) => { if (live) setInfo(v); })
      .catch(() => {});
    return () => { live = false; };
  }, [agent.job_id, agent.spend_limit]);

  const own = num(agent.spend_limit);
  const fallback = num(info?.default);
  const effective = own ?? fallback;
  const suggested = num(info?.suggested);
  const monthly = num(info?.monthly_limit);
  const typed = Number(text.replace(/[^0-9.]/g, ''));
  const valid = text.trim() !== '' && Number.isFinite(typed) && typed >= 1 && typed <= Math.min(MAX_LIMIT, monthly ?? MAX_LIMIT);

  const save = async (value: number | null) => {
    if (busy) return;
    setBusy(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      onChanged(await SkoFyApi.agent.setJob(agent.job_id, {
        paused: agent.paused, patience: agent.own_patience, code_to_contact: agent.code_to_contact ?? null,
        spend_limit: value,
      }));
      setText('');
    } catch (err: any) {
      onError(err?.message ?? 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const usual = info?.usual_low && info?.usual_high
    ? `Similar jobs nearby typically cost ${money(info.usual_low)}–${money(info.usual_high)}.`
    : null;

  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <Wallet size={16} color="#111827" />
        <ThemedText style={s.label}>Booking limit</ThemedText>
        <ThemedText style={s.amount}>{effective != null ? money(effective) : 'No limit set'}</ThemedText>
      </View>
      <ThemedText style={s.hint}>
        {own != null ? 'Set for this job only.' : fallback != null ? 'Your default per-job limit.' : 'Set a limit so it can book this job for you.'}
        {usual ? ` ${usual}` : ''}
      </ThemedText>

      {suggested != null && suggested !== effective && (
        <TouchableOpacity style={s.suggest} disabled={busy} onPress={() => save(suggested)} accessibilityRole="button"
          accessibilityLabel={`Use the suggested limit, ${money(suggested)}`}>
          <Sparkles size={15} color="#92400E" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.suggestTitle}>Use {money(suggested)}</ThemedText>
            <ThemedText style={s.suggestText}>
              {info?.source === 'NEARBY' ? 'Covers the typical local price, with room for fees.' : 'Your default per-job limit.'}
            </ThemedText>
          </View>
          {busy ? <ActivityIndicator size="small" color="#92400E" /> : null}
        </TouchableOpacity>
      )}

      <View style={s.row}>
        <View style={s.box}>
          <ThemedText style={s.dollar}>$</ThemedText>
          <TextInput style={s.input} value={text} onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ''))}
            keyboardType="decimal-pad" placeholder={effective != null ? String(effective) : 'Amount'}
            placeholderTextColor="#9CA3AF" maxLength={7} editable={!busy} accessibilityLabel="This job's limit" />
        </View>
        <TouchableOpacity style={[s.save, !valid && s.saveOff]} disabled={!valid || busy} onPress={() => save(typed)}
          accessibilityRole="button" accessibilityLabel="Save this job's limit">
          <ThemedText style={[s.saveText, !valid && s.saveTextOff]}>Set</ThemedText>
        </TouchableOpacity>
      </View>
      {text.trim() !== '' && !valid && (
        <ThemedText style={s.error}>
          {monthly != null && typed > monthly ? `Cannot exceed your monthly limit of ${money(monthly)}.` : `Enter an amount between $1 and $${MAX_LIMIT.toLocaleString()}.`}
        </ThemedText>
      )}
      {own != null && fallback != null && (
        <TouchableOpacity onPress={() => save(null)} disabled={busy} accessibilityRole="button" hitSlop={6}>
          <ThemedText style={s.link}>Use my usual {money(fallback)} instead</ThemedText>
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8, borderRadius: 14, backgroundColor: '#F9FAFB', padding: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  amount: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280' },
  suggest: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12,
    backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A',
  },
  suggestTitle: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  suggestText: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#B45309' },
  row: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#fff',
  },
  dollar: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', marginRight: 4 },
  input: { flex: 1, fontSize: 14, fontFamily: Fonts.poppinsMedium, color: '#111827', paddingVertical: 8 },
  save: { minWidth: 64, minHeight: 42, borderRadius: 12, backgroundColor: '#111827', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  saveOff: { backgroundColor: '#E5E7EB' },
  saveText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#fff' },
  saveTextOff: { color: '#9CA3AF' },
  error: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
  link: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
});
