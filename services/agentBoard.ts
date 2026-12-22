/**
 * The hiring agent on the lock screen and in the notification shade
 * (docs/AI_CUSTOMER_AGENT_DESIGN.md §12) — Android.
 *
 * One group, "Your hiring agent": a summary ("Working on 3 jobs · 1 pick
 * ready") and a notification per job with what it's doing, a live countdown to
 * when it decides (the system's own chronometer: it ticks without any push)
 * and how far along it is. Quiet updates replace each job's notification in
 * place without a sound; a pick or "needs you" makes that same notification
 * alert. A job that's done, paused or off leaves the group. Every line is
 * pinned while it shows: "Clear all" leaves it (docs/NOTIFICATIONS_DESIGN.md).
 *
 * The server sends a job's status only when it changes (agent_status data
 * pushes); what was last shown is kept on the phone, so the summary can be
 * rebuilt from a push alone, in the background, with no network call. When
 * the app is open it re-syncs the whole board from the server (sync), so a
 * missed push never leaves a stale line behind.
 *
 * iOS shows every push as an alert, so there the quiet board isn't used: a
 * pick or "needs you" arrives as an ordinary notification, and the agent
 * screen has the live view.
 */
import { agentName, loadAgentName, speak } from '@/services/agentName';
import notifee, { AndroidImportance, AndroidStyle, AndroidVisibility } from '@notifee/react-native';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { forgetOnSignOut, type JobAgent, type JobAgentState } from './api';

const LIVE_CHANNEL = 'hiring_agent_live';
const ALERT_CHANNEL = 'hiring_agent_alerts';
const GROUP = 'com.dodorez.hiring_agent';
const SUMMARY_ID = 'hiring-agent-summary';
const PREFS_FILE = 'hiring_agent_board.json';

/** What one job's line shows — from a push or from the agent screen's data. */
export interface BoardEntry {
  jobId: string;
  jobTitle: string;
  state: JobAgentState;
  headline: string;
  startedAt: string | null;
  deadline: string | null;
}

interface Stored {
  /** The customer's choice: show the live board at all (alerts still come). */
  live: boolean;
  entries: Record<string, BoardEntry>;
}

const SHOWN: JobAgentState[] = ['WATCHING', 'WEIGHING', 'RECHECKING', 'PICKED', 'NEEDS_YOU'];
const WORKING: JobAgentState[] = ['WATCHING', 'WEIGHING', 'RECHECKING'];

let file: File | null | undefined;
function storeFile(): File | null {
  if (file === undefined) {
    try { file = new File(Paths.document, PREFS_FILE); } catch { file = null; }
  }
  return file;
}

async function load(): Promise<Stored> {
  try {
    const f = storeFile();
    if (f?.exists) {
      const parsed = JSON.parse(await f.text());
      return { live: parsed.live !== false, entries: parsed.entries ?? {} };
    }
  } catch { /* a corrupt file is a fresh board */ }
  return { live: true, entries: {} };
}

function save(stored: Stored) {
  try { storeFile()?.write(JSON.stringify(stored)); } catch { /* best effort */ }
}

const supported = () => Platform.OS === 'android';

// Signed out: this account's jobs leave the phone (their notifications are
// cancelled with the rest). The live-board switch goes back to on for whoever's next.
forgetOnSignOut(() => {
  queue = queue.then(() => { try { const f = storeFile(); if (f?.exists) f.delete(); } catch { /* best effort */ } });
});

// Pushes can arrive together (a burst of jobs after a settings change), and
// each reads, changes and writes the one stored board: run them one at a
// time, or the second write loses the first one's line.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

async function channels() {
  await notifee.createChannel({
    id: LIVE_CHANNEL, name: 'Hiring agent — live status', importance: AndroidImportance.LOW,
    visibility: AndroidVisibility.PRIVATE, vibration: false,
    description: 'What your hiring agent is doing on each job, updated quietly.',
  });
  await notifee.createChannel({
    id: ALERT_CHANNEL, name: 'Hiring agent — picks', importance: AndroidImportance.HIGH,
    visibility: AndroidVisibility.PRIVATE,
    description: 'When your hiring agent has a pick for you, or needs you to choose.',
  });
}

