import { Text } from '@/components/scaled-text';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { HowYoullPay as Guide, PricePart, SkoFyApi } from '@/services/api';
import type { Where } from '@/services/job-shape';
import { CalendarDays, Clock, Footprints, Moon, ReceiptText, Search, Tag } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const span = (low: number, high: number) => (low === high ? money(high) : low === 0 ? `up to ${money(high)}` : `${money(low)}–${money(high)}`);

// How each pay type reads to a customer: what it is, then how it works.
const WAY: Record<PricePart['pricing'], { title: string; per: string; how: string; Icon: typeof Clock }> = {
  QUOTE: { title: 'Priced after they see it', per: '', Icon: Search,
    how: 'They look first, then send a quote. You accept, counter or cancel — nothing is charged for the work until you accept.' },
  HOUR: { title: 'By the hour', per: ' an hour', Icon: Clock,
    how: 'You pay for the hours you book. You see each provider’s total before you pay.' },
  VISIT: { title: 'A set price per visit', per: ' a visit', Icon: Tag,
    how: 'One price for the visit. You see each provider’s price before you pay.' },
  NIGHT: { title: 'By the night', per: ' a night', Icon: Moon,
    how: 'You pay for the nights booked. You see each provider’s total before you pay.' },
  DAY: { title: 'By the day', per: ' a day', Icon: CalendarDays,
    how: 'You pay for the days booked. You see each provider’s total before you pay.' },
};

/** Before posting: how this job is paid, what it usually comes to — nearby
 * when enough jobs or providers say, else typical in the US — and, for quoted
 * work at home, the fee to come and look. So the price is never a surprise
 * (docs/MONEY_RULES_DESIGN.md §11). Nothing when there's nothing to say. */
export function HowYoullPay({ skillIds, pricing, where, lat, lng, startISO, endISO }: {
  skillIds: string[];
  /** How the job as a whole is priced: a quoted job is one quote for all its skills. */
  pricing?: string | null;
  where: Where; lat: number | null; lng: number | null;
  startISO?: string | null; endISO?: string | null;
}) {
  const t = Colors[useColorScheme() ?? 'light'];
  const [guide, setGuide] = useState<Guide | null>(null);
  const key = skillIds.join(',');

  useEffect(() => {
    if (!key) { setGuide(null); return; }
    let live = true;
    SkoFyApi.priceGuide.howYoullPay(key.split(','), where, lat, lng, pricing)
      .then((g) => { if (live) setGuide(g); })
      .catch(() => { if (live) setGuide(null); });
    return () => { live = false; };
  }, [key, where, lat, lng, pricing]);

  if (!guide || (!guide.parts.length && !guide.fee)) return null;
  const hours = startISO && endISO ? (new Date(endISO).getTime() - new Date(startISO).getTime()) / 36e5 : 0;
  const local = guide.parts.find((p) => p.source === 'LOCAL');
  const us = guide.parts.some((p) => p.source === 'US') || guide.fee?.source === 'US';

  return (
    <View style={[s.card, { backgroundColor: t.card, borderColor: t.border }]} accessibilityRole="summary">
      <View style={s.head}>
        <ReceiptText size={18} color={t.textPrimary} />
        <Text style={[s.title, { color: t.textPrimary }]}>How you’ll pay</Text>
      </View>

      {guide.parts.map((p) => {
        const way = WAY[p.pricing];
        const total = p.pricing === 'HOUR' && hours >= 0.5 && hours <= 24
          ? ` · about ${span(Math.round(p.low * hours), Math.round(p.high * hours))} for ${+hours.toFixed(1)} h` : '';
        return (
          <View key={p.pricing} style={s.row}>
            <View style={[s.icon, { backgroundColor: t.brand + '33' }]}><way.Icon size={16} color={t.textPrimary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={[s.way, { color: t.textPrimary }]}>{way.title}</Text>
              <Text style={[s.amount, { color: t.textPrimary }]}>
                {p.pricing === 'QUOTE' ? 'Usually ' : ''}{span(p.low, p.high)}{way.per}
                <Text style={[s.small, { color: t.textSecondary }]}>{total}</Text>
              </Text>
              <Text style={[s.small, { color: t.textSecondary }]}>{way.how}</Text>
            </View>
          </View>
        );
      })}

      {guide.fee && (
        <View style={s.row}>
          <View style={[s.icon, { backgroundColor: t.brand + '33' }]}><Footprints size={16} color={t.textPrimary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={[s.way, { color: t.textPrimary }]}>Visit fee when you hire</Text>
            <Text style={[s.amount, { color: t.textPrimary }]}>{span(guide.fee.low, guide.fee.high)}</Text>
            <Text style={[s.small, { color: t.textSecondary }]}>
              Covers their trip to look. It counts toward the job if you go ahead. Each applicant shows their own.
            </Text>
          </View>
        </View>
      )}

      <Text style={[s.source, { color: t.textSecondary, borderTopColor: t.borderSubtle }]}>
        {local && !us
          ? `From ${local.samples} ${local.pricing === 'QUOTE' ? 'recent jobs' : 'providers'} near you.`
          : local
            ? 'Some from prices near you, the rest typical in the US.'
            : 'Typical in the US — prices near you will show here as jobs are done in your area.'}
        {' '}The final price depends on the job.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 14, marginTop: 12, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsBold },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  way: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold },
  amount: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.poppinsBold },
  small: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins },
  source: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, borderTopWidth: 1, paddingTop: 10 },
});
