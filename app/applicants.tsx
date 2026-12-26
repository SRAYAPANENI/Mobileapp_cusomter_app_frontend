import { AppAlert, useAppAlert } from '@/components/app-alert';
import { useSpeak } from '@/services/agentName';
import { BookingCheckout } from '@/components/booking-checkout';
import { useOfflinePage } from '@/components/offline-gate';
import { NoInternetState } from '@/components/no-internet-state';
import { CancelJobModal } from '@/components/cancel-job-modal';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { kmToMiles } from '@/services/units';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { AlertTriangle, BadgeCheck, Briefcase, CheckCircle2, ChevronLeft, MapPin, MessageSquareQuote, Pencil, ShieldCheck, Sparkles, Star, Users, WifiOff, XCircle } from 'lucide-react-native';
import { ApplicantsWaiting } from '@/components/applicants-waiting';
import { EmptyJobsState } from '@/components/empty-jobs-state';
import { VehicleIcon } from '@/components/vehicle-icon';
import { PriceTag } from '@/components/price-tag';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { ProfessionIcon } from '@/components/profession-icon';
import { SkoFyApi } from '@/services/api';
import { NAME_AFTER_HIRING, providerInitial, providerShortTitle, providerTitle, isNameHidden } from '@/services/providerName';
import { Applicant } from '@/data/applicantsData';
import { useHireFlow } from '@/hooks/use-hire-flow';
import { FirstTimeHint } from '@/components/intro/first-time-hint';
import { useJobEvents } from '@/hooks/use-job-events';
import { padBottom, useBottomInset } from '@/hooks/use-bottom-inset';
import AnimatedLogoMark from '@/components/animated-logo-mark';
import { AgentDock } from '@/components/agent/agent-dock';
import { removeAgentJob } from '@/services/agentBoard';
import { AgentSuggestionCard } from '@/components/agent-suggestion-card';
import type { AgentSuggestion } from '@/services/api';

const { width } = Dimensions.get('window');


