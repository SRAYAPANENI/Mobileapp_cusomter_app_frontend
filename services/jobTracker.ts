/**
 * A hired job on the lock screen, like a delivery app's order: one
 * notification per job that moves through its steps — "Hired → On the way →
 * Inspecting → Quote → Working → Done" — instead of a new notification for
 * each update (docs/AI_CUSTOMER_AGENT_DESIGN.md §17). Android.
 *
 * The server adds the steps to every push about a hired job (track_* fields,
 * app/domain/job_progress.py), so the phone draws it from the push alone,
 * in the background, with no network call. Each step alerts once and stays
 * pinned while the job is going; when it's done, cancelled or disputed the
 * last update can be swiped away. A job the customer's agent hired wears the
 * agent's face; the rest, Dodorez's mark.
 *
 * iOS shows the push itself, as before (a Live Activity there needs a widget
 * extension — not built).
 */
import { loadAgentName, speak } from '@/services/agentName';
import notifee, {
  AndroidCategory, AndroidImportance, AndroidStyle, AndroidVisibility,
} from '@notifee/react-native';
import { Platform } from 'react-native';
import { SkoFyApi } from './api';

const CHANNEL = 'job_progress_v1';
const BRAND = '#FFCE48';
const DONE_GREEN = '#059669';
const STOPPED_GREY = '#6B7280';

export const trackerId = (jobId: string) => `job-tracker-${jobId}`;

interface Tracked {
  jobId: string;
  title: string;
  body: string;
  steps: string[];
  at: number;
  ended: '' | 'DONE' | 'CANCELLED' | 'DISPUTED';
  jobTitle: string;
  provider: string;
  byAgent: boolean;
  /** When the server read the job (ms), and which hire it was (provider@hired_at):
   *  pushes arrive out of order — see isOlder. */
  ver: number;
  hire: string;
}

function read(data: Record<string, any> | undefined): Tracked | null {
  // The provider's own view of a job (a person with both apps) isn't this app's.
  if (!data?.job_id || !data?.track_steps || (data.track_for && data.track_for !== 'customer')) return null;
  const steps = String(data.track_steps).split('|').filter(Boolean);
  const at = Number(data.track_at);
  if (steps.length < 2 || !Number.isInteger(at) || at < 0 || at >= steps.length) return null;
  const ended = String(data.track_ended || '');
  return {
    jobId: String(data.job_id),
    title: String(data.title || 'Job update'),
    body: String(data.body || ''),
    steps,
    at,
    ended: (['DONE', 'CANCELLED', 'DISPUTED'].includes(ended) ? ended : '') as Tracked['ended'],
    jobTitle: String(data.track_title || 'Your job'),
    provider: String(data.track_provider || ''),
    byAgent: data.track_agent === '1',
    ver: Number(data.track_ver) || 0,
    hire: String(data.track_hire || ''),
  };
}

/** "✓ Hired  ✓ On the way  ● Inspecting  ○ Quote …" — where it is, at a glance. */
export function stepLine(steps: string[], at: number, ended: Tracked['ended']): string {
  return steps.map((step, i) => {
    if (ended === 'DONE' || i < at) return `✓ ${step}`;
    if (i === at) return ended === 'CANCELLED' ? `✕ ${step}` : `● ${step}`;
    return `○ ${step}`;
  }).join('   ');
}

function summaryOf(t: Tracked): string {
  if (t.ended === 'CANCELLED') return 'Cancelled';
  if (t.ended === 'DISPUTED') return 'In a dispute — Dodorez is looking into it';
  const who = t.provider ? ` · ${t.provider}` : '';
  return t.byAgent ? speak(`Booked by your agent${who}`) : `Dodorez${who}`;
}

/** Whether an update is behind the one shown. A different hire (the job was
 *  reopened and someone else hired) always replaces it. Within one hire the
 *  furthest step stands — an ending (done, cancelled, disputed) always moves
 *  it on — and on the same step the later read. */
export function isOlder(t: Pick<Tracked, 'hire' | 'at' | 'ver' | 'ended'>, shown: Record<string, any>): boolean {
  if (!t.hire || String(shown.trackerHire || '') !== t.hire) return false;
  if (shown.trackerEnded && !t.ended) return true;
  if (t.ended && !shown.trackerEnded) return false;
  const shownAt = Number(shown.trackerAt);
  if (Number.isFinite(shownAt) && t.at !== shownAt) return t.at < shownAt;
  return !!t.ver && Number(shown.trackerVer) > t.ver;
}

