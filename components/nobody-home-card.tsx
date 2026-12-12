import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { NobodyHomeStatus, SkoFyApi } from '@/services/api';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, BadgeCheck, Camera, DoorClosed } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

// Nobody will be home (docs/AI_CUSTOMER_AGENT_DESIGN.md §15). For outdoor work
// at their address, or a delivery: no code — the provider photographs arriving
// and the finished work (a delivery, at the door), and the pay waits for the
// customer to look. Shown on the job's tracking screen; hidden for jobs that
// can't be done this way.

interface Props {
  jobId: string;
  /** Looked at again whenever it changes: the photos arrive with each step. */
  jobStatus: string;
  onReport: () => void;
  onPhotos: (photos: { uri: string; caption?: string }[], index: number) => void;
  onError: (title: string, message: string) => void;
}

const HOLD_HOURS = 24;

const when = (iso: string) => {
  const at = new Date(iso);
  const sameDay = at.toDateString() === new Date().toDateString();
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sameDay ? `today at ${time}` : `${at.toLocaleDateString([], { weekday: 'short' })} at ${time}`;
};

export function NobodyHomeCard({ jobId, jobStatus, onReport, onPhotos, onError }: Props) {
  const [state, setState] = useState<NobodyHomeStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setState(await SkoFyApi.jobs.nobodyHome(jobId)); } catch { /* the card stays as it was */ }
  }, [jobId]);
  useEffect(() => { load(); }, [load, jobStatus]);

  if (!state || (!state.available && !state.on)) return null;

  const act = async (run: () => Promise<NobodyHomeStatus>, title: string) => {
    setBusy(true);
    try {
      setState(await run());
      setAsking(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err: any) {
      onError(title, err?.message ?? 'Please try again.');
    } finally { setBusy(false); }
  };

  const view = state.view;
  const photos = [
    ...(view?.arrival_photo_url ? [{ uri: view.arrival_photo_url, caption: 'On arrival' }] : []),
    ...(view?.work_photos ?? []).map((uri, i) => ({ uri, caption: `Finished work ${i + 1}` })),
  ];
  const delivery = !!state.delivery;
  const waitingForYou = !!view?.pay_release_at && !view.approved_at && jobStatus === 'COMPLETED';

  // Off: offered while it can still change.
  if (!state.on) {
    if (!state.changeable) return null;
    return (
      <View style={s.card}>
        <View style={s.head}>
          <View style={s.icon}><DoorClosed size={18} color="#111827" /></View>
          <View style={{ flex: 1 }}>
            <ThemedText style={s.title}>{"Won't be home?"}</ThemedText>
            <ThemedText style={s.muted}>
              {delivery ? 'It can be left at your door — no code needed.' : 'This job can be done without you — no code needed.'}
            </ThemedText>
          </View>
        </View>
        {asking ? (
          <View style={s.ask}>
            <ThemedText style={s.body}>
              {delivery
                ? `The provider leaves it at your door and photographs it there, where you can see it. You get ${HOLD_HOURS} hours to check before they're paid — approve sooner, or report a problem.`
                : `The provider photographs arriving and the finished work, where you can see them. You get ${HOLD_HOURS} hours to look before they're paid — approve sooner, or report a problem.`}
            </ThemedText>
            <View style={s.row}>
              <TouchableOpacity style={[s.button, s.buttonGhost]} onPress={() => setAsking(false)} disabled={busy}>
                <ThemedText style={s.buttonText}>Not now</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity style={[s.button, busy && s.off]} disabled={busy}
                onPress={() => act(() => SkoFyApi.jobs.setNobodyHome(jobId, true, true), 'Not turned on')}>
                {busy ? <ActivityIndicator color="#111827" /> : <ThemedText style={s.buttonText}>Agree and turn on</ThemedText>}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <TouchableOpacity style={s.button} onPress={() => setAsking(true)} accessibilityRole="button">
            <ThemedText style={s.buttonText}>Nobody will be home</ThemedText>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <View style={s.card}>
      <View style={s.head}>
        <View style={s.icon}><DoorClosed size={18} color="#111827" /></View>
        <View style={{ flex: 1 }}>
          <ThemedText style={s.title}>Nobody will be home</ThemedText>
          <ThemedText style={s.muted}>
            {delivery
              ? 'No code — it’s left at your door, with a photo.'
              : photos.length ? 'Their photos, in place of the code.' : 'No code — they photograph arriving and the finished work.'}
          </ThemedText>
        </View>
        {state.changeable && (
          <TouchableOpacity hitSlop={8} disabled={busy}
            onPress={() => act(() => SkoFyApi.jobs.setNobodyHome(jobId, false, false), 'Not changed')}>
            <ThemedText style={s.link}>{"I'll be there"}</ThemedText>
          </TouchableOpacity>
        )}
      </View>

      {photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.photos}>
          {photos.map((p, i) => (
            <TouchableOpacity key={p.uri} onPress={() => onPhotos(photos, i)} accessibilityRole="imagebutton"
              accessibilityLabel={`${p.caption}. Open it full size`}>
              <Image source={{ uri: p.uri }} style={s.photo} contentFit="cover" />
              <ThemedText style={s.caption}>{p.caption}</ThemedText>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
      {photos.length === 0 && !delivery && (
        <View style={s.note}><Camera size={14} color="#6B7280" /><ThemedText style={s.noteText}>Photos show up here as they take them.</ThemedText></View>
      )}

      {view?.work_photos_related === false && (
        <View style={[s.note, s.warn]}>
          <AlertTriangle size={14} color="#B45309" />
          <ThemedText style={[s.noteText, s.warnText]}>{"Our check couldn't match these photos to the job — look closely."}</ThemedText>
        </View>
      )}

      {waitingForYou && (
        <>
          <ThemedText style={s.body}>
            {`They're paid ${when(view!.pay_release_at!)} unless you report a problem.`}
          </ThemedText>
          <View style={s.row}>
            <TouchableOpacity style={[s.button, s.buttonGhost]} onPress={onReport} disabled={busy}>
              <ThemedText style={s.buttonText}>Report a problem</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity style={[s.button, busy && s.off]} disabled={busy}
              onPress={() => act(() => SkoFyApi.jobs.approveNobodyHomeWork(jobId), 'Not approved')}>
              {busy ? <ActivityIndicator color="#111827" /> : <ThemedText style={s.buttonText}>Looks good — pay now</ThemedText>}
            </TouchableOpacity>
          </View>
        </>
      )}
      {!!view?.approved_at && (
        <View style={s.note}><BadgeCheck size={14} color="#15803D" /><ThemedText style={[s.noteText, s.okText]}>You approved the work.</ThemedText></View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#fff', borderRadius: 18, padding: 14, gap: 10, marginTop: 12,
    borderWidth: 1, borderColor: '#F3F4F6',
  },
  head: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  muted: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  body: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#374151' },
  ask: { gap: 10 },
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, backgroundColor: '#FFCE48', borderRadius: 12, paddingVertical: 11, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  buttonGhost: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E5E7EB' },
  buttonText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  off: { opacity: 0.6 },
  link: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  photos: { gap: 8 },
  photo: { width: 96, height: 96, borderRadius: 12, backgroundColor: '#F3F4F6' },
  caption: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, color: '#6B7280', marginTop: 4, maxWidth: 96 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  warn: { backgroundColor: '#FFFBEB', borderRadius: 10, padding: 8 },
  warnText: { color: '#92400E' },
  okText: { color: '#15803D' },
});
