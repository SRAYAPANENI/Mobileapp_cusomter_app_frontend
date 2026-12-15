import { Text } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import { PriceRange, SkoFyApi } from '@/services/api';
import { BadgeDollarSign } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

/** Beside a quote: the usual range, and a nudge when it's well above it. */
export function QuoteGuide({ jobId }: { jobId: string }) {
  const [guide, setGuide] = useState<{ range: PriceRange | null; quote_level: string | null } | null>(null);

  useEffect(() => {
    let live = true;
    SkoFyApi.priceGuide.forJob(jobId).then((g) => { if (live) setGuide(g); }).catch(() => {});
    return () => { live = false; };
  }, [jobId]);

  if (!guide?.range) return null;
  const above = guide.quote_level === 'ABOVE';
  return (
    <View style={[s.box, above && s.warn]}>
      <BadgeDollarSign size={16} color={above ? '#92400E' : '#065F46'} />
      <Text style={[s.text, above && s.warnText]}>
        {guide.range.source === 'US' ? 'Jobs like this usually cost' : 'Similar jobs near you:'} {money(guide.range.low)}–{money(guide.range.high)}
        {guide.range.source === 'US' ? ' in the US.' : '.'}
        {above ? ' This quote is well above that — ask what it includes, or counter.' : ''}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 10, padding: 10, borderRadius: 12,
    backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#A7F3D0',
  },
  text: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#065F46' },
  warn: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
  warnText: { color: '#92400E' },
});
