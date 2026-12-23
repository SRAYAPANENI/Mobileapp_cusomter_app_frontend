import { CancelJobModal } from '@/components/cancel-job-modal';
import { DisputeModal } from '@/components/dispute-modal';
import { SkoFyBottomBar, useBottomBarClearance } from '@/components/skofy-bottom-bar';
import { EmptyJobsState } from '@/components/empty-jobs-state';
import { NoInternetState } from '@/components/no-internet-state';
import { Skeleton } from '@/components/skeleton';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useOfflinePage } from '@/components/offline-gate';
import { usePagedTabs } from '@/hooks/use-paged-tabs';
import { router, useFocusEffect } from 'expo-router';
import {
  CalendarX,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Flag,
  Info,
  LifeBuoy,
  Pencil,
  Users,
  CircleCheckBig,
  CircleX,
  WifiOff,
  Wrench,
  XCircle
} from 'lucide-react-native';
import { SkoFyApi, type JobTabCounts } from '@/services/api';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View
} from 'react-native';
import { useAppAlert } from '@/components/app-alert';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming
} from 'react-native-reanimated';
import { padBottom } from '@/hooks/use-bottom-inset';
import AnimatedLogoMark from '@/components/animated-logo-mark';

interface Job {
  id: string;
  title: string;
  description: string;
  type: 'Urgent' | 'Normal' | 'Booked Slot';
  status: 'Open' | 'Ongoing' | 'Completed' | 'Cancelled' | 'Expired';
  statusLabel: string;
  statusColor: string;
  postedAt: string;
  applicants?: number;
  actionLabel?: string;
  cancellationReason?: string;
  /** As the server sent it (to the microsecond): where the next page starts. */
  createdAt: string;
}


