import { useAgentName } from '@/services/agentName';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, SharedValue, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Rect, Stop } from 'react-native-svg';

export type OrbMood = 'working' | 'ready' | 'idle' | 'off';

interface Props {
  size?: number;
  /** working: its eyes scan and rings pulse out (it's thinking). ready: green
   *  eyes and a glow (a pick waits). idle: it blinks now and then. off: grey,
   *  eyes half shut. */
  mood?: OrbMood;
  /** The pulse rings while working; off where they'd crowd a label. */
  rings?: boolean;
  /** On a dark surface (the dock, the live card): a bright head, dark eyes. */
  onDark?: boolean;
}

// One look per mood: the tile, the eyes and the spark on its antenna.
const LOOK: Record<OrbMood, { tile: [string, string]; eye: string; spark: string; ring: string }> = {
  working: { tile: ['#1F2937', '#0B1220'], eye: '#FFCE48', spark: '#FFCE48', ring: 'rgba(245,158,11,0.32)' },
  ready: { tile: ['#1F2937', '#0B1220'], eye: '#34D399', spark: '#34D399', ring: 'transparent' },
  idle: { tile: ['#1F2937', '#0B1220'], eye: '#FFCE48', spark: '#FFCE48', ring: 'transparent' },
  off: { tile: ['#D1D5DB', '#9CA3AF'], eye: '#F3F4F6', spark: '#E5E7EB', ring: 'transparent' },
};

const LOOK_ON_DARK: Record<OrbMood, { tile: [string, string]; eye: string; spark: string; ring: string }> = {
  working: { tile: ['#FFE08A', '#F59E0B'], eye: '#111827', spark: '#FFE08A', ring: 'rgba(255,206,72,0.30)' },
  ready: { tile: ['#6EE7B7', '#059669'], eye: '#052E1C', spark: '#6EE7B7', ring: 'transparent' },
  idle: { tile: ['#FFE08A', '#F59E0B'], eye: '#111827', spark: '#FFE08A', ring: 'transparent' },
  off: { tile: ['#6B7280', '#4B5563'], eye: '#D1D5DB', spark: '#9CA3AF', ring: 'transparent' },
};