function ApplicantCard({
  item,
  index,
  isHired,
  isHiring,
  agentPick,
  jobId,
  onHire,
  onReject
}: {
  item: Applicant;
  index: number;
  isHired: boolean;
  isHiring: boolean;
  // The hiring agent suggested this one: marked, since before a hire the
  // suggestion can't name them.
  agentPick?: boolean;
  jobId?: string;
  onHire: () => void;
  onReject: () => void;
}) {
  const speak = useSpeak();
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);

  return (
    // The fade-in sits on a wrapper with no shadow: Android drew the card's
    // elevation as grey square corners while the card itself was fading in.
    <Animated.View entering={FadeInDown.delay(index * 100)} style={styles.cardWrap}>
    <View style={[styles.card, agentPick && styles.agentPickCard]}>
      {agentPick && (
        <View style={styles.agentPickTag} accessibilityLabel={speak("Your agent's pick")}>
          <Sparkles size={12} color="#111827" />
          <ThemedText style={styles.agentPickText}>{speak("Your agent's pick")}</ThemedText>
        </View>
      )}
      <TouchableOpacity
        style={styles.cardHeader}
        activeOpacity={0.7}
        onPress={() => isHired
          // push, not replace — replacing left track-provider with nothing
          // behind it in the stack, so the hardware back button exited the
          // app instead of returning to this applicants list.
          ? router.push({ pathname: '/track-provider', params: { jobId: jobId ?? '' } })
          : router.push({
              pathname: '/provider-details' as any,
              params: {
                id: item.id,
                providerId: (item as any).providerId ?? item.id,
                jobId: jobId ?? '',
                skillMatch: String(item.skillMatch ?? ''),
                distance: item.distance ?? '',
              }
            })}
      >
        {item.profileImage ? (
          <Image
            source={{ uri: item.profileImage }}
            style={styles.profileImage}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.profileImage, { backgroundColor: '#1F2937', alignItems: 'center', justifyContent: 'center' }]}>
            <ProfessionIcon profession={(item as any).trade} size={28} />
          </View>
        )}
        <View style={styles.headerInfo}>
          <View style={styles.nameRow}>
            <ThemedText style={styles.nameText} numberOfLines={2}>{item.name}</ThemedText>
            {(item as any).businessName ? (
              <View style={[styles.expertiseBadge, styles.businessBadge]}>
                <BadgeCheck size={12} color="#fff" />
                <ThemedText style={styles.expertiseText}>Verified business</ThemedText>
              </View>
            ) : (
              <View style={[styles.expertiseBadge, { backgroundColor: item.expertise === 'Expert' ? '#10B981' : '#9CA3AF' }]}>
                <ThemedText style={styles.expertiseText}>{item.expertise}</ThemedText>
              </View>
            )}
          </View>
          <ThemedText style={styles.professionText}>{item.profession}</ThemedText>
          {(item as any).price != null && (
            // A trip: the fare — waiting, only if it happens, is said below.
            <PriceTag amount={`$${(item as any).price.toFixed(2)}`} unit={(item as any).waitText ? 'fare' : 'total'}
              style={{ marginTop: 4, marginBottom: 2 }} />
          )}
          {/* A quoted job: what hiring them charges now — the work is quoted after they look. */}
          {(item as any).visitingFee != null && (item as any).price == null && (
            <View style={styles.visitFeeRow}>
              <PriceTag amount={`$${(item as any).visitingFee.toFixed(2)}`} unit="visit fee" style={{ marginTop: 4 }} />
              <ThemedText style={styles.priceBreakdown}>Paid when you hire · counts toward the job</ThemedText>
            </View>
          )}
          {/* How it's made up: "1 week × $250.00 + 3 nights × $40.00". */}
          {!!(item as any).priceText && (
            <ThemedText style={styles.priceBreakdown}>{String((item as any).priceText).split(' = ')[0]}</ThemedText>
          )}
          {!!(item as any).waitText && (
            <ThemedText style={styles.priceBreakdown}>{(item as any).waitText}</ThemedText>
          )}
          {/* A car-trunk or van load: the vehicle Dodorez checked that they'd come in. */}
          {!!(item as any).vehicle && (
            <View style={styles.vehicleRow}>
              <VehicleIcon type={(item as any).vehicleType} size={13} color="#047857" />
              <ThemedText style={styles.vehicleText} numberOfLines={1}>{(item as any).vehicle} · checked</ThemedText>
            </View>
          )}
          {/* No checked vehicle for this load (yet): said here, not by a failed hire. */}
          {(item as any).vehicleMissing && (
            <View style={styles.vehicleRow}>
              <AlertTriangle size={12} color="#B45309" />
              <ThemedText style={[styles.vehicleText, { color: '#B45309' }]} numberOfLines={2}>
                No checked vehicle for this size yet — can&apos;t be hired until there is
              </ThemedText>
            </View>
          )}
          {(item as any).unavailable && (
            <View style={styles.vehicleRow}>
              <AlertTriangle size={12} color="#B45309" />
              <ThemedText style={[styles.vehicleText, { color: '#B45309' }]} numberOfLines={2}>
                Booked on another job at this time — can be hired once free
              </ThemedText>
            </View>
          )}
          <View style={styles.ratingRow}>
            <Star size={12} color="#F59E0B" fill="#F59E0B" />
            <ThemedText style={styles.ratingText}>
              {item.rating > 0 ? item.rating.toFixed(1) : 'New'}
            </ThemedText>
            {item.jobsCompleted > 0 && (
              <>
                <Briefcase size={11} color="#9CA3AF" />
                <ThemedText style={styles.jobsText}>{item.jobsCompleted} jobs</ThemedText>
              </>
            )}
          </View>
        </View>
      </TouchableOpacity>

      {/* Their note to you when they applied. */}
      {!!(item as any).note && (
        <View style={styles.noteBox}>
          <MessageSquareQuote size={14} color="#6B7280" />
          <ThemedText style={styles.noteText} numberOfLines={4}>{(item as any).note}</ThemedText>
        </View>
      )}

      <View style={styles.statsContainer}>
        {/* "Match Score" — a compatibility/HCI score, distinct from the
            review-based Skill-O-Meter below. Used to share the same
            "Skill-O-Meter" name as that, which made them look like the same
            metric when they measure completely different things. */}
        <View style={styles.skillMeterRow}>
          <ThemedText style={styles.skillLabel}>Match Score:</ThemedText>
          <ThemedText style={styles.skillValue}>{item.skillMatch}%</ThemedText>
        </View>
        <View style={styles.progressBarBackground}>
          <View style={[styles.progressBarActive, { width: `${item.skillMatch}%` }]} />
        </View>

        {/* The real Skill-O-Meter — same review-derived Skill Quality /
            Timeliness figures shown on the provider's own profile, so a
            customer comparing applicants sees the same trust signal the
            provider sees about themselves. */}
        {(item.reviewCount ?? 0) > 0 && (
          <View style={styles.skillOMeterRow}>
            {item.avgSkillRating != null && (
              <View style={[styles.meterTag, { backgroundColor: item.avgSkillRating >= 4.0 ? '#FFFBEB' : '#F9FAFB' }]}>
                <CheckCircle2 size={12} color={item.avgSkillRating >= 4.0 ? '#D97706' : '#9CA3AF'} />
                <ThemedText numberOfLines={1} style={[styles.meterTagText, { color: item.avgSkillRating >= 4.0 ? '#D97706' : '#9CA3AF' }]}>
                  Skill Quality {item.avgSkillRating.toFixed(1)}★
                </ThemedText>
              </View>
            )}
            {item.avgPunctualityRating != null && (
              <View style={[styles.meterTag, { backgroundColor: item.avgPunctualityRating >= 4.0 ? '#F0FDF4' : '#F9FAFB' }]}>
                <CheckCircle2 size={12} color={item.avgPunctualityRating >= 4.0 ? '#16A34A' : '#9CA3AF'} />
                <ThemedText numberOfLines={1} style={[styles.meterTagText, { color: item.avgPunctualityRating >= 4.0 ? '#16A34A' : '#9CA3AF' }]}>
                  Timeliness {item.avgPunctualityRating.toFixed(1)}★
                </ThemedText>
              </View>
            )}
            {item.avgBehaviourRating != null && (
              <View style={[styles.meterTag, { backgroundColor: item.avgBehaviourRating >= 4.0 ? '#EFF6FF' : '#F9FAFB' }]}>
                <CheckCircle2 size={12} color={item.avgBehaviourRating >= 4.0 ? '#3B82F6' : '#9CA3AF'} />
                <ThemedText numberOfLines={1} style={[styles.meterTagText, { color: item.avgBehaviourRating >= 4.0 ? '#3B82F6' : '#9CA3AF' }]}>
                  Behaviour {item.avgBehaviourRating.toFixed(1)}★
                </ThemedText>
              </View>
            )}
            {item.avgCommunicationRating != null && (
              <View style={[styles.meterTag, { backgroundColor: item.avgCommunicationRating >= 4.0 ? '#FDF4FF' : '#F9FAFB' }]}>
                <CheckCircle2 size={12} color={item.avgCommunicationRating >= 4.0 ? '#A855F7' : '#9CA3AF'} />
                <ThemedText numberOfLines={1} style={[styles.meterTagText, { color: item.avgCommunicationRating >= 4.0 ? '#A855F7' : '#9CA3AF' }]}>
                  Communication {item.avgCommunicationRating.toFixed(1)}★
                </ThemedText>
              </View>
            )}
          </View>
        )}

        {/* What Dodorez itself recorded on their latest jobs — facts beside
            the stars, never in them (backend app/domain/job_facts.py). */}
        {(item as any).checkedRecord?.length > 0 && (
          <View style={styles.checkedBox}>
            <View style={styles.checkedHead}>
              <ShieldCheck size={13} color="#047857" />
              <ThemedText style={styles.checkedTitle}>Checked by Dodorez · their latest jobs</ThemedText>
            </View>
            {(item as any).checkedRecord.map((line: string) => (
              <ThemedText key={line} style={styles.checkedLine}>{line}</ThemedText>
            ))}
          </View>
        )}

        <View style={styles.detailsGrid}>
          <View style={styles.detailItem}>
            <View style={styles.iconTextRow}>
              <MapPin size={14} color="#6B7280" />
              <ThemedText style={styles.detailText}>{item.distance}</ThemedText>
            </View>
          </View>
        </View>
        {/* No quoted price here — bidding is retired. The real price is set
            by the provider's invoice after they inspect the job in person. */}
      </View>

      <View style={styles.buttonRow}>
        {isHired ? (
          <TouchableOpacity
            style={styles.callButton}
            onPress={() => router.push({ pathname: '/track-provider', params: { jobId: jobId ?? '' } })}
          >
            <MapPin size={18} color="#fff" />
            <ThemedText style={styles.callButtonText}>Track Provider</ThemedText>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity
              style={[styles.hireButton, (item as any).unavailable && { opacity: 0.45 }]}
              onPress={onHire}
              disabled={isHiring || (item as any).unavailable}
            >
              {isHiring ? <ActivityIndicator size="small" color="#fff" /> : <ThemedText style={styles.hireButtonText}>{(item as any).unavailable ? 'Not free now' : 'Hire'}</ThemedText>}
            </TouchableOpacity>
            <TouchableOpacity style={styles.rejectButton} onPress={onReject} disabled={isHiring}>
              <ThemedText style={styles.rejectButtonText}>Reject</ThemedText>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
    </Animated.View>
  );
}
function mapApiApplicant(a: any): Applicant & { applicationId: string; providerId: string; trade: string | null; hired: boolean } {
  // Withheld until hired (server-side): the card shows the profession and
  // "Name shared after hiring" instead.
  const rawName = a.provider_name ?? a.name;
  const nameHidden = isNameHidden(rawName);
  const name = providerTitle(rawName, a.profession);
  const hci = a.hci_score ?? 70;
  // Applied as a business (docs/BUSINESS_PROVIDERS_DESIGN.md): the business
  // leads, with its own record; the member who'd do it is named under it.
  const business = a.business_name ?? null;
  return {
    id: a.application_id,
    applicationId: a.application_id,
    hired: a.status === 'HIRED',
    providerId: a.provider_id,
    name: business ?? name,
    businessName: business,
    worker: business ? name : null,
    // '' = no photo: the card shows their trade's icon instead. A business
    // shows its logo (not the member's own photo), as it leads the card.
    profileImage: business ? (a.business_logo_url ?? '') : (a.provider_image ?? a.profile_image_url ?? ''),
    trade: a.profession ?? null,
    profession: business ? `${name} would do it` : nameHidden ? NAME_AFTER_HIRING : (a.profession ?? 'Service Provider'),
    expertise: hci >= 80 ? 'Expert' : hci >= 50 ? 'Intermediate' : 'Beginner',
    distance: a.distance_km ? `${kmToMiles(Number(a.distance_km)).toFixed(1)} mi away` : 'Nearby',
    skillMatch: Math.min(100, Math.round(hci)),
    rating: business ? (a.business_avg_rating ?? 0) : (a.avg_rating ?? 0),
    jobsCompleted: business ? (a.business_jobs_completed ?? 0) : (a.jobs_completed ?? 0),
    about: a.bio ?? 'Experienced professional ready to help.',
    skills: [],
    reviews: [],
    workProof: [],
    badges: [],
    avgSkillRating: a.avg_skill_rating ?? null,
    avgPunctualityRating: a.avg_punctuality_rating ?? null,
    avgBehaviourRating: a.avg_behaviour_rating ?? null,
    avgCommunicationRating: a.avg_communication_rating ?? null,
    reviewCount: a.review_count ?? 0,
    // A job priced up front (per night, per hour…): this applicant's total.
    price: a.proposed_fee != null ? Number(a.proposed_fee) : null,
    priceText: a.price_text ?? null,
    // A quoted job: the visit fee hiring them charges (it counts toward the job).
    visitingFee: a.proposed_fee == null && a.visiting_fee != null ? Number(a.visiting_fee) : null,
    // A trip: their waiting terms at the pickup, held with the fare.
    waitText: a.wait_text ?? null,
    // A car-trunk or van load: "White Ford Transit · cargo van" (its plate once hired).
    vehicle: a.vehicle ?? null,
    vehicleType: a.vehicle_type ?? null,
    vehicleMissing: !!a.vehicle_missing,
    // Booked on another job at this time: not hireable until they're free.
    unavailable: !!a.unavailable,
    // "On time 9 of 10 visits", "Photo proof on 6 of 6 jobs": what Dodorez checked.
    checkedRecord: Array.isArray(a.checked_record) ? a.checked_record : [],
    // What they wrote when applying (contact details hidden by the server).
    note: typeof a.message === 'string' && a.message.trim() ? a.message.trim() : null,
  } as any;
}

