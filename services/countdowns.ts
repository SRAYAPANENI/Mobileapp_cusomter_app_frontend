/**
 * "Rez hired Sam for you — undo free until 3:42" in the notification bar
 * (docs/NOTIFICATIONS_DESIGN.md) — one notification per hire their Rez made
 * alone that they can still take back (AI_CUSTOMER_AGENT_DESIGN.md §13).
 *
 * Android: pinned while the undo window is open ("Clear all" leaves it), the
 * system's own countdown ticking with the app closed, and an Undo button that
 * works without opening the app. It goes by itself when the window closes,
 * and the moment it's undone anywhere (here, in the app, at the next sync).
 *
 * iOS: the push itself carries the Stop button (its category; a Notification
 * Service Extension hands it to Notifee so the press reaches this code), and
 * the lock-screen card is a Live Activity (services/liveActivities.ts) — kept
 * in step with the same list here.
 *
 * The server's list (GET /customers/me/countdowns) is the truth; a push draws
 * its one at once, with no network, and the list is re-read whenever the app
 * comes to the front or something Rez does changes.
 */
import notifee, { AndroidCategory, AndroidImportance, AndroidVisibility } from '@notifee/react-native';
import { AppState, Platform } from 'react-native';
import { SkoFyApi, TokenStore, type Countdown } from './api';
import { clearJobTracker } from './jobTracker';
import { endJobActivity, syncCountdownActivities } from './liveActivities';
import { onWrite } from './queries/invalidate';

const CHANNEL = 'agent_undo_v1';
export const STOP_ACTION = 'cd-stop';
const BRAND = '#FFCE48';
const PREFIX = 'cd:';
// The window closes on the server's clock: the line stays a moment past it,
// so a phone a few seconds fast doesn't take it away while it can still be stopped.
const LINGER_MS = 5_000;

/** The iOS categories the server names on a countdown push (app/domain/countdowns.py). */
export const COUNTDOWN_IOS_CATEGORIES = [
  { id: 'DODOREZ_STOP', actions: [{ id: STOP_ACTION, title: 'Stop', destructive: true }] },
  { id: 'DODOREZ_UNDO', actions: [{ id: STOP_ACTION, title: 'Undo', destructive: true }] },
];

const android = () => Platform.OS === 'android';

/** A countdown from a push's data — null when the push isn't one. */
export function countdownFromPush(data: Record<string, any> | undefined): Countdown | null {
  if (!data?.cd_kind || !data?.cd_ref || !data?.cd_at || !data?.cd_token) return null;
  return {
    key: `${PREFIX}${data.cd_kind}:${data.cd_ref}`, kind: data.cd_kind, ref: String(data.cd_ref),
    title: String(data.title || 'Hired for you'), body: String(data.body || ''),
    act_at: String(data.cd_at), route: String(data.cd_route || '/agent'),
    button: data.cd_button === 'Undo' ? 'Undo' : 'Stop', token: String(data.cd_token),
  };
}

export function isCountdown(data: Record<string, any> | undefined): boolean {
  return !!data?.cdKey || !!data?.cd_token;
}

let channelReady = false;
async function channel() {
  if (channelReady) return;
  await notifee.createChannel({
    id: CHANNEL, name: 'Your agent — undo a hire', importance: AndroidImportance.HIGH,
    visibility: AndroidVisibility.PRIVATE,
    description: 'When your agent hires for you: how long you can still undo it, with Undo.',
  });
  channelReady = true;
}

async function draw(c: Countdown, alert: boolean): Promise<void> {
  const actAt = Date.parse(c.act_at);
  const left = actAt - Date.now();
  if (!Number.isFinite(actAt) || left <= -LINGER_MS) {
    await notifee.cancelNotification(c.key).catch(() => {});
    return;
  }
  await channel();
  await notifee.displayNotification({
    id: c.key,
    title: c.title,
    body: c.body,
    data: { cdKey: c.key, cdToken: c.token, cdRoute: c.route, cdKind: c.kind, cdRef: c.ref },
    android: {
      channelId: CHANNEL,
      category: AndroidCategory.REMINDER,
      color: BRAND,
      // Counting down, not news: "Clear all" leaves it, it goes when its time does.
      ongoing: true,
      autoCancel: false,
      onlyAlertOnce: !alert,
      showTimestamp: true,
      timestamp: actAt,
      showChronometer: left > 0,
      chronometerDirection: 'down',
      timeoutAfter: Math.max(left, 0) + LINGER_MS,
      pressAction: { id: 'default', launchActivity: 'default' },
      actions: [
        { title: c.button, pressAction: { id: STOP_ACTION } },
        { title: 'Open', pressAction: { id: 'default', launchActivity: 'default' } },
      ],
    },
  });
}

