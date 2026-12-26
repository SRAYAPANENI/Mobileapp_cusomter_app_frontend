import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View, TouchableOpacity } from 'react-native';
import { TextInput } from '@/components/scaled-text';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { ThemedText } from '../themed-text';
import { Fonts } from '@/constants/theme';
import { Star, CheckCircle2, ShieldCheck, AlertTriangle, Info } from 'lucide-react-native';
import { type JobFact } from '@/services/api';
import { loadJobFacts, peekJobFacts } from '@/services/jobFacts';
import { NO_OFF_APP_ANSWER, OffAppAnswer, OffAppQuestion } from '@/components/off-app-question';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useIsFocused } from '@react-navigation/native';
import { Popup } from '@/components/popup';
export interface RatingDimensions {
  skill_rating: number;
  punctuality_rating: number;
  behaviour_rating: number;
  communication_rating: number;
}

interface RatingModalProps {
  visible: boolean;
  /** The job being rated: what Dodorez checked on it is shown above the stars. */
  jobId?: string;
  /** After a rating was submitted ("Done"). */
  onClose: () => void;
  onSubmit: (ratings: RatingDimensions, comment: string, offApp: OffAppAnswer) => Promise<void>;
  providerName: string;
  /** "Maybe later" — closes without rating. The rating is still owed, so the
   *  app reminds the customer again next time it's opened. */
  onSkip: () => void;
  /** Offered after rating: tip the provider (§11). */
  onTip?: () => void;
}

const DIMENSIONS: { key: keyof RatingDimensions; label: string; hint: string }[] = [
  { key: 'skill_rating', label: 'Skill Quality', hint: 'Was the work done well?' },
  { key: 'punctuality_rating', label: 'Punctuality', hint: 'Did they show up / finish on time?' },
  { key: 'behaviour_rating', label: 'Behaviour', hint: 'Professionalism and courtesy' },
  { key: 'communication_rating', label: 'Communication', hint: 'Responsiveness and clarity' },
];

