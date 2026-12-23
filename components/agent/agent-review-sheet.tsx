import { Popup, PopupCard } from '@/components/popup';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { useButtonRowFit } from '@/hooks/use-button-row-fit';
import { useSpeak } from '@/services/agentName';
import { AgentProfessionMode } from '@/services/api';
import { router } from 'expo-router';
import { ClipboardCheck } from 'lucide-react-native';
import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import type { AutonomyDraft } from './agent-autonomy-form';
import { money } from './use-autonomy';

// Before Book for me first starts, or with limits filled in for them
// (docs/AI_CUSTOMER_AGENT_DESIGN.md §21): everything it will do alone, on one
// screen — what it books, the most it spends, the card it pays with, the undo
// window and what else it does for them. Saving here is their yes to it.

interface Props {
  visible: boolean;
  /** The main choice and each kind of job set apart, as about to be saved. */
  mainMode: AgentProfessionMode;
  byProfession: Record<string, AgentProfessionMode>;
  a: AutonomyDraft;
  onConfirm: () => void;
  onClose: () => void;
}

const amountOf = (text: string): number | null => {
  const n = Number(text.replace(/[^0-9.]/g, ''));
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

function booksWhat(mainMode: AgentProfessionMode, byProfession: Record<string, AgentProfessionMode>): string {
  const set = Object.entries(byProfession);
  if (mainMode === 'HIRE') {
    const not = set.filter(([, m]) => m !== 'HIRE').map(([p]) => p);
    return not.length ? `All job types except ${not.join(', ')}` : 'All job types';
  }
  const only = set.filter(([, m]) => m === 'HIRE').map(([p]) => p);
  return only.join(', ');
}

export function AgentReviewSheet({ visible, mainMode, byProfession, a, onConfirm, onClose }: Props) {
  const speak = useSpeak();
  const fit = useButtonRowFit();
  const { autonomy, draft, suggested } = a;
  if (!autonomy || !draft) return null;
  const perJob = amountOf(draft.perJob);
  const monthly = amountOf(draft.monthly);
  const undo = draft.undo > 0 ? `${draft.undo} minutes, with a full refund` : 'Off';
  const someone = draft.contactName.trim()
    ? `${draft.contactName.trim()}${autonomy.contact_agreed && draft.contactPhone === autonomy.contact_phone ? '' : ' (awaiting their reply)'}`
    : 'Not set';

  return (
    <Popup closeOn="back" visible={visible} transparent animationType="fade" onClose={onClose}>
      <View style={s.overlay}>
        <PopupCard style={s.sheet}>
          <View style={s.head}>
            <View style={s.icon}><ClipboardCheck size={20} color="#111827" /></View>
            <View style={{ flex: 1 }}>
              <ThemedText style={s.title}>Review Book for me settings</ThemedText>
              <ThemedText style={s.muted}>{speak('Here is what your agent will do on your behalf. Nothing takes effect until you save.')}</ThemedText>
            </View>
          </View>
          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 2 }}>
            <Row label="Books jobs for" value={booksWhat(mainMode, byProfession)} />
            <Row label="Limit per job" value={perJob != null ? money(perJob) : 'Not set'}
              tag={suggested?.perJob ? 'Suggested' : undefined} warn={perJob == null} />
            <Row label="Limit per month" value={monthly != null ? money(monthly) : 'Not set. Until it is, it will only make suggestions'}
              tag={suggested?.monthly ? 'Suggested' : undefined} warn={monthly == null} />
            <Row label="Pays with" warn={!autonomy.has_card}
              value={autonomy.has_card ? 'Your default saved card' : 'No card saved. You’ll be asked to pay until you add one'}
              action={autonomy.has_card ? undefined : { text: 'Add a card', onPress: () => { onClose(); router.push('/payment-methods' as any); } }} />
            <Row label="Undo window" value={undo} />
            <Row label="Accepts quotes" value={draft.quotes ? 'Yes, within your limits' : 'No, it asks you first'} />
            <Row label="Approves added work" value={draft.extra ? 'Yes, within your limits' : 'No, it asks you first'} />
            <Row label="Replies to your provider" value={draft.answer ? 'Yes, labeled as AI' : 'No'} />
            <Row label="Trusted contact" value={someone} last />
          </ScrollView>
          <ThemedText style={s.note}>Anything over a limit always needs your approval. You can change these settings at any time.</ThemedText>
          <View style={[s.actions, fit.row]}>
            <TouchableOpacity style={[s.secondary, fit.button]} onPress={onClose} accessibilityRole="button">
              <ThemedText onTextLayout={fit.onLabelLayout} style={s.secondaryText}>Make changes</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity style={[s.primary, fit.button]} onPress={onConfirm} accessibilityRole="button">
              <ThemedText onTextLayout={fit.onLabelLayout} style={s.primaryText}>Confirm and save</ThemedText>
            </TouchableOpacity>
          </View>
        </PopupCard>
      </View>
    </Popup>
  );
}

function Row({ label, value, tag, warn, action, last }: {
  label: string; value: string; tag?: string; warn?: boolean;
  action?: { text: string; onPress: () => void }; last?: boolean;
}) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <ThemedText style={s.label}>{label}</ThemedText>
      <View style={s.valueRow}>
        <ThemedText style={[s.value, warn && s.warn]}>{value}</ThemedText>
        {tag && <View style={s.tag}><ThemedText style={s.tagText}>{tag}</ThemedText></View>}
      </View>
      {action && (
        <TouchableOpacity onPress={action.onPress} accessibilityRole="button">
          <ThemedText style={s.link}>{action.text}</ThemedText>
        </TouchableOpacity>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, padding: 20, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF7D6' },
  title: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.poppinsBold, color: '#111827' },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  row: { paddingVertical: 9, gap: 2 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  label: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.3 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  value: { flexShrink: 1, fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  warn: { color: '#B45309' },
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: '#EFF6FF' },
  tagText: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold, color: '#1D4ED8' },
  link: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827', textDecorationLine: 'underline' },
  note: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  actions: { flexDirection: 'row', gap: 10 },
  secondary: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  secondaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  primary: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
});
