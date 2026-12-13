import { useSpeak } from '@/services/agentName';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentSuggestion } from '@/services/api';
import { Sparkles } from 'lucide-react-native';
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

interface Props {
  suggestion: AgentSuggestion;
  // The pick as their card shows them: "Plumber · ★ 4.8 · 30 jobs done · 2.1 mi away".
  pickSummary?: string | null;
  hiring: boolean;
  dismissing: boolean;
  onHire: () => void;
  onDismiss: () => void;
}

// The hiring agent's pick, above the applicants (docs/AI_CUSTOMER_AGENT_DESIGN.md):
// who, and why in a sentence or two. Hire is the ordinary hire; "Not this one"
// tells the agent to look for someone else. When nobody fits, it says so and
// leaves the choice to the customer.
export function AgentSuggestionCard({ suggestion, pickSummary, hiring, dismissing, onHire, onDismiss }: Props) {
  const speak = useSpeak();
  const pick = suggestion.kind === 'SUGGEST';
  return (
    <Animated.View entering={FadeInDown} style={s.card} accessibilityRole="summary">
      <View style={s.head}>
        <View style={s.badge}><Sparkles size={14} color="#111827" /></View>
        <ThemedText style={s.kicker}>{speak(pick ? "Your agent's pick" : 'Your agent needs you')}</ThemedText>
      </View>
      {pick && !!suggestion.provider_name && (
        <ThemedText style={s.name} numberOfLines={2}>{suggestion.provider_name}</ThemedText>
      )}
      {pick && !!pickSummary && <ThemedText style={s.summary} numberOfLines={2}>{pickSummary}</ThemedText>}
      <ThemedText style={s.reason}>{suggestion.reason}</ThemedText>
      {pick && (
        <View style={s.actions}>
          <TouchableOpacity style={[s.primary, (hiring || dismissing) && { opacity: 0.6 }]} onPress={onHire}
            disabled={hiring || dismissing} accessibilityRole="button"
            accessibilityLabel={`Hire ${suggestion.provider_name ?? 'the suggested applicant'}`}>
            {hiring ? <ActivityIndicator size="small" color="#111827" />
              : <ThemedText style={s.primaryText}>Hire</ThemedText>}
          </TouchableOpacity>
          <TouchableOpacity style={s.secondary} onPress={onDismiss} disabled={hiring || dismissing}
            accessibilityRole="button" accessibilityLabel="Not this one">
            {dismissing ? <ActivityIndicator size="small" color="#374151" />
              : <ThemedText style={s.secondaryText}>Not this one</ThemedText>}
          </TouchableOpacity>
        </View>
      )}
      <ThemedText style={s.note}>
        {pick ? "A suggestion only. Their card below is marked — look at everyone before you choose."
          : 'A suggestion only. Look at everyone below before you choose.'}
      </ThemedText>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFBEB', borderRadius: 24, padding: 18, marginBottom: 16, gap: 8,
    borderWidth: 1.5, borderColor: '#FCD34D',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFCE48', alignItems: 'center', justifyContent: 'center' },
  kicker: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#92400E', textTransform: 'uppercase', letterSpacing: 0.4 },
  name: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.poppinsBold, color: '#111827' },
  summary: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  reason: { fontSize: 13.5, lineHeight: 20, fontFamily: Fonts.poppins, color: '#374151' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primary: { flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
  secondary: { flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  secondaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  note: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#92400E' },
});
