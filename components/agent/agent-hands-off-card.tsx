import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentProfessionMode } from '@/services/api';
import * as Haptics from 'expo-haptics';
import { CreditCard, Undo2, Wallet, Zap } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import type { AgentDraft } from './agent-settings-form';

// "Let it book for me" (docs/AI_CUSTOMER_AGENT_DESIGN.md §13): Hands-off,
// up front where customers see it, instead of only inside each profession's
// row. One tap books for every kind of job the agent is used for; the limits
// sit right under it. Held until Save, like the rest of the settings.
export function AgentHandsOffCard({ d }: { d: AgentDraft }) {
  const { draft, set, saving, settings } = d;
  const professions = settings.professions ?? [];
  const modeOf = (name: string): AgentProfessionMode => draft.by_profession[name] ?? 'SUGGEST';
  const used = professions.filter((p) => modeOf(p) !== 'OFF');
  const booking = used.filter((p) => modeOf(p) === 'HIRE').length;
  const on = booking > 0;

  const setAll = (mode: AgentProfessionMode) => {
    Haptics.selectionAsync().catch(() => {});
    const next = { ...draft.by_profession };
    for (const name of used) {
      // Suggest is the default: not kept.
      if (mode === 'SUGGEST') delete next[name]; else next[name] = mode;
    }
    set({ by_profession: next });
  };

  const status = !on ? 'Off — it only suggests'
    : booking === used.length ? 'On for all your jobs'
      : `On for ${booking} kind${booking === 1 ? '' : 's'} of job`;

  return (
    <View style={[s.card, on && s.cardOn]}>
      <View style={s.head}>
        <View style={[s.icon, on && s.iconOn]}><Zap size={18} color={on ? '#111827' : '#92400E'} fill={on ? '#111827' : 'none'} /></View>
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>Let it book for me</ThemedText>
          <ThemedText style={[s.status, on && s.statusOn]}>{status}</ThemedText>
        </View>
      </View>
      <View style={s.points}>
        <Point icon={<Wallet size={14} color="#6B7280" />} text="Hires the best applicant within your limits" />
        <Point icon={<CreditCard size={14} color="#6B7280" />} text="Pays from your saved card — never past your limits" />
        <Point icon={<Undo2 size={14} color="#6B7280" />} text="You can undo it, free, before the provider sets off" />
      </View>
      <View style={s.buttons}>
        <TouchableOpacity style={[s.btn, s.primary, booking === used.length && used.length > 0 && s.btnDone]}
          disabled={saving || !draft.enabled || used.length === 0 || booking === used.length}
          onPress={() => setAll('HIRE')} accessibilityRole="button" accessibilityLabel="Book for all my jobs">
          <ThemedText style={s.primaryText}>{booking === used.length && used.length > 0 ? 'Booking for all' : 'Book for all my jobs'}</ThemedText>
        </TouchableOpacity>
        {on && (
          <TouchableOpacity style={[s.btn, s.secondary]} disabled={saving} onPress={() => setAll('SUGGEST')}
            accessibilityRole="button" accessibilityLabel="Only suggest">
            <ThemedText style={s.secondaryText}>Only suggest</ThemedText>
          </TouchableOpacity>
        )}
      </View>
      <ThemedText style={s.hint}>Or choose for each kind of job under “Use it for”.</ThemedText>
    </View>
  );
}

function Point({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <View style={s.point}>
      {icon}
      <ThemedText style={s.pointText}>{text}</ThemedText>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 12, borderWidth: 1.5, borderColor: '#FDE68A',
    shadowColor: '#F59E0B', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2,
  },
  cardOn: { borderColor: '#FFCE48', backgroundColor: '#FFFBEB' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  iconOn: { backgroundColor: '#FFCE48' },
  title: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  status: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsMedium, color: '#6B7280' },
  statusOn: { color: '#047857', fontFamily: Fonts.poppinsSemiBold },
  points: { gap: 6 },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  pointText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#4B5563' },
  buttons: { flexDirection: 'row', gap: 8 },
  btn: { minHeight: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  primary: { flex: 1, backgroundColor: '#111827' },
  btnDone: { backgroundColor: '#374151' },
  primaryText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#fff' },
  secondary: { borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#fff' },
  secondaryText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  hint: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#9CA3AF' },
});
