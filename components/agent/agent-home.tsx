import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { syncAgentBoard } from '@/services/agentBoard';
import { JobAgent, SkoFyApi } from '@/services/api';
import { router, useFocusEffect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { ChevronRight, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown, FadeOut } from 'react-native-reanimated';
import { STATE_LOOK } from './agent-format';
import { moodOf } from './agent-job-card';
import { AgentOrb, OrbMood } from './agent-orb';

const INTRO_DISMISSED = 'dodorez_agent_intro_dismissed';

/** What needs the customer first, then what it's working on, then the rest. */
const rank = (j: JobAgent) => (j.state === 'PICKED' || j.state === 'NEEDS_YOU' ? 0 : STATE_LOOK[j.state].working ? 1 : 2);

export interface AgentSummary {
  enabled: boolean | null;
  jobs: JobAgent[];
  working: number;
  waitingOnYou: number;
  mood: OrbMood;
}

/** The agent at a glance for the home screen; refreshed on focus and every
 *  minute, and the phone's live notification kept in step with it. */
export function useAgentSummary(): AgentSummary {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [jobs, setJobs] = useState<JobAgent[]>([]);

  const load = useCallback(() => {
    Promise.all([SkoFyApi.agent.getSettings(), SkoFyApi.agent.jobs()])
      .then(([st, js]) => {
        setEnabled(st.enabled);
        setJobs(js);
        syncAgentBoard(js).catch(() => {});
      })
      .catch(() => {});
  }, []);

  useFocusEffect(useCallback(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [load]));

  const working = jobs.filter((j) => STATE_LOOK[j.state].working).length;
  const waitingOnYou = jobs.filter((j) => j.state === 'PICKED' || j.state === 'NEEDS_YOU').length;
  const mood: OrbMood = !enabled ? 'off' : waitingOnYou ? 'ready' : working ? 'working' : 'idle';
  return { enabled, jobs, working, waitingOnYou, mood };
}

/** Next to the bell: always one tap from the agent. A dot when a pick waits. */
export function AgentHeaderButton({ summary }: { summary: AgentSummary }) {
  return (
    <TouchableOpacity onPress={() => router.push('/agent' as any)} style={s.headerBtn} accessibilityRole="button"
      accessibilityLabel={summary.waitingOnYou ? `Hiring agent: ${summary.waitingOnYou} waiting on you` : 'Hiring agent'}>
      <AgentOrb size={30} mood={summary.enabled ? summary.mood : 'idle'} />
      {summary.waitingOnYou > 0 && (
        <View style={s.badge}><ThemedText style={s.badgeText}>{summary.waitingOnYou}</ThemedText></View>
      )}
    </TouchableOpacity>
  );
}

/** Under the greeting: what the agent is doing right now — or, while it's
 *  off, a one-time invitation the customer can dismiss. */
export function AgentHomeCard({ summary }: { summary: AgentSummary }) {
  const [introHidden, setIntroHidden] = useState<boolean | null>(null);
  useEffect(() => {
    SecureStore.getItemAsync(INTRO_DISMISSED).then((v) => setIntroHidden(v === '1')).catch(() => setIntroHidden(false));
  }, []);

  if (summary.enabled === null) return null;

  if (!summary.enabled) {
    if (introHidden !== false) return null;
    return (
      <Animated.View entering={FadeInDown} exiting={FadeOut} style={s.intro}>
        <AgentOrb size={42} mood="idle" />
        <TouchableOpacity style={{ flex: 1 }} onPress={() => router.push({ pathname: '/agent' as any, params: { tab: 'settings' } })}
          accessibilityRole="button">
          <ThemedText style={s.introTitle}>Busy? Let AI pick for you</ThemedText>
          <ThemedText style={s.introText}>Your hiring agent weighs applicants as they arrive and tells you who to hire.</ThemedText>
          <ThemedText style={s.introCta}>Set it up →</ThemedText>
        </TouchableOpacity>
        <TouchableOpacity hitSlop={10} accessibilityLabel="Not now" onPress={() => {
          setIntroHidden(true);
          SecureStore.setItemAsync(INTRO_DISMISSED, '1').catch(() => {});
        }}>
          <X size={16} color="#92400E" />
        </TouchableOpacity>
      </Animated.View>
    );
  }

  const shown = summary.jobs.filter((j) => j.state !== 'OFF' && j.state !== 'DONE');
  if (!shown.length) return null;
  const top = [...shown].sort((a, b) => rank(a) - rank(b)).slice(0, 2);
  const status = [
    summary.working && `Working on ${summary.working} job${summary.working === 1 ? '' : 's'}`,
    summary.waitingOnYou && `${summary.waitingOnYou} waiting on you`,
  ].filter(Boolean).join(' · ') || 'Standing by';

  return (
    <Animated.View entering={FadeInDown}>
      <TouchableOpacity style={s.live} activeOpacity={0.9} onPress={() => router.push('/agent' as any)} accessibilityRole="button"
        accessibilityLabel={`Your hiring agent. ${status}`}>
        <View style={s.liveHead}>
          <AgentOrb size={38} mood={summary.mood} />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.liveKicker}>Your hiring agent</ThemedText>
            <ThemedText style={s.liveStatus} numberOfLines={1}>{status}</ThemedText>
          </View>
          <ChevronRight size={20} color="#FFCE48" />
        </View>
        {top.map((j) => {
          const look = STATE_LOOK[j.state];
          return (
            <View key={j.job_id} style={s.jobRow}>
              <AgentOrb size={18} mood={moodOf(j)} />
              <ThemedText style={s.jobTitle} numberOfLines={1}>{j.title}</ThemedText>
              <View style={[s.pill, { backgroundColor: look.tint }]}>
                <ThemedText style={[s.pillText, { color: look.color }]}>{look.label}</ThemedText>
              </View>
            </View>
          );
        })}
      </TouchableOpacity>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute', top: 2, right: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
    backgroundColor: '#059669', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#fff',
  },
  badgeText: { fontSize: 9.5, lineHeight: 12, fontFamily: Fonts.poppinsBold, color: '#fff' },
  intro: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginHorizontal: 20, marginTop: 14, padding: 14,
    borderRadius: 20, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A',
  },
  introTitle: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  introText: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#4B5563', marginTop: 2 },
  introCta: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#92400E', marginTop: 6 },
  live: { marginHorizontal: 20, marginTop: 14, padding: 14, borderRadius: 22, backgroundColor: '#111827', gap: 10 },
  liveHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  liveKicker: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold, color: '#FFCE48', textTransform: 'uppercase', letterSpacing: 0.6 },
  liveStatus: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsMedium, color: '#F9FAFB' },
  jobRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#1F2937', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  jobTitle: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppins, color: '#E5E7EB' },
  pill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  pillText: { fontSize: 10.5, lineHeight: 14, fontFamily: Fonts.poppinsSemiBold },
});
