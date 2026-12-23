import { useSpeak } from '@/services/agentName';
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
// Then what else is most available nearby, so the limit is set knowing what
// the agent may book.

interface Props {
  /** The per-job limit as typed (dollars, '' for none). */
  perJob: string;
  onUse: (amount: string) => void;
  disabled?: boolean;
}

/** The budget guide, asked once per screen for both the hint and the limits
 *  filled in when Book for me is turned on (agent-autonomy-form.tsx). */
export function useBudgetGuide(): AgentBudgetGuide | null {
  const [guide, setGuide] = useState<AgentBudgetGuide | null>(null);
  useEffect(() => {
    let live = true;
    SkoFyApi.agent.budgetGuide().then((g) => { if (live) setGuide(g); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return guide;
}

export function AgentBudgetHint({ guide, perJob, onUse, disabled }: Props & { guide: AgentBudgetGuide | null }) {
  const speak = useSpeak();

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
          {speak('There isn’t enough local job data yet to suggest an amount. Your agent will still ask you before going over your limit.')}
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
      {rows.map((r, i) => (
        <React.Fragment key={r.profession}>
          {r.yours === false && rows[i - 1]?.yours !== false && (
            <ThemedText style={[s.group, i > 0 && s.groupGap]}>{i > 0 ? 'Also near you' : 'Near you'}</ThemedText>
          )}
          <View style={s.row}>
            <ThemedText style={s.profession} numberOfLines={1}>{r.profession}</ThemedText>
            <ThemedText style={s.range}>
              {rangeOf(r.low, r.high)}
              <ThemedText style={s.unit}>{r.basis === 'HOURLY' ? ' per hour' : ' per job'}</ThemedText>
            </ThemedText>
          </View>
        </React.Fragment>
      ))}
      {suggested != null && (covers ? (
        <View style={s.okRow}>
          <CheckCircle2 size={14} color="#059669" />
          <ThemedText style={s.ok}>Your limit covers most jobs in your area.</ThemedText>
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
        <ThemedText style={s.foot}>Hourly rates reflect what nearby providers charge; the total depends on the hours worked.</ThemedText>
      )}
    </View>
  );
}

/** "$60" when everyone nearby charges the same, "$50–$70" otherwise. */
function rangeOf(low: string, high: string): string {
  return Number(low) === Number(high) ? money(low) : `${money(low)}–${money(high)}`;
}

const s = StyleSheet.create({
  box: { backgroundColor: '#FFFBEB', borderRadius: 14, padding: 12, gap: 8, borderWidth: 1, borderColor: '#FDE68A' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#92400E' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  group: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsMedium, color: '#92400E', textTransform: 'uppercase', letterSpacing: 0.4 },
  groupGap: { marginTop: 4 },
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
