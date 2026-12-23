import { AgentNameCard } from '@/components/agent/agent-name-card';
import { useAgentName, useSpeak } from '@/services/agentName';
import { useAppAlert } from '@/components/app-alert';
import { AgentJobCard } from '@/components/agent/agent-job-card';
import { AgentOrb, OrbMood } from '@/components/agent/agent-orb';
import { AgentRecentHires } from '@/components/agent/agent-recent-hires';
import { AgentRepeatOffers } from '@/components/agent/agent-repeat-offers';
import { AgentQuietHours } from '@/components/agent/agent-quiet-hours';
import { AgentRecommended } from '@/components/agent/agent-recommended';
import { AgentAutonomyForm, AgentHomeAccess, useAutonomyDraft } from '@/components/agent/agent-autonomy-form';
import { AgentSaveBar, AgentSettingsForm, booksAnywhere, useAgentDraft } from '@/components/agent/agent-settings-form';
import { money, useAutonomy } from '@/components/agent/use-autonomy';
import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { liveBoardOn, setLiveBoard, syncAgentBoard } from '@/services/agentBoard';
import { AgentSettings, JobAgent, SkoFyApi } from '@/services/api';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { BellRing, ChevronLeft, Hand, Power, ShieldCheck, Sparkles, Timer } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, ScrollView, StyleSheet, Switch,
  TouchableOpacity, View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Tab = 'jobs' | 'settings';
// How close to the bottom loads the next finished jobs.
const NEAR_END_PX = 600;
// Before the settings load: one object for good. A new one every render made
// useAgentDraft reset its draft every render, and the screen never left its spinner.
const NO_SETTINGS: AgentSettings = { enabled: false, wishes: null, min_rating: null, patience: 'BALANCED', by_profession: {} };

