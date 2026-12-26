import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { TokenStore, forgetOnSignOut, onSignedIn } from './api';

// What this person has already been shown on this phone: the welcome slides,
// the icon tour, each first-time hint, and a hidden "Get started" list
// (docs/INTRO_DESIGN.md). Kept per account, so a second person signing in on
// the same phone gets their own introduction.
//
// It must never stand between anyone and the app: if it can't be read,
// everything counts as already seen.

export type IntroMark = 'welcome' | 'tour' | 'get-started' | 'first-apply' | `hint:${string}`;

interface IntroState { userId: string | null; ready: boolean; readable: boolean; marks: ReadonlySet<string> }

const NOT_READ: IntroState = { userId: null, ready: false, readable: true, marks: new Set() };
const UNREADABLE: IntroState = { userId: null, ready: true, readable: false, marks: new Set() };

let state = NOT_READ;
let loading: Promise<void> | null = null;
let tourEndedNow = false;
const listeners = new Set<() => void>();

const keyFor = (userId: string) => `intro_seen_${userId}`;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(next: IntroState) {
  state = next;
  listeners.forEach((l) => l());
}

async function read(): Promise<IntroState> {
  try {
    const userId = (await TokenStore.getUser())?.user_id;
    // Nobody signed in yet: home's tabs are already there under the login
    // screen when the app opens. Not an answer â€” read when they sign in.
    if (!userId) return (await TokenStore.getAccessToken()) ? UNREADABLE : NOT_READ;
    const raw = await SecureStore.getItemAsync(keyFor(userId));
    let marks: string[] = [];
    try { marks = raw ? JSON.parse(raw) : []; } catch { /* corrupt: start again */ }
    return { userId, ready: true, readable: true, marks: new Set(Array.isArray(marks) ? marks : []) };
  } catch {
    return UNREADABLE;
  }
}

function load() {
  if (state.ready || loading) return;
  const mine = read().then((next) => {
    if (loading !== mine) return;      // signed out meanwhile
    loading = null;
    set(next);
  });
  loading = mine;
}

// Signed in: whatever was read before is not about this account.
// (The same account again: nothing to forget.)
onSignedIn(async () => {
  const userId = (await TokenStore.getUser().catch(() => null))?.user_id;
  if (userId && userId === state.userId) return;
  loading = null;
  set(NOT_READ);
  load();
});
// The next account reads its own.
forgetOnSignOut(() => { loading = null; tourEndedNow = false; set(NOT_READ); });

// One write at a time: two close together could land in the wrong order and
// bring something already seen back.
let writing: Promise<unknown> = Promise.resolve();

function change(edit: (marks: Set<string>) => void) {
  const { userId } = state;
  if (!userId) return;
  const marks = new Set(state.marks);
  edit(marks);
  set({ ...state, marks });
  writing = writing.then(() => SecureStore.setItemAsync(keyFor(userId), JSON.stringify([...marks]))).catch(() => {});
}

export function markSeen(mark: IntroMark) {
  if (mark === 'tour') tourEndedNow = true;
  if (!state.marks.has(mark)) change((m) => m.add(mark));
}

/** "How it works" in Help: the icon tour runs again on the next visit home. */
export function replayTour() {
  change((m) => { m.add('welcome'); m.delete('tour'); });
}

/** The tour ended since the app was opened: other popups wait for next time. */
export const tourJustEnded = () => tourEndedNow;

export function useIntro(): { ready: boolean; seen: (mark: IntroMark) => boolean } {
  const now = useSyncExternalStore(subscribe, () => state);
  useEffect(load, [now.ready]);
  return { ready: now.ready, seen: (mark) => !now.readable || now.marks.has(mark) };
}

/** What the main tabs show: a blank moment while this is read, the welcome
 * slides, or the app. Once in the app it stays there while a sign-out is on
 * its way to the login screen — it doesn't go white under the message. */
export function useWelcome(): 'wait' | 'slides' | 'app' {
  const { ready, seen } = useIntro();
  const inApp = useRef(false);
  if (ready) inApp.current = seen('welcome');
  if (inApp.current) return 'app';
  return ready ? 'slides' : 'wait';
}
