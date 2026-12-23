import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentQuietHours as Quiet, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Moon } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

// Quiet hours (docs/AI_CUSTOMER_AGENT_DESIGN.md §18): what the agent has to
// tell them then waits, and comes as one summary in the morning. Never held: a
// provider waiting on them at a job. Saved as soon as it's tapped.
const PRESETS: { label: string; from: number | null; to: number | null }[] = [
  { label: 'Off', from: null, to: null },
  { label: '9pm–7am', from: 21 * 60, to: 7 * 60 },
  { label: '10pm–7am', from: 22 * 60, to: 7 * 60 },
  { label: '11pm–8am', from: 23 * 60, to: 8 * 60 },
];

const zone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
};

export function AgentQuietHours({ disabled, reloadKey }: { disabled?: boolean; reloadKey?: number }) {
  const [quiet, setQuiet] = useState<Quiet | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { SkoFyApi.agent.quietHours().then(setQuiet).catch(() => {}); }, [reloadKey]);

  const choose = async (p: (typeof PRESETS)[number]) => {
    if (!quiet || saving) return;
    Haptics.selectionAsync().catch(() => {});
    const before = quiet;
    setQuiet({ ...quiet, quiet_from: p.from, quiet_to: p.to });
    setSaving(true);
    setError(null);
    try {
      setQuiet(await SkoFyApi.agent.setQuietHours({ quiet_from: p.from, quiet_to: p.to, timezone: zone() }));
    } catch (err: any) {
      setQuiet(before);
      setError(err?.message ?? 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!quiet) return null;
  const custom = quiet.quiet_from != null && !PRESETS.some((p) => p.from === quiet.quiet_from && p.to === quiet.quiet_to);
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Moon size={18} color="#111827" />
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>Quiet hours</ThemedText>
          <ThemedText style={s.muted}>
            Recommendations and updates are held and delivered as one summary. A hire made overnight can still be undone when you see it. Providers waiting for you at a job can still reach you.
          </ThemedText>
        </View>
      </View>
      <View style={s.chips}>
        {PRESETS.map((p) => {
          const on = !custom && quiet.quiet_from === p.from && quiet.quiet_to === p.to;
          return (
            <TouchableOpacity key={p.label} style={[s.chip, on && s.chipOn]} disabled={disabled || saving}
              onPress={() => choose(p)} accessibilityRole="radio" accessibilityState={{ selected: on }}>
              <ThemedText style={s.chipText}>{p.label}</ThemedText>
            </TouchableOpacity>
          );
        })}
      </View>
      {error && <ThemedText style={s.error}>{error}</ThemedText>}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 10, marginTop: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  title: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexGrow: 1, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 12, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  chipOn: { borderColor: '#111827', backgroundColor: '#FEF3C7' },
  chipText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  error: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#DC2626' },
});
