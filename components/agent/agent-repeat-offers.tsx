import { ThemedText } from '@/components/themed-text';
import { RepeatBookingSheet } from '@/components/repeat-booking-sheet';
import { useAppAlert } from '@/components/app-alert';
import { Fonts } from '@/constants/theme';
import { AgentRepeatOffer, SkoFyApi } from '@/services/api';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Repeat } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { AgentOrb } from './agent-orb';

// "Keep Sam every 2 weeks?" (docs/AI_CUSTOMER_AGENT_DESIGN.md §18): after a
// job they rated well, when their history shows they book that work again and
// again, the agent offers to set it up. It only offers — "Set it up" opens the
// usual repeat-booking sheet on the rhythm it saw; they pick the day and send it.
export function AgentRepeatOffers() {
  const [offers, setOffers] = useState<AgentRepeatOffer[]>([]);
  const [open, setOpen] = useState<AgentRepeatOffer | null>(null);
  const appAlert = useAppAlert();

  const load = useCallback(() => {
    SkoFyApi.agent.repeatOffers().then(setOffers).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const dismiss = (offer: AgentRepeatOffer) => {
    Haptics.selectionAsync().catch(() => {});
    setOffers((list) => list.filter((o) => o.job_id !== offer.job_id));
    SkoFyApi.agent.dismissRepeatOffer(offer.job_id).catch(() => load());
  };

  if (offers.length === 0) return <>{appAlert.element}</>;
  return (
    <View style={s.wrap}>
      <ThemedText style={s.section}>Keep it going</ThemedText>
      {offers.map((o) => (
        <Animated.View key={o.job_id} entering={FadeIn} style={s.card}>
          <View style={s.head}>
            <AgentOrb size={34} mood="idle" rings={false} />
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText style={s.title}>{o.headline}</ThemedText>
              <ThemedText style={s.muted}>{o.detail}</ThemedText>
            </View>
          </View>
          <View style={s.actions}>
            <TouchableOpacity style={s.secondary} onPress={() => dismiss(o)} accessibilityRole="button">
              <ThemedText style={s.secondaryText}>Not now</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity style={s.primary} accessibilityRole="button"
              onPress={() => { Haptics.selectionAsync().catch(() => {}); setOpen(o); }}>
              <Repeat size={15} color="#111827" />
              <ThemedText style={s.primaryText}>Set it up</ThemedText>
            </TouchableOpacity>
          </View>
        </Animated.View>
      ))}
      <RepeatBookingSheet
        job={open ? { jobId: open.job_id, providerName: open.provider_name ?? 'them', lastPrice: open.last_price, cadence: open.cadence } : null}
        onClose={() => { setOpen(null); load(); }}
        onMessage={(kind, title, message) => appAlert.show(kind, title, message)}
      />
      {appAlert.element}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10, marginTop: 6 },
  section: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#6B7280', marginTop: 10, marginLeft: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  card: {
    backgroundColor: '#fff', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  title: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  actions: { flexDirection: 'row', gap: 8 },
  secondary: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB' },
  secondaryText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  primary: { flex: 1, flexDirection: 'row', gap: 6, paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
});
