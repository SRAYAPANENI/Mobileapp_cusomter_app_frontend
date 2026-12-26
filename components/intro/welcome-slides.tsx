import { Text } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import type { LucideIcon } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, NativeScrollEvent, NativeSyntheticEvent, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dodo, DodoMood } from './dodo';

/** `mood`: Dodo's face while saying it. */
export interface WelcomeSlide { icon: LucideIcon; mood: DodoMood; title: string; text: string }

// Three short slides, shown once after the first sign-in, before the home
// screen asks for location and notifications (docs/INTRO_DESIGN.md). Swipe or
// Next; Skip on every slide; Back goes to the slide before.
export function WelcomeSlides({ slides, onDone }: { slides: WelcomeSlide[]; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  // Smaller on a short phone, so the words always fit.
  const art = Math.min(230, height * 0.29);
  const insets = useSafeAreaInsets();
  const pager = useRef<ScrollView>(null);
  const [at, setAt] = useState(0);
  const last = at === slides.length - 1;

  const goTo = (i: number) => {
    setAt(i);
    pager.current?.scrollTo({ x: i * width, animated: true });
  };
  const settled = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setAt(Math.min(slides.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))));
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (at === 0) return false;
      goTo(at - 1);
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, width]);

  return (
    <View style={[s.page, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
      <View style={s.top}>
        {!last && (
          <TouchableOpacity onPress={onDone} hitSlop={10} style={s.skip} accessibilityRole="button">
            <Text style={s.skipText}>Skip</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        onMomentumScrollEnd={settled} style={{ flex: 1 }}>
        {slides.map(({ icon: Icon, mood, title, text }, i) => (
          <View key={title} style={[s.slide, { width }]}
            // Only the slide on screen is read out.
            accessibilityElementsHidden={i !== at} importantForAccessibility={i === at ? 'auto' : 'no-hide-descendants'}>
            <View style={[s.halo, { width: art, height: art, borderRadius: art / 2 }]}>
              <View style={[s.bust, { borderRadius: art / 2 }]}><Dodo mood={mood} size={art * 0.92} playing={i === at} /></View>
              <View style={s.disc}><Icon size={26} color="#111827" strokeWidth={2.1} /></View>
            </View>
            <Text style={s.title} accessibilityRole="header">{title}</Text>
            <Text style={s.text}>{text}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={s.dots} accessibilityLabel={`Slide ${at + 1} of ${slides.length}`} accessible>
        {slides.map((slide, i) => <View key={slide.title} style={[s.dot, i === at && s.dotOn]} />)}
      </View>
      <TouchableOpacity style={s.button} activeOpacity={0.85} accessibilityRole="button"
        onPress={() => (last ? onDone() : goTo(at + 1))}>
        <Text style={s.buttonText}>{last ? 'Get started' : 'Next'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF' },
  top: { height: 40, paddingHorizontal: 24, alignItems: 'flex-end', justifyContent: 'center' },
  skip: { paddingVertical: 6, paddingHorizontal: 4 },
  skipText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280' },
  slide: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  halo: { backgroundColor: '#FFF1C4', marginBottom: 36 },
  // Dodo stands in the circle, cut off by its lower edge.
  bust: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  disc: {
    position: 'absolute', left: 2, bottom: 6, width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFCE48', borderWidth: 4, borderColor: '#FFFFFF',
  },
  title: { fontSize: 26, lineHeight: 34, fontFamily: Fonts.poppinsBold, color: '#111827', textAlign: 'center' },
  text: { marginTop: 12, fontSize: 15.5, lineHeight: 24, fontFamily: Fonts.poppins, color: '#475569', textAlign: 'center', maxWidth: 340 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 7, marginVertical: 24 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#E5E7EB' },
  dotOn: { width: 24, backgroundColor: '#FFCE48' },
  button: { marginHorizontal: 24, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFCE48' },
  buttonText: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