// The customer's hiring agent, in one place (docs/AI_CUSTOMER_AGENT_DESIGN.md
// §12): what it's doing on each open job right now, and how it chooses.
// Reached from the home screen's agent button, a job's applicants, Profile →
// Settings, and its notifications.
export default function AgentScreen() {
  const speak = useSpeak();
  const insets = useSafeAreaInsets();
  const agentName = useAgentName();
  const appAlert = useAppAlert();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'settings' ? 'settings' : 'jobs');
  const [settings, setSettings] = useState<AgentSettings | null>(null);
  const [jobs, setJobs] = useState<JobAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [turningOn, setTurningOn] = useState(false);
  const [turningOff, setTurningOff] = useState(false);
  const [live, setLive] = useState(true);

  const load = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true);
    try {
      const [st, js] = await Promise.all([SkoFyApi.agent.getSettings(), SkoFyApi.agent.jobs()]);
      setSettings(st);
      setJobs(js);
      setFailed(false);
      syncAgentBoard(js).catch(() => {});
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Fresh on every visit, and every 30 s while it's on screen: the agent
  // decides in the background.
  const { autonomy, refresh: refreshAutonomy } = useAutonomy();
  const autonomyDraft = useAutonomyDraft(autonomy);
  // "Use recommended" changes quiet hours too: that section reads them again.
  const [quietKey, setQuietKey] = useState(0);
  const handsOffAvailable = !!autonomy?.available;
  // It books somewhere: the main choice, or some kind of job set to.
  const handsOff = settings?.enabled && (settings.default_mode === 'HIRE'
    || Object.values(settings.by_profession ?? {}).includes('HIRE')) ? 1 : 0;

  useFocusEffect(useCallback(() => {
    load();
    refreshAutonomy();
    liveBoardOn().then(setLive).catch(() => {});
    const timer = setInterval(() => load(), 30_000);
    return () => clearInterval(timer);
  }, [load, refreshAutonomy]));

  const working = jobs.filter((j) => ['WATCHING', 'WEIGHING', 'RECHECKING'].includes(j.state)).length;
  const picks = jobs.filter((j) => j.state === 'PICKED').length;
  const needs = jobs.filter((j) => j.state === 'NEEDS_YOU').length;
  const activeJobs = jobs.filter((j) => j.state !== 'OFF').length;

  const mood: OrbMood = !settings?.enabled ? 'off' : picks || needs ? 'ready' : working ? 'working' : 'idle';
  const status = !settings?.enabled
    ? 'Off. Turn it on to have it review applicants for you.'
    : [working && `Working on ${working} job${working === 1 ? '' : 's'}`,
       picks && `${picks} pick${picks === 1 ? '' : 's'} ready`,
       needs && `${needs} need${needs === 1 ? 's' : ''} your attention`].filter(Boolean).join(' · ')
      || 'Ready. It will start as soon as you post a job.';

  // Near the bottom: the finished jobs load their next page (AgentRecentHires).
  // Once per content height, so one scroll asks once.
  const [nearEnd, setNearEnd] = useState(0);
  const askedAt = useRef(0);
  const onScroll = ({ nativeEvent: e }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const height = e.contentSize.height;
    if (e.layoutMeasurement.height + e.contentOffset.y < height - NEAR_END_PX || askedAt.current === height) return;
    askedAt.current = height;
    setNearEnd((n) => n + 1);
  };

  const draft = useAgentDraft({
    settings: settings ?? NO_SETTINGS,
    openJobs: activeJobs,
    onSaved: (kept) => { setSettings(kept); load(); },
    onMessage: (kind, title, message) => appAlert.show(kind, title, message, undefined, 3500),
  });

  // Book for me switched off before saving: limits filled in for it go too —
  // they're only ever saved through the review (agent-review-sheet.tsx).
  const booking = booksAnywhere(draft.draft);
  const { suggested: limitsSuggested, dropSuggested } = autonomyDraft;
  useEffect(() => {
    if (!booking && limitsSuggested) dropSuggested();
  }, [booking, limitsSuggested, dropSuggested]);

  const turnOn = async () => {
    if (!settings) return;
    setTurningOn(true);
    try {
      const kept = await SkoFyApi.agent.updateSettings({ ...settings, enabled: true });
      setSettings(kept);
      appAlert.show('success', speak('Your agent is on'), "It's now reviewing your open jobs. We'll notify you as soon as it has a recommendation.",
        undefined, 3500);
      load();
    } catch (err: any) {
      appAlert.show('error', 'Not turned on', err?.message ?? 'Please try again.');
    } finally {
      setTurningOn(false);
    }
  };

  // Off from the card itself, as it's turned on there — the switch in
  // "How it chooses" does the same. Settings are kept for next time.
  const turnOff = async () => {
    if (!settings) return;
    setTurningOff(true);
    try {
      const kept = await SkoFyApi.agent.updateSettings({ ...settings, enabled: false });
      setSettings(kept);
      appAlert.show('info', speak('Your agent is off'), "It will no longer suggest or book providers. You can turn it back on at any time.",
        undefined, 3500);
      load();
    } catch (err: any) {
      appAlert.show('error', 'Not turned off', err?.message ?? 'Please try again.');
    } finally {
      setTurningOff(false);
    }
  };

  const replaceJob = (next: JobAgent) => setJobs((all) => all.map((j) => (j.job_id === next.job_id ? next : j)));
  const sorted = useMemo(() => {
    // What needs the customer first, then what it's working on, then the rest.
    const rank = (j: JobAgent) => (j.state === 'PICKED' || j.state === 'NEEDS_YOU' ? 0
      : ['WATCHING', 'WEIGHING', 'RECHECKING'].includes(j.state) ? 1 : 2);
    return [...jobs].sort((a, b) => rank(a) - rank(b));
  }, [jobs]);

  return (
    <View style={s.container}>
      <View style={[s.header, { paddingTop: Platform.OS === 'ios' ? insets.top + 8 : 40 }]}>
        <TouchableOpacity style={s.back} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back">
          <ChevronLeft size={24} color="#111827" />
        </TouchableOpacity>
        <ThemedText style={s.headerTitle} numberOfLines={1}>{agentName}</ThemedText>
        <View style={s.back} />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator size="large" color="#FFCE48" /></View>
      ) : failed && !settings ? (
        <View style={s.center}>
          <ThemedText style={s.muted}>{speak("We couldn't load your agent. Please check your connection and try again.")}</ThemedText>
          <TouchableOpacity style={s.retry} onPress={() => { setLoading(true); load(); }}>
            <ThemedText style={s.retryText}>Try again</ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.body, { paddingBottom: 140 + insets.bottom }]}
          onScroll={onScroll} scrollEventThrottle={200}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor="#FFCE48" colors={['#FFCE48']} />}>

          <Animated.View entering={FadeInDown} style={s.hero}>
            <View style={s.heroRow}>
              <AgentOrb size={64} mood={mood} onDark />
              <View style={{ flex: 1 }}>
                <ThemedText style={s.heroKicker}>Your AI hiring agent</ThemedText>
                <ThemedText style={s.heroTitle} numberOfLines={1}>{agentName}</ThemedText>
              </View>
              {settings?.enabled && (
                <TouchableOpacity style={s.offBtn} onPress={turnOff} disabled={turningOff || draft.saving}
                  accessibilityRole="button" accessibilityLabel={speak('Turn off your agent')} hitSlop={6}>
                  {turningOff ? <ActivityIndicator size="small" color="#E5E7EB" /> : (
                    <><Power size={13} color="#E5E7EB" /><ThemedText style={s.offText}>Turn off</ThemedText></>
                  )}
                </TouchableOpacity>
              )}
            </View>
            <ThemedText style={s.heroStatus}>{status}</ThemedText>
            {!settings?.enabled && (
              <TouchableOpacity style={s.heroCta} onPress={turnOn} disabled={turningOn} accessibilityRole="button">
                {turningOn ? <ActivityIndicator color="#111827" /> : (
                  <><Sparkles size={16} color="#111827" /><ThemedText style={s.heroCtaText}>Turn on</ThemedText></>
                )}
              </TouchableOpacity>
            )}
            <View style={s.trust}>
              <Trust icon={<Timer size={14} color="#FFCE48" />} text="Reviews every applicant" />
              {handsOff > 0 && autonomy?.monthly_limit ? (
                <>
                  <Trust icon={<Hand size={14} color="#FFCE48" />}
                    text={autonomy.per_job_limit ? `Books jobs up to ${money(autonomy.per_job_limit)} each` : 'Books jobs within your limits'} />
                  <Trust icon={<ShieldCheck size={14} color="#FFCE48" />}
                    text={`${money(autonomy.spent_this_month)} of ${money(autonomy.monthly_limit)} used this month`} />
                </>
              ) : (
                <>
                  <Trust icon={<Hand size={14} color="#FFCE48" />} text="You approve every hire" />
                  <Trust icon={<ShieldCheck size={14} color="#FFCE48" />} text="Never pays without you" />
                </>
              )}
            </View>
          </Animated.View>

          <View style={s.tabs} accessibilityRole="tablist">
            {(['jobs', 'settings'] as Tab[]).map((t) => (
              <TouchableOpacity key={t} style={[s.tab, tab === t && s.tabOn]} onPress={() => setTab(t)}
                accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
                <ThemedText style={[s.tabText, tab === t && s.tabTextOn]}>
                  {t === 'jobs' ? `Your jobs${jobs.length ? ` (${jobs.length})` : ''}` : 'How it chooses'}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>

          {tab === 'jobs' ? (<>{
            jobs.length === 0 ? (
              <Animated.View entering={FadeIn} style={s.empty}>
                <AgentOrb size={48} mood="idle" />
                <ThemedText style={s.emptyTitle}>No open jobs right now</ThemedText>
                <ThemedText style={s.emptyText}>
                  {speak("When you post a job, your agent starts reviewing applicants. You can follow each job's progress here in real time.")}
                </ThemedText>
              </Animated.View>
            ) : (
              sorted.map((j, i) => (
                <AgentJobCard key={j.job_id} agent={j} index={i} defaultPatience={settings?.patience ?? 'BALANCED'}
                  onChanged={replaceJob}
                  onError={(m) => appAlert.show('error', 'Not changed', m)} />
              ))
            )}
            <AgentRepeatOffers />
            <AgentRecentHires nearEnd={nearEnd} />
          </>) : (
            <>
              {settings && (
                <AgentRecommended settings={settings} autonomy={autonomy} disabled={draft.saving || draft.dirty}
                  onSaved={(kept) => { setSettings(kept); setQuietKey((k) => k + 1); load(); }}
                  onAutonomySaved={refreshAutonomy}
                  onMessage={(kind, title, message) => appAlert.show(kind, title, message, undefined, 3500)} />
              )}
              <AgentNameCard disabled={draft.saving} />
              <AgentSettingsForm d={draft} handsOffAvailable={handsOffAvailable}
                limitsSlot={<AgentAutonomyForm a={autonomyDraft} disabled={draft.saving} handsOff={booksAnywhere(draft.draft) ? 1 : 0} />}
                homeSlot={<AgentHomeAccess a={autonomyDraft} disabled={draft.saving} />} />
              <AgentQuietHours disabled={draft.saving} reloadKey={quietKey} />
              {Platform.OS === 'android' && (
                <View style={s.liveRow}>
                  <BellRing size={18} color="#6B7280" />
                  <View style={{ flex: 1 }}>
                    <ThemedText style={s.liveTitle}>Live status in notifications</ThemedText>
                    <ThemedText style={s.muted}>A silent, live status line for each job. You’re still alerted when a recommendation is ready.</ThemedText>
                  </View>
                  <Switch value={live} onValueChange={(v) => { setLive(v); setLiveBoard(v).catch(() => {}); }}
                    trackColor={{ false: '#D1D5DB', true: '#FFCE48' }} thumbColor="#fff"
                    accessibilityLabel="Live status in notifications" />
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}

      <View style={[s.saveDock, { bottom: 16 + insets.bottom }]} pointerEvents="box-none">
        <AgentSaveBar d={draft} a={autonomyDraft} />
      </View>
      {appAlert.element}
    </View>
  );
}

function Trust({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <View style={s.trustItem}>
      {icon}
      <ThemedText style={s.trustText} numberOfLines={2}>{text}</ThemedText>
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F6F8' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  back: { width: 40, height: 40, justifyContent: 'center' },
  headerTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.poppinsBold, color: '#111827' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  muted: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.poppins, color: '#6B7280' },
  retry: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 12, backgroundColor: '#FFCE48' },
  retryText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  body: { paddingHorizontal: 16, gap: 14 },
  hero: { backgroundColor: '#111827', borderRadius: 26, padding: 18, gap: 14, overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroKicker: { fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppinsSemiBold, color: '#FFCE48', letterSpacing: 0.8, textTransform: 'uppercase' },
  heroTitle: { fontSize: 20, lineHeight: 27, fontFamily: Fonts.poppinsBold, color: '#fff' },
  heroStatus: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.poppinsMedium, color: '#E5E7EB' },
  heroCta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46,
    borderRadius: 14, backgroundColor: '#FFCE48',
  },
  offBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32, paddingHorizontal: 11,
    borderRadius: 999, borderWidth: 1, borderColor: '#374151', backgroundColor: '#1F2937',
  },
  offText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.poppinsSemiBold, color: '#E5E7EB' },
  heroCtaText: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.poppinsBold, color: '#111827' },
  trust: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: '#1F2937', paddingTop: 12 },
  trustItem: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  trustText: { flex: 1, fontSize: 11, lineHeight: 15, fontFamily: Fonts.poppins, color: '#9CA3AF' },
  tabs: { flexDirection: 'row', backgroundColor: '#E9EAEE', borderRadius: 14, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tabText: { fontSize: 13.5, lineHeight: 18, fontFamily: Fonts.poppinsMedium, color: '#6B7280' },
  tabTextOn: { fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.poppinsSemiBold, color: '#111827', marginTop: 6 },
  emptyText: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.poppins, color: '#6B7280', textAlign: 'center' },
  liveRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 18, padding: 14, marginTop: 4,
  },
  liveTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.poppinsSemiBold, color: '#111827' },
  saveDock: { position: 'absolute', left: 16, right: 16 },
});