/** A push that counts down: its line now, in place of an ordinary
 * notification. False when it isn't one (or not on Android) — the caller
 * shows the push as before. */
/** News about a job whose hire can still be undone (the provider set off,
 * the job changed): the server decides whether Undo still stands. */
export async function recheckUndoFor(jobId: string | undefined): Promise<void> {
  if (!android() || !jobId) return;
  const shown = await notifee.getDisplayedNotifications().catch(() => []);
  if (shown.some((n) => n.notification?.data?.cdKey === `${PREFIX}HIRE_UNDO:${jobId}`)) await syncCountdowns();
}

export async function showCountdownPush(data: Record<string, any> | undefined): Promise<boolean> {
  const c = countdownFromPush(data);
  if (!c) return false;
  // iPhone with the app open: its lock-screen card, with the button, now
  // (the push's own banner still shows; closed, the server starts the card).
  if (!android()) {
    syncCountdowns().catch(() => {});
    return false;
  }
  try {
    await draw(c, true);
    return true;
  } catch (err) {
    console.warn('Countdown notification failed:', err);
    return false;
  }
}

let syncing: Promise<void> | null = null;

/** Redraws every countdown from the server; lines for what's no longer
 * counting go. Never throws; offline leaves the lines as they are. */
export function syncCountdowns(): Promise<void> {
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      // Signed out: nothing to ask (and asking would only try to sign in again).
      if (!(await TokenStore.getAccessToken().catch(() => null))) return;
      const list = await SkoFyApi.countdowns.list();
      // iPhone: the lock-screen cards (services/liveActivities.ts).
      if (!android()) {
        await syncCountdownActivities(list);
        return;
      }
      const live = new Set(list.map((c) => c.key));
      const shown = await notifee.getDisplayedNotifications();
      for (const n of shown) {
        const key = n.notification?.data?.cdKey as string | undefined;
        if (key && !live.has(key)) await notifee.cancelNotification(key).catch(() => {});
      }
      const already = new Set(shown.map((n) => n.notification?.data?.cdKey).filter(Boolean));
      // Redrawn quietly; one the phone hasn't shown yet (missed push) alerts once.
      for (const c of list) await draw(c, !already.has(c.key));
    } catch {
      /* offline or signed out: what's shown stays, and goes at its time */
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

/** The answer drawn in place of the line, for a few seconds. */
async function answer(key: string, title: string, body: string): Promise<void> {
  if (!android()) {
    await notifee.displayNotification({ id: key, title, body, data: { cdDone: '1' } }).catch(() => {});
    return;
  }
  await channel();
  await notifee.displayNotification({
    id: key, title, body, data: { cdDone: '1' },
    android: { channelId: CHANNEL, color: BRAND, onlyAlertOnce: true, autoCancel: true, timeoutAfter: 8_000,
               pressAction: { id: 'default', launchActivity: 'default' } },
  }).catch(() => {});
}

/** A press on a countdown, from the notification bar (app open or not).
 * Returns the screen to open, or null when it was handled here (Stop). */
export async function handleCountdownPress(data: Record<string, any>, actionId: string | undefined): Promise<string | null> {
  const token = (data.cdToken || data.cd_token) as string | undefined;
  const key = (data.cdKey || (data.cd_kind ? `${PREFIX}${data.cd_kind}:${data.cd_ref}` : '')) as string;
  if (actionId === STOP_ACTION && token) {
    try {
      await SkoFyApi.countdowns.stop(token);
      await answer(key, 'Undone', 'The job is open to applicants again.');
      await untrack(String(data.cdRef || data.cd_ref || ''));
    } catch (err: any) {
      await answer(key, "Couldn't undo it", err?.message || 'Open the app to see where it stands.');
    }
    syncCountdowns().catch(() => {});
    return null;
  }
  return String(data.cdRoute || data.cd_route || '/agent');
}

/** An undone hire: nobody's coming, so the job's tracker (Android) and its
 * lock-screen card (iPhone) go. The server ends the card on other iPhones. */
async function untrack(jobId: string): Promise<void> {
  if (!jobId) return;
  await clearJobTracker(jobId);
  await endJobActivity(jobId);
}

// Undone or cancelled inside the app: the bar follows at once.
const CHANGES = /\/(undo|cancel|stop)(\/|$)|\/agent\//;
const UNDONE = /^\/jobs\/([0-9a-f-]{36})\/agent\/undo$/i;
onWrite((path) => {
  if (CHANGES.test(path)) syncCountdowns().catch(() => {});
  const undone = UNDONE.exec(path.split('?')[0]);
  if (undone) untrack(undone[1]).catch(() => {});
});

// Back to the front: what changed while away (stopped on another phone, a
// push that never came) is put right.
AppState.addEventListener('change', (state) => { if (state === 'active') syncCountdowns().catch(() => {}); });