// The hiring agent's mark: a small robot face, so it reads as "AI" at a
// glance anywhere it appears. The face is drawn once (SVG); the eyes are
// views on top so they can blink and look around on the UI thread
// (reanimated) — a list of them costs the JS thread nothing.
export function AgentOrb({ size = 44, mood = 'idle', rings = true, onDark = false }: Props) {
  const agentName = useAgentName();
  const ringA = useSharedValue(0);
  const ringB = useSharedValue(0);
  const glow = useSharedValue(1);
  const lid = useSharedValue(1);     // 1 open, ~0.1 shut
  const look = useSharedValue(0);    // -1 left … 1 right

  useEffect(() => {
    const all = [ringA, ringB, glow, lid, look];
    all.forEach(cancelAnimation);
    ringA.value = 0; ringB.value = 0; glow.value = 1; look.value = 0;
    lid.value = mood === 'off' ? 0.35 : 1;
    const blink = (every: number) => withRepeat(withSequence(
      withDelay(every, withTiming(0.12, { duration: 90 })), withTiming(1, { duration: 120 }),
    ), -1, false);
    if (mood === 'working') {
      const pulse = () => withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1, false);
      ringA.value = pulse();
      ringB.value = withDelay(900, pulse());
      look.value = withRepeat(withSequence(
        withTiming(-1, { duration: 520, easing: Easing.inOut(Easing.sin) }),
        withDelay(260, withTiming(1, { duration: 720, easing: Easing.inOut(Easing.sin) })),
        withDelay(260, withTiming(0, { duration: 420, easing: Easing.inOut(Easing.sin) })),
      ), -1, false);
      lid.value = blink(2600);
    } else if (mood === 'ready') {
      glow.value = withRepeat(withTiming(1.07, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true);
      lid.value = blink(3200);
    } else if (mood === 'idle') {
      lid.value = blink(3800);
    }
    return () => all.forEach(cancelAnimation);
  }, [mood, ringA, ringB, glow, lid, look]);

  const c = (onDark ? LOOK_ON_DARK : LOOK)[mood];
  const body = useAnimatedStyle(() => ({ transform: [{ scale: glow.value }] }));
  const eyes = useAnimatedStyle(() => ({
    transform: [{ translateX: look.value * size * 0.055 }, { scaleY: lid.value }],
  }));

  // The face in a 48-unit box: antenna 2–10, tile 10–46; eyes sit on the
  // tile's middle.
  const u = size / 48;
  const eyeW = Math.max(2.5, 6.5 * u);
  const eyeH = Math.max(3.5, 10 * u);
  const id = `agentTile-${mood}${onDark ? '-d' : ''}`;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessibilityRole="image"
      accessibilityLabel={mood === 'working' ? `${agentName} is working` : mood === 'ready' ? `${agentName} has a pick`
        : mood === 'off' ? `${agentName} is off` : `${agentName}, your AI agent`}>
      {mood === 'working' && rings && (
        <>
          <PulseRing progress={ringA} size={size} color={c.ring} />
          <PulseRing progress={ringB} size={size} color={c.ring} />
        </>
      )}
      <Animated.View style={[{ width: size, height: size }, mood === 'ready' && s.readyShadow, body]}>
        <Svg width={size} height={size} viewBox="0 0 48 48">
          <Defs>
            <SvgGradient id={id} x1="0.2" y1="0" x2="0.8" y2="1">
              <Stop offset="0" stopColor={c.tile[0]} />
              <Stop offset="1" stopColor={c.tile[1]} />
            </SvgGradient>
          </Defs>
          {/* antenna and its spark */}
          <Rect x={22.6} y={5} width={2.8} height={6.5} rx={1.4} fill={c.tile[0]} />
          <Path d="M24 0.2 L25.5 3.3 L28.6 4.8 L25.5 6.3 L24 9.4 L22.5 6.3 L19.4 4.8 L22.5 3.3 Z" fill={c.spark} />
          {/* head */}
          <Rect x={3} y={10} width={42} height={36} rx={13} fill={`url(#${id})`} />
          {/* ears */}
          <Rect x={0.5} y={22} width={3.5} height={11} rx={1.75} fill={c.tile[1]} />
          <Rect x={44} y={22} width={3.5} height={11} rx={1.75} fill={c.tile[1]} />
          {/* a soft visor behind the eyes */}
          <Rect x={10} y={19} width={28} height={18} rx={9} fill={onDark ? '#111827' : '#FFFFFF'}
            fillOpacity={onDark ? 0.1 : mood === 'off' ? 0.18 : 0.08} />
          {/* mouth */}
          <Circle cx={24} cy={41} r={1.3} fill={c.eye} fillOpacity={0.55} />
        </Svg>
        <Animated.View pointerEvents="none"
          style={[s.eyes, { top: 28 * u - eyeH / 2, left: 0, right: 0, gap: 8.5 * u }, eyes]}>
          <View style={{ width: eyeW, height: eyeH, borderRadius: eyeW / 2, backgroundColor: c.eye }} />
          <View style={{ width: eyeW, height: eyeH, borderRadius: eyeW / 2, backgroundColor: c.eye }} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function PulseRing({ progress, size, color }: { progress: SharedValue<number>; size: number; color: string }) {
  const style = useAnimatedStyle(() => ({
    opacity: (1 - progress.value) * 0.9,
    transform: [{ scale: 1 + progress.value * 0.7 }],
  }));
  return <Animated.View style={[s.ring, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]} />;
}

const s = StyleSheet.create({
  ring: { position: 'absolute' },
  eyes: { position: 'absolute', flexDirection: 'row', justifyContent: 'center' },
  readyShadow: { shadowColor: '#059669', shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 6 },
});
