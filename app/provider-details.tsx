import { AppAlert, useAppAlert } from '@/components/app-alert';
import { OfflineScreen, useOfflinePage } from '@/components/offline-gate';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ProfessionIcon } from '@/components/profession-icon';
import { SkoFyApi } from '@/services/api';
import { NAME_AFTER_HIRING, providerInitial, providerShortTitle, providerTitle, isNameHidden } from '@/services/providerName';
import { useHireFlow } from '@/hooks/use-hire-flow';
import { BookingCheckout } from '@/components/booking-checkout';
import { useJobEvents } from '@/hooks/use-job-events';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Video, ResizeMode } from 'expo-av';
import {
  Award,
  ChevronLeft,
  CloudOff,
  RefreshCw,
  Clock,
  Layers,
  MapPin,
  Play,
  ShieldCheck,
  Star,
  Trophy,
  Wallet,
  X,
  Maximize2,
} from 'lucide-react-native';
import React, { useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeInUp,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePullRefresh } from '@/hooks/use-pull-refresh';

import { Popup } from '@/components/popup';
const { width } = Dimensions.get('window');

type WorkProofItem = { id: string; type: 'image' | 'video'; url: string; thumbnail: string; skill: string };
type ReviewItem = {
  id: string;
  customer: string;
  date: string;
  rating: number;
  comment: string | null;
  metrics: { skill: number; punctuality: number; behaviour: number; communication: number };
};
type JobHistoryItem = {
  job_id: string;
  title: string;
  status: string;
  created_at: string | null;
  overall_rating: number | null;
  skill_rating: number | null;
  punctuality_rating: number | null;
  behaviour_rating: number | null;
  communication_rating: number | null;
  review_comment: string | null;
};