function JobCard({
  item, index, onCancelPress, onReportIssue,
}: {
  item: Job; index: number; onCancelPress: (jobId: string) => void; onReportIssue: (jobId: string) => void;
}) {
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);

  const hasApplicants = item.status === 'Open' && (item.applicants ?? 0) > 0;
  const finished = item.status === 'Completed' || item.status === 'Cancelled';
  const glow = useSharedValue(0.4);

  useEffect(() => {
    if (hasApplicants) {
      glow.value = withRepeat(
        withTiming(1, { duration: 1500 }),
        -1,
        true
      );
    }
  }, [hasApplicants]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      shadowOpacity: glow.value,
      borderWidth: 2,
      borderColor: hasApplicants
        ? `rgba(16, 185, 129, ${glow.value})`
        : 'transparent',
      transform: [{ scale: hasApplicants ? withRepeat(withTiming(1.01, { duration: 1500 }), -1, true) : 1 }]
    };
  });

  return (
    <Animated.View
      // Only the first few are staggered: read a page at a time, the 30th
      // card used to wait 3 s to appear while scrolling.
      entering={FadeInDown.delay(Math.min(index, 5) * 100)}
      style={[styles.card, hasApplicants && animatedStyle]}
    >
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <ThemedText style={styles.jobTitle} numberOfLines={2}>{item.title}</ThemedText>
          {!!item.description && (
            <ThemedText style={styles.jobDescription} numberOfLines={2}>
              {item.description}
            </ThemedText>
          )}
        </View>
        <View style={styles.badgeContainer}>
          {finished ? (
            // What happened, in the corner — the same place an open job says "Open".
            <View style={[styles.outcomeTag, item.status === 'Completed' ? styles.outcomeDone : styles.outcomeCancelled]}>
              {item.status === 'Completed'
                ? <CheckCircle2 size={13} color="#16A34A" />
                : <XCircle size={13} color="#DC2626" />}
              <ThemedText style={[styles.outcomeTagText, { color: item.status === 'Completed' ? '#16A34A' : '#DC2626' }]}>
                {item.statusLabel}
              </ThemedText>
            </View>
          ) : (item.status === 'Open' || item.status === 'Ongoing') && (
            <View style={[styles.statusTag, { backgroundColor: themeColors.inputFilled }]}>
              <ThemedText style={styles.statusTagText}>{item.status}</ThemedText>
            </View>
          )}
          {hasApplicants && (
            <View style={styles.newBadge}>
              <ThemedText style={styles.newBadgeText}>NEW</ThemedText>
            </View>
          )}
        </View>
      </View>

      {item.status === 'Cancelled' && !!item.cancellationReason && (
        <View style={styles.reasonBox}>
          <ThemedText style={styles.reasonLabel}>Reason</ThemedText>
          <ThemedText style={styles.reasonText} numberOfLines={3}>{item.cancellationReason}</ThemedText>
        </View>
      )}

      {item.status === 'Expired' && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#F3F4F6', borderRadius: 8, padding: 8, marginBottom: 8 }}>
          <CalendarX size={14} color="#6B7280" />
          <ThemedText style={{ fontSize: 12, color: '#4B5563', flex: 1 }}>
            Deadline passed — no provider was hired. Edit to repost with a new time.
          </ThemedText>
        </View>
      )}

      {!finished && (
      <View style={styles.metaRow}>
        <View style={[styles.typeBadge, {
          backgroundColor: item.type === 'Urgent' ? '#FFCE48' : item.type === 'Booked Slot' ? '#1F2937' : '#FFCE48'
        }]}>
          <ThemedText style={[styles.typeBadgeText, {
            color: item.type === 'Booked Slot' ? '#fff' : '#000'
          }]}>
            {item.type}
          </ThemedText>
        </View>

        <View style={[styles.statusBadge, { backgroundColor: item.statusColor }]}>
          <ThemedText style={styles.statusBadgeText}>{item.statusLabel}</ThemedText>
        </View>
      </View>
      )}

      <View style={styles.footerTopRow}>
        <View style={styles.postedInfo}>
          <Clock size={12} color="#9CA3AF" />
          <ThemedText style={styles.postedText}>{item.postedAt}</ThemedText>
        </View>

        {item.applicants ? (
          <View style={[styles.applicantBadge, hasApplicants && { backgroundColor: '#ECFDF5' }]}>
            <Users size={14} color={hasApplicants ? '#10B981' : '#6B7280'} />
            <ThemedText style={[styles.applicantText, hasApplicants && { color: '#10B981' }]}>
              {item.applicants} Applicant{item.applicants === 1 ? '' : 's'}
            </ThemedText>
          </View>
        ) : null}
      </View>

      {finished && (
        // Finished: look back at it, get help with it, or (completed) report a problem.
        <View style={styles.finishedActions}>
          <TouchableOpacity
            style={styles.finishedButton}
            onPress={() => router.push({ pathname: '/job-details', params: { jobId: item.id } })}
          >
            <Info size={14} color={themeColors.textSecondary} />
            <ThemedText style={styles.finishedButtonText} numberOfLines={1}>Details</ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.finishedButton}
            onPress={() => router.push({ pathname: '/support-chat', params: { jobId: item.id } } as any)}
          >
            <LifeBuoy size={14} color={themeColors.textSecondary} />
            <ThemedText style={styles.finishedButtonText} numberOfLines={1}>Get Help</ThemedText>
          </TouchableOpacity>
          {item.status === 'Completed' && (
            <TouchableOpacity
              style={[styles.finishedButton, styles.reportButton]}
              onPress={() => onReportIssue(item.id)}
            >
              <Flag size={14} color="#B45309" />
              <ThemedText style={[styles.finishedButtonText, { color: '#B45309' }]} numberOfLines={1}>Report</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(item.status === 'Open' || item.status === 'Expired' || item.actionLabel) && (
        <View style={styles.footerActionsRow}>
          {item.status === 'Open' ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                style={styles.editButton}
                onPress={() => router.push({ pathname: '/job-details', params: { jobId: item.id } })}
              >
                <Info size={14} color="#6B7280" />
                <ThemedText style={styles.editButtonText}>Details</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.cancelButtonSmall}
                onPress={() => onCancelPress(item.id)}
              >
                <XCircle size={14} color="#EF4444" />
                <ThemedText style={styles.cancelButtonSmallText}>Cancel</ThemedText>
              </TouchableOpacity>
            </View>
          ) : item.status === 'Expired' ? (
            <TouchableOpacity
              style={[styles.actionButton, { backgroundColor: '#4B5563', borderColor: '#4B5563', flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }]}
              onPress={() => router.push({ pathname: '/edit-job', params: { jobId: item.id } })}
            >
              <Pencil size={14} color="#fff" />
              <ThemedText style={[styles.actionButtonText, { color: '#fff' }]}>Edit & Repost</ThemedText>
            </TouchableOpacity>
          ) : <View />}

          {item.actionLabel && item.status !== 'Expired' && (
            <TouchableOpacity
              style={[styles.actionButton, hasApplicants && { backgroundColor: '#10B981', borderColor: '#10B981' }]}
              onPress={() => {
                if (item.actionLabel === 'Track Provider' || item.actionLabel === 'Open Session') {
                  router.push({ pathname: '/track-provider', params: { jobId: item.id } });
                } else if (item.actionLabel === 'View Job') {
                  router.push({ pathname: '/job-details', params: { jobId: item.id } });
                } else {
                  router.push({ pathname: '/applicants', params: { jobId: item.id } });
                }
              }}
            >
              <ThemedText style={[styles.actionButtonText, hasApplicants && { color: '#fff' }]}>{item.actionLabel}</ThemedText>
            </TouchableOpacity>
          )}
        </View>
      )}
    </Animated.View>
  );
}

