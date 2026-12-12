import React, { useEffect, useState } from 'react';
import { View, TouchableOpacity, Platform, ScrollView, StyleSheet } from 'react-native';
import { TextInput } from '@/components/scaled-text';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText } from './themed-text';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { CancelPreview, SkoFyApi } from '@/services/api';
import { AlertTriangle } from 'lucide-react-native';

import { Popup } from '@/components/popup';
import { useButtonRowFit } from '@/hooks/use-button-row-fit';
import { clearJobTracker } from '@/services/jobTracker';
const PRE_HIRE_REASONS = [
  'Changed my mind',
  'Posted by mistake',
  'Found someone else',
  'Problem has been resolved',
  'Budget / pricing changed',
  'Other',
];

const AFTER_HIRE_REASONS = [
  'Emergency came up',
  'Provider is taking too long',
  'Problem has been resolved',
  'Found someone else',
  'Safety concern',
  'Other',
];

// Distinct from AFTER_HIRE_REASONS: the provider isn't just "on the way"
// anymore, they're physically on-site actively inspecting the job —
// "found someone else" or "provider taking too long" don't make sense once
// someone's already standing in front of you doing the work.
const INSPECTING_REASONS = [
  'Emergency came up',
  'Problem has been resolved',
  'Not comfortable continuing',
  'Safety concern',
  'Other',
];

interface CancelJobModalProps {
  visible: boolean;
  jobId: string;
  scenario?: 'pre-hire' | 'after-hire' | 'inspecting';
  onClose: () => void;
  // Passed the server's outcome message — distinct wording depending on
  // whether the job reopened to other applicants or died outright, so the
  // caller can actually tell the customer which one happened instead of
  // just silently closing the modal.
  onCancelled: (message: string) => void;
}

