import { ThemedText } from '@/components/themed-text';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Bell, Pencil, Send, UserCheck, Users } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

// An open job nobody has applied to yet: it's out there and being looked at —
// how far it went, what happens next, and how to make it more likely.

const PULSE_MS = 2400;

function Pulse({ delay }: { delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: PULSE_MS, easing: Easing.out(Easing.quad) }), -1));
  }, [delay, t]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.45 * (1 - t.value),
    transform: [{ scale: 0.55 + t.value * 0.75 }],
  }));
  return <Animated.View pointerEvents="none" style={[s.pulse, style]} />;
}

const ago = (iso: string | null) => {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

export function ApplicantsWaiting({ providersNotified, postedAt, online, onEdit }: {
  providersNotified: number;
  postedAt: string | null;
  online: boolean;
  onEdit: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const theme = Colors[scheme];
  const dark = scheme === 'dark';
  const card = { backgroundColor: theme.card, borderColor: theme.borderSubtle };

  const headline = providersNotified > 0
    ? `Sent to ${providersNotified} ${online ? '' : 'nearby '}provider${providersNotified === 1 ? '' : 's'}`
    : online ? 'Finding providers for you' : 'Finding providers near you';
  const posted = ago(postedAt);

  const steps = [
    { icon: Send, text: online ? 'Providers with the right skill see your job' : 'Providers with the right skill nearby see your job' },
    { icon: Users, text: 'They apply with a note — you see their ratings and record' },
    { icon: UserCheck, text: 'Compare them, then hire the one you want' },
  ];

  return (
    <View style={s.wrap}>
      <View style={s.radar}>
        <Pulse delay={0} />
        <Pulse delay={PULSE_MS / 2} />
        <View style={[s.ring, { backgroundColor: dark ? 'rgba(255,206,72,0.12)' : '#FEF3C7' }]}>
          <View style={s.core}><Users size={28} color="#111827" /></View>
        </View>
      </View>

      <Animated.View entering={FadeInDown.duration(350)} style={s.copy}>
        <ThemedText style={[s.title, { color: theme.text }]}>{headline}</ThemedText>
        <ThemedText style={[s.subtitle, { color: theme.textSecondary }]}>
          {posted ? `Posted ${posted}. ` : ''}Applicants show up here as they reply.
        </ThemedText>
        <View style={[s.notify, { backgroundColor: dark ? 'rgba(37,99,235,0.15)' : '#EFF6FF' }]}>
          <Bell size={13} color="#2563EB" />
          <ThemedText style={s.notifyText}>{"We'll notify you when someone applies"}</ThemedText>
        </View>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(90).duration(350)} style={[s.card, card]}>
        <ThemedText style={[s.cardTitle, { color: theme.textSecondary }]}>WHAT HAPPENS NEXT</ThemedText>
        {steps.map(({ icon: Icon, text }, i) => (
          <View key={i} style={s.step}>
            <View style={[s.stepIcon, { backgroundColor: dark ? 'rgba(255,206,72,0.12)' : '#FFFBEB' }]}>
              <Icon size={16} color={dark ? '#FFCE48' : '#B45309'} />
            </View>
            <ThemedText style={[s.stepText, { color: theme.text }]}>{text}</ThemedText>
          </View>
        ))}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(180).duration(350)} style={{ alignSelf: 'stretch' }}>
        <TouchableOpacity style={[s.card, s.tip, card]} onPress={onEdit} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Edit job to add photos or details">
          <View style={s.tipIcon}><Pencil size={16} color="#111827" /></View>
          <View style={{ flex: 1 }}>
            <ThemedText style={[s.tipTitle, { color: theme.text }]}>Get replies sooner</ThemedText>
            <ThemedText style={[s.tipText, { color: theme.textSecondary }]}>
              Photos, a clear time and a budget help providers say yes.
            </ThemedText>
          </View>
          <ThemedText style={s.tipLink}>Edit</ThemedText>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: 28, paddingHorizontal: 20, paddingBottom: 140 },
  radar: { width: 150, height: 150, alignItems: 'center', justifyContent: 'center' },
  pulse: { position: 'absolute', width: 150, height: 150, borderRadius: 75, backgroundColor: '#FFCE48' },
  ring: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  core: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFCE48', alignItems: 'center', justifyContent: 'center',
    shadowColor: '#F59E0B', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  copy: { alignItems: 'center', marginTop: 14, maxWidth: 320 },
  title: { fontSize: 18, lineHeight: 26, fontFamily: Fonts.poppinsBold, textAlign: 'center' },
  subtitle: { fontSize: 13.5, lineHeight: 20, fontFamily: Fonts.poppins, textAlign: 'center', marginTop: 4 },
  notify: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 12 },
  notifyText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  card: { alignSelf: 'stretch', borderRadius: 18, borderWidth: 1, padding: 16, marginTop: 22, gap: 12 },
  cardTitle: { fontSize: 11, lineHeight: 14, fontFamily: Fonts.poppinsBold, letterSpacing: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  stepText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins },
  tip: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  tipIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFCE48', alignItems: 'center', justifyContent: 'center' },
  tipTitle: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold },
  tipText: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins },
  tipLink: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsBold, color: '#2563EB' },
});
