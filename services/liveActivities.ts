/**
 * iPhone lock-screen cards — Live Activities (docs/NOTIFICATIONS_DESIGN.md).
 * What Android does with pinned notifications, iOS does with these: "Clear"
 * in Notification Centre doesn't reach them.
 *
 * The server starts and moves them by push while the app is closed (iOS 17.2+
 * starts by push); this file gives it the keys Apple hands this iPhone, and
 * while the app is open starts any card the server couldn't (older iOS, a
 * push that never came) and ends any that no longer counts. Their look, and
 * the Stop / Undo button that works without the app, are in targets/widget.
 */
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { LiveActivityNative } from '@/modules/dodorez-live-activity';
import { BASE_URL, forgetOnSignOut, SkoFyApi, type Countdown } from './api';

const ROLE = 'customer';
const STOP_URL = `${BASE_URL}/countdowns/stop`;
const startKey = (attributes: string) => `dodorez_la_start_${attributes}`;

const native = () => (Platform.OS === 'ios' && LiveActivityNative?.isSupported() ? LiveActivityNative : null);

let started = false;

/** After each sign-in: hand the server this iPhone's keys. Signing in clears
 * the server's keys for this app, so the ones Apple already gave are sent
 * again; new ones are sent as Apple gives them. */
export function initLiveActivities(): void {
  const la = native();
  if (!la) return;
  if (started) {
    resendStartTokens().catch(() => {});
    return;
  }
  started = true;
  la.addListener('onStartToken', ({ attributes, token }) => {
    (async () => {
      const previous = await SecureStore.getItemAsync(startKey(attributes)).catch(() => null);
      await SecureStore.setItemAsync(startKey(attributes), token).catch(() => {});
      await SkoFyApi.liveActivities.saveStartToken(attributes, token, previous !== token ? previous : null);
    })().catch(() => {});
  });
  la.addListener('onActivityToken', ({ key, token }) => {
    SkoFyApi.liveActivities.saveActivityToken(key, token).catch(() => {});
  });
  la.addListener('onActivityEnded', ({ key }) => {
    SkoFyApi.liveActivities.forget(key).catch(() => {});
  });
  la.observe();
}

async function resendStartTokens(): Promise<void> {
  for (const attributes of ['Countdown', 'JobTracker'] as const) {
    const token = await SecureStore.getItemAsync(startKey(attributes)).catch(() => null);
    if (token) await SkoFyApi.liveActivities.saveStartToken(attributes, token, null).catch(() => {});
  }
}

// Signed out: their cards leave this phone. Apple's keys belong to the
// phone, not the person: kept, and handed over at the next sign-in.
forgetOnSignOut(() => {
  const la = native();
  if (la) for (const key of la.keys()) la.end(key).catch(() => {});
});

/** The countdown cards, as the server's list says (services/countdowns.ts). */
export async function syncCountdownActivities(list: Countdown[]): Promise<void> {
  const la = native();
  if (!la) return;
  const live = new Set(list.map((c) => c.key));
  for (const key of la.keys()) {
    if (key.startsWith('cd:') && !live.has(key)) await la.end(key).catch(() => {});
  }
  const showing = new Set(la.keys());
  for (const c of list) {
    if (showing.has(c.key)) continue;
    await la.startCountdown(
      { key: c.key, kind: c.kind, ref: c.ref, route: c.route, role: ROLE, stopUrl: STOP_URL },
      { title: c.title, body: c.body, actAt: Date.parse(c.act_at) / 1000, button: c.button, token: c.token,
        state: 'counting' },
    ).catch(() => {});
  }
}

/** A hired job's card from the steps a push (or the app's own read) carries. */
export async function showJobActivity(fields: Record<string, any> | undefined): Promise<boolean> {
  const la = native();
  if (!la || !fields?.job_id || !fields?.track_steps || fields.track_for !== ROLE) return false;
  const steps = String(fields.track_steps).split('|').filter(Boolean);
  const at = Number(fields.track_at);
  if (steps.length < 2 || !Number.isInteger(at) || at < 0 || at >= steps.length) return false;
  await la.showJob(
    { jobId: String(fields.job_id), jobTitle: String(fields.track_title || 'Your job'), role: ROLE },
    { steps, at, ended: String(fields.track_ended || ''), title: String(fields.title || steps[at]),
      body: String(fields.body || ''), who: String(fields.track_provider || ''), byAgent: fields.track_agent === '1' },
  ).catch(() => {});
  return true;
}

/** Their card for this job goes at once (a hire undone, a job reopened). */
export async function endJobActivity(jobId: string | undefined): Promise<void> {
  const la = native();
  if (la && jobId) await la.end(`job:${jobId}`).catch(() => {});
}

// Coming back to the app: each job card is checked against the server, which
// may have ended the job with no push this phone got (done on another phone,
// reopened, a push that never came). Moved to where the job is, or ended.
const SWEEP_GAP_MS = 60_000;
let lastSweep = 0;
let sweeping = false;

export async function sweepJobActivities(): Promise<void> {
  const la = native();
  if (!la || sweeping || Date.now() - lastSweep < SWEEP_GAP_MS) return;
  sweeping = true;
  lastSweep = Date.now();
  try {
    for (const key of la.keys()) {
      if (!key.startsWith('job:')) continue;
      const jobId = key.slice(4);
      try {
        const fields = await SkoFyApi.jobProgress(jobId);
        if (!(await showJobActivity({ ...fields, job_id: jobId }))) await la.end(key).catch(() => {});
      } catch (err: any) {
        // Gone or not theirs any more: nothing to follow. Offline: next time.
        if (err?.error_code === 'NOT_FOUND' || err?.error_code === 'FORBIDDEN') await la.end(key).catch(() => {});
      }
    }
  } catch {
    // Best effort.
  } finally {
    sweeping = false;
  }
}

AppState.addEventListener('change', (state) => {
  if (state === 'active' && started) sweepJobActivities().catch(() => {});
});
