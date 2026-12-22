import { useAppAlert } from '@/components/app-alert';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors, Fonts } from '@/constants/theme';
import { usePostRequirement } from '@/context/PostRequirementContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SkoFyApi } from '@/services/api';
import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { usePhotoPicker } from '@/components/photo-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, TextInput } from '@/components/scaled-text';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import { fitBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import { useKeyboardVisible } from '@/hooks/use-keyboard-visible';
import AnimatedLogoMark from '@/components/animated-logo-mark';

// The most a job's upload takes (POST /jobs/upload-media keeps the first 10)
// — more were dropped there without a word.
const MAX_PHOTOS = 10;

interface AiResult {
  problem_summary: string;
  profession: string;
  skills: string[];
  urgency: string;
}

export default function DescribeProblemScreen() {
  const bottomInset = useBottomInset();
  // Content scrolls below the status bar, never under the clock.
  const topInset = useSafeAreaInsets().top;
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const appAlert = useAppAlert();
  // Camera or gallery for photos, in the app's own popup (components/photo-picker.tsx).
  const photoPicker = usePhotoPicker();
  const { data, updateData, startNew } = usePostRequirement();
  const params = useLocalSearchParams<{ selectedAddress?: string; lat?: string; lng?: string; profession?: string }>();

  const [analyzing, setAnalyzing] = useState(false);
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // While typing, the two big buttons step aside for a slim bar (Done,
  // Analyze) and the description box is scrolled up into view, so the
  // keyboard and the footer no longer cover half of it.
  const typing = useKeyboardVisible();
  const scrollRef = useRef<ScrollView>(null);
  const boxY = useRef(0);        // the photos-and-words box, within the page
  const inputY = useRef(0);      // the words, within the box
  const showResult = useRef(false);
  useEffect(() => {
    if (!typing) return;
    const id = setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, boxY.current + inputY.current - 12), animated: true }), 60);
    return () => clearTimeout(id);
  }, [typing]);
  // What the AI found (or why it couldn't), brought into view once it's drawn.
  const revealAt = (y: number) => {
    if (!showResult.current) return;
    showResult.current = false;
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true }), 120);
  };

  useEffect(() => {
    const updates: Partial<Parameters<typeof updateData>[0]> = {};
    if (params.selectedAddress) {
      updates.address = params.selectedAddress;
      updates.lat = params.lat ? parseFloat(params.lat) : null;
      updates.lng = params.lng ? parseFloat(params.lng) : null;
    }
    if (params.profession) {
      updates.profession = params.profession;
    }
    // Every way in (home, voice, the + button) starts a new post: an earlier
    // one backed out of mustn't carry its photos, words or skills into this
    // one — its skills could belong to another profession.
    startNew(updates);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Photos only: taken now or from the gallery, shrunk to send quickly. The AI
  // reads photos, not video — videos were slow to upload and told it nothing.
  const room = MAX_PHOTOS - data.media.length;
  const pickPhotos = async () => {
    if (room <= 0) return;
    const picked = await photoPicker.pickPhotos({ title: 'Add Photos', multiple: room });
    if (picked.length) {
      const added = picked.slice(0, room).map((p) => ({ uri: p.uri, type: 'image' as const }));
      updateData({ media: [...data.media, ...added], problemSummary: '' });
      setAiResult(null); // Reset AI result when new media added
    }
  };

  const removeMedia = (index: number) => {
    const updated = [...data.media];
    updated.splice(index, 1);
    updateData({ media: updated, problemSummary: '' });
    setAiResult(null);
  };

  const handleAnalyze = async () => {
    const images = data.media.filter(m => m.type === 'image');
    if (images.length === 0 && !data.description.trim()) {
      setAiError('Please upload at least one photo or describe your problem.');
      return;
    }

    // Analyzing closes the keyboard: the answer comes up below the box.
    Keyboard.dismiss();
    showResult.current = true;
    setAnalyzing(true);
    setAiError(null);
    setAiResult(null);

    try {
      const base64Images: string[] = [];
      for (const img of images.slice(0, 2)) {
        // Resize to max 512px — reduces tokens ~4-8x vs full-res, cuts cost significantly
        const resized = await ImageManipulator.manipulateAsync(
          img.uri,
          [{ resize: { width: 512 } }],
          { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
        );
        // expo-file-system 19's File API — the old readAsStringAsync /
        // EncodingType throw at runtime in this version, which made every
        // analysis with a photo fail.
        const b64 = await new File(resized.uri).base64();
        base64Images.push(b64);
      }

      const result = await SkoFyApi.ai.analyzeProblem(base64Images, data.description);
      setAiResult(result);

      // Pre-fill context so step2 starts with AI suggestions. An empty
      // profession means the suggestion wasn't in the catalogue — keep
      // whatever is selected and let the customer choose.
      updateData({
        problemSummary: result.problem_summary ?? '',
        ...(result.profession ? {
          profession: result.profession, skills: [], skill_id: null, skill_ids: [],
          aiSkills: result.skills ?? [], aiSkillsPending: true,
        } : {}),
        jobType: result.urgency === 'Urgent' ? 'Urgent' : 'Normal',
        // Work that can be done remotely starts as Remote (no address, no
        // distance limit); the customer can still switch on the summary.
        startOnline: result.venue === 'ONLINE',
      });
    } catch (e: any) {
      // By the error's code (services/api.ts), not its wording: the wording
      // never said "Network", so a dropped connection read as "AI failed".
      const code = e?.error_code as string | undefined;
      if (code === 'NETWORK_ERROR' || code === 'TIMEOUT' || code === 'INVALID_RESPONSE') {
        setAiError(e.message);
      } else if (code === 'SESSION_EXPIRED') {
        setAiError('Please sign in again to use AI analysis.');
      } else if (code === 'RATE_LIMITED') {
        setAiError("You've analysed a lot just now — wait a minute, or continue without it.");
      } else {
        setAiError(e?.error_code ? `${e.message} You can still continue without it.`
          : 'AI analysis failed. You can still continue without it.');
      }
    } finally {
      setAnalyzing(false);
    }
  };


  const canAnalyze = data.media.filter(m => m.type === 'image').length > 0 || data.description.trim().length > 0;
  // The location-required check moved to the summary screen (the last
  // step) — it now depends on which service mode gets chosen there
  // (On-site needs one, Remote doesn't), which isn't decided yet here.
  const canContinue = data.description.trim().length > 0 || data.media.length > 0 || aiResult !== null;

  useFocusEffect(
    useCallback(() => {
      const backAction = () => {
        router.canGoBack() ? router.back() : router.replace('/(tabs)/home');
        return true;
      };
      const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
      return () => backHandler.remove();
    }, [])
  );

  return (
    <ThemedView style={[styles.container, { paddingTop: topInset }]}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1 }}
      >
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

          {/* Header */}
          {/* Typing: the logo and the big title shrink to one line beside
              Back, so the box has the room. Back in full once it closes. */}
          <View style={[styles.header, typing && styles.headerTyping]}>
            <TouchableOpacity style={styles.backButton} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}>
              <ArrowLeft size={24} color={themeColors.text} />
            </TouchableOpacity>
            {typing ? (
              <Animated.View entering={FadeIn.duration(160)}>
                <ThemedText style={styles.titleTyping} numberOfLines={1}>Describe Your Problem</ThemedText>
              </Animated.View>
            ) : (
              <AnimatedLogoMark size={60} />
            )}
          </View>

          {/* Title */}
          {!typing && (
            <Animated.View entering={FadeInUp.duration(200)} style={styles.titleSection}>
              <ThemedText style={styles.title}>Describe Your Problem</ThemedText>
              <ThemedText style={styles.subtitle}>Upload photos – AI will identify the problem and suggest the right professional.</ThemedText>
            </Animated.View>
          )}

          {/* Whether this is On-site or Remote is decided later, as the
              last step before posting — not here. If a location was
              already picked from Home, show it for context; it's just
              informational at this point. */}
          {data.address ? (
            <Animated.View entering={FadeInUp.delay(260)} style={styles.locationBadgeContainer}>
              <View style={styles.locationBadge}>
                <MapPin size={14} color="#111827" fill="#FFCE48" />
                <ThemedText style={styles.locationBadgeText} numberOfLines={1}>{data.address}</ThemedText>
              </View>
            </Animated.View>
          ) : null}

          {/* Media Upload */}
          <Animated.View entering={FadeInUp.delay(400)} style={styles.mediaContainer}
            onLayout={(e) => { boxY.current = e.nativeEvent.layout.y; }}>
            <TouchableOpacity style={[styles.photoCard, room <= 0 && { opacity: 0.6 }]} onPress={pickPhotos}
              activeOpacity={0.8} disabled={room <= 0}>
              <View style={[styles.iconCircle, { backgroundColor: '#FFF8E1' }]}>
                <Camera size={24} color="#111827" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText style={styles.photoLabel}>
                  {room <= 0 ? `${MAX_PHOTOS} photos added`
                    : data.media.length > 0 ? `Add more photos · ${data.media.length} added` : 'Add photos'}
                </ThemedText>
                {/* handleAnalyze sends the first two (cost) — said, so nobody expects more read. */}
                <ThemedText style={styles.photoHint}>
                  {room <= 0 ? `That’s the most a job can have — remove one to add another.`
                    : `Take one or choose from your gallery, up to ${MAX_PHOTOS}. AI looks at the first 2.`}
                </ThemedText>
              </View>
              {room > 0 && <ChevronRight size={20} color={themeColors.textMuted} />}
            </TouchableOpacity>

            {data.media.length > 0 && (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mediaPreviewList}>
                {data.media.map((item, index) => (
                  <View key={index} style={styles.previewCard}>
                    <Image source={{ uri: item.uri }} style={styles.previewImage} contentFit="cover" />
                    <TouchableOpacity style={styles.removeMediaButton} onPress={() => removeMedia(index)}>
                      <X size={12} color="#FFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}

            <View style={styles.inputWrapper} onLayout={(e) => { inputY.current = e.nativeEvent.layout.y; }}>
              <TextInput
                style={styles.textInput}
                placeholder="Describe the issue in your own words (optional)"
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={4}
                value={data.description}
                onChangeText={(text) => { updateData({ description: text, problemSummary: '' }); setAiResult(null); }}
                textAlignVertical="top"
              />
            </View>
          </Animated.View>

          {/* AI Error */}
          {aiError && (
            <Animated.View entering={FadeIn} style={styles.errorBox} onLayout={(e) => revealAt(e.nativeEvent.layout.y)}>
              <ThemedText style={styles.errorText}>{aiError}</ThemedText>
            </Animated.View>
          )}

          {/* AI Result Card */}
          {aiResult && (
            <Animated.View entering={FadeIn} style={styles.aiResultCard} onLayout={(e) => revealAt(e.nativeEvent.layout.y)}>
              <View style={styles.aiResultHeader}>
                <View style={styles.aiResultBadge}>
                  <Sparkles size={14} color="#000" />
                  <Text style={styles.aiResultBadgeText}>AI Analysis</Text>
                </View>
                <View style={[
                  styles.urgencyBadge,
                  { backgroundColor: aiResult.urgency === 'Urgent' ? '#FEF2F2' : '#F0FDF4' }
                ]}>
                  <Text style={[
                    styles.urgencyText,
                    { color: aiResult.urgency === 'Urgent' ? '#EF4444' : '#10B981' }
                  ]}>
                    {aiResult.urgency}
                  </Text>
                </View>
              </View>

              <ThemedText style={styles.problemSummary}>{aiResult.problem_summary}</ThemedText>

              <View style={styles.aiResultRow}>
                <View style={styles.aiResultItem}>
                  <ThemedText style={styles.aiResultLabel}>Suggested Professional</ThemedText>
                  <View style={styles.professionChip}>
                    <CheckCircle2 size={14} color="#10B981" />
                    <ThemedText style={styles.professionChipText}>{aiResult.profession}</ThemedText>
                  </View>
                </View>
              </View>

              <View>
                <ThemedText style={styles.aiResultLabel}>Suggested Skills</ThemedText>
                <View style={styles.skillsRow}>
                  {aiResult.skills.map((skill, i) => (
                    <View key={i} style={styles.skillChip}>
                      <Text style={styles.skillChipText}>{skill}</Text>
                    </View>
                  ))}
                </View>
              </View>

              <ThemedText style={styles.aiResultHint}>
                These suggestions are pre-filled in the next step. You can change them.
              </ThemedText>
            </Animated.View>
          )}
        </ScrollView>

        {/* Typing: a slim bar on the keyboard — Done closes it; Analyze
            (once there's something to read) closes it and reads. */}
        {typing && (
          <Animated.View entering={FadeIn.duration(160)} style={styles.typingBar}>
            <TouchableOpacity style={styles.doneButton} onPress={() => Keyboard.dismiss()} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Done typing">
              <ChevronDown size={18} color={themeColors.textPrimary} />
              <ThemedText style={styles.doneText}>Done</ThemedText>
            </TouchableOpacity>
            {!aiResult && (
              <TouchableOpacity
                style={[styles.analyzePill, canAnalyze ? { backgroundColor: themeColors.brand } : styles.continueButtonOff]}
                onPress={handleAnalyze}
                disabled={!canAnalyze || analyzing}
                accessibilityRole="button"
                accessibilityLabel="Analyze with AI"
                accessibilityState={{ disabled: !canAnalyze || analyzing, busy: analyzing }}
              >
                <Sparkles size={16} color={canAnalyze ? '#000' : themeColors.textMuted} />
                <ThemedText style={[styles.analyzePillText, !canAnalyze && { color: themeColors.textMuted }]}>Analyze with AI</ThemedText>
              </TouchableOpacity>
            )}
          </Animated.View>
        )}

        {/* Footer — both ways on, in reach once the keyboard is closed:
            Analyze with AI, or Continue without it (they choose the
            professional on the next step). Once analysed: Continue. */}
        {!typing && (
        <Animated.View entering={FadeIn.duration(180)} style={fitBottom(styles.footer, bottomInset)}>
          {aiResult ? (
            <TouchableOpacity
              style={[styles.continueButton, { backgroundColor: themeColors.brand }]}
              onPress={() => router.replace('/post-requirement/step2')}
              accessibilityRole="button"
            >
              <ThemedText style={styles.continueButtonText}>Continue</ThemedText>
              <ChevronRight size={20} color="#000" />
            </TouchableOpacity>
          ) : (
            <>
              <View style={styles.footerRow}>
                <TouchableOpacity
                  style={[styles.continueButton, styles.rowButtonMain, canAnalyze
                    ? { backgroundColor: themeColors.brand }
                    : styles.continueButtonOff]}
                  onPress={handleAnalyze}
                  disabled={!canAnalyze || analyzing}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canAnalyze || analyzing, busy: analyzing }}
                >
                  {analyzing ? <ActivityIndicator size="small" color="#000" />
                    : <Sparkles size={18} color={canAnalyze ? '#000' : themeColors.textMuted} />}
                  <ThemedText numberOfLines={1} style={[styles.rowButtonText, !canAnalyze && { color: themeColors.textMuted }]}>
                    {analyzing ? 'Analyzing…' : 'Analyze with AI'}
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.continueButton, styles.rowButtonSide,
                    { backgroundColor: themeColors.card, borderColor: themeColors.border },
                    (!canContinue || analyzing) && { opacity: 0.45 }]}
                  onPress={() => router.replace('/post-requirement/step2')}
                  disabled={!canContinue || analyzing}
                  accessibilityRole="button"
                  accessibilityLabel="Continue without AI"
                  accessibilityState={{ disabled: !canContinue || analyzing }}
                >
                  <ThemedText numberOfLines={1} style={[styles.rowButtonText, { color: themeColors.textPrimary }]}>Continue</ThemedText>
                  <ChevronRight size={18} color={themeColors.textPrimary} />
                </TouchableOpacity>
              </View>
              {!canContinue && (
                <ThemedText style={styles.footerHint}>Add a photo or a few words to get started</ThemedText>
              )}
            </>
          )}
        </Animated.View>
        )}
      </KeyboardAvoidingView>
      {appAlert.element}
      {photoPicker.element}

    </ThemedView>
  );
}

