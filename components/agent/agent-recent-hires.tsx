import { useSpeak } from '@/services/agentName';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentHire, SkoFyApi } from '@/services/api';
import { openJobScreen } from '@/services/jobScreens';
import { useFocusEffect } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { AgentOrb, OrbMood } from './agent-orb';
import { AgentPickWhy } from './agent-pick-why';

// On the agent screen, after the jobs it's still choosing for (docs/
// AI_CUSTOMER_AGENT_DESIGN.md §17): a hire isn't where the agent's work ends,
// so the job stays — its steps, what the agent is doing on it now (the visit
// fee it paid, the inspection it's watching, the quote it's checking, paying
// or handing back), and why it chose that provider. Finished jobs follow,
// newest first, more loaded as the customer scrolls (`nearEnd`).

const LOOK: Record<AgentHire['mood'], { orb: OrbMood; color: string; tint: string; label: string }> = {
  WORKING: { orb: 'working', color: '#B45309', tint: '#FEF3C7', label: 'On it' },
  WAITING: { orb: 'idle', color: '#374151', tint: '#F3F4F6', label: 'Waiting' },
  NEEDS_YOU: { orb: 'ready', color: '#B91C1C', tint: '#FEE2E2', label: 'Needs you' },
  DONE: { orb: 'ready', color: '#059669', tint: '#D1FAE5', label: 'Done' },
  STOPPED: { orb: 'off', color: '#6B7280', tint: '#F3F4F6', label: 'Stopped' },
};

const REFRESH_MS = 15_000;
// The server's first page of finished ones (FINISHED_PAGE), then each next one.
const FIRST_FINISHED = 10;
const MORE_FINISHED = 20;

// By the job's status, as the server pages them — a finished job waiting
// for their rating "needs you", but it's finished. (An older server without
// the flag: by mood.)
const finished = (h: AgentHire) => h.finished ?? (h.mood === 'DONE' || h.mood === 'STOPPED');

/** `nearEnd` changes each time the screen is scrolled near its bottom: the
 *  next finished ones are loaded then, if there are more. */
