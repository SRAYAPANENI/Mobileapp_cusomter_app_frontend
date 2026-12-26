import { Text } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import { Check, X } from 'lucide-react-native';
import React from 'react';
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';

export interface StartStep {
  key: string;
  title: string;
  detail: string;
  /** waiting: done on their side; Dodorez is checking it. */
  state: 'done' | 'waiting' | 'todo';
  action?: { label: string; onPress: () => void };
}

// The "Get started" list on home: what's done, what's with Dodorez, and one
// button on each step still to do — the first of them filled in, so there's
// always one obvious next thing.
export function GetStartedCard({ subtitle, steps, onHide, style }: {
  subtitle: string; steps: StartStep[]; onHide: () => void; style?: StyleProp<ViewStyle>;
}) {
  const done = steps.filter((st) => st.state === 'done').length;
  const next = steps.find((st) => st.state === 'todo' && st.action);
  return (
    <View style={[s.card, style]}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.title} accessibilityRole="header">Get started</Text>
          <Text style={s.muted}>{subtitle}</Text>
        </View>
        <Text style={s.count}>{done} of {steps.length} done</Text>
        <TouchableOpacity onPress={onHide} hitSlop={12} accessibilityRole="button" accessibilityLabel="Hide the Get started list">
          <X size={18} color="#94A3B8" />
        </TouchableOpacity>
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${(done / steps.length) * 100}%` }]} /></View>

      {steps.map((step, i) => (
        <View key={step.key} style={s.step}>
          <View style={[s.dot, step.state === 'done' && s.dotDone, step.state === 'waiting' && s.dotWaiting]}>
            {step.state === 'done' ? <Check size={14} color="#FFFFFF" strokeWidth={3} />
              : <Text style={[s.dotText, step.state === 'waiting' && { color: '#FFFFFF' }]}>{i + 1}</Text>}
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[s.stepTitle, step.state === 'done' && s.stepTitleDone]}
              accessibilityLabel={`${step.title}${step.state === 'done' ? ', done' : ''}`}>{step.title}</Text>
            {step.state !== 'done' && <Text style={s.muted}>{step.detail}</Text>}
          </View>
          {step.state === 'waiting' && <View style={s.badge}><Text style={s.badgeText}>In review</Text></View>}
          {step.state === 'todo' && step.action && (
            <TouchableOpacity style={[s.button, step === next && s.buttonNext]} onPress={step.action.onPress} activeOpacity={0.8}
              accessibilityRole="button" accessibilityLabel={`${step.action.label}: ${step.title}`}>
              <Text style={s.buttonText} numberOfLines={1}>{step.action.label}</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, gap: 12, borderWidth: 1, borderColor: '#ECEEF2',
    shadowColor: '#0F172A', shadowOpacity: 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsBold, color: '#0F172A' },
  count: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#7A5600' },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#64748B' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#EEF0F3', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: '#FFCE48' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#D5DAE1' },
  dotDone: { backgroundColor: '#047857', borderColor: '#047857' },
  dotWaiting: { backgroundColor: '#1D4ED8', borderColor: '#1D4ED8' },
  dotText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsBold, color: '#64748B' },
  stepTitle: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#0F172A' },
  stepTitleDone: { color: '#64748B' },
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: '#EFF6FF' },
  badgeText: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#1D4ED8' },
  button: { height: 36, minWidth: 72, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#D9DDE3', backgroundColor: '#FFFFFF' },
  buttonNext: { backgroundColor: '#FFCE48', borderColor: '#FFCE48' },
  buttonText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsBold, color: '#0F172A' },
});
