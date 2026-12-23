import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPatience, JobAgent, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { Pause, Play } from 'lucide-react-native';
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import { PATIENCE_LABEL } from './agent-format';
import { AgentJobLimit } from './agent-job-limit';
import { useAutonomy } from './use-autonomy';

interface Props {
  agent: JobAgent;
  /** The customer's own patience — what "Yours" means here. */
  defaultPatience: AgentPatience;
  onChanged: (next: JobAgent) => void;
  onError: (message: string) => void;
}

const CHOICES: (AgentPatience | null)[] = [null, 'FAST', 'BALANCED', 'BEST'];

// One job's own controls: pause the agent on it, or give it its own patience
// ("this one's urgent"). Mid-way is fine: the server looks again by the new
// rules, and a decision already being made by the old ones isn't written.
export function AgentJobControls({ agent, defaultPatience, onChanged, onError }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const { autonomy } = useAutonomy();
  // Someone at home who agreed to get texts: this job's code can go to them.
  const contact = autonomy?.available && autonomy.contact_agreed ? (autonomy.contact_name || 'your contact') : null;
  const textsCode = agent.code_to_contact ?? !!autonomy?.text_codes;

  const save = async (key: string, paused: boolean, patience: AgentPatience | null,
                      codeToContact: boolean | null = agent.code_to_contact ?? null) => {
    if (busy) return;
    setBusy(key);
    Haptics.selectionAsync().catch(() => {});
    try {
      onChanged(await SkoFyApi.agent.setJob(agent.job_id, { paused, patience, code_to_contact: codeToContact }));
    } catch (err: any) {
      onError(err?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={s.wrap}>
      {agent.hands_off && <AgentJobLimit agent={agent} onChanged={onChanged} onError={onError} />}
      <View style={s.row}>
        <ThemedText style={s.label}>Patience for this job</ThemedText>
      </View>
      <View style={s.segment} accessibilityRole="radiogroup">
        {CHOICES.map((choice) => {
          const on = agent.own_patience === choice;
          const key = choice ?? 'MINE';
          return (
            <TouchableOpacity key={key} style={[s.seg, on && s.segOn]} disabled={!!busy || agent.paused}
              onPress={() => !on && save(key, false, choice)}
              accessibilityRole="radio" accessibilityState={{ selected: on, disabled: agent.paused }}
              accessibilityLabel={choice ? PATIENCE_LABEL[choice] : `Default (${PATIENCE_LABEL[defaultPatience]})`}>
              {busy === key ? <ActivityIndicator size="small" color="#111827" />
                : <ThemedText style={[s.segText, on && s.segTextOn, agent.paused && s.dim]} numberOfLines={1}>
                    {choice ? PATIENCE_LABEL[choice] : 'Default'}
                  </ThemedText>}
            </TouchableOpacity>
          );
        })}
      </View>
      {!agent.own_patience && (
        <ThemedText style={s.hint}>Using your setting: {PATIENCE_LABEL[defaultPatience]}.</ThemedText>
      )}
      {contact && (
        <View style={s.codeRow}>
          <ThemedText style={s.label} numberOfLines={2}>Text the code to {contact.split(' ')[0]}</ThemedText>
          {busy === 'CODE' ? <ActivityIndicator size="small" color="#111827" /> : (
            <Switch value={textsCode} disabled={!!busy}
              onValueChange={(v) => save('CODE', agent.paused, agent.own_patience, v)}
              trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
              accessibilityLabel={`Text this job's code to ${contact}`} />
          )}
        </View>
      )}
      <TouchableOpacity style={[s.pause, agent.paused && s.resume]} disabled={!!busy}
        onPress={() => save('PAUSE', !agent.paused, agent.own_patience)} accessibilityRole="button"
        accessibilityLabel={agent.paused ? 'Resume the agent on this job' : 'Pause the agent on this job'}>
        {busy === 'PAUSE' ? <ActivityIndicator size="small" color={agent.paused ? '#111827' : '#374151'} /> : (
          <>
            {agent.paused ? <Play size={15} color="#111827" /> : <Pause size={15} color="#374151" />}
            <ThemedText style={[s.pauseText, agent.paused && s.resumeText]}>
              {agent.paused ? 'Resume on this job' : 'Pause on this job'}
            </ThemedText>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  segment: { flexDirection: 'row', backgroundColor: '#F3F4F6', borderRadius: 12, padding: 3, gap: 3 },
  seg: { flex: 1, minHeight: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsMedium, color: '#6B7280' },
  segTextOn: { fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  dim: { opacity: 0.5 },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  codeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 2 },
  pause: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40,
    borderRadius: 12, borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#fff',
  },
  resume: { backgroundColor: '#FFCE48', borderColor: '#FFCE48' },
  pauseText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  resumeText: { color: '#111827' },
});
