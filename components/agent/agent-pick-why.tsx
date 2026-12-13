import { useSpeak } from '@/services/agentName';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { AgentPickWhy as Why, SkoFyApi } from '@/services/api';
import { Award, CheckCircle2, ChevronDown, ChevronUp, Info, Quote, ShieldCheck, Users } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

// Why the agent chose who it chose (docs/AI_CUSTOMER_AGENT_DESIGN.md §17):
// its own words, then how that provider stood against everyone it weighed —
// counted by Dodorez from what the agent was shown, never the model's say-so
// — and what Dodorez checked on their recent jobs. Folded until opened.

interface Props {
  jobId: string;
  /** Start open (the hire panel), or folded under a card. */
  initiallyOpen?: boolean;
  /** The reason is already shown above (the agent's job card). */
  hideReason?: boolean;
}

const fmt = (n: number | null, prefix = '') => (n == null ? '—' : `${prefix}${Number.isInteger(n) ? n : n.toFixed(1)}`);

export function AgentPickWhy({ jobId, initiallyOpen = false, hideReason = false }: Props) {
  const speak = useSpeak();
  const [why, setWhy] = useState<Why | null | undefined>(undefined);
  const [open, setOpen] = useState(initiallyOpen);

  useEffect(() => {
    let live = true;
    SkoFyApi.agent.why(jobId).then((w) => { if (live) setWhy(w); }).catch(() => { if (live) setWhy(null); });
    return () => { live = false; };
  }, [jobId]);

  if (why === undefined) return <ActivityIndicator size="small" color="#9CA3AF" style={{ alignSelf: 'flex-start' }} />;
  if (!why || (!why.points.length && !why.reason)) return null;
  const who = why.provider_name || 'this provider';
  const weighed = why.weighed ?? 0;

  return (
    <Animated.View layout={LinearTransition} style={s.wrap}>
      <TouchableOpacity style={s.toggle} onPress={() => setOpen((v) => !v)} accessibilityRole="button"
        accessibilityState={{ expanded: open }} accessibilityLabel={speak(`Why your agent chose ${who}`)}>
        <Award size={15} color="#92400E" />
        <ThemedText style={s.toggleText}>
          Why {why.provider_name ? why.provider_name.split(' ')[0] : 'this pick'}
          {weighed > 1 ? <ThemedText style={s.toggleSub}>{`  ·  out of ${weighed} applicants`}</ThemedText> : null}
        </ThemedText>
        {open ? <ChevronUp size={16} color="#92400E" /> : <ChevronDown size={16} color="#92400E" />}
      </TouchableOpacity>

      {open && (
        <Animated.View entering={FadeIn} style={s.body}>
          {!hideReason && !!why.reason && (
            <View style={s.reason}>
              <Quote size={13} color="#9CA3AF" />
              <ThemedText style={s.reasonText}>{why.reason}</ThemedText>
            </View>
          )}

          {why.points.length > 0 && (
            <View style={s.points}>
              {why.points.map((p) => (
                <View key={p.key} style={s.point}>
                  {p.tone === 'BEST' ? <Award size={15} color="#B45309" />
                    : p.tone === 'GOOD' ? <CheckCircle2 size={15} color="#059669" />
                    : <Info size={15} color="#6B7280" />}
                  <ThemedText style={[s.pointText, p.tone === 'BEST' && s.best]}>{p.text}</ThemedText>
                </View>
              ))}
            </View>
          )}

          {why.others.length > 0 && (
            <View style={s.compare}>
              <View style={s.compareHead}>
                <Users size={13} color="#6B7280" />
                <ThemedText style={s.compareTitle}>The others it weighed</ThemedText>
              </View>
              <View style={[s.tr, s.th]}>
                <ThemedText style={[s.td, s.thText]}>Rating</ThemedText>
                <ThemedText style={[s.td, s.thText]}>Jobs</ThemedText>
                <ThemedText style={[s.td, s.thText]}>Price</ThemedText>
                <ThemedText style={[s.td, s.thText]}>Miles</ThemedText>
              </View>
              {why.others.slice(0, 5).map((o, i) => (
                <View key={i} style={s.tr}>
                  <ThemedText style={s.td}>{o.rating != null && o.reviews ? `${o.rating.toFixed(1)}★` : 'New'}</ThemedText>
                  <ThemedText style={s.td}>{o.jobs_done}</ThemedText>
                  <ThemedText style={s.td}>{fmt(o.price, '$')}</ThemedText>
                  <ThemedText style={s.td}>{fmt(o.miles)}</ThemedText>
                </View>
              ))}
            </View>
          )}

          {why.checked.length > 0 && (
            <View style={s.checked}>
              <View style={s.compareHead}>
                <ShieldCheck size={13} color="#059669" />
                <ThemedText style={[s.compareTitle, { color: '#065F46' }]}>Checked by Dodorez</ThemedText>
              </View>
              {why.checked.map((line) => <ThemedText key={line} style={s.checkedLine}>• {line}</ThemedText>)}
            </View>
          )}

          <ThemedText style={s.foot}>
            {speak('Counted by Dodorez from what your agent saw when it chose.')}
          </ThemedText>
        </Animated.View>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: '#FFFBEB', borderRadius: 14, borderWidth: 1, borderColor: '#FDE68A', overflow: 'hidden' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44 },
  toggleText: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#92400E' },
  toggleSub: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#B45309' },
  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 10 },
  reason: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  reasonText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, fontStyle: 'italic', color: '#374151' },
  points: { gap: 7 },
  point: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  pointText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#374151' },
  best: { fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  compare: { backgroundColor: '#fff', borderRadius: 10, padding: 10, gap: 4 },
  compareHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  compareTitle: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  tr: { flexDirection: 'row' },
  th: { borderBottomWidth: 1, borderBottomColor: '#F3F4F6', paddingBottom: 3 },
  td: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#374151' },
  thText: { fontFamily: Fonts.poppinsMedium, color: '#9CA3AF', fontSize: 11 },
  checked: { backgroundColor: '#ECFDF5', borderRadius: 10, padding: 10, gap: 3 },
  checkedLine: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#065F46' },
  foot: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, color: '#9CA3AF' },
});