const jobNotificationId = (jobId: string) => `hiring-agent-${jobId}`;

/** From a push's data (agent_status / agent_suggestion). */
export function entryFromPush(data: Record<string, any>): BoardEntry | null {
  if (!data?.job_id || !data?.state) return null;
  return {
    jobId: String(data.job_id), jobTitle: String(data.job_title || 'Your job'), state: data.state as JobAgentState,
    headline: String(data.headline || ''), startedAt: data.started_at || null, deadline: data.deadline || null,
  };
}

function entryFromAgent(a: JobAgent): BoardEntry {
  return { jobId: a.job_id, jobTitle: a.title, state: a.state, headline: a.headline,
           startedAt: a.started_at, deadline: a.deadline };
}

/** One job's status changed. `alert`: a pick or "needs you" — with sound,
 *  and `alertBody` (the pick's own words) in place of the headline. */
export function applyAgentStatus(entry: BoardEntry, alert = false, alertBody?: string): Promise<void> {
  if (!supported()) return Promise.resolve();
  return serial(async () => {
    const stored = await load();
    if (SHOWN.includes(entry.state)) {
      stored.entries[entry.jobId] = entry;
    } else {
      // Done, paused or off: its line goes (render only draws what's left).
      delete stored.entries[entry.jobId];
      await notifee.cancelNotification(jobNotificationId(entry.jobId)).catch(() => {});
    }
    save(stored);
    await render(stored, alert ? { jobId: entry.jobId, body: alertBody } : null);
  });
}

/** The whole board, from the server (the agent screen, the home screen):
 *  lines for jobs no longer worked on go. */
export function syncAgentBoard(agents: JobAgent[]): Promise<void> {
  if (!supported()) return Promise.resolve();
  return serial(async () => {
    const stored = await load();
    const before = Object.keys(stored.entries);
    stored.entries = {};
    for (const a of agents) if (SHOWN.includes(a.state)) stored.entries[a.job_id] = entryFromAgent(a);
    save(stored);
    for (const id of before) if (!stored.entries[id]) await notifee.cancelNotification(jobNotificationId(id)).catch(() => {});
    await render(stored, null);
  });
}

/** One job is done on the phone already (hired from the app): its line goes now. */
export function removeAgentJob(jobId: string): Promise<void> {
  if (!supported()) return Promise.resolve();
  return serial(async () => {
    const stored = await load();
    if (!stored.entries[jobId]) return;
    delete stored.entries[jobId];
    save(stored);
    await notifee.cancelNotification(jobNotificationId(jobId)).catch(() => {});
    await render(stored, null);
  });
}

export async function liveBoardOn(): Promise<boolean> {
  return (await load()).live;
}

/** The customer's switch for the live board (alerts for picks still come). */
export function setLiveBoard(on: boolean): Promise<void> {
  if (!supported()) return Promise.resolve();
  return serial(async () => {
    const stored = await load();
    stored.live = on;
    save(stored);
    if (!on) {
      for (const id of Object.keys(stored.entries)) {
        const e = stored.entries[id];
        if (WORKING.includes(e.state)) await notifee.cancelNotification(jobNotificationId(id)).catch(() => {});
      }
    }
    await render(stored, null);
  });
}