export default function ApplicantsScreen() {
  const bottomInset = useBottomInset();
  const { jobId } = useLocalSearchParams<{ jobId?: string }>();
  const appAlert = useAppAlert();
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const insets = useSafeAreaInsets();
  const [applicants, setApplicants] = useState<(Applicant & { applicationId?: string })[]>([]);
  // Turned down by the customer: kept here to undo.
  const [rejected, setRejected] = useState<(Applicant & { applicationId?: string })[]>([]);
  const [undoing, setUndoing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hiredIds, setHiredIds] = useState<string[]>([]);
  // Offline with nothing loaded: the shared page; reloads when back online.
  const offline = useOfflinePage(applicants.length > 0, () => loadApplicants());
  const [lastHiredName, setLastHiredName] = useState('');

  const [loadError, setLoadError] = useState(false);
  // Distinguishes "the job is permanently gone/inaccessible" (404/403 — a
  // stale notification tap landing here after the job expired, got deleted,
  // or was never this customer's) from a transient fetch failure. The old
  // single loadError state showed "pull down to retry" for both, which is
  // actively misleading for the permanent case — retrying can never work.
  const [jobGone, setJobGone] = useState(false);
  // Job loaded fine (not gone/404) but is already in a terminal status —
  // a stale notification tap can land here after the job completed or got
  // cancelled elsewhere. Distinct from jobGone: the applicants themselves
  // are still real, just no longer actionable (hiring would 400).
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  // Priced up front (per hour/day/night): hiring books and pays the total.
  const [paysUpfront, setPaysUpfront] = useState(false);
  // Online work: no visit, so no visiting fee after hiring.
  const [jobOnline, setJobOnline] = useState(false);
  // How far the job went, for the wait before anyone applies.
  const [reach, setReach] = useState<{ notified: number; postedAt: string | null }>({ notified: 0, postedAt: null });
  // Hire, then the checkout (priced up front) or the visiting fee — shared
  // with an applicant's profile (hooks/use-hire-flow.ts).
  // The server shares their name only once hired: reload (before the "Hired"
  // message shows) so the card and the message name them, not their profession.
  const hireFlow = useHireFlow(jobId, paysUpfront, jobOnline, async (applicationId) => {
    const job = await loadApplicants();
    const hired = (job?.applicants ?? []).find((a: any) => a.application_id === applicationId);
    if (hired && !isNameHidden(hired.provider_name ?? hired.name)) setLastHiredName(mapApiApplicant(hired).name);
  });
  const [refreshing, setRefreshing] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  // The hiring agent (docs/AI_CUSTOMER_AGENT_DESIGN.md): its pick on this job, if any.
  const [suggestion, setSuggestion] = useState<AgentSuggestion | null>(null);
  const [dismissing, setDismissing] = useState(false);
  const [agentOn, setAgentOn] = useState<boolean | null>(null);

  const TERMINAL_STATUSES = ['COMPLETED', 'CANCELLED', 'DISPUTED', 'EXPIRED'];
  // A stale "new applicant" notification is just as likely to land here
  // AFTER a provider was already hired (from this same screen, or via
  // "Hire Using AI", or a direct request) as after the job fully ended —
  // these weren't "terminal" in the completed/cancelled sense, so the old
  // check let the stale applicant list render as if still open, and tapping
  // Hire threw a raw backend error instead of a clear "already hired" message.
  const ALREADY_HIRED_STATUSES = ['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'];

  /** Loads the job and its applicants; resolves to the job (null if it failed). */
  const loadApplicants = React.useCallback((isRefresh = false): Promise<any | null> => {
    if (!jobId) {
      // This used to show DUMMY_APPLICANTS — fake, named mock people — if
      // the screen somehow got opened without a real jobId. Same problem as
      // the fetch-failure case: a real bug (missing navigation param) looked
      // identical to "here are some real applicants".
      setApplicants([]);
      setLoadError(true);
      setLoading(false);
      return Promise.resolve(null);
    }
    setLoadError(false);
    setJobGone(false);
    if (isRefresh) setRefreshing(true);
    // Fetching the full job (not just the old getApplicants wrapper, which
    // discarded everything except .applicants) so the job's own status is
    // available to gate hiring — getApplicants succeeding was never proof
    // the job could still actually be acted on.
    return SkoFyApi.jobs.get(jobId)
      .then((job: any) => {
        setJobStatus(job?.status ?? null);
        setPaysUpfront((job?.steps ?? []).includes('PAY_UPFRONT'));
        setJobOnline((job?.shape?.venue ?? (job?.service_mode === 'REMOTE' ? 'ONLINE' : null)) === 'ONLINE');
        setReach({ notified: Number(job?.providers_notified ?? 0), postedAt: job?.created_at ?? null });
        const data = job?.applicants;
        // A real empty array (genuinely zero applicants yet) or a fetch
        // failure both used to fall back to DUMMY_APPLICANTS — fake, named
        // mock people rendered as if they were real applicants. That meant
        // a transient network failure (or just checking before any bids
        // came in) looked identical to "nobody applied", and a real
        // applicant arriving after a stale fetch would never show up
        // without a fresh navigation, since this only ran once on mount.
        setApplicants(Array.isArray(data)
          ? data.filter((a: any) => a.status !== 'WITHDRAWN').map(mapApiApplicant)
          : []);
        setRejected((Array.isArray(job?.rejected_applicants) ? job.rejected_applicants : []).map(mapApiApplicant));
        // Still taking applicants: the agent's pick, if it has one. A failure
        // only hides the card — the list is what matters.
        if (job?.status === 'POSTED' || job?.status === 'DISTRIBUTED') {
          SkoFyApi.agent.getSuggestion(jobId).then(setSuggestion).catch(() => setSuggestion(null));
        } else {
          setSuggestion(null);
        }
        return job;
      })
      .catch((err) => {
        console.error('Failed to fetch applicants:', err);
        // What's on screen stays through a failed reload.
        // NOT_FOUND/FORBIDDEN mean the job is permanently gone or was never
        // this customer's — usually a stale notification tap after the job
        // expired/got deleted. "Pull down to retry" is actively wrong there.
        if (err?.error_code === 'NOT_FOUND' || err?.error_code === 'FORBIDDEN') {
          setJobGone(true);
        } else {
          setLoadError(true);
        }
        return null;
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [jobId]);

  useFocusEffect(
    React.useCallback(() => {
      loadApplicants();
    }, [loadApplicants])
  );
  // Couldn't load (opened from a notification while the app was still
  // starting, or a blip): tried again by itself, not only by pulling down.
  React.useEffect(() => {
    if (!loadError) return;
    const again = setTimeout(() => loadApplicants(), 4000);
    return () => clearTimeout(again);
  }, [loadError, loadApplicants]);

  // On or off decides what the agent button says.
  React.useEffect(() => {
    SkoFyApi.agent.getSettings().then((st) => setAgentOn(st.enabled)).catch(() => setAgentOn(null));
  }, []);

  // The agent decides in the background: while it's on and the job takes
  // applicants, its pick is checked now and then, so it appears without a reload.
  const jobOpen = jobStatus === 'POSTED' || jobStatus === 'DISTRIBUTED';
  useFocusEffect(
    React.useCallback(() => {
      if (!agentOn || !jobOpen || !jobId) return;
      const timer = setInterval(() => {
        SkoFyApi.agent.getSuggestion(jobId).then(setSuggestion).catch(() => {});
      }, 30_000);
      return () => clearInterval(timer);
    }, [agentOn, jobOpen, jobId])
  );

  const handleDismissSuggestion = async () => {
    if (!jobId || dismissing) return;
    setDismissing(true);
    try {
      const result = await SkoFyApi.agent.dismissSuggestion(jobId);
      setSuggestion(null);
      appAlert.show('info', 'Got it', result.message);
    } catch (err: any) {
      appAlert.show('error', 'Not done', err?.message ?? 'Please try again.');
    } finally {
      setDismissing(false);
    }
  };

  // Shown only while the one it names is still in the list.
  const shownSuggestion = suggestion && (suggestion.kind === 'NONE_SUITABLE'
    || applicants.some((a: any) => a.applicationId === suggestion.application_id)) ? suggestion : null;
  // Who the pick is, as their card shows them — the name is often hidden
  // until hired, so the card's own figures identify them.
  const picked: any = shownSuggestion?.application_id
    ? applicants.find((a: any) => a.applicationId === shownSuggestion.application_id) : null;
  const pickSummary = picked ? [
    shownSuggestion?.provider_name ? null : picked.name,
    picked.reviewCount > 0 && picked.rating ? `★ ${Number(picked.rating).toFixed(1)}` : 'New',
    `${picked.jobsCompleted} job${picked.jobsCompleted === 1 ? '' : 's'} done`,
    picked.distance,
  ].filter(Boolean).join(' · ') : null;

  // Live: someone applied or withdrew — the list follows at once, so a
  // withdrawn applicant is gone before anyone taps Hire on them.
  useJobEvents(jobId, (type) => { if (type === 'applicants_changed') loadApplicants(); });

  // Someone's booked elsewhere: their Hire comes back once they're free.
  const someoneBusy = applicants.some((a: any) => a.unavailable);
  useFocusEffect(
    React.useCallback(() => {
      if (!someoneBusy) return;
      const timer = setInterval(() => loadApplicants(), 20_000);
      return () => clearInterval(timer);
    }, [someoneBusy, loadApplicants])
  );

  // Who was hired (their name is shared once hired), for the hired view.
  const hiredName = (applicants as any[]).find(a => a.hired)?.name as string | undefined;

  const handleHire = async (applicationId: string, name: string, providerId?: string) => {
    setLastHiredName(name);                   // for the "Hired" message the flow shows
    const outcome = await hireFlow.hire(applicationId, providerId);
    if (outcome.hired) {
      setHiredIds(prev => [...prev, applicationId]);
      setSuggestion(null);   // hired: the agent's pick, followed or not, is settled
      if (jobId) removeAgentJob(jobId).catch(() => {});   // its live notification goes now
    } else if (outcome.message) {
      appAlert.show('error', 'Hire Failed', outcome.message);
      // e.g. they withdrew at that very moment: show the list as it is now.
      loadApplicants();
    }
  };

  const handleReject = async (applicationId: string) => {
    if (!jobId || !applicationId) return;
    try {
      await SkoFyApi.jobs.rejectApplicant(jobId, applicationId);
      setApplicants(prev => prev.filter(a => (a as any).applicationId !== applicationId));
      loadApplicants();   // they move to Rejected, where it can be undone
    } catch (err: any) {
      appAlert.show('error', 'Reject Failed', err?.message ?? 'Failed to reject applicant.');
    }
  };

  const handleUndoReject = async (applicationId: string) => {
    if (!jobId || undoing) return;
    setUndoing(applicationId);
    try {
      const result = await SkoFyApi.jobs.undoRejectApplicant(jobId, applicationId);
      if (!result.restored) appAlert.show('info', 'Invited Again', result.message);
    } catch (err: any) {
      appAlert.show('error', 'Not Undone', err?.message ?? 'Please try again.');
    } finally {
      setUndoing(null);
      loadApplicants();
    }
  };

  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <ChevronLeft size={24} color="#000" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <AnimatedLogoMark size={28} />
          <ThemedText style={styles.headerTitle}>Applicants</ThemedText>
        </View>

        {jobId && !jobGone && !(jobStatus && (TERMINAL_STATUSES.includes(jobStatus) || ALREADY_HIRED_STATUSES.includes(jobStatus))) ? (
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <TouchableOpacity style={styles.backButton} onPress={() => router.push({ pathname: '/edit-job', params: { jobId } })}>
              <Pencil size={20} color="#6B7280" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.backButton} onPress={() => setShowCancelModal(true)}>
              <XCircle size={22} color="#EF4444" />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.headerSpacer} />
        )}
      </View>

      {offline ? (
        <NoInternetState onRetry={() => loadApplicants()} />
      ) : loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#FFCE48" />
        </View>
      ) : jobGone ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 16 }}>
          <ThemedText style={{ fontSize: 16, color: '#6B7280', textAlign: 'center' }}>
            This job is no longer available — it may have expired, been cancelled, or already been closed out.
          </ThemedText>
          <TouchableOpacity
            style={{ backgroundColor: '#FFCE48', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 }}
            onPress={() => router.replace('/my-jobs' as any)}
          >
            <ThemedText style={{ fontWeight: '700', color: '#111827' }}>Go to My Jobs</ThemedText>
          </TouchableOpacity>
        </View>
      ) : jobStatus && TERMINAL_STATUSES.includes(jobStatus) ? (
        // Job loaded fine and these applicants are real — but the job itself
        // is already closed (completed/cancelled/disputed/expired), so
        // hiring is impossible. A stale notification tap is the usual way
        // to land here; showing the normal actionable list would just let
        // you tap Hire and get a "Hire Failed" error after the fact.
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 16 }}>
          <ThemedText style={{ fontSize: 16, color: '#6B7280', textAlign: 'center' }}>
            {jobStatus === 'COMPLETED'
              ? 'This job is already completed.'
              : jobStatus === 'CANCELLED'
              ? 'This job was cancelled.'
              : jobStatus === 'DISPUTED'
              ? 'This job is under dispute review.'
              : 'This job has expired.'}
          </ThemedText>
          {/* Done or under review: the job itself (rate it, book again, the
              review). Cancelled or expired has nothing there: My Jobs. */}
          <TouchableOpacity
            style={{ backgroundColor: '#FFCE48', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 }}
            onPress={() => (jobStatus === 'COMPLETED' || jobStatus === 'DISPUTED'
              ? router.replace({ pathname: '/track-provider', params: { jobId: jobId ?? '' } } as any)
              : router.replace('/my-jobs' as any))}
          >
            <ThemedText style={{ fontWeight: '700', color: '#111827' }}>
              {jobStatus === 'COMPLETED' || jobStatus === 'DISPUTED' ? 'View the job' : 'Go to My Jobs'}
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : jobStatus && ALREADY_HIRED_STATUSES.includes(jobStatus) ? (
        // Someone was already hired for this job (from this exact screen
        // earlier, "Hire Using AI", or a direct request) — the applicant
        // list here is now stale by definition, so show that plainly instead
        // of a tappable list that can only ever fail.
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 16 }}>
          <ThemedText style={{ fontSize: 16, color: '#6B7280', textAlign: 'center' }}>
            {hiredName ? `You’ve hired ${hiredName} for this job.` : 'You’ve already hired a provider for this job.'}
          </ThemedText>
          <TouchableOpacity
            style={{ backgroundColor: '#FFCE48', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 }}
            onPress={() => router.replace({ pathname: '/track-provider', params: { jobId: jobId ?? '' } } as any)}
          >
            <ThemedText style={{ fontWeight: '700', color: '#111827' }}>Track Provider</ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
      <FlatList keyboardShouldPersistTaps="handled"
        data={applicants}
        renderItem={({ item, index }) => (
          <ApplicantCard
            item={item}
            index={index}
            isHired={hiredIds.includes(item.id)}
            isHiring={hireFlow.hiringId === ((item as any).applicationId ?? item.id)}
            agentPick={!!shownSuggestion?.application_id
              && shownSuggestion.application_id === ((item as any).applicationId ?? item.id)}
            jobId={jobId}
            onHire={() => handleHire((item as any).applicationId ?? item.id, item.name, (item as any).providerId)}
            onReject={() => handleReject((item as any).applicationId ?? item.id)}
          />
        )}
        keyExtractor={item => item.id}
        ListHeaderComponent={<>
          {applicants.length > 0 && <FirstTimeHint id="applicants" style={{ marginBottom: 14 }} />}
          {shownSuggestion ? (
          <AgentSuggestionCard
            suggestion={shownSuggestion}
            pickSummary={pickSummary}
            hiring={!!shownSuggestion.application_id && hireFlow.hiringId === shownSuggestion.application_id}
            dismissing={dismissing}
            onHire={() => shownSuggestion.application_id && handleHire(
              shownSuggestion.application_id, shownSuggestion.provider_name ?? 'your provider',
              shownSuggestion.provider_id ?? undefined)}
            onDismiss={handleDismissSuggestion}
          />
        ) : null}
        </>}
        contentContainerStyle={padBottom(styles.listContent, bottomInset)}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadApplicants(true)} colors={['#FFCE48']} tintColor="#FFCE48" />
        }
        ListFooterComponent={rejected.length > 0 ? (
          <View style={styles.rejectedBox}>
            <ThemedText style={styles.rejectedTitle}>Rejected ({rejected.length})</ThemedText>
            {rejected.map((r) => {
              const id = (r as any).applicationId ?? r.id;
              return (
                <View key={id} style={styles.rejectedRow}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.rejectedName} numberOfLines={1}>{r.name}</ThemedText>
                    <ThemedText style={styles.rejectedSub} numberOfLines={1}>{r.profession}</ThemedText>
                  </View>
                  <TouchableOpacity style={styles.undoButton} onPress={() => handleUndoReject(id)} disabled={!!undoing}
                    accessibilityRole="button" accessibilityLabel={`Undo rejecting ${r.name}`}>
                    {undoing === id ? <ActivityIndicator size="small" color="#111827" /> : <ThemedText style={styles.undoText}>Undo</ThemedText>}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : null}
        ListEmptyComponent={
          loadError ? (
            <EmptyJobsState icon={WifiOff} title="Couldn't load applicants"
              subtitle="Check your connection, then try again." buttonLabel="Try Again"
              onPress={() => loadApplicants(true)} />
          ) : jobOpen ? (
            <ApplicantsWaiting providersNotified={reach.notified} postedAt={reach.postedAt} online={jobOnline}
              onEdit={() => router.push({ pathname: '/edit-job', params: { jobId } })} />
          ) : (
            <EmptyJobsState icon={Users} title="No applicants" subtitle="Nobody applied to this job." />
          )
        }
      />
      )}

      <View style={[styles.bottomActions, { bottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 40 : 20) + 12 }]}>
        {/* The hiring agent on this job: what it's doing, live; tap for its controls. */}
        {!!jobId && jobOpen && (
          <AgentDock jobId={jobId} refreshKey={`${applicants.length}:${suggestion?.id ?? ''}`}
            onError={(m) => appAlert.show('error', 'Not changed', m)} />
        )}
      </View>

      <AppAlert
        visible={hireFlow.doneVisible}
        type="success"
        title="Hired Successfully!"
        message={`You have hired ${lastHiredName} for your requirement.${hireFlow.doneMessage ? `\n\n${hireFlow.doneMessage}` : ''}`}
        onDismiss={hireFlow.closeDone}
        buttons={[{ text: 'Got it' }]}
      />
      {jobId && (
        <CancelJobModal
          visible={showCancelModal}
          jobId={jobId}
          onClose={() => setShowCancelModal(false)}
          onCancelled={(message) => {
            setShowCancelModal(false);
            const reopened = message.toLowerCase().includes('other applicant');
            appAlert.show(
              reopened ? 'success' : 'warning',
              reopened ? 'Other Applicants Available' : 'Job Cancelled',
              message,
              [{ text: 'OK', onPress: () => router.back() }],
            );
          }}
        />
      )}
      {!!jobId && <BookingCheckout visible={hireFlow.checkoutOpen} jobId={jobId} onBook={hireFlow.book} onClose={hireFlow.skipCheckout} />}
      {appAlert.element}
    </ThemedView>
  );
}

