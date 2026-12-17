import { Popup, PopupCard } from '@/components/popup';
import { ThemedText } from '@/components/themed-text';
import { Colors, Fonts } from '@/constants/theme';
import { padBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import { useColorScheme } from '@/hooks/use-color-scheme';
import * as Haptics from 'expo-haptics';
import { CalendarClock, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

// Picking an earlier time for a booked visit (the other side then says yes or
// no — skofy-backend app/services/early_start_service.py). Only the times the
// server takes are offered: from a little after now to 15 minutes before the
// booked time, on the days up to it, in half hours of the working day. The
// phone's own date and clock pickers offered every day of the month, and
// looked like another app. The same file is in both apps — keep them alike.

// Earlier than the booked time by at least this (the server's LEAST_EARLIER).
const LEAST_EARLIER_MS = 15 * 60 * 1000;
// Not sooner than this from now — time to get there.
const SOONEST_MS = 30 * 60 * 1000;
const STEP_MIN = 30;
const FIRST_MIN = 7 * 60;    // 7:00 AM
const LAST_MIN = 21 * 60;    // 9:00 PM
// A visit booked weeks ahead: the last two weeks before it.
const MOST_DAYS = 14;

type Day = { start: Date; slots: number[] };

const startOfDay = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLong = (ms: number) => new Date(ms).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

function daysBefore(bookedAt: number, now: number): Day[] {
  const latest = bookedAt - LEAST_EARLIER_MS;
  const soonest = now + SOONEST_MS;
  const last = startOfDay(bookedAt);
  const first = new Date(Math.max(startOfDay(now).getTime(), new Date(last.getFullYear(), last.getMonth(), last.getDate() - (MOST_DAYS - 1)).getTime()));
  const days: Day[] = [];
  for (let d = new Date(first); d <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const slots: number[] = [];
    for (let m = FIRST_MIN; m <= LAST_MIN; m += STEP_MIN) {
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime();
      if (at >= soonest && at <= latest) slots.push(at);
    }
    days.push({ start: d, slots });
  }
  return days;
}

function dayChip(start: Date, now: number): { top: string; bottom: string } {
  const today = startOfDay(now).getTime();
  const diff = Math.round((start.getTime() - today) / 86_400_000);
  const top = diff === 0 ? 'Today' : diff === 1 ? 'Tmrw' : start.toLocaleDateString([], { weekday: 'short' });
  return { top, bottom: String(start.getDate()) };
}

const PARTS: { name: string; from: number; to: number }[] = [
  { name: 'Morning', from: 0, to: 12 },
  { name: 'Afternoon', from: 12, to: 17 },
  { name: 'Evening', from: 17, to: 24 },
];

export function EarlierTimeSheet({ visible, bookedAt, otherName, onClose, onPick }: {
  visible: boolean;
  /** The booked time (ms). */
  bookedAt: number;
  /** Who has to agree: "Sam", or "the customer". */
  otherName: string;
  onClose: () => void;
  onPick: (at: Date) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const t = Colors[scheme];
  const dark = scheme === 'dark';
  const bottomInset = useBottomInset();

  // Worked out each time it opens: "now" moves on while the screen stays open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (visible) setNow(Date.now()); }, [visible]);
  const days = useMemo(() => daysBefore(bookedAt, now), [bookedAt, now]);

  const [dayIdx, setDayIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (!visible) return;
    // The booked day first — "earlier the same day" is the usual ask.
    let i = days.length - 1;
    while (i > 0 && days[i].slots.length === 0) i -= 1;
    setDayIdx(Math.max(0, i));
    setPicked(null);
  }, [visible, days]);

  const day = days[dayIdx];
  const any = days.some((d) => d.slots.length > 0);
  const chipOff = dark ? 'rgba(255,255,255,0.06)' : '#F3F4F6';

  const choose = (at: number) => {
    Haptics.selectionAsync().catch(() => {});
    setPicked(at);
  };

  return (
    <Popup closeOn="outside" visible={visible} onClose={onClose} animationType="fade" transparent statusBarTranslucent navigationBarTranslucent>
      <View style={s.overlay}>
        <PopupCard style={[padBottom(s.sheet, bottomInset), { backgroundColor: t.modalBackground }]}>
          <View style={s.grabber} />
          <View style={s.header}>
            <View style={s.headIcon}><CalendarClock size={18} color="#111827" /></View>
            <View style={{ flex: 1 }}>
              <ThemedText style={[s.title, { color: t.textPrimary }]}>Pick an earlier time</ThemedText>
              <ThemedText style={[s.subtitle, { color: t.textSecondary }]}>
                Booked for {dayLong(bookedAt)}, {time(bookedAt)}. It only changes if {otherName} agrees.
              </ThemedText>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <X size={22} color={t.textMuted} />
            </TouchableOpacity>
          </View>

          {!any ? (
            <ThemedText style={[s.none, { color: t.textSecondary }]}>
              No earlier times are left before the booked one.
            </ThemedText>
          ) : (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.days}>
                {days.map((d, i) => {
                  const on = i === dayIdx;
                  const off = d.slots.length === 0;
                  const { top, bottom } = dayChip(d.start, now);
                  return (
                    <TouchableOpacity
                      key={d.start.getTime()}
                      disabled={off}
                      onPress={() => { setDayIdx(i); setPicked(null); }}
                      style={[s.day, { backgroundColor: on ? '#FFCE48' : chipOff }, off && { opacity: 0.35 }]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on, disabled: off }}
                      accessibilityLabel={dayLong(d.start.getTime())}
                    >
                      <ThemedText style={[s.dayTop, { color: on ? '#111827' : t.textMuted }]}>{top}</ThemedText>
                      <ThemedText style={[s.dayNum, { color: on ? '#111827' : t.textPrimary }]}>{bottom}</ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <ScrollView style={s.times} contentContainerStyle={{ paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
                {PARTS.map((part) => {
                  const slots = (day?.slots ?? []).filter((at) => {
                    const h = new Date(at).getHours();
                    return h >= part.from && h < part.to;
                  });
                  if (!slots.length) return null;
                  return (
                    <View key={part.name} style={s.part}>
                      <ThemedText style={[s.partName, { color: t.textMuted }]}>{part.name.toUpperCase()}</ThemedText>
                      <View style={s.grid}>
                        {slots.map((at) => {
                          const on = at === picked;
                          return (
                            <TouchableOpacity
                              key={at}
                              onPress={() => choose(at)}
                              style={[s.slot, { backgroundColor: on ? '#FFCE48' : t.card, borderColor: on ? '#FFCE48' : t.borderSubtle }]}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                            >
                              <ThemedText style={[s.slotText, { color: on ? '#111827' : t.textPrimary }]}>{time(at)}</ThemedText>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>

              <TouchableOpacity
                disabled={picked == null}
                onPress={() => { if (picked != null) onPick(new Date(picked)); }}
                style={[s.cta, picked == null && { backgroundColor: chipOff }]}
                accessibilityRole="button"
                accessibilityState={{ disabled: picked == null }}
              >
                <ThemedText style={[s.ctaText, picked == null && { color: t.textMuted }]}>
                  {picked == null ? 'Choose a time' : `Ask for ${dayLong(picked)}, ${time(picked)}`}
                </ThemedText>
              </TouchableOpacity>
            </>
          )}
        </PopupCard>
      </View>
    </Popup>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, maxHeight: '85%' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#D1D5DB', marginBottom: 14 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 16 },
  headIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.poppinsBold },
  subtitle: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, marginTop: 2 },
  none: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppins, textAlign: 'center', paddingVertical: 24 },
  days: { gap: 8, paddingBottom: 14 },
  day: { width: 56, paddingVertical: 10, borderRadius: 16, alignItems: 'center', gap: 2 },
  dayTop: { fontSize: 11.5, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold },
  dayNum: { fontSize: 18, lineHeight: 23, fontFamily: Fonts.poppinsBold },
  // As tall as the sheet allows (85% of the screen), not a small box of its own.
  times: { flexGrow: 0, flexShrink: 1 },
  part: { marginBottom: 12 },
  partName: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsBold, letterSpacing: 0.6, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { width: '23%', paddingVertical: 11, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  slotText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold },
  cta: { marginTop: 8, height: 54, borderRadius: 16, backgroundColor: '#FFCE48', alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
