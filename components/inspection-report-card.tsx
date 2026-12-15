import { Text, TextInput } from '@/components/scaled-text';
import { Fonts } from '@/constants/theme';
import { PhotoFile, SkoFyApi } from '@/services/api';
import { Image } from 'expo-image';
import { usePhotoPicker } from '@/components/photo-picker';
import { Camera, Check, CheckCircle2, ChevronRight, ClipboardCheck, Hourglass, ShieldAlert, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Popup } from '@/components/popup';
import { useButtonRowFit } from '@/hooks/use-button-row-fit';
export type InspectionReport = {
  findings?: string;
  result?: 'QUOTE' | 'NO_WORK';
  photos?: { url: string }[];
};

interface Props {
  jobId: string;
  jobStatus: string;
  report: InspectionReport | null;
  confirmed: boolean;
  disputed: boolean;
  /** Something changed (confirmed, sent back, reported) — reload the job. */
  onChanged: () => void;
  onError: (title: string, message: string) => void;
}

// The provider's inspection report, for the customer to confirm — the one
// person who was there (docs/MONEY_RULES_DESIGN.md §4). "Yes, it's done" pays
// the visiting fee — the one way to confirm (an end code to read out added
// nothing: it was in this same app). "No" asks what happened, so there's one
// way to say no: still at it sends the provider back to it (only while
// they're inspecting); didn't inspect holds the fee for support.
export function InspectionReportCard({ jobId, jobStatus, report, confirmed, disputed, onChanged, onError }: Props) {
  // A long report stays folded in the card, so "Is the inspection done?"
  // sits right under it; the whole report opens in its own reader. Opening
  // it in place made the job panel (part of the screen, over the map, with
  // the quote under it) too long to get through on Android.
  const [reading, setReading] = useState(false);
  const insets = useSafeAreaInsets();
  const long = isLong(report?.findings);
  const fit = useButtonRowFit();
  const answerFit = useButtonRowFit();
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const [reporting, setReporting] = useState(false);
  const [askingWhy, setAskingWhy] = useState(false);
  const [reason, setReason] = useState('');
  const [photos, setPhotos] = useState<PhotoFile[]>([]);
  const [sending, setSending] = useState(false);

  const respond = async (done: boolean) => {
    setBusy(done ? 'yes' : 'no');
    try {
      await SkoFyApi.jobs.respondToInspection(jobId, done);
      onChanged();
    } catch (err: any) {
      onError('Could not send', err?.message ?? 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  // Camera or gallery, in the app's own popup — drawn inside the report
  // popup so it opens over it (components/photo-picker.tsx).
  const photoPicker = usePhotoPicker();
  const addPhoto = async () => {
    if (photos.length >= 3) return;
    const picked = await photoPicker.pickPhotos({ title: 'Add a Photo', multiple: 3 - photos.length });
    if (picked.length) setPhotos((prev) => [...prev, ...picked].slice(0, 3));
  };

  const openReport = () => { setReason(''); setPhotos([]); setReporting(true); };

  const sendReport = async () => {
    setSending(true);
    try {
      await SkoFyApi.disputes.disputeInspection(jobId, reason.trim(), photos);
      setReporting(false);
      onChanged();
    } catch (err: any) {
      onError('Could not report it', err?.message ?? 'Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={s.card}>
      <View style={s.header}>
        <ClipboardCheck size={16} color="#111827" />
        <Text style={s.title}>Inspection report</Text>
      </View>
      {!!report?.findings && (
        <>
          <Text style={s.findings} numberOfLines={long ? SHORT_LINES : undefined}>{report.findings}</Text>
          {long && (
            <TouchableOpacity onPress={() => setReading(true)} accessibilityRole="button" hitSlop={8}>
              <Text style={s.more}>Read the whole report</Text>
            </TouchableOpacity>
          )}
        </>
      )}
      {!!report?.result && (
        <Text style={s.result}>{report.result === 'NO_WORK' ? 'No work needed' : 'Work needed — a quote follows'}</Text>
      )}
      {!!report?.photos?.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
          {report.photos.map((p) => (
            <Image key={p.url} source={{ uri: p.url }} style={s.photo} contentFit="cover" />
          ))}
        </ScrollView>
      )}

      {confirmed ? (
        <View style={s.statusRow}>
          <CheckCircle2 size={16} color="#059669" />
          <Text style={s.statusOk}>Confirmed — thank you.</Text>
        </View>
      ) : disputed ? (
        <View style={s.statusRow}>
          <ShieldAlert size={16} color="#B45309" />
          <Text style={s.statusWarn}>You reported this. Support is reviewing it, and the visiting fee is held meanwhile.</Text>
        </View>
      ) : (
        <>
          <View style={s.askBox}>
            <Text style={s.ask}>Is the inspection done?</Text>
            <Text style={s.askSub}>Saying yes pays the visiting fee.</Text>
            <View style={[s.answerRow, answerFit.row]}>
              <TouchableOpacity
                style={[s.no, answerFit.button]}
                onPress={() => (jobStatus === 'INSPECTING' ? setAskingWhy(true) : openReport())}
                disabled={!!busy}
                accessibilityRole="button"
              >
                {busy === 'no' ? <ActivityIndicator color="#374151" /> : <Text onTextLayout={answerFit.onLabelLayout} style={s.noText}>No</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={[s.yes, answerFit.button]} onPress={() => respond(true)} disabled={!!busy} accessibilityRole="button">
                {busy === 'yes' ? <ActivityIndicator color="#111827" /> : (
                  <>
                    <Check size={17} color="#111827" strokeWidth={2.6} />
                    <Text onTextLayout={answerFit.onLabelLayout} style={s.yesText}>Yes, it&apos;s done</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </>
      )}

      {/* "No": still at it, or not done at all — one question, two answers. */}
      <Popup closeOn="back" visible={askingWhy} transparent animationType="fade" onClose={() => setAskingWhy(false)}>
        <View style={s.overlay}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>What&apos;s happening?</Text>
            <TouchableOpacity style={s.option} accessibilityRole="button"
              onPress={() => { setAskingWhy(false); respond(false); }}>
              <View style={[s.optionIcon, { backgroundColor: '#FEF3C7' }]}><Hourglass size={18} color="#B45309" /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.optionTitle}>They&apos;re still working on it</Text>
                <Text style={s.optionSub}>We&apos;ll ask them to finish the inspection first.</Text>
              </View>
              <ChevronRight size={18} color="#9CA3AF" />
            </TouchableOpacity>
            <TouchableOpacity style={s.option} accessibilityRole="button"
              onPress={() => { setAskingWhy(false); openReport(); }}>
              <View style={[s.optionIcon, { backgroundColor: '#FEE2E2' }]}><ShieldAlert size={18} color="#B91C1C" /></View>
              <View style={{ flex: 1 }}>
                <Text style={s.optionTitle}>They didn&apos;t inspect</Text>
                <Text style={s.optionSub}>Report it. The visiting fee is held while our team looks.</Text>
              </View>
              <ChevronRight size={18} color="#9CA3AF" />
            </TouchableOpacity>
            <TouchableOpacity style={s.backBtn} onPress={() => setAskingWhy(false)} accessibilityRole="button">
              <Text style={s.secondaryText}>Go back</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Popup>

      {/* The whole report: a sheet of its own that scrolls by itself. */}
      <Popup closeOn="back" visible={reading} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent
        onClose={() => setReading(false)}>
        <View style={s.readerOverlay}>
          <View style={[s.reader, { paddingBottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 28 : 16) + 12 }]}>
            <View style={s.readerHandle} />
            <View style={s.readerHeader}>
              <ClipboardCheck size={18} color="#111827" />
              <Text style={s.readerTitle}>Inspection report</Text>
              <TouchableOpacity onPress={() => setReading(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
                <X size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView style={s.readerScroll} contentContainerStyle={{ paddingBottom: 8 }} showsVerticalScrollIndicator>
              <Text style={s.readerText} selectable>{report?.findings}</Text>
              {!!report?.result && (
                <Text style={s.result}>{report.result === 'NO_WORK' ? 'No work needed' : 'Work needed — a quote follows'}</Text>
              )}
              {!!report?.photos?.length && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
                  {report.photos.map((p) => (
                    <Image key={p.url} source={{ uri: p.url }} style={s.readerPhoto} contentFit="cover" />
                  ))}
                </ScrollView>
              )}
            </ScrollView>
            <TouchableOpacity style={s.primary} onPress={() => setReading(false)} accessibilityRole="button">
              <Text style={s.primaryText}>Done reading</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Popup>

      <Popup closeOn={sending ? 'none' : 'back'} visible={reporting} transparent animationType="fade" onClose={() => setReporting(false)}>
        <KeyboardAvoidingView behavior="padding" style={s.overlay}>
          <View style={s.sheet}>
            <Text style={s.sheetTitle}>The inspection wasn&apos;t done</Text>
            <Text style={s.sheetSub}>
              Tell us what happened. The visiting fee is held while our team reviews the evidence from both of you.
            </Text>
            <TextInput
              style={s.input}
              placeholder="e.g. They left after two minutes without looking at the AC"
              placeholderTextColor="#9CA3AF"
              value={reason}
              onChangeText={setReason}
              multiline
              maxLength={2000}
            />
            <View style={s.photoRow}>
              {photos.map((p, i) => (
                <View key={p.uri}>
                  <Image source={{ uri: p.uri }} style={s.thumb} contentFit="cover" />
                  <TouchableOpacity style={s.remove} onPress={() => setPhotos((prev) => prev.filter((_, j) => j !== i))}>
                    <X size={10} color="#fff" />
                  </TouchableOpacity>
                </View>
              ))}
              {photos.length < 3 && (
                <TouchableOpacity style={s.addPhoto} onPress={addPhoto}>
                  <Camera size={18} color="#6B7280" />
                </TouchableOpacity>
              )}
            </View>
            <View style={[s.sheetButtons, fit.row]}>
              <TouchableOpacity style={[s.cancelBtn, fit.button]} onPress={() => setReporting(false)} disabled={sending}>
                <Text onTextLayout={fit.onLabelLayout} style={s.secondaryText}>Go back</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[[s.reportBtn, (reason.trim().length < 10 || sending) && { opacity: 0.5 }], fit.button]}
                onPress={sendReport}
                disabled={reason.trim().length < 10 || sending}
              >
                {sending ? <ActivityIndicator color="#fff" /> : <Text onTextLayout={fit.onLabelLayout} style={s.reportBtnText}>Report it</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
        {photoPicker.element}
      </Popup>
    </View>
  );
}

const SHORT_LINES = 6;

/** Longer than SHORT_LINES lines would show: by its line breaks, or its length (about 45 characters a line). */
function isLong(text: string | undefined): boolean {
  if (!text) return false;
  return text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 45)), 0) > SHORT_LINES;
}

const s = StyleSheet.create({
  card: { marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E5E7EB' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  more: { marginTop: 6, fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  findings: { marginTop: 8, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.poppins, color: '#111827' },
  result: { marginTop: 6, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#2563EB' },
  photo: { width: 84, height: 84, borderRadius: 10, marginRight: 8, backgroundColor: '#F3F4F6' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  statusOk: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#059669' },
  statusWarn: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppins, color: '#92400E' },
  askBox: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#F3F4F6' },
  ask: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  askSub: { marginTop: 2, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppins, color: '#6B7280' },
  answerRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  no: {
    flex: 1, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: '#E5E7EB',
  },
  noText: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  yes: {
    flex: 2, minHeight: 50, borderRadius: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFCE48',
  },
  yesText: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14,
    borderWidth: 1, borderColor: '#E5E7EB', backgroundColor: '#FFFFFF',
  },
  optionIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  optionTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  optionSub: { marginTop: 1, fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280' },
  primary: { marginTop: 8, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#FFCE48' },
  primaryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#111827' },
  secondaryText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: '#374151' },
  readerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  reader: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: 24, paddingTop: 12, maxHeight: '90%' },
  readerHandle: { width: 40, height: 4, backgroundColor: '#E5E7EB', borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  readerHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  readerTitle: { flex: 1, fontSize: 18, lineHeight: 24, fontFamily: Fonts.poppinsBold, color: '#111827' },
  // Shrinks inside the 90% cap, so a long report scrolls and the button stays.
  readerScroll: { flexShrink: 1 },
  readerText: { fontSize: 14, lineHeight: 21, fontFamily: Fonts.poppins, color: '#111827' },
  readerPhoto: { width: 140, height: 140, borderRadius: 12, marginRight: 10, backgroundColor: '#F3F4F6' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: '#fff', borderRadius: 20, padding: 20, gap: 10 },
  sheetTitle: { fontSize: 17, lineHeight: 22, fontFamily: Fonts.poppinsBold, color: '#111827' },
  sheetSub: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  input: {
    minHeight: 90, borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 12, padding: 10,
    fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppins, color: '#111827', textAlignVertical: 'top',
  },
  photoRow: { flexDirection: 'row', gap: 8 },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  remove: { position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: 9, backgroundColor: '#111827', alignItems: 'center', justifyContent: 'center' },
  addPhoto: { width: 56, height: 56, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: '#9CA3AF', alignItems: 'center', justifyContent: 'center' },
  backBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  sheetButtons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cancelBtn: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#F3F4F6' },
  reportBtn: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center', backgroundColor: '#B91C1C' },
  reportBtnText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#fff' },
});