function formatMemberSince(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export default function ProviderDetailsScreen() {
  const { id, providerId, jobId, skillMatch, distance, viewOnly } = useLocalSearchParams<{
    id: string; providerId?: string; jobId?: string; skillMatch?: string; distance?: string; viewOnly?: string;
  }>();
  const isViewOnly = viewOnly === 'true';
  const appAlert = useAppAlert();

  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'About' | 'Work Proof' | 'Reviews'>('About');

  // Live: this applicant withdrew (or the list changed) while their profile
  // is open — told at once and taken back to the list, not left to tap Hire.
  const leftNoticeShown = useRef(false);
  useJobEvents(isViewOnly || !id ? undefined : jobId, (type) => {
    if (type !== 'applicants_changed' || leftNoticeShown.current) return;
    SkoFyApi.jobs.get(jobId!).then((job: any) => {
      const now = (job?.applicants ?? []).find((a: any) => a.application_id === id && a.status !== 'WITHDRAWN');
      // Still here — and still them: a business can change who it would send.
      setUnavailable(!!now?.unavailable);
      const changed = !!now && !!providerId && now.provider_id !== providerId;
      if ((now && !changed) || leftNoticeShown.current) return;
      leftNoticeShown.current = true;
      appAlert.show('info', changed ? 'A different person' : 'No longer available',
        changed ? 'This business would send someone else now — see who in your applicants.'
          : 'This applicant has withdrawn — choose someone else.',
        undefined, undefined, () => router.back());
    }).catch(() => {});
  });

  const [profile, setProfile] = useState<any>(null);
  const [workProof, setWorkProof] = useState<WorkProofItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [jobHistory, setJobHistory] = useState<JobHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // The job's real inspection_fee — bidding is retired, so there's no
  // "quoted price" from this provider anymore, only the (often $0)
  // inspection fee set when the job was posted. Fetched from the job
  // itself rather than trusted from a nav param.
  // A stale notification/cached list can land here for a job that's already
  // moved on elsewhere (hired someone else, cancelled, completed) — jobData
  // was already being fetched just for inspection_fee below, but its status
  // was never checked, so Hire stayed tappable and threw a raw backend error
  // instead of a clear message. Same fix as applicants.tsx.
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  // How the job is priced: quoted work is priced by the invoice after the
  // inspection, so the hourly rate isn't what it costs.
  const [jobUnit, setJobUnit] = useState<string | null>(null);
  // Priced up front (per hour/day/night): hiring books and pays the total.
  const [paysUpfront, setPaysUpfront] = useState(false);
  // Booked on another job at this one's time: not hireable until they're free.
  const [unavailable, setUnavailable] = useState(false);
  // Online work: no visit, so no visiting fee — neither shown nor charged.
  const [jobOnline, setJobOnline] = useState(false);
  // On this job's applicants list: the visiting fee hiring them charges, and
  // the business they'd come for. A business's fee and prices are its owner's
  // — this profile is its member's, whose own rates aren't what's paid.
  const [applied, setApplied] = useState<{ visitingFee: number | null; businessName: string | null } | null>(null);
  const forBusiness = applied?.businessName ?? null;
  const hireFlow = useHireFlow(jobId, paysUpfront, jobOnline);
  const NOT_HIREABLE_STATUSES = ['COMPLETED', 'CANCELLED', 'DISPUTED', 'EXPIRED', 'ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'];

  // Bumped by "Try again" on the error screen to re-run the load below.
  const [reloadKey, setReloadKey] = useState(0);
  // A pull-down reload: keep what's shown (no full spinner, no error screen),
  // and tell the spinner at the top when it's done.
  const quietReloadRef = useRef(false);
  const reloadDoneRef = useRef<(() => void) | null>(null);
  const refreshControl = usePullRefresh(() => new Promise<void>((resolve) => {
    quietReloadRef.current = true;
    reloadDoneRef.current = resolve;
    setReloadKey((k) => k + 1);
  }));

  useEffect(() => {
    if (!providerId) {
      setLoading(false);
      setLoadError(true);
      return;
    }
    const quiet = quietReloadRef.current;
    quietReloadRef.current = false;
    if (!quiet) {
      setLoading(true);
      setLoadError(false);
    }
    (async () => {
      try {
        const [profileData, docsData, reviewsData, historyData, jobData] = await Promise.all([
          SkoFyApi.providers.getDetail(providerId),
          // No doc_type filter — providers upload work proof under either
          // WORK_PROOF or SKILL_PROOF depending on which screen they used,
          // and customers should see all of it. The backend already
          // excludes ID_PROOF regardless of what's passed here.
          SkoFyApi.providers.getDocuments(providerId),
          SkoFyApi.providers.getReviews(providerId),
          SkoFyApi.providers.getHistory(providerId).catch(() => []),
          jobId ? SkoFyApi.jobs.get(jobId).catch(() => null) : Promise.resolve(null),
        ]);
        setProfile(profileData);
        setJobStatus((jobData as any)?.status ?? null);
        const applicant = ((jobData as any)?.applicants ?? []).find((a: any) => a.application_id === id);
        setUnavailable(!!applicant?.unavailable);
        setApplied(applicant ? { visitingFee: applicant.visiting_fee ?? null, businessName: applicant.business_name ?? null } : null);
        setJobUnit((jobData as any)?.shape?.pricing_unit ?? null);
        setPaysUpfront(((jobData as any)?.steps ?? []).includes('PAY_UPFRONT'));
        setJobOnline(((jobData as any)?.shape?.venue
          ?? ((jobData as any)?.service_mode === 'REMOTE' ? 'ONLINE' : null)) === 'ONLINE');
        setWorkProof((Array.isArray(docsData) ? docsData : []).map((d: any) => ({
          id: d.id,
          type: d.media_type === 'VIDEO' ? 'video' : 'image',
          url: d.media_url,
          thumbnail: d.media_url,
          skill: d.skill_name ?? 'Work',
        })));
        setReviews((Array.isArray(reviewsData) ? reviewsData : []).map((r: any) => ({
          id: r.id,
          customer: r.customer_name,
          date: formatMemberSince(r.created_at),
          rating: Math.round(r.overall_rating),
          comment: r.comment,
          metrics: {
            skill: r.skill_rating,
            punctuality: r.punctuality_rating,
            behaviour: r.behaviour_rating,
            communication: r.communication_rating,
          },
        })));
        setJobHistory((Array.isArray(historyData) ? historyData : []).map((h: any) => ({
          job_id: h.job_id,
          title: h.title,
          status: h.status,
          created_at: h.created_at ?? null,
          overall_rating: h.overall_rating ?? null,
          skill_rating: h.skill_rating ?? null,
          punctuality_rating: h.punctuality_rating ?? null,
          behaviour_rating: h.behaviour_rating ?? null,
          communication_rating: h.communication_rating ?? null,
          review_comment: h.review_comment ?? null,
        })));
      } catch {
        if (!quiet) setLoadError(true);
      } finally {
        setLoading(false);
        reloadDoneRef.current?.();
        reloadDoneRef.current = null;
      }
    })();
  }, [providerId, jobId, reloadKey]);

  // Media Viewer State
  const [viewerVisible, setViewerVisible] = useState(false);
  const [selectedMedia, setSelectedMedia] = useState<WorkProofItem | null>(null);
  const videoRef = useRef<Video>(null);

  const openMedia = (item: WorkProofItem) => {
    setSelectedMedia(item);
    setViewerVisible(true);
  };

  const closeMedia = () => {
    setViewerVisible(false);
    setSelectedMedia(null);
  };

  const handleHire = async () => {
    // Defense in depth — the footer button is already hidden for these
    // statuses, but guard the action itself too in case of a stale render.
    if (jobStatus && NOT_HIREABLE_STATUSES.includes(jobStatus)) {
      appAlert.show('error', 'Cannot Hire', 'This job is no longer open for hiring.');
      return;
    }
    // The same flow as the applicants list: a job priced up front opens its
    // checkout; anything else pays the visiting fee.
    const outcome = await hireFlow.hire(id ?? '', providerId);
    // Hired: the footer stops offering Hire (it would only be refused now).
    if (outcome.hired) setJobStatus('ACCEPTED');
    else if (outcome.message) appAlert.show('error', 'Hire Failed', outcome.message);
  };

  // Offline with nothing loaded: the shared page; reloads when back online.
  const offline = useOfflinePage(!!profile, () => setReloadKey((k) => k + 1));
  if (offline) return <OfflineScreen onRetry={() => setReloadKey((k) => k + 1)} />;

  if (loading) {
    return (
      <ThemedView style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={themeColors.brand} />
      </ThemedView>
    );
  }

  if (loadError || !profile) {
    return (
      <ThemedView style={[styles.container, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.errorBackIcon} hitSlop={10}>
          <ChevronLeft size={24} color={themeColors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.errorBody}>
          <View style={styles.errorIconCircle}>
            <CloudOff size={36} color={themeColors.textSecondary} />
          </View>
          <ThemedText style={[styles.errorTitle, { color: themeColors.textPrimary }]}>
            Profile didn't load
          </ThemedText>
          <ThemedText style={[styles.errorMessage, { color: themeColors.textSecondary }]}>
            Check your internet connection and try again. If it keeps happening, this provider may no longer be available.
          </ThemedText>
        </View>

        <View style={styles.errorActions}>
          <TouchableOpacity onPress={() => setReloadKey(k => k + 1)} style={styles.errorPrimaryBtn} activeOpacity={0.85}>
            <RefreshCw size={18} color="#000" />
            <ThemedText style={styles.hireButtonText}>Try again</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.back()} style={[styles.errorSecondaryBtn, { borderColor: themeColors.border }]} activeOpacity={0.7}>
            <ThemedText style={[styles.errorSecondaryText, { color: themeColors.textPrimary }]}>Go back</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  const profession = profile.skills?.[0] ?? 'Service Provider';
  // The name is withheld until this customer hires them (server-side).
  const nameHidden = isNameHidden(profile.name);
  const PROVIDER_DATA = {
    name: providerTitle(profile.name, profession),
    profession: nameHidden ? NAME_AFTER_HIRING : profession,
    profileImage: profile.profile_image_url
      ?? `https://ui-avatars.com/api/?name=${encodeURIComponent(providerInitial(profile.name, profession))}&background=FFCE48&color=000`,
    rating: profile.avg_rating ?? 0,
    jobsCompleted: profile.jobs_completed ?? 0,
    memberSince: formatMemberSince(profile.member_since),
    skillMatch: skillMatch ? Math.round(Number(skillMatch)) : Math.round(profile.hci_score ?? 0),
    distance: distance ?? 'Nearby',
    about: profile.bio ?? 'No bio provided yet.',
    skills: profile.skills ?? [],
    // The provider's own set (or AI-suggested) rates — not a distance-tier
    // price picked by the customer anymore. null means they haven't set one
    // yet. The actual job cost is still only ever finalized by their
    // invoice after they inspect the job in person; this is just what
    // they'll charge to come out and look.
    visitingFee: applied?.visitingFee ?? (forBusiness ? null : profile.visiting_fee ?? null),
    hourlyRate: forBusiness ? null : profile.hourly_rate ?? null,
    // Their prices by skill, as they set them — "$6 + $1.50/mile", "$30/night".
    prices: (forBusiness ? [] : profile.prices ?? []) as { skill: string; text: string }[],
    isIdentityVerified: !!profile.is_identity_verified,
    // Below this HCI confidence, the score doesn't have enough signal behind
    // it to mean much yet — label the provider honestly as new rather than
    // let a low, noisy score read as "bad" (VISION.md's confidence-band idea).
    // Gated on isIdentityVerified below — "new" and "verified" are two
    // separate claims, and this field only ever describes the first.
    isNewProvider: (profile.hci_confidence ?? 0) < 40,
  };

  return (
    <ThemedView style={styles.container}>
      {/* Media Viewer Modal */}
      <Popup closeOn={selectedMedia?.type === 'video' ? 'back' : 'outside'} visible={viewerVisible} transparent animationType="fade" onClose={closeMedia}>
        <View style={styles.viewerContainer}>
          {/* Edge-to-edge: placed by the real bar heights, not fixed numbers. */}
          <TouchableOpacity style={[styles.closeViewer, { top: insets.top + 16 }]} onPress={closeMedia}>
            <X size={30} color="#fff" />
          </TouchableOpacity>

          {selectedMedia?.type === 'image' ? (
            <Image
              source={{ uri: selectedMedia.url }}
              style={styles.fullMedia}
              contentFit="contain"
            />
          ) : (
            <Video
              ref={videoRef}
              source={{ uri: selectedMedia?.url || '' }}
              style={styles.fullMedia}
              useNativeControls
              resizeMode={ResizeMode.CONTAIN}
              isLooping
              shouldPlay
            />
          )}

          <View style={[styles.viewerFooter, { bottom: 32 + insets.bottom }]}>
            <View style={styles.viewerTag}>
              <Layers size={14} color="#FFCE48" />
              <ThemedText style={styles.viewerTagText}>{selectedMedia?.skill}</ThemedText>
            </View>
          </View>
        </View>
      </Popup>

      {/* Header with Overlay */}
      <View style={styles.header}>
        {profile.profile_image_url ? (
          <Image
            source={{ uri: PROVIDER_DATA.profileImage }}
            style={styles.headerBackground}
            contentFit="cover"
          />
        ) : (
          // No photo: their trade, large, instead of a giant letter.
          <View style={[styles.headerBackground, { backgroundColor: '#1F2937', alignItems: 'center', justifyContent: 'center' }]}>
            <ProfessionIcon profession={profession} size={96} color="rgba(255,255,255,0.35)" />
          </View>
        )}
        <View style={styles.overlay} />

        <View style={styles.headerTop}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
            <ChevronLeft size={24} color="#fff" />
          </TouchableOpacity>
        </View>

        <View style={styles.profileInfo}>
          <Animated.View entering={FadeInUp.delay(200)}>
            <ThemedText style={styles.nameText}>{PROVIDER_DATA.name}</ThemedText>
            <ThemedText style={styles.professionText}>{PROVIDER_DATA.profession}</ThemedText>
            <View style={styles.ratingRow}>
              <Star size={16} color="#FFCE48" fill="#FFCE48" />
              <ThemedText style={styles.ratingText}>{PROVIDER_DATA.rating} ({PROVIDER_DATA.jobsCompleted} Jobs)</ThemedText>
              {PROVIDER_DATA.isIdentityVerified && (
                <View style={[styles.verifiedBadge, PROVIDER_DATA.isNewProvider && styles.newProviderBadge]}>
                  <ShieldCheck size={14} color={PROVIDER_DATA.isNewProvider ? '#0891B2' : '#34D399'} />
                  <ThemedText style={[styles.verifiedText, PROVIDER_DATA.isNewProvider && styles.newProviderText]}>
                    {PROVIDER_DATA.isNewProvider ? 'New Verified Provider' : 'Verified'}
                  </ThemedText>
                </View>
              )}
            </View>
          </Animated.View>
        </View>
      </View>

      <ScrollView refreshControl={refreshControl} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {/* Quick Stats */}
        <Animated.View entering={FadeInUp.delay(300)} style={styles.statsRow}>
          <View style={styles.statItem}>
            <Trophy size={18} color="#FFCE48" />
            <ThemedText style={styles.statValue}>{PROVIDER_DATA.memberSince}</ThemedText>
            <ThemedText style={styles.statLabel}>Member since</ThemedText>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Award size={18} color="#FFCE48" />
            <ThemedText style={styles.statValue}>{PROVIDER_DATA.skillMatch}%</ThemedText>
            <ThemedText style={styles.statLabel}>HCI Meter</ThemedText>
            <ThemedText style={[styles.statLabel, { fontSize: 9 }]}>Human Capital Index</ThemedText>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <MapPin size={18} color="#FFCE48" />
            <ThemedText style={styles.statValue}>{PROVIDER_DATA.distance}</ThemedText>
            <ThemedText style={styles.statLabel}>Away</ThemedText>
          </View>
        </Animated.View>

        {/* Tabs */}
        <View style={styles.tabsContainer}>
          {['About', 'Work Proof', 'Reviews'].map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, activeTab === tab && styles.activeTab]}
              onPress={() => setActiveTab(tab as any)}
            >
              <ThemedText style={[styles.tabText, activeTab === tab && styles.activeTabText]}>
                {tab}
              </ThemedText>
            </TouchableOpacity>
          ))}
        </View>

        {/* Tab Content */}
        <View style={styles.tabContent}>
          {activeTab === 'About' && (
            <Animated.View entering={FadeInDown}>
              <ThemedText style={styles.sectionTitle}>About</ThemedText>
              <ThemedText style={styles.descriptionText}>{PROVIDER_DATA.about}</ThemedText>

              <ThemedText style={[styles.sectionTitle, { marginTop: 20 }]}>Skills</ThemedText>
              <View style={styles.skillsGrid}>
                {PROVIDER_DATA.skills.map((skill: string) => (
                  <View key={skill} style={styles.skillBadge}>
                    <ThemedText style={styles.skillText}>{skill}</ThemedText>
                  </View>
                ))}
              </View>

              <ThemedText style={[styles.sectionTitle, { marginTop: 20 }]}>Pricing</ThemedText>
              {!!forBusiness && (
                <ThemedText style={styles.descriptionText}>{`${forBusiness} sets the prices for this job.`}</ThemedText>
              )}
              <View style={styles.priceRow}>
                {/* A job priced up front (a trip, nights, hours) has no visiting fee — nor does online work. */}
                {(!jobUnit || jobUnit === 'QUOTE') && !jobOnline && (
                <View style={[styles.priceCard, { flex: 1 }]}>
                  <View>
                    <ThemedText style={styles.priceValue}>
                      {PROVIDER_DATA.visitingFee != null ? `$${PROVIDER_DATA.visitingFee}` : '—'}
                    </ThemedText>
                    <ThemedText style={styles.priceLabel}>Visiting Fee</ThemedText>
                  </View>
                  <Wallet size={22} color="#9CA3AF" />
                </View>
                )}
                {/* Quoted work: the price comes on the invoice after the
                    inspection (the visiting fee counts toward it). Another
                    set-price job: its own price, not this rate. The hourly
                    rate shows for hourly work, or with no job in view. */}
                {jobUnit === 'QUOTE' ? (
                  <View style={[styles.priceCard, { flex: 1 }]}>
                    <View>
                      <ThemedText style={[styles.priceValue, { fontSize: 15, lineHeight: 21 }]}>After inspection</ThemedText>
                      <ThemedText style={styles.priceLabel}>Job price</ThemedText>
                    </View>
                    <Clock size={22} color="#9CA3AF" />
                  </View>
                ) : (!jobUnit || jobUnit === 'HOUR') && PROVIDER_DATA.hourlyRate != null ? (
                  <View style={[styles.priceCard, { flex: 1 }]}>
                    <View>
                      <ThemedText style={styles.priceValue}>${PROVIDER_DATA.hourlyRate}/hr</ThemedText>
                      <ThemedText style={styles.priceLabel}>Hourly Rate</ThemedText>
                    </View>
                    <Clock size={22} color="#9CA3AF" />
                  </View>
                ) : null}
              </View>
              {/* Each skill's price as they set it — a starting point: a job's
                  own total (its miles, its nights) shows on their application. */}
              {PROVIDER_DATA.prices.length > 0 && (
                <View style={styles.skillPrices}>
                  {PROVIDER_DATA.prices.map((p) => (
                    <View key={p.skill} style={styles.skillPriceRow}>
                      <ThemedText style={styles.skillPriceName} numberOfLines={2}>{p.skill}</ThemedText>
                      <ThemedText style={styles.skillPriceText}>{p.text}</ThemedText>
                    </View>
                  ))}
                </View>
              )}
            </Animated.View>
          )}

          {activeTab === 'Work Proof' && (
            <Animated.View entering={FadeInDown} style={workProof.length ? styles.mediaGrid : undefined}>
              {workProof.length === 0 && (
                <ThemedText style={{ color: themeColors.textSecondary, fontSize: 13, fontFamily: Fonts.poppins, textAlign: 'center', paddingVertical: 20 }}>
                  No work proof added yet.
                </ThemedText>
              )}
              {workProof.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.mediaItem}
                  onPress={() => openMedia(item)}
                  activeOpacity={0.9}
                >
                  <Image
                    source={{ uri: item.type === 'video' ? item.thumbnail : item.url }}
                    style={styles.mediaImage}
                    contentFit="cover"
                  />
                  {/* Skill Tag on top of media */}
                  <View style={styles.mediaSkillTag}>
                    <ThemedText style={styles.mediaSkillText}>{item.skill}</ThemedText>
                  </View>

                  {item.type === 'video' ? (
                    <View style={styles.videoOverlay}>
                      <View style={styles.playCircle}>
                        <Play size={20} color="#fff" fill="#fff" />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.imageOverlay}>
                      <Maximize2 size={16} color="#fff" />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </Animated.View>
          )}

          {activeTab === 'Reviews' && (
            <Animated.View entering={FadeInDown}>
              {reviews.length === 0 && jobHistory.length === 0 && (
                <ThemedText style={{ color: themeColors.textSecondary, fontSize: 13, fontFamily: Fonts.poppins, textAlign: 'center', paddingVertical: 20 }}>
                  No reviews yet.
                </ThemedText>
              )}
              {reviews.map(review => (
                <View key={review.id} style={styles.reviewCard}>
                  <View style={styles.reviewHeader}>
                    <ThemedText style={styles.customerName}>{review.customer}</ThemedText>
                    <ThemedText style={styles.reviewDate}>{review.date}</ThemedText>
                  </View>
                  <View style={styles.starsRow}>
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} size={12} color={i < review.rating ? '#FFCE48' : '#D1D5DB'} fill={i < review.rating ? '#FFCE48' : 'none'} />
                    ))}
                  </View>
                  {review.comment && (
                    <ThemedText style={styles.reviewComment}>"{review.comment}"</ThemedText>
                  )}
                  <View style={styles.metricsGrid}>
                    {([
                      { label: 'Skill', value: review.metrics.skill },
                      { label: 'Punctuality', value: review.metrics.punctuality },
                      { label: 'Behaviour', value: review.metrics.behaviour },
                      { label: 'Communication', value: review.metrics.communication },
                    ] as const).map(({ label, value }) => (
                      <View key={label} style={styles.metricItem}>
                        <ThemedText style={styles.metricLabel}>{label}</ThemedText>
                        <View style={styles.metricBar}>
                          <View style={[styles.metricFill, { width: `${(value / 5) * 100}%` }]} />
                        </View>
                        <ThemedText style={styles.metricScore}>{value.toFixed(1)}</ThemedText>
                      </View>
                    ))}
                  </View>
                </View>
              ))}

              {jobHistory.length > 0 && (
                <>
                  <ThemedText style={[styles.sectionTitle, { marginTop: reviews.length > 0 ? 24 : 0, marginBottom: 12 }]}>
                    Completed Jobs
                  </ThemedText>
                  {jobHistory.map(job => (
                    <View key={job.job_id} style={styles.historyCard}>
                      <View style={styles.historyTop}>
                        <View style={styles.historyDot} />
                        <View style={{ flex: 1 }}>
                          <ThemedText style={styles.historyTitle} numberOfLines={1}>{job.title}</ThemedText>
                          <ThemedText style={styles.historyDate}>
                            {job.created_at
                              ? new Date(job.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                              : '—'}
                          </ThemedText>
                        </View>
                        {job.overall_rating != null ? (
                          <View style={styles.historyRatingBadge}>
                            <Star size={11} color="#F59E0B" fill="#F59E0B" />
                            <ThemedText style={styles.historyRatingText}>{job.overall_rating.toFixed(1)}</ThemedText>
                          </View>
                        ) : (
                          <View style={styles.historyBadge}>
                            <ThemedText style={styles.historyBadgeText}>Done</ThemedText>
                          </View>
                        )}
                      </View>
                      {job.overall_rating != null && (
                        <View style={styles.historyMetrics}>
                          {([
                            { label: 'Skill', value: job.skill_rating },
                            { label: 'Punctuality', value: job.punctuality_rating },
                            { label: 'Behaviour', value: job.behaviour_rating },
                            { label: 'Communication', value: job.communication_rating },
                          ] as const).filter(m => m.value != null).map(({ label, value }) => (
                            <View key={label} style={styles.metricItem}>
                              <ThemedText style={styles.metricLabel}>{label}</ThemedText>
                              <View style={styles.metricBar}>
                                <View style={[styles.metricFill, { width: `${((value as number) / 5) * 100}%` }]} />
                              </View>
                              <ThemedText style={styles.metricScore}>{(value as number).toFixed(1)}</ThemedText>
                            </View>
                          ))}
                          {job.review_comment ? (
                            <ThemedText style={styles.historyComment}>"{job.review_comment}"</ThemedText>
                          ) : null}
                        </View>
                      )}
                    </View>
                  ))}
                </>
              )}
            </Animated.View>
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Footer Actions — hidden in view-only mode (e.g. checking an
          already-hired provider's profile from the tracking screen) since
          hiring again doesn't make sense there. Also hidden (with an
          explanatory message instead) when the job itself has already moved
          on — hired someone else, cancelled, completed — since a stale
          notification/cached list is the usual way to land here with a
          job that's no longer actually hireable, and tapping Hire would
          otherwise just throw a raw backend error. */}
      {!isViewOnly && jobStatus && NOT_HIREABLE_STATUSES.includes(jobStatus) ? (
        <View style={[styles.footer, { bottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 40 : 20) + 12, paddingTop: 16 }]}>
          <ThemedText style={{ fontSize: 14, color: '#6B7280', textAlign: 'center', marginBottom: 12 }}>
            {['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'].includes(jobStatus)
              ? "You've already hired a provider for this job."
              : 'This job is no longer open.'}
          </ThemedText>
          <TouchableOpacity
            style={styles.hireButton}
            onPress={() => router.replace(
              ['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'].includes(jobStatus)
                ? ({ pathname: '/track-provider', params: { jobId: jobId ?? '' } } as any)
                : ('/my-jobs' as any)
            )}
          >
            <ThemedText style={styles.hireButtonText}>
              {['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'].includes(jobStatus) ? 'Track Provider' : 'Go to My Jobs'}
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : !isViewOnly && (
        <View style={[styles.footer, { bottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 40 : 20) + 12 }]}>
          <TouchableOpacity
            style={[styles.hireButton, unavailable && { opacity: 0.45 }]}
            onPress={handleHire}
            disabled={!!hireFlow.hiringId || unavailable}
          >
            <ThemedText style={styles.hireButtonText}>
              {unavailable ? 'Booked on another job at this time' : hireFlow.hiringId ? 'Hiring...' : nameHidden ? 'Hire' : `Hire ${providerShortTitle(profile.name)}`}
            </ThemedText>
          </TouchableOpacity>
        </View>
      )}

      <AppAlert
        visible={hireFlow.doneVisible}
        type="success"
        title="Hired Successfully!"
        message={(nameHidden
          ? `You have hired this ${profession.toLowerCase()} for your requirement. You'll see their name in My Jobs.`
          : `You have hired ${PROVIDER_DATA.name} for your requirement.`)
          + (hireFlow.doneMessage ? `\n\n${hireFlow.doneMessage}` : '')}
        onDismiss={hireFlow.closeDone}
        buttons={[{
          text: 'Got it',
          // push, not replace — replacing left track-provider with nothing
          // behind it in the stack, so the hardware back button exited the
          // app instead of returning here.
          onPress: () => router.push({ pathname: '/track-provider', params: { jobId: jobId ?? '' } }),
        }]}
      />
      {/* Priced up front: booked here, as from the applicants list. */}
      {!!jobId && <BookingCheckout visible={hireFlow.checkoutOpen} jobId={jobId} onBook={hireFlow.book} onClose={hireFlow.skipCheckout} />}
      {appAlert.element}
    </ThemedView>
  );
}