// The customer's rating of a provider, whatever kind of job it was — the one
// form for tracking, the chat, Job History and the home reminder. Give it
// `key={jobId}` where it's reused for several jobs. Only the screen in view
// shows it: a popup covers everything, so a screen underneath would put a
// second one on top.
export function RatingModal({ visible, jobId, onClose, onSubmit, providerName, onSkip, onTip }: RatingModalProps) {
  const inView = useIsFocused();
  const [ratings, setRatings] = useState<RatingDimensions>({
    skill_rating: 0,
    punctuality_rating: 0,
    behaviour_rating: 0,
    communication_rating: 0,
  });
  const [comment, setComment] = useState('');
  const [offApp, setOffApp] = useState<OffAppAnswer>(NO_OFF_APP_ANSWER);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Opens fresh every time — skipped and opened again, or reused for the
  // next job: no stars, words, answer or error left from before.
  useEffect(() => {
    if (!visible) return;
    setRatings({ skill_rating: 0, punctuality_rating: 0, behaviour_rating: 0, communication_rating: 0 });
    setComment('');
    setOffApp(NO_OFF_APP_ANSWER);
    setIsSubmitted(false);
    setError(null);
  }, [visible, providerName]);

  // What Dodorez checked on this job — facts to rate by, never a rating.
  // Nothing is shown when there are none or they can't be loaded.
  // Usually fetched already by the job's screen (services/jobFacts.ts).
  const [facts, setFacts] = useState<JobFact[]>(() => peekJobFacts(jobId) ?? []);
  useEffect(() => {
    if (!visible || !jobId) return;
    let cancelled = false;
    setFacts(peekJobFacts(jobId) ?? []);
    loadJobFacts(jobId).then((f) => { if (!cancelled) setFacts(f); });
    return () => { cancelled = true; };
  }, [visible, jobId]);

  const setDimension = (key: keyof RatingDimensions, value: number) => {
    setRatings(prev => ({ ...prev, [key]: value }));
  };

  const allRated = Object.values(ratings).every(v => v > 0);

  const handleSubmit = async () => {
    if (!allRated || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(ratings, comment, offApp);
      setIsSubmitted(true);
    } catch (err: any) {
      setError(err?.message ?? 'Failed to submit rating. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Popup closeOn={submitting ? 'none' : 'back'} visible={visible && inView} transparent animationType="fade" onClose={isSubmitted ? onClose : onSkip}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding" automaticOffset>
        {!isSubmitted ? (
          <View style={styles.card}>
            {/* No slide-in: it can fix the card's height before its content is laid out.
                Taller than a small phone, or with the keyboard up: it scrolls. */}
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
            <ThemedText style={styles.title}>Rate Your Experience</ThemedText>
            <ThemedText style={styles.subtitle}>
              How was your service with {providerName}?
            </ThemedText>

            {facts.length > 0 && (
              <View style={styles.factsBox}>
                <View style={styles.factsHead}>
                  <ShieldCheck size={14} color="#047857" />
                  <ThemedText style={styles.factsTitle}>What Dodorez checked</ThemedText>
                </View>
                {facts.map((f) => (
                  <View key={f.key} style={styles.factRow}>
                    {f.tone === 'GOOD' ? <CheckCircle2 size={13} color="#16A34A" />
                      : f.tone === 'CONCERN' ? <AlertTriangle size={13} color="#B45309" />
                      : <Info size={13} color="#6B7280" />}
                    <ThemedText style={[styles.factText, f.tone === 'CONCERN' && styles.factConcern]}>{f.text}</ThemedText>
                  </View>
                ))}
                <ThemedText style={styles.factsNote}>Only you rate: the stars are yours.</ThemedText>
              </View>
            )}

            {DIMENSIONS.map(dim => (
              <View key={dim.key} style={styles.dimensionRow}>
                <View style={{ marginBottom: 8 }}>
                  <ThemedText style={styles.dimensionLabel}>{dim.label}</ThemedText>
                  <ThemedText style={styles.dimensionHint}>{dim.hint}</ThemedText>
                </View>
                <View style={styles.starsContainer}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <TouchableOpacity
                      key={star}
                      onPress={() => setDimension(dim.key, star)}
                      style={styles.starTouch}
                      accessibilityRole="button"
                      accessibilityLabel={`${dim.label} ${star} star${star > 1 ? 's' : ''}`}
                      accessibilityState={{ selected: star <= ratings[dim.key] }}
                    >
                      <Star
                        size={26}
                        color={star <= ratings[dim.key] ? '#FFCE48' : '#D1D5DB'}
                        fill={star <= ratings[dim.key] ? '#FFCE48' : 'none'}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}

            <TextInput
              style={styles.input}
              placeholder="Tell us more about the service (optional)"
              placeholderTextColor="#9CA3AF"
              multiline
              numberOfLines={4}
              value={comment}
              onChangeText={setComment}
            />

            <OffAppQuestion providerName={providerName} value={offApp} onChange={setOffApp} />

            {error && (
              <ThemedText style={styles.errorText}>{error}</ThemedText>
            )}

            {!allRated && (
              <ThemedText style={styles.hintText}>Rate all 4 categories to submit</ThemedText>
            )}

            <TouchableOpacity
              style={[styles.submitButton, (!allRated || submitting) && styles.disabledButton]}
              onPress={handleSubmit}
              disabled={!allRated || submitting}
            >
              <ThemedText style={[styles.submitButtonText, (!allRated || submitting) && styles.disabledButtonText]}>
                {submitting ? 'Submitting...' : 'Submit Rating'}
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity style={styles.skipButton} onPress={onSkip} disabled={submitting}>
              <ThemedText style={styles.skipButtonText}>Maybe later</ThemedText>
            </TouchableOpacity>
            </ScrollView>
          </View>
        ) : (
          <Animated.View entering={FadeIn.duration(200)} style={styles.successCard}>
            <View style={styles.successIconContainer}>
              <CheckCircle2 size={60} color="#10B981" />
            </View>
            <ThemedText style={styles.successTitle}>Thank You!</ThemedText>
            <ThemedText style={styles.successSubtitle}>
              Your rating helps us improve our services and recognize good work.
            </ThemedText>
            {onTip && (
              <TouchableOpacity style={[styles.submitButton, styles.tipButton]} onPress={onTip}>
                <ThemedText style={[styles.submitButtonText, styles.tipButtonText]}>Tip {providerName}</ThemedText>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.submitButton} onPress={onClose}>
              <ThemedText style={styles.submitButtonText}>Done</ThemedText>
            </TouchableOpacity>
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </Popup>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 32,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    maxHeight: '100%',
    alignItems: 'center',
  },
  scroll: { width: '100%', flexGrow: 0 },
  scrollContent: { alignItems: 'center' },
  title: {
    fontSize: 24, lineHeight: 30,
    fontFamily: Fonts.poppinsBold,
    color: '#111827',
    marginTop: 0,
  },
  subtitle: {
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 20,
  },
  factsBox: {
    width: '100%',
    backgroundColor: '#F0FDF4',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
    gap: 4,
  },
  factsHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  factsTitle: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#047857' },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  factText: { flexShrink: 1, fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.poppins, color: '#111827' },
  factConcern: { color: '#B45309', fontFamily: Fonts.poppinsSemiBold },
  factsNote: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, color: '#6B7280', marginTop: 4 },
  dimensionRow: {
    width: '100%',
    marginBottom: 12,
  },
  dimensionLabel: {
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#111827',
  },
  dimensionHint: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppins,
    color: '#9CA3AF',
    marginTop: 1,
  },
  starsContainer: {
    flexDirection: 'row',
    gap: 4,
  },
  starTouch: {
    padding: 2,
  },
  input: {
    width: '100%',
    backgroundColor: '#F3F4F6',
    borderRadius: 16,
    padding: 16,
    minHeight: 80,
    textAlignVertical: 'top',
    fontFamily: Fonts.poppins,
    fontSize: 14, lineHeight: 18,
    color: '#111827',
    marginTop: 8,
    marginBottom: 16,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 13, lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
    textAlign: 'center',
    marginBottom: 12,
  },
  submitButton: {
    backgroundColor: '#111827',
    width: '100%',
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
  },
  tipButton: {
    backgroundColor: '#FFCE48',
    marginBottom: 10,
  },
  tipButtonText: {
    color: '#111827',
  },
  disabledButton: {
    backgroundColor: '#E5E7EB',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16, lineHeight: 20,
    fontFamily: Fonts.poppinsBold,
  },
  disabledButtonText: {
    color: '#9CA3AF',
  },
  skipButton: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    marginTop: 4,
  },
  skipButtonText: {
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#6B7280',
  },
  hintText: {
    fontSize: 12, lineHeight: 16,
    fontFamily: Fonts.poppins,
    color: '#F59E0B',
    marginBottom: 8,
    textAlign: 'center',
  },
  successCard: {
    backgroundColor: '#fff',
    borderRadius: 32,
    padding: 32,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  successIconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#F0FDF4',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  successTitle: {
    fontSize: 22, lineHeight: 28,
    fontFamily: Fonts.poppinsBold,
    color: '#111827',
    marginBottom: 12,
  },
  successSubtitle: {
    fontSize: 14,
    fontFamily: Fonts.poppins,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
});