function makeStyles(t: typeof Colors.light) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: t.card },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 120,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 40,
  },
  backButton: { position: 'absolute', left: 0, padding: 8 },
  headerTyping: { minHeight: 40, marginBottom: 16 },
  titleTyping: { fontSize: 17, lineHeight: 24, fontFamily: Fonts.poppinsBold, color: t.textPrimary, paddingHorizontal: 44 },
  titleSection: { alignItems: 'center', marginBottom: 32 },
  // Its own line height: the default one is shorter than this size, and
  // Android cut off the tops of the letters.
  title: { fontSize: 26, lineHeight: 36, fontFamily: Fonts.poppinsBold, color: t.textPrimary, textAlign: 'center' },
  subtitle: {
    fontSize: 14,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  locationBadgeContainer: { alignItems: 'center', marginBottom: 24 },
  locationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FEF3C7',
    gap: 8,
  },
  locationBadgeText: { fontSize: 13, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
  mediaContainer: {
    backgroundColor: t.card,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#FFCE48',
    borderStyle: 'dashed',
    marginBottom: 20,
  },
  // The one way in: photos (the AI reads photos, not video).
  photoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    backgroundColor: t.card,
    borderRadius: 22,
  },
  iconCircle: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  photoLabel: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
  photoHint: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: t.textSecondary },
  mediaPreviewList: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  previewCard: { width: 100, height: 100, borderRadius: 12, overflow: 'hidden', backgroundColor: t.inputFilled },
  previewImage: { width: '100%', height: '100%' },
  removeMediaButton: {
    position: 'absolute', top: 6, right: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
    width: 20, height: 20, borderRadius: 10,
    justifyContent: 'center', alignItems: 'center',
  },
  inputWrapper: { padding: 16, borderTopWidth: 1, borderTopColor: t.inputFilled },
  textInput: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.poppins, minHeight: 90, color: t.textPrimary },
  voiceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#111827',
    height: 56,
    borderRadius: 16,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#FFCE48',
  },
  voiceButtonText: { fontSize: 16, fontFamily: Fonts.poppinsBold, color: '#FFCE48' },
  analyzeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#FFCE48',
    height: 56,
    borderRadius: 16,
    marginBottom: 16,
    shadowColor: '#FFCE48',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  analyzeButtonDisabled: { backgroundColor: t.inputFilled, shadowOpacity: 0 },
  analyzeButtonText: { fontSize: 16, fontFamily: Fonts.poppinsBold, color: '#000' },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorText: { fontSize: 13, fontFamily: Fonts.poppinsSemiBold, color: '#EF4444', textAlign: 'center' },
  aiResultCard: {
    backgroundColor: t.surface,
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: t.border,
  },
  aiResultHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  aiResultBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#FFCE48', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8,
  },
  aiResultBadgeText: { fontSize: 12, fontFamily: Fonts.poppinsBold, color: '#000' },
  urgencyBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  urgencyText: { fontSize: 12, fontFamily: Fonts.poppinsBold },
  problemSummary: {
    fontSize: 14, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary,
    lineHeight: 20, marginBottom: 16,
  },
  aiResultRow: { marginBottom: 14 },
  aiResultItem: { gap: 6 },
  aiResultLabel: { fontSize: 11, fontFamily: Fonts.poppinsBold, color: t.textSecondary, textTransform: 'uppercase', marginBottom: 6 },
  professionChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#ECFDF5', paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 10, alignSelf: 'flex-start',
  },
  professionChipText: { fontSize: 14, fontFamily: Fonts.poppinsBold, color: '#065F46' },
  skillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skillChip: {
    backgroundColor: '#EFF6FF', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 8, borderWidth: 1, borderColor: '#BFDBFE',
  },
  skillChipText: { fontSize: 12, fontFamily: Fonts.poppinsSemiBold, color: '#1D4ED8' },
  aiResultHint: {
    fontSize: 11, fontFamily: Fonts.poppins, color: t.textMuted,
    marginTop: 14, textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 32 : 16,
    backgroundColor: t.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: t.borderSubtle,
  },
  footerRow: { flexDirection: 'row', gap: 10 },
  // On the keyboard while typing: slim, so the box stays in view.
  typingBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 8,
    backgroundColor: t.card,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.borderSubtle,
  },
  doneButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 4 },
  doneText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
  analyzePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    height: 40, paddingHorizontal: 16, borderRadius: 20,
  },
  analyzePillText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsBold, color: '#000' },
  // Analyze first and wider; Continue beside it, quieter — no shadow, a border.
  rowButtonMain: { flex: 1.35, paddingHorizontal: 10 },
  rowButtonSide: { flex: 1, paddingHorizontal: 10, borderWidth: 1.5, shadowOpacity: 0, elevation: 0 },
  rowButtonText: { fontSize: 15.5, lineHeight: 21, fontFamily: Fonts.poppinsBold, color: '#000' },
  continueButtonOff: { backgroundColor: t.inputFilled, shadowOpacity: 0, elevation: 0 },
  footerHint: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: t.textMuted, textAlign: 'center', paddingTop: 10 },
  continueButton: {
    height: 56, borderRadius: 16,
    flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8,
    shadowColor: '#FFCE48',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  continueButtonText: { fontSize: 18, fontFamily: Fonts.poppinsBold, color: '#000' },
}); }
