import { speak } from '@/services/agentName';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentBudgetGuide, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { CheckCircle2, TrendingUp } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { money } from './use-autonomy';

// Beside the agent's budget (docs/AI_CUSTOMER_AGENT_DESIGN.md §17): what the
// professions they book usually cost around them, and a per-job amount that
// lets the agent hire most applicants — one tap to use it. From past jobs
// nearby; with too few, providers' hourly rates, shown but never suggested.

interface Props {
  /** The per-job limit as typed (dollars, '' for none). */
  perJob: string;
  onUse: (amount: string) => void;
  disabled?: boolean;
}

export function AgentBudgetHint({ perJob, onUse, disabled }: Props) {
  const [guide, setGuide] = useState<AgentBudgetGuide | null>(null);

  useEffect(() => {
    let live = true;
    SkoFyApi.agent.budgetGuide().then((g) => { if (live) setGuide(g); }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (!guide) return null;
  const rows = guide.professions;
  const suggested = guide.suggested_per_job != null ? Number(guide.suggested_per_job) : null;
  const typed = Number(perJob) || 0;
  const covers = suggested != null && typed >= suggested;

  if (!rows.length) {
    return (
      <View style={s.box}>
        <View style={s.head}>
          <TrendingUp size={15} color="#92400E" />
          <ThemedText style={s.title}>What jobs cost near you</ThemedText>
        </View>
        <ThemedText style={s.muted}>
          {speak('Not enough jobs near you yet to suggest an amount. Your agent still asks you about anything over your limit.')}
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={s.box} accessibilityRole="summary">
      <View style={s.head}>
        <TrendingUp size={15} color="#92400E" />
        <ThemedText style={s.title}>What jobs cost near you</ThemedText>
      </View>
      {rows.map((r) => (
        <View key={r.profession} style={s.row}>
          <ThemedText style={s.profession} numberOfLines={1}>{r.profession}</ThemedText>
          <ThemedText style={s.range}>
            {money(r.low)}–{money(r.high)}
            <ThemedText style={s.unit}>{r.basis === 'HOURLY' ? ' an hour' : ' a job'}</ThemedText>
          </ThemedText>
        </View>
      ))}
      {suggested != null && (covers ? (
        <View style={s.okRow}>
          <CheckCircle2 size={14} color="#059669" />
          <ThemedText style={s.ok}>Your limit covers most jobs here.</ThemedText>
        </View>
      ) : (
        <View style={s.suggest}>
          <ThemedText style={s.suggestText}>
            Set about <ThemedText style={s.bold}>{money(suggested)}</ThemedText> a job so {speak('your agent')} can hire most applicants without asking you.
          </ThemedText>
          <TouchableOpacity style={s.use} disabled={disabled} accessibilityRole="button"
            accessibilityLabel={`Use ${money(suggested)} as the limit per job`}
            onPress={() => { Haptics.selectionAsync().catch(() => {}); onUse(String(suggested)); }}>
            <ThemedText style={s.useText}>Use {money(suggested)}</ThemedText>
          </TouchableOpacity>
        </View>
      ))}
      {rows.some((r) => r.basis === 'HOURLY') && (
        <ThemedText style={s.foot}>Hourly figures are what providers nearby charge; a job’s total depends on its hours.</ThemedText>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: '#FFFBEB', borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: '#FDE68A' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#92400E' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  profession: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsMedium, color: '#111827' },
  range: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  unit: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280' },
  okRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  ok: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#059669' },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  suggestText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#374151' },
  bold: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsBold, color: '#111827' },
  use: { backgroundColor: '#FFCE48', borderRadius: 10, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  useText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsBold, color: '#111827' },
  foot: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, color: '#9CA3AF' },
});
