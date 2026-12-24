import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView, StyleSheet,
  TouchableOpacity, View,
} from 'react-native';

export interface JobTab<K extends string> {
  key: K;
  label: string;
  /** Jobs in the tab; null while the counts load (no badge yet, so nothing jumps). */
  count: number | null;
}

interface Props<K extends string> {
  tabs: JobTab<K>[];
  active: K;
  onChange: (key: K) => void;
  /** The row's background, as #RRGGBB: the edge fades blend into it. */
  background: string;
  /** Text colour of the tabs not chosen. */
  mutedText: string;
  /** Background of the tabs not chosen, and of their badges. */
  idle: string;
}

const PAD = 16;
const EDGE = 4;          // scrolled this close to an end counts as there
const PEEK_PX = 56;      // how far the hint glides
const PEEK_DELAY_MS = 700;
const PEEK_HOLD_MS = 520;

// Once per app run: shown every time it gets tiresome; never, nobody finds the
// tabs off screen.
let peekShown = false;

/**
 * Your Jobs' tabs in one row that scrolls sideways, like the provider's
 * dashboard: each tab its name and how many jobs it holds. When they don't
 * all fit, the row glides a little to the right and back (once per app run,
 * never with reduce motion on), and each edge fades while tabs are hidden
 * past it. The chosen tab is always scrolled into view.
 */
export function JobTabsBar<K extends string>({ tabs, active, onChange, background, mutedText, idle }: Props<K>) {
  const scroll = useRef<ScrollView>(null);
  const touched = useRef(false);
  const tabX = useRef<Partial<Record<K, { x: number; width: number }>>>({});
  const [viewWidth, setViewWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  // Where it's scrolled to: kept out of state, so scrolling doesn't redraw
  // the row. Only "is the start in view" is state — the left fade needs it.
  const offset = useRef(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  // Nothing hidden until both are measured: before the row's own width is
  // known, every tab would look off screen.
  const overflow = viewWidth > 0 && contentWidth > 0 ? Math.max(0, contentWidth - viewWidth) : 0;
  const moreLeft = overflow > 0 && !atStart;
  const moreRight = overflow > 0 && !atEnd;

  // The hint: glide right, then back, unless they've already touched the row.
  useEffect(() => {
    if (peekShown || overflow <= EDGE) return;
    const view = scroll.current;
    let alive = true;
    let gliding = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduced) => {
      if (!alive || reduced || touched.current || peekShown) return;
      timers.push(setTimeout(() => {
        // Counted as shown only once it moves: the counts arriving meanwhile
        // change the width and start the wait again.
        if (touched.current || peekShown) return;
        peekShown = true;
        gliding = true;
        scroll.current?.scrollTo({ x: Math.min(PEEK_PX, overflow), animated: true });
        timers.push(setTimeout(() => {
          gliding = false;
          if (!touched.current) scroll.current?.scrollTo({ x: 0, animated: true });
        }, PEEK_HOLD_MS));
      }, PEEK_DELAY_MS));
    });
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      // Cut off half-way (the width changed): back to the start, not left shifted.
      if (gliding && !touched.current) view?.scrollTo({ x: 0, animated: true });
    };
  }, [overflow]);

  // The chosen tab, fully in view with the row's margin around it.
  useEffect(() => {
    const at = tabX.current[active];
    if (!at || overflow <= 0) return;
    const left = at.x - PAD;
    const right = at.x + at.width + PAD - viewWidth;
    if (left < offset.current) scroll.current?.scrollTo({ x: Math.max(0, left), animated: true });
    else if (right > offset.current) scroll.current?.scrollTo({ x: Math.min(overflow, right), animated: true });
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  // The width changed (counts arrived, the phone turned): the ends again.
  useEffect(() => {
    setAtStart(offset.current <= EDGE);
    setAtEnd(offset.current >= overflow - EDGE);
  }, [overflow]);

  const onTabLayout = (key: K) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    tabX.current[key] = { x, width };
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    offset.current = x;
    // Unchanged values don't redraw.
    setAtStart(x <= EDGE);
    setAtEnd(x >= overflow - EDGE);
  };
  const clear = `${background}00`;

  return (
    <View style={[s.wrap, { backgroundColor: background }]} onLayout={(e) => setViewWidth(e.nativeEvent.layout.width)}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.row}
        onContentSizeChange={(w) => setContentWidth(w)}
        onScroll={onScroll}
        scrollEventThrottle={32}
        onScrollBeginDrag={() => { touched.current = true; }}
        accessibilityRole="tablist"
      >
        {tabs.map((tab) => {
          const on = tab.key === active;
          return (
            <TouchableOpacity
              key={tab.key}
              onLayout={onTabLayout(tab.key)}
              onPress={() => { touched.current = true; onChange(tab.key); }}
              style={[s.tab, { backgroundColor: on ? '#FFCE48' : idle }]}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={tab.count != null ? `${tab.label}, ${tab.count} job${tab.count === 1 ? '' : 's'}` : tab.label}
            >
              <ThemedText style={[s.label, { color: on ? '#111827' : mutedText }, on && s.labelOn]} numberOfLines={1}>
                {tab.label}
              </ThemedText>
              {/* A dash until the counts arrive, so the row doesn't jump. */}
              <View style={[s.badge, { backgroundColor: on ? '#111827' : background }]}>
                <ThemedText style={[s.badgeText, { color: on ? '#FFCE48' : mutedText }]} numberOfLines={1}>
                  {tab.count == null ? '–' : tab.count > 99 ? '99+' : tab.count}
                </ThemedText>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {moreLeft && <LinearGradient pointerEvents="none" colors={[background, clear]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fade, s.fadeLeft]} />}
      {moreRight && <LinearGradient pointerEvents="none" colors={[clear, background]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[s.fade, s.fadeRight]} />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'relative' },
  row: { paddingHorizontal: PAD, paddingVertical: 12, gap: 8 },
  tab: {
    // Heights are minimums: a large Display/font size grows them, never clips.
    flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, paddingVertical: 6, paddingLeft: 16, paddingRight: 10,
    borderRadius: 20,
  },
  label: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsMedium },
  labelOn: { fontFamily: Fonts.poppinsBold },
  badge: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 11, lineHeight: 14, fontFamily: Fonts.poppinsBold },
  fade: { position: 'absolute', top: 0, bottom: 0, width: 36 },
  fadeLeft: { left: 0 },
  fadeRight: { right: 0 },
});
