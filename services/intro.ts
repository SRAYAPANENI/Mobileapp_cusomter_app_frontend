import * as SecureStore from 'expo-secure-store';
import { useEffect, useSyncExternalStore } from 'react';
import { TokenStore, forgetOnSignOut } from './api';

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
    if (!userId) return UNREADABLE;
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

// The next account reads its own.
forgetOnSignOut(() => { loading = null; tourEndedNow = false; set(NOT_READ); });

function change(edit: (marks: Set<string>) => void) {
  if (!state.userId) return;
  const marks = new Set(state.marks);
  edit(marks);
  set({ ...state, marks });
  SecureStore.setItemAsync(keyFor(state.userId), JSON.stringify([...marks])).catch(() => {});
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
