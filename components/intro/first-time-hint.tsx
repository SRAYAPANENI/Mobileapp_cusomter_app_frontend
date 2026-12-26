import { Text } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import { markSeen, useIntro } from '@/services/intro';
import { Lightbulb } from 'lucide-react-native';
import React from 'react';
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { HINTS } from './content';

// One short line the first time someone meets a step that needs explaining,
// beside the thing itself; "Got it" and it never comes back
// (docs/INTRO_DESIGN.md). In the page, never a popup over the work.
export function FirstTimeHint({ id, style }: { id: keyof typeof HINTS; style?: StyleProp<ViewStyle> }) {
  const { ready, seen } = useIntro();
  if (!ready || seen(`hint:${id}`)) return null;
  return (
    <View style={[s.hint, style]}>
      <Lightbulb size={18} color="#7A5600" style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <Text style={s.text}>{HINTS[id]}</Text>
        <TouchableOpacity onPress={() => markSeen(`hint:${id}`)} hitSlop={10} style={s.ok} accessibilityRole="button">
          <Text style={s.okText}>Got it</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hint: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 14, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' },
  text: { fontSize: 13.5, lineHeight: 20, fontFamily: Fonts.poppins, color: '#334155' },
  ok: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 2 },
  okText: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#7A5600' },
});
