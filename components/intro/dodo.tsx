import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

// Dodo, who shows new people around (docs/INTRO_DESIGN.md): the character of
// the marketing art (marketing/flyers/dodo-rez-3d-cutout.png), drawn as shapes
// so it stays sharp at any size and its face can change with what's being said.
// Drawn in layers over one 200 × 200 box, so each part moves on its own on the
// UI thread. Still for people who asked their phone for less motion.

export type DodoMood =
  | 'hello'    // waves, talking
  | 'explain'  // talks, leaning in
  | 'think'    // looks up, one brow raised: choosing
  | 'safe'     // winks, thumb up: it's taken care of
  | 'happy'    // laughing eyes, waves and hops
  | 'look';    // looks at `gaze` — the button being explained

interface Face {
  eyes: 'open' | 'wink' | 'happy';
  gaze: [number, number];
  /** How far each brow is raised. */
  brows: [number, number];
  talks: boolean;
  hand: 'wave' | 'thumb' | null;
}
const FACES: Record<DodoMood, Face> = {
  hello: { eyes: 'open', gaze: [0, 0], brows: [2, 2], talks: true, hand: 'wave' },
  explain: { eyes: 'open', gaze: [0, -1], brows: [0, 0], talks: true, hand: null },
  think: { eyes: 'open', gaze: [5, -6], brows: [1, 7], talks: false, hand: null },
  safe: { eyes: 'wink', gaze: [0, 0], brows: [0, 4], talks: false, hand: 'thumb' },
  happy: { eyes: 'happy', gaze: [0, 0], brows: [6, 6], talks: true, hand: 'wave' },
  look: { eyes: 'open', gaze: [0, 0], brows: [3, 3], talks: true, hand: null },
};

const LEFT_EYE = 78, RIGHT_EYE = 122;
const ease = Easing.inOut(Easing.sin);

/** `gaze`: which way a 'look' goes, each −1 … 1. `headOnly`: a small one, for
 * the tour's card. `playing`: off for one that isn't on screen. */
export function Dodo({ mood, size = 200, gaze, headOnly = false, playing = true }: {
  mood: DodoMood; size?: number; gaze?: { x: number; y: number }; headOnly?: boolean; playing?: boolean;
}) {
  const face = FACES[mood];
  const still = useReducedMotion() || !playing;
  const lid = useSharedValue(1);
  const talk = useSharedValue(face.talks ? 1 : 0);
  const tilt = useSharedValue(0);
  const bob = useSharedValue(0);
  const wave = useSharedValue(0);
  const pop = useSharedValue(1);

  useEffect(() => {
    const all = [lid, talk, tilt, bob, wave, pop];
    all.forEach(cancelAnimation);
    lid.value = 1; tilt.value = 0; bob.value = 0; wave.value = 0; pop.value = 1;
    talk.value = face.talks ? 1 : 0;
    if (still) return;
    // Each new expression arrives with a small bounce.
    pop.value = withSequence(withTiming(1.05, { duration: 120 }), withSpring(1, { damping: 7, stiffness: 170 }));
    lid.value = withRepeat(withSequence(withDelay(2600, withTiming(0.08, { duration: 80 })), withTiming(1, { duration: 120 })), -1);
    const hop = mood === 'happy' ? 7 : 3;
    bob.value = withRepeat(withTiming(-hop, { duration: mood === 'happy' ? 420 : 1300, easing: ease }), -1, true);
    const lean = mood === 'think' ? 6 : 3;
    tilt.value = withSequence(withTiming(-lean, { duration: 700, easing: ease }),
      withRepeat(withTiming(lean, { duration: 1700, easing: ease }), -1, true));
    if (face.talks) {
      // A few words, then the mouth rests open in a smile: chatter, not noise.
      const word = [withTiming(0, { duration: 110 }), withTiming(1, { duration: 130 })] as const;
      talk.value = withRepeat(withSequence(...word, ...word, ...word, withDelay(1500, withTiming(1, { duration: 1 }))), 4);
    }
    if (face.hand === 'wave') {
      wave.value = withRepeat(withSequence(withTiming(16, { duration: 260, easing: ease }), withTiming(-8, { duration: 260, easing: ease })), -1, true);
    }
    return () => all.forEach(cancelAnimation);
  }, [mood, still, face, lid, talk, tilt, bob, wave, pop]);

  const u = size / 200;
  const whole = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const head = useAnimatedStyle(() => ({ transform: [{ translateY: bob.value * u }, { rotate: `${tilt.value}deg` }] }));
  const hand = useAnimatedStyle(() => ({ transform: [{ rotate: `${wave.value}deg` }] }));
  const lids = useAnimatedStyle(() => ({ transform: [{ scaleY: lid.value }] }));
  const speaking = useAnimatedStyle(() => ({ opacity: talk.value > 0.5 ? 1 : 0 }));

  const [gx, gy] = mood === 'look' && gaze ? [gaze.x * 4, gaze.y * 5] : face.gaze;
  // The head alone, cropped to it: shown larger in the same space.
  const box = headOnly ? '30 0 140 160' : '0 0 200 200';
  const width = headOnly ? size * 0.875 : size;
  const layer = { width, height: size, viewBox: box } as const;

  return (
    // The words beside it say it all: nothing here for a screen reader.
    <Animated.View style={[{ width, height: size }, whole]} pointerEvents="none"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {!headOnly && face.hand && (
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [165 * u, 195 * u, 0] }, hand]}>
          <Svg {...layer}><Hand kind={face.hand} /></Svg>
        </Animated.View>
      )}
      {!headOnly && <View style={StyleSheet.absoluteFill}><Svg {...layer}><Body /></Svg></View>}
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: ['50%', '75%', 0] }, head]}>
        <Svg {...layer}>
          <Head />
          <Brow x={LEFT_EYE} raised={face.brows[0]} />
          <Brow x={RIGHT_EYE} raised={face.brows[1]} />
        </Svg>
        <Layer style={lids} origin={headOnly ? '54%' : '43%'}>
          <Svg {...layer}>
            <Eye x={LEFT_EYE} open={face.eyes === 'open'} gx={gx} gy={gy} />
            <Eye x={RIGHT_EYE} open={face.eyes !== 'happy'} gx={gx} gy={gy} />
          </Svg>
        </Layer>
        <Layer style={speaking}>
          <Svg {...layer}>
            <Path d="M72,119 Q100,160 128,119 Z" fill="#7A2E2E" />
            <Path d="M86,136 Q100,150 114,136 Q100,128 86,136Z" fill="#E8837C" />
          </Svg>
        </Layer>
        <View style={StyleSheet.absoluteFill}>
          <Svg {...layer}><Path d="M66,116 Q100,152 134,116" fill="none" stroke="#7A4A24" strokeWidth={4} strokeLinecap="round" /><Beak /></Svg>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