export function CancelJobModal({ visible, jobId, scenario = 'pre-hire', onClose, onCancelled }: CancelJobModalProps) {
  const fit = useButtonRowFit();
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const insets = useSafeAreaInsets();
  const reasons = scenario === 'inspecting' ? INSPECTING_REASONS : scenario === 'after-hire' ? AFTER_HIRE_REASONS : PRE_HIRE_REASONS;
  const [selectedReason, setSelectedReason] = useState<string | null>(null);
  const [otherReason, setOtherReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What cancelling now does with the visiting fee — the server decides it
  // from where the provider is (docs/MONEY_RULES_DESIGN.md §3).
  const [preview, setPreview] = useState<CancelPreview | null>(null);
  // Opens fresh: no reason picked or typed last time, and no old error.
  useEffect(() => {
    if (visible) { setSelectedReason(null); setOtherReason(''); setError(null); }
  }, [visible, jobId]);

  useEffect(() => {
    if (!visible || scenario === 'pre-hire') { setPreview(null); return; }
    let live = true;
    SkoFyApi.jobs.cancelPreview(jobId).then((p) => { if (live) setPreview(p); }).catch(() => {});
    return () => { live = false; };
  }, [visible, jobId, scenario]);

  const handleConfirm = async () => {
    if (cancelling || !selectedReason) return;
    setError(null);
    setCancelling(true);
    try {
      const finalReason = selectedReason === 'Other' ? otherReason : selectedReason;
      const result = await SkoFyApi.jobs.cancel(jobId, finalReason || 'No reason');
      // No push comes for their own cancel: its lock-screen tracker goes now.
      void clearJobTracker(jobId);
      setSelectedReason(null);
      setOtherReason('');
      onCancelled(result?.message ?? 'Job cancelled.');
    } catch (err: any) {
      setError(err?.message ?? 'Failed to cancel this job. Please try again.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Popup closeOn={cancelling ? 'none' : 'back'} statusBarTranslucent navigationBarTranslucent visible={visible} transparent animationType="slide" onClose={onClose}>
      <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding" automaticOffset>
        <View style={[styles.reasonModalContainer, { paddingBottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 40 : 24) + 12 }]}>
          <View style={styles.modalIndicator} />
          <ThemedText style={styles.modalTitle}>
            {scenario === 'pre-hire' ? 'Cancel Job Posting' : 'Cancel Booking'}
          </ThemedText>
          <ThemedText style={styles.modalSubtitle}>Please select a reason for cancelling</ThemedText>

          {/* The middle scrolls on a small phone; the title and the buttons stay put. */}
          <ScrollView style={styles.body} bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {scenario !== 'pre-hire' && preview && (
            <View style={[styles.warningBanner, preview.provider_gets > 0 && styles.warningBannerStrong]}>
              <AlertTriangle size={16} color={preview.provider_gets > 0 ? '#DC2626' : '#D97706'} />
              <View style={{ flex: 1 }}>
                <ThemedText style={[styles.warningText, preview.provider_gets > 0 && styles.warningTextStrong]}>
                  {preview.explanation}
                </ThemedText>
                {(preview.provider_gets > 0 || preview.you_get_back > 0) && (
                  <ThemedText style={[styles.warningText, { marginTop: 4, fontFamily: Fonts.poppinsSemiBold }]}>
                    Cancel now: ${preview.you_get_back.toFixed(2)} back to you
                    {preview.provider_gets > 0 ? `, $${preview.provider_gets.toFixed(2)} to the provider for the trip` : ''}.
                    {preview.credit > 0 ? ` Plus a $${preview.credit.toFixed(2)} credit from us.` : ''}
                  </ThemedText>
                )}
              </View>
            </View>
          )}

          <View style={styles.reasonsList}>
            {reasons.map((reason) => (
              <TouchableOpacity
                key={reason}
                style={[styles.reasonItem, selectedReason === reason && styles.reasonItemSelected]}
                onPress={() => setSelectedReason(reason)}
              >
                <View style={[styles.reasonRadio, selectedReason === reason && styles.reasonRadioSelected]}>
                  {selectedReason === reason && <View style={styles.reasonRadioInner} />}
                </View>
                <ThemedText style={[styles.reasonText, selectedReason === reason && styles.reasonTextSelected]}>
                  {reason}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>

          {selectedReason === 'Other' && (
            <TextInput
              style={styles.otherInput}
              placeholder="Please specify your reason..."
              placeholderTextColor="#9CA3AF"
              multiline
              value={otherReason}
              onChangeText={setOtherReason}
            />
          )}

          {error && <ThemedText style={styles.errorText}>{error}</ThemedText>}
          </ScrollView>

          <View style={[styles.modalFooter, fit.row]}>
            <TouchableOpacity style={[styles.modalCloseBtn, fit.button]} onPress={onClose}>
              <ThemedText onTextLayout={fit.onLabelLayout} style={styles.modalCloseBtnText}>Go Back</ThemedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[[
                styles.confirmCancelBtn,
                (!selectedReason || cancelling || (selectedReason === 'Other' && !otherReason.trim())) && { opacity: 0.5 },
              ], fit.button]}
              disabled={!selectedReason || (selectedReason === 'Other' && !otherReason.trim()) || cancelling}
              onPress={handleConfirm}
            >
              <ThemedText onTextLayout={fit.onLabelLayout} style={styles.confirmCancelBtnText}>
                {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
              </ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Popup>
  );
}

function makeStyles(t: typeof Colors.light) {
  return StyleSheet.create({
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'flex-end',
    },
    reasonModalContainer: {
      backgroundColor: t.modalBackground,
      borderTopLeftRadius: 32,
      borderTopRightRadius: 32,
      padding: 24,
      paddingBottom: Platform.OS === 'ios' ? 40 : 24,
      maxHeight: '92%',
    },
    body: {
      flexGrow: 0,
      flexShrink: 1,
    },
    modalIndicator: {
      width: 40,
      height: 4,
      backgroundColor: t.inputFilled,
      borderRadius: 2,
      alignSelf: 'center',
      marginBottom: 20,
    },
    modalTitle: {
      fontSize: 20, lineHeight: 25,
      fontFamily: Fonts.poppinsBold,
      color: t.textPrimary,
    },
    modalSubtitle: {
      fontSize: 14, lineHeight: 18,
      fontFamily: Fonts.poppins,
      color: t.textSecondary,
      marginTop: 4,
      marginBottom: 24,
    },
    warningBanner: {
      // Never squeezed by the reasons below it when the sheet is full.
      flexShrink: 0,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      backgroundColor: '#FFFBEB',
      borderWidth: 1,
      borderColor: '#FDE68A',
      borderRadius: 12,
      padding: 12,
      marginBottom: 16,
    },
    // No flex here: the text sits in a column, where flex: 1 made it share
    // the column's height instead of taking its own, and on a full sheet that
    // squashed it to a sliver (only the tops of the letters showed).
    warningText: {
      fontSize: 13,
      fontFamily: Fonts.poppins,
      color: '#92400E',
      lineHeight: 18,
    },
    warningBannerStrong: {
      backgroundColor: '#FEF2F2',
      borderColor: '#FECACA',
    },
    warningTextStrong: {
      color: '#991B1B',
    },
    reasonsList: {
      gap: 12,
    },
    reasonItem: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderRadius: 12,
      backgroundColor: t.surface,
      borderWidth: 1,
      borderColor: t.inputFilled,
    },
    reasonItemSelected: {
      backgroundColor: '#FFFBEB',
      borderColor: '#FFCE48',
    },
    reasonRadio: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: t.border,
      justifyContent: 'center',
      alignItems: 'center',
      marginRight: 12,
    },
    reasonRadioSelected: {
      borderColor: '#FFCE48',
    },
    reasonRadioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: '#FFCE48',
    },
    reasonText: {
      fontSize: 15, lineHeight: 19,
      fontFamily: Fonts.poppinsSemiBold,
      color: t.textPrimary,
    },
    reasonTextSelected: {
      color: t.textPrimary,
      fontFamily: Fonts.poppinsBold,
    },
    otherInput: {
      backgroundColor: t.surface,
      borderRadius: 12,
      padding: 16,
      marginTop: 12,
      fontSize: 14, lineHeight: 18,
      fontFamily: Fonts.poppins,
      color: t.textPrimary,
      minHeight: 100,
      textAlignVertical: 'top',
      borderWidth: 1,
      borderColor: t.inputFilled,
    },
    errorText: {
      color: '#EF4444',
      fontSize: 13, lineHeight: 17,
      fontFamily: Fonts.poppinsSemiBold,
      marginTop: 12,
      textAlign: 'center',
    },
    modalFooter: {
      flexDirection: 'row',
      gap: 16,
      marginTop: 24,
    },
    modalCloseBtn: {
      flex: 1,
      height: 56,
      borderRadius: 28,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: t.inputFilled,
    },
    modalCloseBtnText: {
      fontSize: 16, lineHeight: 20,
      fontFamily: Fonts.poppinsBold,
      color: t.textSecondary,
    },
    confirmCancelBtn: {
      flex: 2,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#EF4444',
      justifyContent: 'center',
      alignItems: 'center',
      shadowColor: '#EF4444',
      shadowOpacity: 0.2,
      shadowRadius: 10,
      elevation: 4,
    },
    confirmCancelBtnText: {
      fontSize: 16, lineHeight: 20,
      fontFamily: Fonts.poppinsBold,
      color: '#fff',
    },
  });
}