async function render(stored: Stored, alert: { jobId: string; body?: string } | null): Promise<void> {
  await channels();
  // In the name they gave it (§19), even drawn in the background.
  await loadAgentName();
  const entries = Object.values(stored.entries)
    // With the live board off, only what needs the customer stays.
    .filter((e) => stored.live || !WORKING.includes(e.state));
  for (const e of entries) {
    const alerting = alert?.jobId === e.jobId;
    // Re-posting an unchanged line with the same id is silent (onlyAlertOnce),
    // so the whole group can be redrawn on every change.
    await showJob(e, alerting, alerting ? alert?.body : undefined);
  }
  if (!entries.length) {
    await notifee.cancelNotification(SUMMARY_ID).catch(() => {});
    return;
  }
  const picks = entries.filter((e) => e.state === 'PICKED').length;
  const needs = entries.filter((e) => e.state === 'NEEDS_YOU').length;
  const working = entries.filter((e) => WORKING.includes(e.state)).length;
  const parts = [
    working ? `Working on ${working} job${working === 1 ? '' : 's'}` : null,
    picks ? `${picks} pick${picks === 1 ? '' : 's'} ready` : null,
    needs ? `${needs} need${needs === 1 ? 's' : ''} you` : null,
  ].filter(Boolean);
  await notifee.displayNotification({
    id: SUMMARY_ID,
    title: agentName(),
    body: parts.join(' · '),
    // Not jobUpdate data: tapping that cancels the notification, and
    // cancelling a group's summary takes every job's line with it.
    data: { agentHub: '1' },
    android: {
      channelId: LIVE_CHANNEL, groupId: GROUP, groupSummary: true, onlyAlertOnce: true, color: '#FFCE48',
      // Running, not news: "Clear all" leaves it; it goes when no job is left (docs/NOTIFICATIONS_DESIGN.md).
      ongoing: true, autoCancel: false,
      pressAction: { id: 'default' },
      style: { type: AndroidStyle.INBOX, lines: entries.slice(0, 6).map((e) => `${e.jobTitle} — ${speak(e.headline)}`) },
    },
  });
}

async function showJob(e: BoardEntry, alerting: boolean, alertBody?: string): Promise<void> {
  const working = WORKING.includes(e.state);
  const deadline = e.deadline ? new Date(e.deadline).getTime() : null;
  const started = e.startedAt ? new Date(e.startedAt).getTime() : null;
  const progress = working && deadline && started && deadline > started
    ? Math.round(Math.min(1, Math.max(0, (Date.now() - started) / (deadline - started))) * 100) : null;
  const ready = e.state === 'PICKED' || e.state === 'NEEDS_YOU';
  await notifee.displayNotification({
    id: jobNotificationId(e.jobId),
    title: e.jobTitle,
    subtitle: agentName(),
    body: speak(alertBody || e.headline),
    data: { jobUpdateJobId: e.jobId, jobUpdateRoute: '/applicants', agentJobId: e.jobId },
    android: {
      channelId: alerting ? ALERT_CHANNEL : LIVE_CHANNEL,
      groupId: GROUP,
      // A line that's only being redrawn doesn't buzz again.
      onlyAlertOnce: !alerting,
      // Pinned while the agent works on the job or waits on them: it leaves
      // when the job is hired, paused or done, never by "Clear all".
      ongoing: true,
      autoCancel: false,
      color: ready ? '#059669' : '#FFCE48',
      pressAction: { id: 'default' },
      // The system counts down to when it decides — no push needed for that.
      // Only while it weighs: with nobody applied there's nothing to decide,
      // and a deadline that passes with none would count on below zero.
      ...(e.state === 'WEIGHING' && deadline && deadline > Date.now()
        ? { showTimestamp: true, timestamp: deadline, showChronometer: true, chronometerDirection: 'down' as const }
        : {}),
      ...(progress !== null ? { progress: { max: 100, current: progress } } : {}),
      style: { type: AndroidStyle.BIGTEXT, text: alertBody || e.headline },
      actions: ready
        ? [{ title: e.state === 'PICKED' ? 'See the pick' : 'Choose', pressAction: { id: 'agent-applicants' } },
           { title: 'Agent', pressAction: { id: 'agent-hub' } }]
        : [{ title: 'Agent', pressAction: { id: 'agent-hub' } }],
    },
  });
}