function mapApiJob(j: any): Job {
  const urgencyMap: Record<string, Job['type']> = {
    HIGH: 'Urgent', EMERGENCY: 'Urgent',
    MEDIUM: 'Normal', LOW: 'Booked Slot',
  };
  const statusMap: Record<string, { status: Job['status']; label: string; color: string }> = {
    POSTED:      { status: 'Open',      label: 'Waiting for applicants', color: '#10B981' },
    DISTRIBUTED: { status: 'Open',      label: 'Finding providers', color: '#F59E0B' },
    ACCEPTED:    { status: 'Ongoing',   label: 'Provider hired',   color: '#3B82F6' },
    // Bidding is retired — price is only ever set after the provider
    // inspects the job in person. Without these two, a job in either state
    // fell through to the "Open"/"Waiting for bids" fallback below, hiding
    // it from the Ongoing tab and losing its "Track Provider" action.
    INSPECTING:      { status: 'Ongoing', label: 'Inspecting the job', color: '#8B5CF6' },
    INVOICE_PENDING: { status: 'Ongoing', label: 'Invoice ready',      color: '#F59E0B' },
    IN_PROGRESS: { status: 'Ongoing',   label: 'In progress',      color: '#6366F1' },
    COMPLETED:   { status: 'Completed', label: 'Completed',        color: '#16A34A' },
    CANCELLED:   { status: 'Cancelled', label: 'Cancelled',        color: '#EF4444' },
    DISPUTED:    { status: 'Ongoing',   label: 'Disputed',         color: '#DC2626' },
    EXPIRED:     { status: 'Expired',   label: 'Deadline Passed',  color: '#6B7280' },
  };
  const mapped = statusMap[j.status] ?? { status: 'Open', label: j.status, color: '#9CA3AF' };
  // Disputed: support is deciding — nothing to track. Online: its session.
  const actionLabel =
    mapped.status === 'Open' && j.applicant_count > 0 ? 'View Applicants' :
    j.status === 'DISPUTED' ? 'View Job' :
    mapped.status === 'Ongoing' && j.service_mode === 'REMOTE' ? 'Open Session' :
    mapped.status === 'Ongoing' ? 'Track Provider' : undefined;
  const postedAt = j.created_at
    ? `Posted ${new Date(j.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    : 'Just posted';
  return {
    id: j.id,
    title: j.title,
    description: j.description || '',
    type: urgencyMap[j.urgency] ?? 'Normal',
    status: mapped.status,
    statusLabel: mapped.label,
    statusColor: mapped.color,
    postedAt,
    // Only while open: after hiring, the count still includes the hired
    // provider's own application — not someone waiting to be chosen.
    applicants: mapped.status === 'Open' && j.applicant_count > 0 ? j.applicant_count : undefined,
    actionLabel,
    cancellationReason: j.cancellation_reason ?? undefined,
    createdAt: j.created_at,
  };
}

// Jobs read per page of a tab; and the most one read asks for (the
// server's limit) — reading a tab again keeps as many as were shown.
const JOBS_PAGE_SIZE = 20;
const JOBS_MAX_READ = 100;

export default function MyJobsScreen() {
  const barClearance = useBottomBarClearance();
  const colorScheme = useColorScheme() ?? 'light';
  const themeColors = Colors[colorScheme];
  const styles = React.useMemo(() => makeStyles(themeColors), [colorScheme]);
  const appAlert = useAppAlert();
  // "Completed" was previously missing entirely — a job fell out of every
  // tab's filter the moment it finished, with no way to ever come back and
  // see it again (no history view at all for a completed job).
  const TABS = ['Open', 'Ongoing', 'Completed', 'Cancelled'] as const;
  type Tab = typeof TABS[number];
  const [activeTab, setActiveTab] = useState<Tab>('Open');
  const activeTabRef = React.useRef(activeTab);
  activeTabRef.current = activeTab;
  // How many jobs each tab holds — from the server, counting every job, not
  // just the pages read so far.
  const [tabCounts, setTabCounts] = useState<JobTabCounts | null>(null);
  const countOf = (tab: Tab) => tabCounts?.[tab.toLowerCase() as keyof JobTabCounts];
  const [cancelJobId, setCancelJobId] = useState<string | null>(null);
  const [disputeJobId, setDisputeJobId] = useState<string | null>(null);

  // Each tab is read from the server on its own, 20 at a time, more on
  // scrolling down — it used to be one list of the newest 50 split up on the
  // phone, so anything older never showed in any tab.
  const tabs = usePagedTabs<Tab, Job>(async (tab, last, limit) => {
    const data = await SkoFyApi.jobs.listTab(
      tab.toLowerCase() as keyof JobTabCounts, limit,
      last && { created_at: last.createdAt, id: last.id },
    );
    return Array.isArray(data) ? data.map(mapApiJob) : [];
  }, JOBS_PAGE_SIZE, JOBS_MAX_READ);
  const shown = tabs.page(activeTab);
  const [refreshing, setRefreshing] = useState(false);
  // Offline with nothing to show: the shared page; reloads when back online.
  const offline = useOfflinePage(shown.items.length > 0, () => { void loadJobs(); });

  // The counts and the shown tab, again (focus, pull-down, a cancel, a
  // dispute); the other tabs when next opened. A failed read keeps what's shown.
  const loadJobs = async () => {
    SkoFyApi.jobs.getTabCounts().then(setTabCounts).catch(() => {});
    await tabs.reload(activeTabRef.current);
    setRefreshing(false);
  };
  const chooseTab = (tab: Tab) => {
    setActiveTab(tab);
    tabs.open(tab);
  };

  useFocusEffect(useCallback(() => {
    loadJobs();
    const backAction = () => {
      router.canGoBack() ? router.back() : router.replace('/(tabs)/home');
      return true;
    };
    const backHandler = BackHandler.addEventListener('hardwareBackPress', backAction);
    return () => backHandler.remove();
  }, []));


  return (
    <ThemedView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/home')}>
          <ChevronLeft size={24} color="#000" />
        </TouchableOpacity>
        <ThemedText style={styles.headerTitle}>Your Jobs</ThemedText>
        <AnimatedLogoMark size={32} />
      </View>

      <View style={styles.tabsRow}>
        {TABS.map(tab => (
          <TouchableOpacity
            key={tab}
            style={[styles.tabBtn, activeTab === tab && styles.tabBtnActive]}
            onPress={() => chooseTab(tab)}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab }}
            accessibilityLabel={countOf(tab) != null ? `${tab}, ${countOf(tab)} jobs` : tab}
          >
            {/* A dash until the counts arrive, so the row doesn't jump. */}
            <ThemedText style={[styles.tabCount, activeTab === tab && styles.tabBtnTextActive]} numberOfLines={1}>
              {countOf(tab) ?? '–'}
            </ThemedText>
            <ThemedText
              style={[styles.tabBtnText, activeTab === tab && styles.tabBtnTextActive]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {tab}
            </ThemedText>
          </TouchableOpacity>
        ))}
      </View>

      {/* Offline with nothing to show (still loading, or no list yet): the
          full page. A list already shown stays, with the banner. */}
      {offline ? (
        <NoInternetState onRetry={loadJobs} />
      ) : !shown.loaded ? (
        (
          <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 14 }}>
            {[0, 1, 2, 3].map(i => (
              <View key={i} style={{ gap: 8 }}>
                <Skeleton width="70%" height={16} />
                <Skeleton width="45%" height={12} />
                <Skeleton width="100%" height={64} borderRadius={14} />
              </View>
            ))}
          </View>
        )
      ) : (
        <FlatList keyboardShouldPersistTaps="handled"
          data={shown.items}
          onEndReached={() => { void tabs.loadMore(activeTab); }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={shown.loadingMore ? (
            <ActivityIndicator color="#FFCE48" style={{ paddingVertical: 20 }} />
          ) : null}
          renderItem={({ item, index }) => (
            <JobCard item={item} index={index} onCancelPress={setCancelJobId} onReportIssue={setDisputeJobId} />
          )}
          keyExtractor={item => item.id}
          contentContainerStyle={padBottom(styles.listContent, barClearance)}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); loadJobs(); }}
              colors={['#FFCE48']}
              tintColor="#FFCE48"
            />
          }
          ListEmptyComponent={
            shown.failed ? (
              <EmptyJobsState
                icon={WifiOff}
                title="Couldn't load your jobs"
                subtitle="Check your connection, then try again."
                onPress={() => { void loadJobs(); }}
                buttonLabel="Try Again"
              />
            ) : activeTab === 'Ongoing' ? (
              <EmptyJobsState icon={Wrench} title="No ongoing jobs" subtitle="Once you hire a provider, they'll show up here." />
            ) : activeTab === 'Completed' ? (
              <EmptyJobsState icon={CircleCheckBig} title="No completed jobs yet" subtitle="Finished jobs, with their receipts and ratings, show up here." />
            ) : activeTab === 'Cancelled' ? (
              // This tab also holds jobs whose deadline passed unhired
              // (status 'Expired', see line 255's "Deadline Passed" label) —
              // the empty state used to only mention "cancelled," which
              // undersold what this tab is actually for.
              <EmptyJobsState icon={CircleX} title="No cancelled jobs" subtitle="Cancelled and expired jobs will show up here." />
            ) : (
              <EmptyJobsState
                title="No open jobs"
                subtitle="Post what you need done — providers nearby can apply within minutes."
                onPress={() => {
                  // This used to jump straight into step1 with no location at
                  // all — the only place that actually captures lat/lng is the
                  // location-picker modal on Home, so a job posted via this
                  // button would silently get created with no coordinates and
                  // never reach any provider (the backend skips distribution
                  // entirely when lat/lng are missing), with no error shown.
                  // Fixed by reusing the same triggerBookLocation hop the
                  // bottom bar's "Book" tab already uses — Home picks this up
                  // and opens the location-confirm modal straight into manual
                  // post mode, so "Post a Job" here actually posts a job in
                  // one hop instead of dead-ending in an alert.
                  // Back to the Home already open, not a second one that loads everything again.
                  router.dismissTo({ pathname: '/(tabs)/home', params: { triggerBookLocation: 'true' } } as any);
                }}
                buttonLabel="Post a Job"
              />
            )
          }
        />
      )}
      {cancelJobId && (
        <CancelJobModal
          visible={!!cancelJobId}
          jobId={cancelJobId}
          onClose={() => setCancelJobId(null)}
          onCancelled={(message) => {
            setCancelJobId(null);
            loadJobs();
            const reopened = message.toLowerCase().includes('other applicant');
            appAlert.show(
              reopened ? 'success' : 'warning',
              reopened ? 'Other Applicants Available' : 'Job Cancelled',
              message,
            );
          }}
        />
      )}
      {disputeJobId && (
        <DisputeModal
          visible={!!disputeJobId}
          jobId={disputeJobId}
          onClose={() => setDisputeJobId(null)}
          onDisputed={(message) => {
            setDisputeJobId(null);
            loadJobs();
            appAlert.show('success', 'Dispute Filed', message);
          }}
        />
      )}
      {/* ── Fixed Bottom Navigation Dock ── */}
      <SkoFyBottomBar activeTab="my-jobs" onJobPosted={() => { void loadJobs(); }} />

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
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 8,
    backgroundColor: t.card,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 12,
    backgroundColor: t.inputFilled,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#FFCE48',
  },
  tabCount: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.poppinsBold,
    color: t.text,
  },
  tabBtnText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  tabBtnTextActive: {
    color: '#000',
  },
  listContent: {
    padding: 16,
    paddingBottom: 0, // the bottom bar's clearance is added (padBottom)
  },
  card: {
    backgroundColor: t.card,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 12,
  },
  jobTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.poppinsBold,
    color: t.textPrimary,
  },
  newBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  newBadgeText: {
    color: '#fff',
    fontSize: 9,
    lineHeight: 15,
    fontFamily: Fonts.poppinsBold,
  },
  jobDescription: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.poppins,
    color: t.textSecondary,
    marginTop: 4,
  },
  badgeContainer: {
    alignItems: 'flex-end',
    gap: 6,
  },
  statusTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusTagText: {
    fontSize: 11,
    lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  typeBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  typeBadgeText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusBadgeText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#fff',
  },
  footerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: t.borderSubtle,
    paddingTop: 16,
  },
  footerActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  postedInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  postedText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppins,
    color: t.textMuted,
  },
  applicantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: t.surface,
  },
  applicantText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
  actionButton: {
    borderWidth: 1,
    borderColor: '#000',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  actionButtonText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppinsBold,
    color: '#000',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: t.inputFilled,
  },
  editButtonText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#6B7280',
  },
  cancelButtonSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
  },
  cancelButtonSmallText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#EF4444',
  },
  outcomeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  outcomeDone: { backgroundColor: 'rgba(22, 163, 74, 0.12)' },
  outcomeCancelled: { backgroundColor: 'rgba(220, 38, 38, 0.10)' },
  outcomeTagText: {
    fontSize: 11,
    lineHeight: 17,
    fontFamily: Fonts.poppinsSemiBold,
  },
  reasonBox: {
    backgroundColor: 'rgba(220, 38, 38, 0.06)',
    borderLeftWidth: 3,
    borderLeftColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
  },
  reasonLabel: {
    fontSize: 11,
    lineHeight: 16,
    fontFamily: Fonts.poppinsSemiBold,
    color: '#DC2626',
  },
  reasonText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.poppins,
    color: t.textPrimary,
  },
  finishedActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  finishedButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: t.inputFilled,
  },
  reportButton: { backgroundColor: 'rgba(245, 158, 11, 0.14)' },
  finishedButtonText: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.poppinsSemiBold,
    color: t.textSecondary,
  },
}); }
