import { useSpeak } from '@/services/agentName';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentJobAction, SkoFyApi } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { KeyRound, Undo2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { AgentOrb } from './agent-orb';
import { AgentPickWhy } from './agent-pick-why';
import { clearJobTracker } from '@/services/jobTracker';
import { money, useAutonomy } from './use-autonomy';
import { useNow } from './use-now';

interface Props {
  jobId: string;
  /** The job's status — the panel shows for a hired job that hasn't started. */
  status: string;
  /** Changing the job (an undo): the screen reloads it. */
  onChanged: () => void;
  onMessage: (kind: 'success' | 'error' | 'info', title: string, message: string) => void;
}

// On a hired job's screen (docs/AI_CUSTOMER_AGENT_DESIGN.md §13): "Hired by
// your agent", what it paid, and Undo while it's still free — counting down to
// when it isn't. And whether this job's code is texted to the person at home.
export function AgentHirePanel({ jobId, status, onChanged, onMessage }: Props) {
  const speak = useSpeak();
  const now = useNow(1000);
  const { autonomy } = useAutonomy();
  const [action, setAction] = useState<AgentJobAction | null>(null);
  const [codeToContact, setCodeToContact] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<'undo' | 'code' | null>(null);
  const active = ['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'].includes(status);

  const load = useCallback(async () => {
    if (!autonomy?.available || !active) return;
    try {
      const [a, agent] = await Promise.all([SkoFyApi.agent.jobAction(jobId), SkoFyApi.agent.job(jobId)]);
      setAction(a);
      setCodeToContact(agent.code_to_contact ?? null);
    } catch {
      // Nothing to show.
    }
  }, [jobId, autonomy?.available, active]);
  useEffect(() => { load(); }, [load, status]);

  if (!autonomy?.available || !active) return null;
  const contact = autonomy.contact_agreed ? (autonomy.contact_name || 'your contact') : null;
  if (!action && !contact) return null;

  const left = action?.undo_until ? Math.max(0, new Date(action.undo_until).getTime() - now) : 0;
  const canUndo = !!action?.can_undo && left > 0;
  const textsCode = codeToContact ?? autonomy.text_codes;

  const undo = async () => {
    setBusy('undo');
    try {
      const { reopened } = await SkoFyApi.agent.undoHire(jobId);
      // Not hired any more: its lock-screen tracker goes.
      void clearJobTracker(jobId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onMessage('success', 'Undone', speak(`Refunded in full. ${reopened ? `${reopened} other applicant${reopened === 1 ? ' is' : 's are'} still there — ` : ''}your agent will only suggest on this job now.`));
      onChanged();
    } catch (err: any) {
      onMessage('error', 'Not undone', err?.message ?? 'Please try again.');
      load();
    } finally {
      setBusy(null);
    }
  };

  const toggleCode = async (v: boolean) => {
    setBusy('code');
    try {
      const agent = await SkoFyApi.agent.job(jobId);
      const next = await SkoFyApi.agent.setJob(jobId, { paused: agent.paused, patience: agent.own_patience, code_to_contact: v });
      setCodeToContact(next.code_to_contact ?? v);
    } catch (err: any) {
      onMessage('error', 'Not changed', err?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const mins = Math.floor(left / 60000);
  const secs = Math.floor((left % 60000) / 1000);
  // A hire made in their quiet hours keeps its window till they've seen it (§18): hours, not a countdown.
  const undoFor = mins >= 60 && action?.undo_until
    ? `Free to undo till ${new Date(action.undo_until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, as long as they haven't set off.`
    : `Free to undo for ${mins}:${String(secs).padStart(2, '0')}, until they set off.`;

  return (
    <Animated.View entering={FadeIn} style={s.card}>
      {action && action.status === 'DONE' && (
        <View style={s.row}>
          <AgentOrb size={34} mood="ready" />
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>{speak('Hired by your agent')}</ThemedText>
            <ThemedText style={s.muted}>
              {Number(action.paid) > 0 ? `${money(action.paid)} paid from your card. ` : ''}
              {canUndo ? undoFor : 'Within your limits.'}
            </ThemedText>
          </View>
        </View>
      )}
      {action && action.status === 'DONE' && <AgentPickWhy jobId={jobId} />}
      {canUndo && (
        <TouchableOpacity style={s.undo} onPress={undo} disabled={!!busy} accessibilityRole="button"
          accessibilityLabel="Undo the agent's hire">
          {busy === 'undo' ? <ActivityIndicator color="#111827" /> : (
            <><Undo2 size={16} color="#111827" /><ThemedText style={s.undoText}>Undo — refund everything</ThemedText></>
          )}
        </TouchableOpacity>
      )}
      {contact && (
        <View style={[s.row, action && s.divider]}>
          <KeyRound size={18} color="#6B7280" />
          <ThemedText style={[s.label, { flex: 1 }]}>Text the code to {contact.split(' ')[0]}</ThemedText>
          {busy === 'code' ? <ActivityIndicator size="small" color="#111827" /> : (
            <Switch value={textsCode} onValueChange={toggleCode} disabled={!!busy}
              trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
              accessibilityLabel={`Text this job's code to ${contact}`} />
          )}
        </View>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, marginBottom: 14,
    borderWidth: 1, borderColor: '#FDE68A',
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: '#F3F4F6', paddingTop: 12 },
  title: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  label: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsMedium, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  undo: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44,
    borderRadius: 12, backgroundColor: '#FFCE48',
  },
  undoText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
