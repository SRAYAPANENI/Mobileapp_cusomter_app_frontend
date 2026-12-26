import { Text } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import { markSeen, useIntro } from '@/services/intro';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Dodo } from './dodo';

// The icon tour: once, on the first visit home, each main button is lit up in
// turn with one line on what it does — Next, Back, or Skip tour
// (docs/INTRO_DESIGN.md). Home marks its buttons with useTourTarget; this,
// drawn over the tabs, finds them on the screen. A button that isn't there (a
// switched-off feature, a side of the app they don't have) is left out.

export interface TourStep { id: string; title: string; text: string }
interface Box { x: number; y: number; width: number; height: number }
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

const targets = new Map<string, Measurable>();

/** The ref for a button the tour points at. null: this copy isn't one (the
 * bottom bar is drawn on several screens; only home's is shown). */
export function useTourTarget(id: string | null) {
  const mine = useRef<Measurable | null>(null);
  return useCallback((node: any) => {
    if (!id) return;
    if (node) {
      mine.current = node;
      targets.set(id, node);
    } else if (targets.get(id) === mine.current) {
      targets.delete(id);
    }
  }, [id]);
}

const measure = (node: Measurable) => new Promise<Box>((resolve) => {
  node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
});

const SETTLE_MS = 900;    // home's opening animation
const CHECK_MS = 400;     // a banner loading in moves the buttons
const PAD = 6;
const sameBox = (a?: Box, b?: Box) => !!a && !!b && (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(a[k] - b[k]) < 1);

/** `active`: home is the screen being seen. */
export function IconTour({ steps, active }: { steps: TourStep[]; active: boolean }) {
  const { ready, seen } = useIntro();
  const on = active && ready && seen('welcome') && !seen('tour');
  return on ? <Tour steps={steps} /> : null;
}

function Tour({ steps }: { steps: TourStep[] }) {
  const root = useRef<View>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);

  // Where each button is, relative to this layer — kept up to date.
  useEffect(() => {
    if (!size) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (!live || !root.current) return;
      const origin = await measure(root.current as unknown as Measurable);
      const found: Record<string, Box> = {};
      for (const { id } of steps) {
        const node = targets.get(id);
        if (!node) continue;
        const b = await measure(node);
        const box = { ...b, x: b.x - origin.x, y: b.y - origin.y };
        const onScreen = box.width > 0 && box.height > 0 && box.x >= -2 && box.y >= 0
          && box.x + box.width <= size.width + 2 && box.y + box.height <= size.height + 2;
        if (onScreen) found[id] = box;
      }
      if (!live) return;
      setBoxes((was) => {
        const ids = Object.keys(found);
        return ids.length === Object.keys(was).length && ids.every((id) => sameBox(was[id], found[id])) ? was : found;
      });
      timer = setTimeout(look, CHECK_MS);
    };
    timer = setTimeout(look, SETTLE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [size, steps]);

  const shown = steps.filter((step) => boxes[step.id]);
  // The one they were on; if its button went away, the first after it.
  const from = steps.findIndex((step) => step.id === currentId);
  const step = shown.find((st) => steps.indexOf(st) >= from) ?? shown[shown.length - 1];
  const at = step ? shown.indexOf(step) : -1;
  const last = at === shown.length - 1;

  const end = () => markSeen('tour');
  const next = () => (last ? end() : setCurrentId(shown[at + 1].id));
  const back = () => setCurrentId(shown[at - 1].id);

  const onBack = useRef(end);
  onBack.current = at > 0 ? back : end;
  const showing = !!step;
  useEffect(() => {
    if (!showing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack.current(); return true; });
    return () => sub.remove();
  }, [showing]);

  const box = step && boxes[step.id];
  // Until the first button is found the screen works as usual.
  return (
    <View ref={root} collapsable={false} style={s.layer} pointerEvents={showing ? 'auto' : 'none'}
      onLayout={(e) => { const { width, height } = e.nativeEvent.layout; setSize({ width, height }); }}
      accessibilityViewIsModal={showing}>
      {size && step && box && (
        <>
          <Dimmed size={size} box={box} />
          <Card step={step} at={at} count={shown.length} box={box} size={size}
            onNext={next} onBack={at > 0 ? back : undefined} onSkip={end} last={last} />
        </>
      )}
    </View>
  );
}

/** The screen dimmed, with the button left bright and ringed. */
function Dimmed({ size, box }: { size: { width: number; height: number }; box: Box }) {
  const x = box.x - PAD, y = box.y - PAD, w = box.width + PAD * 2, h = box.height + PAD * 2;
  const r = Math.min(18, h / 2, w / 2);
  const hole = `M${x + r},${y}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}`
    + `h${-(w - 2 * r)}a${r},${r} 0 0 1 ${-r},${-r}v${-(h - 2 * r)}a${r},${r} 0 0 1 ${r},${-r}z`;
  return (
    <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path d={`M0,0H${size.width}V${size.height}H0z${hole}`} fill="rgba(15,23,42,0.72)" fillRule="evenodd" />
      <Path d={hole} fill="none" stroke="#FFCE48" strokeWidth={2.5} />
    </Svg>
  );
}

function Card({ step, at, count, box, size, last, onNext, onBack, onSkip }: {
  step: TourStep; at: number; count: number; box: Box; size: { width: number; height: number }; last: boolean;
  onNext: () => void; onBack?: () => void; onSkip: () => void;
}) {
  const below = box.y + box.height / 2 < size.height / 2;
  const place = below ? { top: box.y + box.height + PAD + 14 } : { bottom: size.height - box.y + PAD + 14 };
  return (
    <View style={[s.card, place]}>
      <View style={s.head}>
        <Text style={s.count}>{at + 1} of {count}</Text>
        {!last && (
          <TouchableOpacity onPress={onSkip} hitSlop={12} accessibilityRole="button">
            <Text style={s.skip}>Skip tour</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={s.said}>
        {/* Looks at the button it's talking about; pleased at the end. */}
        <Dodo headOnly size={76} mood={last ? 'happy' : 'look'}
          gaze={{ x: Math.max(-1, Math.min(1, ((box.x + box.width / 2) / size.width) * 2 - 0.5)), y: below ? -1 : 1 }} />
        <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
          <Text style={s.title}>{step.title}</Text>
          <Text style={s.text}>{step.text}</Text>
        </View>
      </View>
      <View style={s.actions}>
        {onBack && (
          <TouchableOpacity style={[s.button, s.back]} onPress={onBack} activeOpacity={0.8} accessibilityRole="button">
            <Text style={s.buttonText}>Back</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={[s.button, s.next]} onPress={onNext} activeOpacity={0.85} accessibilityRole="button">
          <Text style={s.buttonText}>{last ? 'Done' : 'Next'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  // Over the floating bar and buttons, which carry their own elevation.
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 2000, elevation: 30 },
  card: {
    position: 'absolute', left: 20, right: 20, padding: 18, borderRadius: 20, backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  count: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#7A5600' },
  skip: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280' },
  said: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  title: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.poppinsBold, color: '#0F172A' },
  text: { marginTop: 3, fontSize: 14, lineHeight: 21, fontFamily: Fonts.poppins, color: '#475569' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  button: { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  back: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  next: { backgroundColor: '#FFCE48' },
  buttonText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
});