function Layer({ style, origin, children }: { style: any; origin?: string; children: React.ReactNode }) {
  return (
    <Animated.View style={[StyleSheet.absoluteFill, origin ? { transformOrigin: ['50%', origin, 0] } : null, style]}>
      {children}
    </Animated.View>
  );
}

function Eye({ x, open, gx, gy }: { x: number; open: boolean; gx: number; gy: number }) {
  if (!open) return <Path d={`M${x - 12},90 Q${x},74 ${x + 12},90`} fill="none" stroke="#2B2C33" strokeWidth={5} strokeLinecap="round" />;
  return (
    <G>
      <Ellipse cx={x} cy={86} rx={14} ry={16} fill="#FFFFFF" />
      <Circle cx={x + gx} cy={87 + gy} r={9.5} fill="#6B4226" />
      <Circle cx={x + gx} cy={87 + gy} r={6} fill="#17181C" />
      <Circle cx={x + gx + 3} cy={83.5 + gy} r={2.6} fill="#FFFFFF" />
    </G>
  );
}

function Brow({ x, raised }: { x: number; raised: number }) {
  return <Path d={`M${x - 12},${64 - raised} Q${x},${55 - raised} ${x + 12},${64 - raised}`} fill="none" stroke="#2B2C33" strokeWidth={5} strokeLinecap="round" />;
}

function Head() {
  return (
    <G>
      <Ellipse cx={86} cy={26} rx={8} ry={15} fill="#F2BE34" transform="rotate(-28 86 38)" />
      <Ellipse cx={114} cy={26} rx={8} ry={15} fill="#F2BE34" transform="rotate(28 114 38)" />
      <Ellipse cx={100} cy={22} rx={9.5} ry={18} fill="#FFCE48" />
      <Ellipse cx={100} cy={92} rx={61} ry={62} fill="#555B6E" />
      <Path d="M100,60 C88,44 54,48 51,88 C49,122 74,148 100,148 C126,148 151,122 149,88 C146,48 112,44 100,60Z" fill="#F6E7C4" />
      <Ellipse cx={63} cy={110} rx={9} ry={6} fill="#F4A98F" fillOpacity={0.55} />
      <Ellipse cx={137} cy={110} rx={9} ry={6} fill="#F4A98F" fillOpacity={0.55} />
    </G>
  );
}

function Beak() {
  return (
    <G>
      <Ellipse cx={100} cy={106} rx={23} ry={15} fill="#E3A04C" />
      <Path d="M81,107 C81,92 119,92 119,107 C119,121 107,130 100,137 C93,130 81,121 81,107Z" fill="#2F3037" />
      <Ellipse cx={92} cy={104} rx={6} ry={4} fill="#FFFFFF" fillOpacity={0.28} />
    </G>
  );
}

function Body() {
  return (
    <G>
      <Path d="M44,204 C44,170 66,156 100,156 C134,156 156,170 156,204Z" fill="#26272D" />
      <Path d="M44,204 C44,176 56,164 74,159 L82,204Z" fill="#FFCE48" />
      <Path d="M156,204 C156,176 144,164 126,159 L118,204Z" fill="#FFCE48" />
      <Rect x={126} y={180} width={16} height={16} rx={4} fill="#FFFFFF" />
      <Path d="M130.5,184 h4.5 a4,4 0 0 1 0,8 h-4.5z" fill="#26272D" />
      <Ellipse cx={100} cy={154} rx={46} ry={13} fill="#1D1E23" />
      <Path d="M92,164 v18 M108,164 v18" stroke="#F3E3BD" strokeWidth={3} strokeLinecap="round" />
    </G>
  );
}

function Hand({ kind }: { kind: 'wave' | 'thumb' }) {
  return (
    <G>
      <Path d="M150,206 Q174,196 174,164" fill="none" stroke="#26272D" strokeWidth={19} strokeLinecap="round" />
      {kind === 'wave' ? (
        <G>
          <Path d="M174,146 L162,126 M174,146 L175,120 M174,146 L188,127 M172,148 L156,144" fill="none" stroke="#555B6E" strokeWidth={10.5} strokeLinecap="round" />
          <Circle cx={174} cy={147} r={12} fill="#555B6E" />
        </G>
      ) : (
        <G>
          <Path d="M171,144 V122" stroke="#555B6E" strokeWidth={12} strokeLinecap="round" />
          <Rect x={160} y={136} width={29} height={25} rx={10} fill="#555B6E" />
          <Path d="M178,144 h8 M178,152 h7" stroke="#3F4454" strokeWidth={2.5} strokeLinecap="round" />
        </G>
      )}
    </G>
  );
}
