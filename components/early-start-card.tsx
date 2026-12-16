import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { CalendarClock } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, TouchableOpacity, View } from 'react-native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';

// Coming earlier than booked (skofy-backend app/services/early_start_service.py).
// A booked visit's provider sets off shortly before its time; to have them
// earlier, one of you asks for a time and the other says yes — nothing changes
// on one side's word. Shown on the tracking screen until they're on the way;
// never for "Nobody will be home" (nobody is there to let them in early).

type EarlyStart = {
  id: string;
  asked_by: 'CUSTOMER' | 'PROVIDER';
  start_at: string;
  status: 'PENDING' | 'ACCEPTED';
  can_ask: boolean;
};

type Facts = {
  status: string;
  scheduledAt: number | null;
  booked: boolean;          // a visit at a set time (the server sends when its trip opens)
  onTheWay: boolean;
  nobodyHome: boolean;
  early: EarlyStart | null;
};

interface Props {
  jobId: string;
  /** Looked at again whenever it changes. */
  jobStatus: string;
  providerName: string;
  onError: (title: string, message: string) => void;
}

// Earlier than the booked time by at least this (the server's LEAST_EARLIER).
const LEAST_EARLIER_MS = 15 * 60 * 1000;
const POLL_MS = 5000;

const when = (ms: number) => {
  const at = new Date(ms);
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return at.toDateString() === new Date().toDateString()
    ? `today at ${time}`
    : `${at.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
};

const factsOf = (j: any): Facts => ({
  status: j.status,
  scheduledAt: j.scheduled_at ? new Date(j.scheduled_at).getTime() : null,
  booked: !!j.trip_opens_at,
  onTheWay: !!(j.navigation_started_at || j.arrived_at),
  nobodyHome: !!j.nobody_home,
  early: j.early_start ?? null,
});

export function EarlyStartCard({ jobId, jobStatus, providerName, onError }: Props) {
  const [facts, setFacts] = useState<Facts | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const lastStamp = useRef('');

  const load = useCallback(async (force = false) => {
    try {
      const stamp = await SkoFyApi.jobs.stamp(jobId).then((r) => r?.stamp ?? '').catch(() => '');
      if (!force && stamp && stamp === lastStamp.current) return;
      const job: any = await SkoFyApi.jobs.get(jobId);
      lastStamp.current = stamp;
      setFacts(factsOf(job));
    } catch { /* the card stays as it was */ }
  }, [jobId]);

  useEffect(() => { void load(true); }, [load, jobStatus]);

  // While it can still change: their ask, or their answer to yours, shows within seconds.
  const live = !!facts && facts.status === 'ACCEPTED' && facts.booked && !facts.onTheWay;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  if (!facts || !live || facts.nobodyHome || facts.scheduledAt == null) return null;
  const { scheduledAt, early } = facts;
  const earlyAt = early ? new Date(early.start_at).getTime() : null;
  const canAsk = scheduledAt - LEAST_EARLIER_MS > Date.now();
  if (!early && !canAsk) return null;

  const act = async (run: () => Promise<unknown>, title: string) => {
    setBusy(true);
    try {
      await run();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      onError(title, err?.message ?? 'Please try again.');
    } finally {
      setBusy(false);
      void load(true);
    }
  };

  const ask = (at: Date) => {
    setPicking(false);
    void act(() => SkoFyApi.jobs.askEarlyStart(jobId, at), "Couldn't ask");
  };

  let headline: string;
  let detail: string | null = null;
  let actions: React.ReactNode = null;

  if (early?.status === 'PENDING' && early.asked_by === 'PROVIDER' && earlyAt != null) {
    headline = `${providerName} asks to come at ${when(earlyAt)}`;
    detail = `Instead of ${when(scheduledAt)}. Only accept if you'll be there then.`;
    actions = (
      <View style={s.row}>
        <TouchableOpacity style={[s.button, s.buttonGhost]} disabled={busy} accessibilityRole="button"
          onPress={() => act(() => SkoFyApi.jobs.answerEarlyStart(jobId, false), "Couldn't answer")}>
          <ThemedText style={s.buttonText}>Keep booked time</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity style={s.button} disabled={busy} accessibilityRole="button"
          onPress={() => act(() => SkoFyApi.jobs.answerEarlyStart(jobId, true), "Couldn't answer")}>
          <ThemedText style={s.buttonText}>Accept</ThemedText>
        </TouchableOpacity>
      </View>
    );
  } else if (early?.status === 'PENDING' && earlyAt != null) {
    headline = `You asked for ${when(earlyAt)}`;
    detail = `Waiting for ${providerName} to answer. Until then it stays at ${when(scheduledAt)}.`;
    actions = (
      <TouchableOpacity disabled={busy} accessibilityRole="button"
        onPress={() => act(() => SkoFyApi.jobs.cancelEarlyStart(jobId), "Couldn't withdraw")}>
        <ThemedText style={s.link}>Withdraw</ThemedText>
      </TouchableOpacity>
    );
  } else if (early?.status === 'ACCEPTED' && earlyAt != null) {
    headline = `${providerName} will come for ${when(earlyAt)}`;
    detail = `Earlier than booked (${when(scheduledAt)}), as you both agreed.`;
    actions = early.can_ask ? (
      <TouchableOpacity disabled={busy} accessibilityRole="button"
        onPress={() => act(() => SkoFyApi.jobs.cancelEarlyStart(jobId), "Couldn't change it")}>
        <ThemedText style={s.link}>Call it off — keep the booked time</ThemedText>
      </TouchableOpacity>
    ) : null;
  } else {
    headline = `Booked for ${when(scheduledAt)}`;
    actions = (
      <TouchableOpacity disabled={busy} accessibilityRole="button" onPress={() => setPicking(true)}>
        <ThemedText style={s.link}>Want them earlier? Ask {providerName}</ThemedText>
      </TouchableOpacity>
    );
  }

  const theirAsk = early?.status === 'PENDING' && early.asked_by === 'PROVIDER';
  return (
    <View style={[s.card, theirAsk && s.cardAsk]}>
      <View style={s.head}>
        <View style={s.icon}><CalendarClock size={18} color="#111827" /></View>
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>{headline}</ThemedText>
          {!!detail && <ThemedText style={s.muted}>{detail}</ThemedText>}
        </View>
      </View>
      {busy ? <ActivityIndicator color="#111827" /> : actions}
      <DateTimePickerModal
        isVisible={picking}
        mode="datetime"
        // Inside the range the picker allows, or it shows a time it won't take.
        date={new Date(Math.min(scheduledAt - LEAST_EARLIER_MS,
          Math.max(Date.now() + 30 * 60 * 1000, Math.min(scheduledAt - 60 * 60 * 1000, Date.now() + 3 * 3600 * 1000))))}
        minimumDate={new Date()}
        maximumDate={new Date(scheduledAt - LEAST_EARLIER_MS)}
        minuteInterval={15}
        onConfirm={ask}
        onCancel={() => setPicking(false)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, marginTop: 12,
    borderWidth: 1, borderColor: '#F3F4F6',
  },
  cardAsk: { borderColor: '#FFCE48', backgroundColor: '#FFFBEB' },
  head: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, backgroundColor: '#FFCE48', borderRadius: 12, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  buttonGhost: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  buttonText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  link: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
});