export function AgentRecentHires({ nearEnd = 0 }: { nearEnd?: number }) {
  // The first load (every job going, the first finished ones), refreshed
  // every 15 s; and the older finished ones loaded since, kept as they are.
  const [top, setTop] = useState<AgentHire[]>([]);
  const [older, setOlder] = useState<AgentHire[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  // Read by the scroll effect without re-running it.
  const more = useRef(false);
  const busy = useRef(false);
  const olderLoaded = useRef(false);
  const last = useRef<AgentHire | null>(null);

  useFocusEffect(useCallback(() => {
    let live = true;
    const load = () => SkoFyApi.agent.hires().then((h) => {
      if (!live) return;
      setTop(h);
      // Until an older page is loaded, the first page says whether there are more.
      if (!olderLoaded.current) more.current = h.filter(finished).length >= FIRST_FINISHED;
    }).catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, []));

  const going = top.filter((h) => !finished(h));
  const past = onceEach([...top.filter(finished), ...older], new Set(going.map((h) => h.job_id)));
  // Where the next page starts: the last one on screen.
  useEffect(() => { last.current = past[past.length - 1] ?? null; });

  useEffect(() => {
    const from = last.current;
    if (!nearEnd || !more.current || busy.current || !from?.sort_at) return;
    busy.current = true;
    setLoadingMore(true);
    SkoFyApi.agent.finishedHires(from.sort_at, from.job_id, MORE_FINISHED)
      .then((page) => {
        olderLoaded.current = true;
        // A page always starts after `from`; getting it back would ask the same page forever.
        more.current = page.length >= MORE_FINISHED && !page.some((h) => h.job_id === from.job_id);
        setOlder((o) => [...o, ...page]);
      })
      .catch(() => {})
      .finally(() => { busy.current = false; setLoadingMore(false); });
  }, [nearEnd]);

  if (!going.length && !past.length) return null;
  return (
    <View style={s.wrap}>
      {going.length > 0 && <ThemedText style={s.section}>After the hire</ThemedText>}
      {going.map((h, i) => <HireCard key={h.job_id} hire={h} index={i} />)}
      {past.length > 0 && <ThemedText style={s.section}>Finished</ThemedText>}
      {past.map((h, i) => <HireCard key={h.job_id} hire={h} index={going.length + i} />)}
      {loadingMore && <ActivityIndicator style={{ marginVertical: 12 }} color="#111827" />}
    </View>
  );
}

/** Each job once, in order, leaving out those in `skip` — a job can be in
 *  the first page and an older one (a refresh moved the page), or finish
 *  while shown as going. */
function onceEach(hires: AgentHire[], skip: Set<string>): AgentHire[] {
  const seen = new Set(skip);
  const out: AgentHire[] = [];
  for (const h of hires) {
    if (seen.has(h.job_id)) continue;
    seen.add(h.job_id);
    out.push(h);
  }
  return out;
}

function HireCard({ hire: h, index }: { hire: AgentHire; index: number }) {
  const speak = useSpeak();
  const look = LOOK[h.mood] ?? LOOK.WAITING;
  const stopped = h.mood === 'STOPPED';
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 50)} layout={LinearTransition} style={s.card}>
      <TouchableOpacity activeOpacity={0.8} onPress={() => openJobScreen('/track-provider', h.job_id)}
        accessibilityRole="button" accessibilityLabel={`${h.title}. ${h.headline}. Open the job`}>
        <View style={s.head}>
          <AgentOrb size={34} mood={look.orb} rings={h.mood === 'WORKING'} />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title} numberOfLines={1}>{h.title}</ThemedText>
            <ThemedText style={s.sub} numberOfLines={1}>
              {h.provider_name ?? 'Provider'} · {h.by_agent ? speak('hired by your agent') : 'you hired its pick'}
            </ThemedText>
          </View>
          <View style={[s.chip, { backgroundColor: look.tint }]}>
            <View style={[s.dot, { backgroundColor: look.color }]} />
            <ThemedText style={[s.chipText, { color: look.color }]}>{look.label}</ThemedText>
          </View>
        </View>

        <ThemedText style={s.headline}>{h.headline}</ThemedText>
        {!!h.detail && <ThemedText style={s.detail}>{h.detail}</ThemedText>}

        {h.steps.length > 1 && (
          <View style={s.track} accessibilityElementsHidden>
            {h.steps.map((name, i) => {
              const done = !stopped && (i < h.at || h.mood === 'DONE');
              const here = i === h.at && h.mood !== 'DONE';
              const tone = stopped ? '#9CA3AF' : h.mood === 'NEEDS_YOU' && here ? '#B91C1C' : '#F59E0B';
              return (
                <View key={name} style={s.step}>
                  <View style={s.stepRow}>
                    <View style={[s.half, (done || here) && { backgroundColor: tone }, i === 0 && s.hidden]} />
                    <View style={[s.stepDot, done && { backgroundColor: tone, borderColor: tone },
                      here && { borderColor: tone, borderWidth: 3 }]} />
                    <View style={[s.half, done && i < h.at && { backgroundColor: tone }, i === h.steps.length - 1 && s.hidden]} />
                  </View>
                  <ThemedText style={[s.stepText, (done || here) && { color: '#111827' }]} numberOfLines={1}>{name}</ThemedText>
                </View>
              );
            })}
          </View>
        )}
      </TouchableOpacity>

      <View style={s.footer}>
        <View style={{ flex: 1 }}><AgentPickWhy jobId={h.job_id} /></View>
        <TouchableOpacity style={s.open} onPress={() => openJobScreen('/track-provider', h.job_id)}
          accessibilityRole="button" accessibilityLabel="Open the job">
          <ChevronRight size={18} color="#374151" />
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10, marginTop: 6 },
  section: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', marginTop: 10, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  sub: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold },
  headline: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsMedium, color: '#111827', marginTop: 10 },
  detail: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280', marginTop: 2 },
  track: { flexDirection: 'row', marginTop: 12 },
  step: { flex: 1, alignItems: 'center', gap: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  half: { flex: 1, height: 2, backgroundColor: '#E5E7EB' },
  hidden: { opacity: 0 },
  stepDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#D1D5DB', backgroundColor: '#fff' },
  stepText: { fontSize: 10.5, lineHeight: 14, fontFamily: Fonts.poppinsMedium, color: '#9CA3AF', textAlign: 'center' },
  footer: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  open: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center' },
});
