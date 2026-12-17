import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ClipboardList, type LucideIcon } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { ThemedText } from './themed-text';

// A list with nothing in it: one calm icon in the brand's rings, what the
// list is for, and — when there's something to do about it — one button.

interface EmptyJobsStateProps {
  title?: string;
  subtitle?: string;
  /** What the list holds — a clipboard (jobs) unless said. */
  icon?: LucideIcon;
  onPress?: () => void;
  buttonLabel?: string;
}

export function EmptyJobsState({
  title = 'No jobs yet',
  subtitle = 'Post your first job to get started!',
  icon: Icon = ClipboardList,
  onPress,
  buttonLabel = 'Post a Job',
}: EmptyJobsStateProps) {
  const scheme = useColorScheme() ?? 'light';
  const theme = Colors[scheme];
  const dark = scheme === 'dark';

  return (
    <View style={s.wrap}>
      <Animated.View entering={FadeIn.duration(350)}
        style={[s.ringOuter, { backgroundColor: dark ? 'rgba(255,206,72,0.06)' : '#FFFBEB' }]}>
        <View style={[s.ringInner, { backgroundColor: dark ? 'rgba(255,206,72,0.12)' : '#FEF3C7' }]}>
          <View style={s.core}>
            <Icon size={30} color="#111827" strokeWidth={2} />
          </View>
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(80).duration(350)} style={s.copy}>
        <ThemedText style={[s.title, { color: theme.text }]}>{title}</ThemedText>
        <ThemedText style={[s.subtitle, { color: theme.textSecondary }]}>{subtitle}</ThemedText>
      </Animated.View>

      {onPress && (
        <Animated.View entering={FadeInDown.delay(160).duration(350)}>
          <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={s.button} accessibilityRole="button">
            <ThemedText style={s.buttonText}>{buttonLabel}</ThemedText>
          </TouchableOpacity>
        </Animated.View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 28 },
  ringOuter: { width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center' },
  ringInner: { width: 100, height: 100, borderRadius: 50, alignItems: 'center', justifyContent: 'center' },
  core: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: '#FFCE48',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#F59E0B', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  copy: { alignItems: 'center', marginTop: 22, maxWidth: 300 },
  title: { fontSize: 18, lineHeight: 26, fontFamily: Fonts.poppinsBold, textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 21, fontFamily: Fonts.poppins, textAlign: 'center', marginTop: 6 },
  button: { marginTop: 24, backgroundColor: '#FFCE48', borderRadius: 16, paddingHorizontal: 32, paddingVertical: 13 },
  buttonText: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
