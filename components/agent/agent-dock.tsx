import { useSpeak } from '@/services/agentName';
import { Popup, PopupCard } from '@/components/popup';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPatience, JobAgent, SkoFyApi } from '@/services/api';
import { router, useFocusEffect } from 'expo-router';
import { ChevronUp, Settings2, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { STATE_LOOK, timeLeft } from './agent-format';
import { AgentJobCard, moodOf } from './agent-job-card';
import { AgentOrb } from './agent-orb';
import { useNow } from './use-now';

interface Props {
  jobId: string;
  /** Changes whenever the applicants or the pick change, to refresh at once. */
  refreshKey?: string;
  onError: (message: string) => void;
}

// The hiring agent on one job's applicants screen: a dock that says what it's
// doing on this job right now, with a live countdown; tap it for the whole
// picture and this job's own controls. Off: an invitation to the agent.
export function AgentDock({ jobId, refreshKey, onError }: Props) {
  const speak = useSpeak();
  const now = useNow();
  const [agent, setAgent] = useState<JobAgent | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [patience, setPatience] = useState<AgentPatience>('BALANCED');
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    SkoFyApi.agent.job(jobId).then(setAgent).catch(() => {});
    SkoFyApi.agent.getSettings().then((st) => { setEnabled(st.enabled); setPatience(st.patience); }).catch(() => {});
  }, [jobId]);

  useFocusEffect(useCallback(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]));
  // Something changed on the job (an applicant, a pick): look again now.
  React.useEffect(() => { if (refreshKey !== undefined) load(); }, [refreshKey, load]);

  if (enabled === null || !agent || agent.state === 'DONE') return null;

  const off = !enabled || agent.state === 'OFF';
  const look = STATE_LOOK[agent.state];
  const line = off
    ? 'Let AI weigh your applicants and pick'
    : agent.deadline && look.working ? `${agent.headline} · ${timeLeft(agent.deadline, now)}` : agent.headline;

  return (
    <>
      <Animated.View entering={FadeInDown}>
        <TouchableOpacity style={s.dock} activeOpacity={0.9}
          onPress={() => (off ? router.push({ pathname: '/agent' as any, params: { tab: 'settings' } }) : setOpen(true))}
          accessibilityRole="button"
          accessibilityLabel={off ? 'Set up your hiring agent' : `Hiring agent: ${look.label}. ${agent.headline}`}>
          <AgentOrb size={40} mood={off ? 'off' : moodOf(agent)} onDark />
          <View style={s.text}>
            <View style={s.kickerRow}>
              <ThemedText style={s.kicker}>{off ? 'Hiring agent' : speak('Your agent')}</ThemedText>
              {!off && (
                <View style={[s.pill, { backgroundColor: look.tint }]}>
                  <ThemedText style={[s.pillText, { color: look.color }]}>{look.label}</ThemedText>
                </View>
              )}
            </View>
            <ThemedText style={s.line} numberOfLines={1}>{line}</ThemedText>
          </View>
          {off ? <Settings2 size={20} color="#FFCE48" /> : <ChevronUp size={20} color="#FFCE48" />}
        </TouchableOpacity>
      </Animated.View>

      <Popup closeOn="outside" visible={open} transparent animationType="fade" onClose={() => setOpen(false)}>
        <View style={s.overlay}>
          <PopupCard style={s.sheet}>
            <View style={s.sheetHead}>
              <ThemedText style={s.sheetTitle}>{speak('Your agent on this job')}</ThemedText>
              <TouchableOpacity onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
                <X size={22} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
              <AgentJobCard agent={agent} defaultPatience={patience} onChanged={setAgent} onError={onError} />
              <TouchableOpacity style={s.all} onPress={() => { setOpen(false); router.push('/agent' as any); }}
                accessibilityRole="button">
                <Settings2 size={16} color="#111827" />
                <ThemedText style={s.allText}>All jobs & how it chooses</ThemedText>
              </TouchableOpacity>
            </ScrollView>
          </PopupCard>
        </View>
      </Popup>
    </>
  );
}

const s = StyleSheet.create({
  dock: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10,
    borderRadius: 22, backgroundColor: '#111827',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 10,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kicker: { fontSize: 11.5, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold, color: '#FFCE48', textTransform: 'uppercase', letterSpacing: 0.6 },
  pill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 1 },
  pillText: { fontSize: 10.5, lineHeight: 14, fontFamily: Fonts.poppinsSemiBold },
  line: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppinsMedium, color: '#F9FAFB' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#F5F6F8', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 16, paddingBottom: 28, maxHeight: '88%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sheetTitle: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.poppinsBold, color: '#111827' },
  all: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 14,
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB',
  },
  allText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
});