function makeStyles(t: typeof Colors.light) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.inputFilled,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 40,
    paddingBottom: 20,
    backgroundColor: t.card,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  headerSpacer: {
    width: 40,
  },
  rejectedBox: { marginTop: 8, marginBottom: 24, padding: 16, borderRadius: 20, backgroundColor: t.card, borderWidth: 1, borderColor: t.borderSubtle, gap: 12 },
  rejectedTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: t.textSecondary },
  rejectedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rejectedName: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
  rejectedSub: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: t.textMuted },
  undoButton: { minWidth: 72, alignItems: 'center', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: t.border },
  undoText: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.poppinsSemiBold, color: t.textPrimary },
  listContent: {
    padding: 16,
    paddingBottom: 100,
  },
  cardWrap: { marginBottom: 16 },
  visitFeeRow: { marginBottom: 2 },
  card: {
    backgroundColor: t.card,
    borderRadius: 24,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 3,
  },
  agentPickCard: { borderWidth: 1.5, borderColor: '#FCD34D' },
  agentPickTag: {
    flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start',
    backgroundColor: '#FFCE48', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 12,
  },
  agentPickText: { fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  profileImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: t.inputFilled,
  },
  headerInfo: {
    flex: 1,
    marginLeft: 16,
  },
  nameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  nameText: {
    // Shrinks and wraps, so a long business name never pushes its tag off the card.
    flex: 1,
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  expertiseBadge: {
    flexShrink: 0,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginTop: 2,
  },
  businessBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563EB',
  },
  expertiseText: {
    color: '#fff',
    fontSize: 11,
    lineHeight: 17,
    fontFamily: Fonts.poppinsBold,
  },
  priceBreakdown: {
    fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppins, color: '#6B7280',
  },
  vehicleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  checkedBox: { backgroundColor: '#ECFDF5', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 16, gap: 2 },
  checkedHead: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 },
  checkedTitle: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppinsSemiBold, color: '#047857' },
  checkedLine: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.poppins, color: '#065F46' },
  vehicleText: { flexShrink: 1, fontSize: 11.5, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#047857' },
  professionText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    marginTop: 2,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  ratingText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#F59E0B',
  },
  jobsText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: '#9CA3AF',
  },
  statsContainer: {
    marginBottom: 20,
  },
  noteBox: {
    flexDirection: 'row', gap: 8, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: '#F9FAFB',
    borderWidth: 1, borderColor: '#F3F4F6',
  },
  noteText: { flex: 1, fontSize: 13, lineHeight: 19, fontFamily: Fonts.poppins, color: '#374151' },
  skillMeterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  skillLabel: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textPrimary,
  },
  skillValue: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  progressBarBackground: {
    height: 6,
    backgroundColor: t.inputFilled,
    borderRadius: 3,
    marginBottom: 16,
  },
  progressBarActive: {
    height: '100%',
    backgroundColor: '#FFCE48',
    borderRadius: 3,
  },
  skillOMeterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  meterTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 4,
    borderWidth: 0.5,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  meterTagText: {
    fontSize: 11,
    lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
    // Android measured "Timeliness 4.2★" short and dropped the number.
    includeFontPadding: false,
    flexShrink: 0,
  },
  detailsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  detailItem: {
    gap: 6,
  },
  iconTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  priceItem: {
    alignItems: 'flex-end',
  },
  priceValue: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  priceLabel: {
    fontSize: 11,
    lineHeight: 17,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  hireButton: {
    flex: 1,
    height: 48,
    backgroundColor: '#FFCE48',
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  hireButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  rejectButton: {
    flex: 1,
    height: 48,
    backgroundColor: t.card,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: t.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rejectButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  chatButton: {
    flex: 1,
    height: 48,
    backgroundColor: t.card,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: t.border,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  chatButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  callButton: {
    flex: 1,
    height: 48,
    backgroundColor: t.textPrimary,
    borderRadius: 24,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  callButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: '#fff',
  },
  bottomActions: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 40 : 20,
    left: 20,
    right: 20,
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
    fontSize: 22,
    lineHeight: 28,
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
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    textAlign: 'center',
  },
}); }
