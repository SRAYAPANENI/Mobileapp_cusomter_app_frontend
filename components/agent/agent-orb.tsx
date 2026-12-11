import { LinearGradient } from 'expo-linear-gradient';
import { Sparkles } from 'lucide-react-native';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, SharedValue, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming,
} from 'react-native-reanimated';

export type OrbMood = 'working' | 'ready' | 'idle' | 'off';

interface Props {
  size?: number;
  /** working: rings pulse out (it's thinking). ready: a steady glow (a pick
   *  waits). idle: still. off: greyed. */
  mood?: OrbMood;
}

const GRADIENT: Record<OrbMood, [string, string]> = {
  working: ['#FFE08A', '#F59E0B'],
  ready: ['#6EE7B7', '#059669'],
  idle: ['#FFE08A', '#F59E0B'],
  off: ['#E5E7EB', '#9CA3AF'],
};

const RING: Record<OrbMood, string> = {
  working: 'rgba(245,158,11,0.35)',
  ready: 'rgba(5,150,105,0.30)',
  idle: 'transparent',
  off: 'transparent',
};

// The hiring agent's mark: one glance says whether it's thinking, has a pick,
// or is off. Rings run on the UI thread (reanimated), so a list of them
// doesn't cost the JS thread anything.
export function AgentOrb({ size = 44, mood = 'idle' }: Props) {
  const a = useSharedValue(0);
  const b = useSharedValue(0);
  const glow = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(a); cancelAnimation(b); cancelAnimation(glow);
    a.value = 0; b.value = 0; glow.value = 1;
    if (mood === 'working') {
      const loop = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
      a.value = loop;
      b.value = withDelay(900, withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false));
    } else if (mood === 'ready') {
      glow.value = withRepeat(withTiming(1.08, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true);
    }
    return () => { cancelAnimation(a); cancelAnimation(b); cancelAnimation(glow); };
  }, [mood, a, b, glow]);

  const core = useAnimatedStyle(() => ({ transform: [{ scale: glow.value }] }));

  const r = size / 2;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="image"
      accessibilityLabel={mood === 'working' ? 'Your agent is working' : mood === 'ready' ? 'Your agent has a pick'
        : mood === 'off' ? 'Your agent is off' : 'Your agent'}>
      {mood === 'working' && (
        <>
          <PulseRing progress={a} size={size} color={RING[mood]} />
          <PulseRing progress={b} size={size} color={RING[mood]} />
        </>
      )}
      <Animated.View style={[{ width: size, height: size, borderRadius: r }, mood === 'ready' && s.readyShadow, core]}>
        <LinearGradient colors={GRADIENT[mood]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }}
          style={{ flex: 1, borderRadius: r, alignItems: 'center', justifyContent: 'center' }}>
          <Sparkles size={Math.round(size * 0.46)} color={mood === 'off' ? '#F9FAFB' : '#111827'} strokeWidth={2.2} />
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

function PulseRing({ progress, size, color }: { progress: SharedValue<number>; size: number; color: string }) {
  const style = useAnimatedStyle(() => ({
    opacity: (1 - progress.value) * 0.9,
    transform: [{ scale: 1 + progress.value * 0.75 }],
  }));
  return <Animated.View style={[s.ring, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />;
}

const s = StyleSheet.create({
  ring: { position: 'absolute' },
  readyShadow: { shadowColor: '#059669', shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
});