function makeStyles(t: typeof Colors.light) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.surface,
  },
  header: {
    height: 300,
    backgroundColor: '#000',
    position: 'relative',
  },
  headerBackground: {
    ...StyleSheet.absoluteFillObject,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingHorizontal: 20,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileInfo: {
    position: 'absolute',
    bottom: 30,
    left: 20,
    right: 20,
  },
  nameText: {
    fontSize: 28, lineHeight: 35,
    fontFamily: Fonts.poppinsBold,
    color: '#fff',
  },
  professionText: {
    fontSize: 16, lineHeight: 20,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#E5E7EB',
    marginTop: -4,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  ratingText: {
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#fff',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(52, 211, 153, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 4,
    marginLeft: 8,
  },
  verifiedText: {
    fontSize: 10, lineHeight: 14,
    fontFamily: Fonts.poppinsBold,
    color: '#34D399',
  },
  newProviderBadge: {
    backgroundColor: 'rgba(8, 145, 178, 0.2)',
  },
  newProviderText: {
    color: '#0891B2',
  },
  scrollContent: {
    paddingTop: 20,
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: t.card,
    marginHorizontal: 20,
    marginTop: 10,
    borderRadius: 24,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 4,
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    fontSize: 16, lineHeight: 20,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
    marginTop: 4,
  },
  statLabel: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: t.borderSubtle,
  },
  tabsContainer: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    marginTop: 25,
    gap: 12,
  },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
  },
  activeTab: {
    backgroundColor: t.textPrimary,
    borderColor: t.textPrimary,
  },
  tabText: {
    fontSize: 13, lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  activeTabText: {
    color: '#fff',
  },
  tabContent: {
    padding: 20,
  },
  sectionTitle: {
    fontSize: 18, lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
    marginBottom: 10,
  },
  descriptionText: {
    fontSize: 14,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    lineHeight: 22,
  },
  skillsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  skillBadge: {
    backgroundColor: t.inputFilled,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  skillText: {
    fontSize: 12, lineHeight: 16,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  priceRow: {
    flexDirection: 'row',
    gap: 12,
  },
  priceCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: t.card,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.border,
  },
  priceValue: {
    fontSize: 18, lineHeight: 23,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  priceLabel: {
    fontSize: 12, lineHeight: 16,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
  },
  skillPrices: {
    marginTop: 12,
    backgroundColor: t.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: t.border,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  skillPriceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  skillPriceName: {
    flex: 1,
    fontSize: 13, lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
  },
  skillPriceText: {
    fontSize: 14, lineHeight: 19,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  mediaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  mediaItem: {
    width: (width - 52) / 2,
    height: 160,
    borderRadius: 20,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
  },
  mediaImage: {
    width: '100%',
    height: '100%',
  },
  mediaSkillTag: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: 'rgba(17, 24, 39, 0.7)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    zIndex: 2,
  },
  mediaSkillText: {
    color: '#fff',
    fontSize: 10, lineHeight: 14,
    fontFamily: Fonts.poppinsBold,
  },
  videoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 206, 72, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  imageOverlay: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Viewer Modal Styles
  viewerContainer: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeViewer: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 60 : 40,
    right: 20,
    zIndex: 10,
    width: 44,
    height: 44,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullMedia: {
    width: width,
    height: width * 1.5,
  },
  viewerFooter: {
    position: 'absolute',
    bottom: 50,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  viewerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  viewerTagText: {
    color: '#fff',
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppinsBold,
  },
  reviewCard: {
    backgroundColor: t.card,
    padding: 16,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: t.border,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  customerName: {
    fontSize: 14, lineHeight: 18,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  reviewDate: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppins,
    color: t.textMuted,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 2,
    marginBottom: 8,
  },
  reviewComment: {
    fontSize: 13, lineHeight: 17,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    fontStyle: 'italic',
    marginBottom: 12,
  },
  metricsGrid: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: t.borderSubtle,
    paddingTop: 12,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metricLabel: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
    width: 80,
  },
  metricBar: {
    flex: 1,
    height: 4,
    backgroundColor: t.inputFilled,
    borderRadius: 2,
  },
  metricFill: {
    height: '100%',
    backgroundColor: '#FFCE48',
    borderRadius: 2,
  },
  metricScore: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
    width: 28,
    textAlign: 'right',
  },
  historyCard: {
    backgroundColor: t.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: t.border,
  },
  historyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  historyDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
  },
  historyTitle: {
    fontSize: 13, lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  historyDate: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppins,
    color: t.textMuted,
    marginTop: 2,
  },
  historyBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  historyBadgeText: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppinsBold,
    color: '#059669',
  },
  historyRatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FEF3C7',
  },
  historyRatingText: {
    fontSize: 11, lineHeight: 15,
    fontFamily: Fonts.poppinsBold,
    color: '#D97706',
  },
  historyMetrics: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: t.borderSubtle,
    gap: 8,
  },
  historyComment: {
    fontSize: 12, lineHeight: 16,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    fontStyle: 'italic',
    marginTop: 6,
  },
  footer: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 40 : 20,
    left: 20,
    right: 20,
    flexDirection: 'row',
    gap: 12,
  },
  hireButton: {
    flex: 1,
    height: 60,
    backgroundColor: '#FFCE48',
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#FFCE48',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  hireButtonText: {
    fontSize: 16, lineHeight: 20,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  errorBackIcon: {
    width: 44, height: 44, marginLeft: 12,
    justifyContent: 'center', alignItems: 'center',
  },
  errorBody: {
    flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32,
  },
  errorIconCircle: {
    width: 88, height: 88, borderRadius: 44,
    backgroundColor: 'rgba(107,114,128,0.12)',
    justifyContent: 'center', alignItems: 'center', marginBottom: 20,
  },
  errorTitle: {
    fontSize: 20, lineHeight: 28, fontFamily: Fonts.poppinsSemiBold,
    textAlign: 'center', marginBottom: 8,
  },
  errorMessage: {
    fontSize: 14, lineHeight: 21, fontFamily: Fonts.poppins,
    textAlign: 'center', maxWidth: 320,
  },
  errorActions: {
    paddingHorizontal: 20, gap: 12,
  },
  errorPrimaryBtn: {
    height: 56, borderRadius: 28, backgroundColor: '#FFCE48',
    flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center',
  },
  errorSecondaryBtn: {
    height: 56, borderRadius: 28, borderWidth: 1.5,
    justifyContent: 'center', alignItems: 'center',
  },
  errorSecondaryText: {
    fontSize: 16, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  successCard: {
    backgroundColor: t.modalBackground,
    borderRadius: 32,
    padding: 30,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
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
    color: t.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  successSubtitle: {
    fontSize: 14,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  successButton: {
    backgroundColor: t.textPrimary,
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 20,
    width: '100%',
  },
  successButtonText: {
    color: '#fff',
    fontSize: 16, lineHeight: 20,
    fontFamily: Fonts.poppinsBold,
    textAlign: 'center',
  },
}); }