/** A push about a hired job: draw its tracker. False when it isn't one (or
 *  not on Android) — the caller shows the push as before. */
export async function showJobTracker(data: Record<string, any> | undefined): Promise<boolean> {
  await loadAgentName();      // its name in 'Booked by Rez' (§19), even in the background
  if (Platform.OS !== 'android') return false;
  const t = read(data);
  if (!t) return false;
  try {
    // Pushes can arrive out of order: one behind what's shown is old news.
    const shown = (await notifee.getDisplayedNotifications())
      .find((n) => n.id === trackerId(t.jobId))?.notification?.data;
    if (shown && isOlder(t, shown)) return true;
    await notifee.createChannel({
      id: CHANNEL, name: 'Job progress', importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      description: 'Each hired job, step by step — on your lock screen until it’s done.',
    });
    // Older single updates for this job go: the tracker is the one place now.
    await notifee.cancelNotification(`job-update-${t.jobId}`).catch(() => {});
    await notifee.cancelNotification(`job-started-${t.jobId}`).catch(() => {});
    const live = !t.ended;
    const steps = stepLine(t.steps, t.at, t.ended);
    await notifee.displayNotification({
      id: trackerId(t.jobId),
      title: t.title,
      subtitle: t.jobTitle,
      body: t.body || steps,
      data: {
        trackerJobId: t.jobId, trackerLive: live ? '1' : '', trackerVer: String(t.ver),
        trackerHire: t.hire, trackerAt: String(t.at), trackerEnded: t.ended,
      },
      android: {
        channelId: CHANNEL,
        category: AndroidCategory.PROGRESS,
        visibility: AndroidVisibility.PUBLIC,
        largeIcon: t.byAgent
          ? require('@/assets/images/agent-notification.png')
          : require('@/assets/images/icon-mark.png'),
        circularLargeIcon: true,
        color: t.ended === 'DONE' ? DONE_GREEN : t.ended ? STOPPED_GREY : BRAND,
        // Pinned while the job is going, like an order on its way.
        ongoing: live,
        autoCancel: !live,
        showTimestamp: true,
        timestamp: Date.now(),
        style: { type: AndroidStyle.BIGTEXT, text: t.body ? `${t.body}\n\n${steps}` : steps, summary: summaryOf(t) },
        progress: { max: t.steps.length - 1, current: t.at },
        pressAction: { id: 'default' },
        actions: [{ title: live ? 'Track' : 'Open', pressAction: { id: 'tracker-open' } }],
      },
    });
    return true;
  } catch (err) {
    console.warn('Job tracker failed:', err);
    return false;
  }
}

/** The job left the hired steps (reopened to applicants, cancelled, expired) — its tracker goes. */
export async function clearJobTracker(jobId: string | undefined): Promise<void> {
  if (Platform.OS !== 'android' || !jobId) return;
  await notifee.cancelNotification(trackerId(jobId)).catch(() => {});
}

// A job can end with no push to say so — the customer cancelled it, or
// approved the work, on this phone. Coming back to the app, a tracker still
// pinned for a job that's no longer going is taken down.
const GOING = ['ACCEPTED', 'INSPECTING', 'INVOICE_PENDING', 'IN_PROGRESS'];
let sweeping = false;
let lastSweep = 0;
const SWEEP_GAP_MS = 60_000;

export async function sweepJobTrackers(): Promise<void> {
  if (Platform.OS !== 'android' || sweeping || Date.now() - lastSweep < SWEEP_GAP_MS) return;
  sweeping = true;
  lastSweep = Date.now();
  try {
    const shown = await notifee.getDisplayedNotifications();
    const live = shown
      .map((n) => n.notification?.data)
      .filter((d): d is Record<string, any> => !!d?.trackerJobId && d?.trackerLive === '1')
      .map((d) => String(d.trackerJobId));
    for (const jobId of live) {
      try {
        const job: any = await SkoFyApi.jobs.get(jobId);
        const status = job?.status ?? job?.data?.status;
        if (status && !GOING.includes(status)) await clearJobTracker(jobId);
      } catch (err: any) {
        // Gone or not theirs any more: nothing to track. Offline: try next time.
        if (err?.error_code === 'NOT_FOUND' || err?.error_code === 'FORBIDDEN') await clearJobTracker(jobId);
      }
    }
  } catch {
    // Best effort.
  } finally {
    sweeping = false;
  }
}
