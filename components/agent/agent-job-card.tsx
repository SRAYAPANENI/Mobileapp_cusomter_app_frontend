import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPatience, JobAgent } from '@/services/api';
import { router } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp, Quote, Zap } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, LinearTransition } from 'react-native-reanimated';
import { AgentJobControls } from './agent-job-controls';
import { STAGES, STATE_LOOK, clockTime, progressOf, stageOf, timeLeft } from './agent-format';
import { AgentOrb, OrbMood } from './agent-orb';
import { AgentPickWhy } from './agent-pick-why';
import { money, useAutonomy } from './use-autonomy';
import { useNow } from './use-now';

interface Props {
  agent: JobAgent;
  index?: number;
  defaultPatience: AgentPatience;
  onChanged: (next: JobAgent) => void;
  onError: (message: string) => void;
}

export function moodOf(agent: Pick<JobAgent, 'state'>): OrbMood {
  if (agent.state === 'PICKED' || agent.state === 'NEEDS_YOU') return 'ready';
  if (STATE_LOOK[agent.state].working) return 'working';
  if (agent.state === 'PAUSED' || agent.state === 'OFF') return 'off';
  return 'idle';
}

// One job, as its agent sees it: where it is on the way to a pick, how long
// until it decides, why it picked whom it picked — and this job's own controls.
export function AgentJobCard({ agent, index = 0, defaultPatience, onChanged, onError }: Props) {
  const now = useNow();
  const { autonomy } = useAutonomy();
  const [open, setOpen] = useState(false);
  const jobLimit = agent.spend_limit != null ? Number(agent.spend_limit)
    : autonomy?.per_job_limit != null ? Number(autonomy.per_job_limit) : null;
  const look = STATE_LOOK[agent.state];
  const stage = stageOf(agent.state);
  const showTrack = agent.state !== 'PAUSED' && agent.state !== 'OFF';
  const progress = agent.deadline ? progressOf(agent.started_at, agent.deadline, now) : 0;
  const openApplicants = () => router.push({ pathname: '/applicants', params: { jobId: agent.job_id } });

  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 60)} layout={LinearTransition} style={s.card}>
      <TouchableOpacity activeOpacity={0.8} onPress={openApplicants} accessibilityRole="button"
        accessibilityLabel={`${agent.title}. ${look.label}. ${agent.headline}`}>
        <View style={s.head}>
          <AgentOrb size={36} mood={moodOf(agent)} />
          <View style={s.headText}>
            <ThemedText style={s.title} numberOfLines={1}>{agent.title}</ThemedText>
            <ThemedText style={s.sub} numberOfLines={1}>
              {agent.profession ?? 'Job'} · {agent.applicants} applicant{agent.applicants === 1 ? '' : 's'}
            </ThemedText>
          </View>
          <View style={[s.chip, { backgroundColor: look.tint }]}>
            <View style={[s.dot, { backgroundColor: look.color }]} />
            <ThemedText style={[s.chipText, { color: look.color }]}>{look.label}</ThemedText>
          </View>
        </View>

        {agent.hands_off && (
          <View style={s.handsOff}>
            <Zap size={13} color="#92400E" />
            <ThemedText style={s.handsOffText} numberOfLines={1}>
              Books this one for you
            </ThemedText>
          </View>
        )}

        <ThemedText style={s.headline}>{agent.headline}</ThemedText>

        {showTrack && (
          <View style={s.track} accessibilityElementsHidden>
            {STAGES.map((name, i) => {
              const done = i < stage;
              const here = i === stage;
              const tone = i === 2 && agent.state === 'NEEDS_YOU' ? '#B91C1C' : look.color;
              return (
                <View key={name} style={s.step}>
                  <View style={s.stepRow}>
                    <View style={[s.half, i <= stage && { backgroundColor: look.color }, i === 0 && s.hidden]} />
                    <View style={[s.stepDot, done && { backgroundColor: tone, borderColor: tone },
                      here && { borderColor: tone, borderWidth: 3 }]} />
                    <View style={[s.half, i < stage && { backgroundColor: look.color }, i === STAGES.length - 1 && s.hidden]} />
                  </View>
                  <ThemedText style={[s.stepText, (done || here) && { color: '#111827' }]}>
                    {i === 2 && agent.state === 'NEEDS_YOU' ? 'Your call' : i === 2 && agent.hands_off ? 'Book' : name}
                  </ThemedText>
                </View>
              );
            })}
          </View>
        )}

        {agent.deadline && look.working && (
          <Animated.View entering={FadeIn} style={s.countdown}>
            <View style={s.bar}>
              <View style={[s.barFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: look.color }]} />
            </View>
            <ThemedText style={s.countText}>
              Decides by {clockTime(agent.deadline, new Date(now))} · {timeLeft(agent.deadline, now)}
            </ThemedText>
          </Animated.View>
        )}

        {!!agent.reason && (
          <View style={s.reason}>
            <Quote size={13} color="#9CA3AF" />
            <ThemedText style={s.reasonText} numberOfLines={4}>{agent.reason}</ThemedText>
          </View>
        )}
      </TouchableOpacity>

      {agent.state === 'PICKED' && <AgentPickWhy jobId={agent.job_id} hideReason={!!agent.reason} />}

      {agent.hands_off && (
        <TouchableOpacity style={s.limitRow} onPress={() => setOpen(true)} accessibilityRole="button"
          accessibilityLabel="Change what it may spend on this job">
          <ThemedText style={s.limitText} numberOfLines={1}>
            {jobLimit != null ? <>Books up to <ThemedText style={s.limitAmount}>{money(jobLimit)}</ThemedText> on this job</>
              : 'Set a limit so it can book this job'}
          </ThemedText>
          <ThemedText style={s.limitChange}>Change</ThemedText>
        </TouchableOpacity>
      )}

      <View style={s.actions}>
        <TouchableOpacity style={[s.primary, agent.state === 'PICKED' && s.primaryHot]} onPress={openApplicants}
          accessibilityRole="button">
          <ThemedText style={s.primaryText}>
            {agent.state === 'PICKED' ? 'See the pick' : agent.state === 'NEEDS_YOU' ? 'Choose yourself' : 'Applicants'}
          </ThemedText>
          <ChevronRight size={16} color="#111827" />
        </TouchableOpacity>
        <TouchableOpacity style={s.secondary} onPress={() => setOpen((v) => !v)} accessibilityRole="button"
          accessibilityState={{ expanded: open }} accessibilityLabel="This job's agent controls">
          <ThemedText style={s.secondaryText}>This job</ThemedText>
          {open ? <ChevronUp size={16} color="#374151" /> : <ChevronDown size={16} color="#374151" />}
        </TouchableOpacity>
      </View>

      {open && (
        <Animated.View entering={FadeIn} style={s.controls}>
          <AgentJobControls agent={agent} defaultPatience={defaultPatience} onChanged={onChanged} onError={onError} />
        </Animated.View>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 22, padding: 16, gap: 12, marginBottom: 14,
    shadowColor: '#000', shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  handsOff: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#FEF3C7', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  handsOffText: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  headText: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  sub: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  chipText: { fontSize: 11.5, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold },
  headline: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsMedium, color: '#111827', marginTop: 10 },
  track: { flexDirection: 'row', marginTop: 12 },
  step: { flex: 1, alignItems: 'center', gap: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  half: { flex: 1, height: 2, backgroundColor: '#E5E7EB' },
  hidden: { backgroundColor: 'transparent' },
  stepDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: '#D1D5DB', backgroundColor: '#fff' },
  stepText: { fontSize: 11, lineHeight: 14, fontFamily: Fonts.poppinsMedium, color: '#9CA3AF' },
  countdown: { gap: 6, marginTop: 12 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#F3F4F6', overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  countText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280' },
  reason: { flexDirection: 'row', gap: 8, backgroundColor: '#F9FAFB', borderRadius: 14, padding: 12, marginTop: 12 },
  reasonText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#374151' },
  actions: { flexDirection: 'row', gap: 10 },
  limitRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingHorizontal: 12, paddingVertical: 9,
    borderRadius: 12, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A',
  },
  limitText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#92400E' },
  limitAmount: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsBold, color: '#92400E' },
  limitChange: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  primary: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 42,
    borderRadius: 14, backgroundColor: '#F3F4F6',
  },
  primaryHot: { backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  secondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 42, paddingHorizontal: 14,
    borderRadius: 14, borderWidth: 1, borderColor: '#E5E7EB',
  },
  secondaryText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  controls: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 12 },
});
