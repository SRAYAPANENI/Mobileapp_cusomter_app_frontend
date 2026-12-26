/**
 * SkoFy Customer App — API Client
 *
 * Real HTTP calls to the FastAPI backend.
 * - Tokens stored securely via expo-secure-store
 * - Bearer token auto-attached to every authenticated request
 * - Auto-refreshes access token on 401
 * - Consistent error format matches backend: { success, error_code, message }
 *
 * BASE_URL:
 *   Local dev on emulator  → http://10.0.2.2:8000/v1   (Android emulator localhost)
 *   Local dev on simulator → http://localhost:8000/v1   (iOS simulator)
 *   Physical device        → http://<YOUR_LAN_IP>:8000/v1  ← update DEV_LAN_IP below
 *   Production             → https://api.skofy.com/v1
 */

import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { checkNow, reportReachable, setHealthCheck } from '@/services/server-status';
import { File, Paths } from 'expo-file-system';
import type { PersonPickupRules, PickupDetails, PickupSource, ShoppingItem } from '@/services/pickupOptions';
import { deviceTimeZone } from '@/services/job-shape';
import { queryClient } from '@/services/query-client';
import { isOnlineNow } from '@/services/connection';
import { afterWrite } from '@/services/queries/invalidate';
import { loadAgentName, setAgentName, speak, speakDeep } from '@/services/agentName';

// ─── CONFIG ─────────────────────────────────────────────────────────────────
const DEV_LAN_IP = '192.168.1.6'; // Your machine's LAN IP for physical device testing

// const DEV_URL = `http://${DEV_LAN_IP}:8000/v1`;

// TEMPORARY ngrok tunnel — lets the release APK reach the local backend over
// mobile data/any network, not just the same WiFi as DEV_LAN_IP. Free-tier
// ngrok URLs are NOT stable: every time the tunnel restarts (PC reboot, ngrok
// crash, etc.) this changes and both apps need a fresh release build with the
// new URL pasted in here. Switch to a real deployed backend domain (and the
// __DEV__ check, see git history) once one exists.
// Previous accounts' URLs — each hit its monthly bandwidth cap (ERR_NGROK_725):
// const NGROK_URL = 'https://underrate-snowfield-chemist.ngrok-free.dev/v1';
// const NGROK_URL = 'https://lavender-strife-monopoly.ngrok-free.dev/v1';
const NGROK_URL = 'https://dill-unstirred-amply.ngrok-free.dev/v1';
// Dodorez API on AWS (Mumbai) — see skofy-backend/deploy/README.md.
// No laptop or ngrok tunnel needed. Switch back to NGROK_URL to test
// against a local backend.
const AWS_URL = 'https://13-207-52-180.sslip.io/v1';
// The UI test build (ui-tests/build-apk.js) points at the backend on the test
// PC instead. Only an address on that PC is accepted, so a stray variable can
// never send a real build somewhere else.
const UI_TEST_URL = process.env.EXPO_PUBLIC_UI_TEST_API_URL;
const isTestPcUrl = (url?: string): url is string =>
  !!url && /^http:\/\/(10\.0\.2\.2|127\.0\.0\.1|localhost)(:\d+)?\/v1$/.test(url);
export const BASE_URL = isTestPcUrl(UI_TEST_URL) ? UI_TEST_URL : AWS_URL;
if (__DEV__) console.log('[SkoFyApi] BASE_URL:', BASE_URL, '__DEV__:', __DEV__);

// Publishable keys are safe to ship in client code (unlike the secret key,
// which only ever lives in the backend's STRIPE_SECRET_KEY) — same
// same-file-constant convention as BASE_URL above. Replace with the real
// key from the Stripe dashboard (test mode: pk_test_...) before testing
// payments end-to-end.
export const STRIPE_PUBLISHABLE_KEY = 'pk_test_51TvsauRyqsQEDt0RCd5L6d51XipE7Ho1736WFkgfx3Qc2XgyDHkSMekLyCphMszlUpZhO9gaH6b5QVujtIdB24Yv00k8dcwdlg';

// One key per post: the same job sent again after a lost reply is the job
// already made, not a second one. A changed form, or a new post after one
// that worked, gets a new key.
const postKeys = new Map<string, string>();
function postKeyFor(payload: unknown): string {
  const same = JSON.stringify(payload);
  let key = postKeys.get(same);
  if (!key) {
    key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
    postKeys.set(same, key);
  }
  return key;
}

// ─── TOKEN STORAGE ───────────────────────────────────────────────────────────
// This app's own names. Both apps used the same ones ('skofy_access_token'
// and so on): where both run inside one host app — an iPhone development
// build or Expo Go — that's a single slot, so signing in to one app replaced
// the other's login. The other app then sent this one's token, was refused
// (403) on every screen, and stayed broken until logging out and in — which
// broke the first app in turn.
const APP_ROLE = 'customer';
const TOKEN_KEY = 'dodorez_customer_access_token';
const REFRESH_KEY = 'dodorez_customer_refresh_token';
const USER_KEY = 'dodorez_customer_user';
// Register verified the number but Create Account hasn't finished yet.
const REGISTERING_KEY = 'dodorez_customer_registering';
// The names both apps shared before: a login there is moved to this app's
// own names once, if it's this app's (adoptSharedLogin).
const SHARED = {
  token: 'skofy_access_token', refresh: 'skofy_refresh_token', user: 'skofy_user', registering: 'skofy_registering',
} as const;

// iOS keeps a keychain entry shut while the phone is locked unless it says
// otherwise — and this app is woken with the phone locked (a call's VoIP
// push, a notification). Every token read then failed, and a renewal in that
// moment was taken for "signed out". Readable once the phone has been
// unlocked after a restart; never copied to another phone by a backup.
const KEYCHAIN: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

// The keychain couldn't be read (iOS: the phone hasn't been unlocked since
// it restarted). Says nothing about the login — it's still there.
const KEYCHAIN_LOCKED: ApiError = {
  success: false,
  error_code: 'KEYCHAIN_LOCKED',
  message: 'Unlock your phone and try again.',
  details: {},
};

async function readSecure(key: string): Promise<string | null> {
  // Start-up may be moving the login to this app's own names
  // (adoptSharedLogin): read in that instant it isn't there, and the app
  // would sign itself out.
  await staleSessionCleared;
  try {
    // Not moved yet (the keychain was shut at start-up): moved now, or this
    // read counts as "can't read yet" — never as signed out.
    await ensureSharedLoginAdopted();
    return await SecureStore.getItemAsync(key);
  } catch {
    throw KEYCHAIN_LOCKED;
  }
}

// Whatever holds this account's data in memory or on the phone registers how
// to forget it; it's forgotten whenever the session is cleared (sign-out,
// deleted account, an ended session), so the next account never sees it.
const signOutForgets = new Set<() => void>();
const signedInListeners = new Set<() => void>();
/** Something Rez is about to do unless stopped, or a hire to undo (app/domain/countdowns.py). */
export interface Countdown {
  key: string;
  kind: 'OWN_PICK' | 'TEAM_PICK' | 'QUOTE' | 'SWAP' | 'TEAM_JOIN' | 'TEAM_HOURS' | 'HIRE_UNDO';
  ref: string;
  title: string;
  body: string;
  act_at: string;
  route: string;
  button: 'Stop' | 'Undo';
  token: string;
}

export function forgetOnSignOut(forget: () => void): () => void {
  signOutForgets.add(forget);
  return () => { signOutForgets.delete(forget); };
}

/** Someone just signed in (their account is stored). */
export function onSignedIn(listener: () => void): () => void {
  signedInListeners.add(listener);
  return () => { signedInListeners.delete(listener); };
}

export const TokenStore = {
  async setTokens(access: string, refresh: string) {
    signedOutOnPurpose = false;          // a new login (endSession)
    loginGeneration += 1;                // refusals of older logins can't end this one
    await SecureStore.setItemAsync(TOKEN_KEY, access, KEYCHAIN);
    await SecureStore.setItemAsync(REFRESH_KEY, refresh, KEYCHAIN);
  },
  async getAccessToken(): Promise<string | null> {
    return readSecure(TOKEN_KEY);
  },
  async getRefreshToken(): Promise<string | null> {
    return readSecure(REFRESH_KEY);
  },
  async setUser(user: AuthUser) {
    await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user), KEYCHAIN);
    signedInListeners.forEach((listener) => { try { listener(); } catch { /* never breaks a sign-in */ } });
  },
  async getUser(): Promise<AuthUser | null> {
    const raw = await readSecure(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  },
  // Verifying the number on Register creates a blank account and signs it in.
  // Until Create Account finishes it isn't a real account — the server's
  // sign-in check agrees — so a launch in between starts over at Login
  // instead of opening the app as a nameless "New User".
  async markRegistering() {
    await SecureStore.setItemAsync(REGISTERING_KEY, '1');
  },
  async finishRegistering() {
    await SecureStore.deleteItemAsync(REGISTERING_KEY);
  },
  async clear() {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync(REFRESH_KEY);
    await SecureStore.deleteItemAsync(USER_KEY);
    await SecureStore.deleteItemAsync(REGISTERING_KEY);
    // Nothing of this account's stays on hand for the next one.
    queryClient.clear();
    setAgentName(null);
    signOutForgets.forEach((forget) => { try { forget(); } catch { /* best effort */ } });
  },
};

// ─── STALE SESSION ON REINSTALL ──────────────────────────────────────────────
// iOS Keychain (what SecureStore is backed by) is explicitly NOT cleared when
// an app is deleted — standard platform behavior, not a bug here. Android's
// auto-backup can similarly restore SecureStore's encrypted prefs across a
// reinstall. Either way, a token issued to a before-uninstall install can
// still be sitting in SecureStore after a fresh install, read back by the
// splash screen as "logged in", and then rejected by the backend a moment
// later (session_version mismatch / revoked refresh token) as a "Signed Out"
// the user never actually triggered. The document directory, unlike
// SecureStore/Keychain, IS wiped on uninstall on both platforms, so the
// absence of this marker file is a reliable "this is a fresh install" signal
// regardless of platform-specific token-persistence quirks.
let installMarkerFile: File | null | undefined;
function getInstallMarkerFile(): File | null {
  if (installMarkerFile === undefined) {
    try {
      installMarkerFile = new File(Paths.document, 'install_marker.txt');
    } catch {
      installMarkerFile = null;
    }
  }
  return installMarkerFile;
}

async function clearStaleSessionAfterReinstall(): Promise<void> {
  // First, so an unfinished registration carried over is seen just below.
  // The keychain shut right now: moved on the first read instead (readSecure).
  await ensureSharedLoginAdopted().catch(() => {});
  try {
    // A registration left unfinished last time (see TokenStore.markRegistering).
    if (await SecureStore.getItemAsync(REGISTERING_KEY)) await TokenStore.clear();
    const marker = getInstallMarkerFile();
    if (marker && !marker.exists) {
      await TokenStore.clear();
      marker.write('1');
    }
  } catch {
    // Best-effort — worst case a stale session survives one extra launch
    // and gets caught by the normal "Signed Out" rejection instead.
  }
}

// Kicked off the instant this module is first evaluated — well before any
// component mounts, let alone runs a useEffect — so every independent piece
// of start-up code (the app-config socket, FCM registration, the active-job
// poll under MaintenanceGate, the splash screen's own routing decision) can
// `await` the SAME promise instead of each calling the function above on its
// own timing. They used to: whichever one happened to read the stored token
// first raced this cleanup, and on a reinstalled app with a dead pre-uninstall
// token still sitting in Keychain, several of them *did* win that race often
// enough to surface an unprompted "Signed Out" right as someone opened
// Register — nothing here depended on which screen they were on.
export const staleSessionCleared: Promise<void> = clearStaleSessionAfterReinstall();

// The role a token was issued for, from its payload — not checked here (the
// server does that); only to tell the two apps' logins apart.
function roleOf(token: string | null): string | null {
  try {
    const part = token?.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')))?.role ?? null;
  } catch {
    return null;
  }
}

/** A login saved under the names both apps used to share, moved to this
 * app's own — only if it was issued to this app. The provider app's is left
 * where it is, for that app to take; this one then opens at Login, once.
 * Written before the old copy is removed, so nothing is lost if it stops
 * half way. Throws while the keychain is shut. */
async function adoptSharedLogin(): Promise<void> {
  if (await SecureStore.getItemAsync(REFRESH_KEY)) return;
  const refresh = await SecureStore.getItemAsync(SHARED.refresh);
  if (!refresh) return;
  const access = await SecureStore.getItemAsync(SHARED.token);
  const user = await SecureStore.getItemAsync(SHARED.user);
  let role = roleOf(access);
  if (!role && user) {
    try { role = JSON.parse(user)?.role ?? null; } catch { role = null; }
  }
  if (role !== APP_ROLE) return;
  const registering = await SecureStore.getItemAsync(SHARED.registering);
  if (access) await SecureStore.setItemAsync(TOKEN_KEY, access, KEYCHAIN);
  if (user) await SecureStore.setItemAsync(USER_KEY, user, KEYCHAIN);
  if (registering) await SecureStore.setItemAsync(REGISTERING_KEY, '1');
  // Last: its presence is what says "moved" (the check at the top).
  await SecureStore.setItemAsync(REFRESH_KEY, refresh, KEYCHAIN);
  for (const key of Object.values(SHARED)) await SecureStore.deleteItemAsync(key);
}

// Once per run: requests starting together share the one move in progress;
// a keychain still shut (it threw) is tried again on the next read.
let sharedLoginChecked = false;
let sharedLoginMove: Promise<void> | null = null;
async function ensureSharedLoginAdopted(): Promise<void> {
  if (sharedLoginChecked) return;
  sharedLoginMove ??= adoptSharedLogin()
    .then(() => { sharedLoginChecked = true; })
    .finally(() => { sharedLoginMove = null; });
  await sharedLoginMove;
}

// The stored login, for deciding where the app opens. Woken with the phone
// locked after a restart, the keychain can't be read yet: this waits until
// the app is in front and asks again, instead of failing — which left the
// splash screen standing for good.
export async function storedAccessToken(): Promise<string | null> {
  await staleSessionCleared;
  for (;;) {
    try {
      return await TokenStore.getAccessToken();
    } catch {
      await new Promise<void>(resolve => {
        const retry = setTimeout(done, 2_000);
        const sub = AppState.addEventListener('change', state => { if (state === 'active') done(); });
        function done() { clearTimeout(retry); sub.remove(); resolve(); }
      });
    }
  }
}

// ─── TYPES ───────────────────────────────────────────────────────────────────
export interface AuthUser {
  user_id: string;
  role: 'customer' | 'provider';
  is_new_user: boolean;
  // True whenever this phone's Customer profile was just created — true for
  // a brand-new account, but ALSO true for an existing account (registered
  // as a Provider) that's now getting a Customer profile added for the
  // first time (dual-role support, same identity/phone). Screens deciding
  // whether to route into profile-completion should key off this, not
  // is_new_user — is_new_user alone can't distinguish those two cases.
  is_new_role: boolean;
  profile_complete: boolean;
  /** Logging in just cancelled a deletion they'd asked for. */
  account_restored?: boolean;
}

/** What to tell the person when a call failed: the server's own words when
 * it gave a reason (an ApiError — "You have a booked job with this skill"),
 * else `fallback`. Screens show this, not a fixed "Something went wrong",
 * so the reason isn't lost (docs/ERROR_HANDLING.md). */
export function errorText(err: unknown, fallback: string): string {
  const e = err as { error_code?: unknown; message?: unknown } | null;
  return e && typeof e === 'object' && typeof e.error_code === 'string' && typeof e.message === 'string' && e.message
    ? e.message : fallback;
}

export interface ApiError {
  success: false;
  error_code: string;
  message: string;
  details: Record<string, any>;
  /** Which request it was, for support to find in the server's logs. */
  request_id?: string;
}

// ─── CORE REQUEST ────────────────────────────────────────────────────────────
let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;
let _onSessionExpired: (() => void) | null = null;
// A screen that fires several parallel fetches on mount can 401 all of them
// at once — _refreshAccessToken() itself is deduped (isRefreshing/
// refreshPromise), but every one of those callers still independently hits
// this same fallback once the shared refresh comes back empty, each firing
// _onSessionExpired?.() again. Harmless when that was just a silent
// router.replace(), but it now also shows an Alert — and Alert.alert() calls
// stack instead of no-op, so a burst of these could show the "Signed Out"
// message 2-3 times in a row. Reset the moment any request next succeeds
// (the user logged back in and is making happy-path calls again), so a
// later, genuinely new session-death still surfaces the alert.
let sessionExpiredNotified = false;

export function setSessionExpiredHandler(fn: () => void): void {
  _onSessionExpired = fn;
  if (sessionEndPending) {
    sessionEndPending = false;
    fn();
  }
}

// The session is over (the server refused to renew it): forget the tokens and
// tell the app once — the "Signed Out" message, then the login screen. Every
// path that finds a dead session ends here, so none leaves the app looking
// signed in with nothing loading. Ended before the app registered its handler
// (during start-up): told as soon as it does.
let sessionEndPending = false;
// Set by logout, cleared by the next login (TokenStore.setTokens).
let signedOutOnPurpose = false;
// Which login this is: one more on every sign-in (TokenStore.setTokens). A
// request remembers the login it was sent under, and a refusal ends that
// login only. A screen that asked a moment before the person signed in got
// its refusal a moment after — and, where the keychain is slow, that refusal
// wiped the brand-new login ("Signed out" right after signing in).
let loginGeneration = 0;

/** Ends the session if the login a refusal was about is still the current one. */
async function endSessionFor(generation: number): Promise<boolean> {
  if (generation !== loginGeneration) return false;
  await endSession();
  return true;
}

async function endSession(): Promise<void> {
  await TokenStore.clear();
  // They logged out themselves: a request still in flight then being refused
  // is expected — never a "Signed out" message on the login screen.
  if (signedOutOnPurpose) return;
  if (sessionExpiredNotified) return;
  sessionExpiredNotified = true;
  if (_onSessionExpired) _onSessionExpired();
  else sessionEndPending = true;
}


// fetch has no timeout of its own: on a dead connection a call can hang for
// minutes with the button spinning. Every call gets a limit; uploads (photos,
// videos, voice notes) get a longer one.
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;

// The server (or the proxy in front of it) answering that the server is down.
const GATEWAY_DOWN = new Set([502, 503, 504]);

// While unreachable, services/server-status.ts asks /health every few seconds.
setHealthCheck(async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(`${BASE_URL}/health`, { signal: controller.signal, headers: { 'ngrok-skip-browser-warning': 'true' } });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
});

// A read that got no answer is asked once more after a moment before the app
// says "Can't reach Dodorez": a short drop on the phone's connection, or the
// server restarting, used to show the banner at once. Only reads: a write
// that got no answer may still have reached the server, so it's never repeated
// here. A timeout isn't repeated either — it has already waited long enough.
const RETRY_READ_AFTER_MS = 2_000;

type Attempt =
  | { response: Response; down: boolean }
  | { error: ApiError; timedOut: boolean };

async function attempt(url: string, init: RequestInit, ms: number): Promise<Attempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    // Any answer means the server is there; a proxy's gateway error means it
    // isn't (services/server-status.ts — the "Can't reach Dodorez" banner).
    // Our API's own 502/503 (payments, the assistant or SMS unavailable)
    // come as JSON, from a server that's up, so they don't count.
    const fromApi = (response.headers.get('content-type') ?? '').includes('application/json');
    // A tunnel to a local backend (ngrok) answers with its own error when the
    // backend behind it is down or the tunnel is over its limit.
    const tunnelDown = !!response.headers.get('ngrok-error-code');
    return { response, down: tunnelDown || (!fromApi && GATEWAY_DOWN.has(response.status)) };
  } catch {
    const timedOut = controller.signal.aborted;
    return {
      timedOut,
      error: {
        success: false,
        error_code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: timedOut
          ? 'This is taking too long. Please check your connection and try again.'
          : "Couldn't reach the server. Please check your connection and try again.",
      } as ApiError,
    };
  } finally {
    clearTimeout(timer);
  }
}

function worthRetrying(result: Attempt, init: RequestInit): boolean {
  const read = !init.method || init.method.toUpperCase() === 'GET';
  if (!read) return false;
  return 'response' in result ? result.down : !result.timedOut;
}

async function timedFetch(url: string, init: RequestInit, ms = REQUEST_TIMEOUT_MS): Promise<Response> {
  let result = await attempt(url, init, ms);
  if (worthRetrying(result, init)) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_READ_AFTER_MS));
    result = await attempt(url, init, ms);
  }
  if ('response' in result) {
    reportReachable(!result.down);
    return result.response;
  }
  // Offline: the phone's fault, not the server's — the banner says offline.
  // Online: one request that got no answer (slow, or the signal dropped) isn't
  // proof the server is down — ask /health before saying "Can't reach Dodorez".
  if (isOnlineNow()) void checkNow();
  throw result.error;
}

/** An agent call: its words in the name the customer gave it (services/agentName.ts), errors too. */
async function agentRequest<T = any>(endpoint: string, options: RequestInit & { skipAuth?: boolean; timeoutMs?: number } = {}): Promise<T> {
  // The name kept on the phone first: a screen opened straight from a
  // notification can ask before anything else has read it, and what comes
  // back would say "Rez" for as long as the screen keeps it.
  await loadAgentName().catch(() => {});
  try {
    return speakDeep(await request<T>(endpoint, options));
  } catch (err: any) {
    if (err && typeof err.message === 'string') throw { ...err, message: speak(err.message) };
    throw err;
  }
}

async function request<T = any>(
  endpoint: string,
  options: RequestInit & { skipAuth?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  const { skipAuth = false, timeoutMs, ...fetchOptions } = options;
  if (pendingServerLogout && endpoint.startsWith('/auth/')) await pendingServerLogout;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
    ...((fetchOptions.headers as Record<string, string>) || {}),
  };
  // A form (photos): fetch sets the multipart boundary itself.
  if (fetchOptions.body instanceof FormData) delete headers['Content-Type'];

  const generation = loginGeneration;
  let sentToken: string | null = null;
  if (!skipAuth) {
    sentToken = await TokenStore.getAccessToken();
    if (sentToken) {
      headers['Authorization'] = `Bearer ${sentToken}`;
    }
  }

  const fullUrl = `${BASE_URL}${endpoint}`;
  // Forms, and photos sent inside the JSON, are uploads.
  const limit = timeoutMs ?? (fetchOptions.body instanceof FormData
    || (typeof fetchOptions.body === 'string' && fetchOptions.body.length > 200_000)
    ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
  if (__DEV__) console.log('[fetch]', fetchOptions.method || 'GET', fullUrl);
  let response: Response;
  try {
    response = await timedFetch(fullUrl, { ...fetchOptions, headers }, limit);
    if (__DEV__) console.log('[fetch RESPONSE]', response.status, fullUrl);
  } catch (networkErr: any) {
    if (__DEV__) console.error('[fetch ERROR]', fullUrl, networkErr?.message ?? networkErr);
    throw networkErr;
  }

  // Auto-refresh on 401
  if (response.status === 401 && !skipAuth) {
    const again = async (token: string, ofLogin: number): Promise<T> => {
      headers['Authorization'] = `Bearer ${token}`;
      const retried = await timedFetch(fullUrl, { ...fetchOptions, headers }, limit);
      await endSessionIfRefused(retried, ofLogin);
      const result = await _parseResponse<T>(retried);
      afterWrite(endpoint, fetchOptions.method);
      return result;
    };
    // Signed in since this was sent: ask again as the new login.
    const signedInSince = async (): Promise<string | null> =>
      generation !== loginGeneration ? TokenStore.getAccessToken() : null;
    const newer = await signedInSince();
    if (newer) return again(newer, loginGeneration);
    // Sent signed out: refused for that, and there's no session to end.
    if (!sentToken) throw NOT_SIGNED_IN;
    const newToken = await _refreshAccessToken();
    if (newToken) return again(newToken, generation);
    // Refresh refused → signed out (unless they've signed in again since)
    if (await endSessionFor(generation)) {
      throw { success: false, error_code: 'SESSION_EXPIRED', message: 'Please log in again.' } as ApiError;
    }
    const current = await signedInSince();
    if (current) return again(current, loginGeneration);
    throw NOT_SIGNED_IN;
  }

  if (response.ok) {
    sessionExpiredNotified = false;
  }

  const result = await _parseResponse<T>(response);
  // What this write changed is read again, wherever it's shown.
  afterWrite(endpoint, fetchOptions.method);
  return result;
}

// A token renewed a moment ago and still refused: the login is over. Left
// alone, the app looked signed in while every screen failed to load, and only
// logging out and in again got out of it. Only the token's own refusals
// count — a wrong password is a 401 too.
const SESSION_REFUSED = new Set(['INVALID_TOKEN', 'TOKEN_REVOKED']);
async function endSessionIfRefused(response: Response, generation: number): Promise<void> {
  if (response.status !== 401) return;
  const body = await response.clone().json().catch(() => null);
  if (!SESSION_REFUSED.has(body?.error_code)) return;
  if (await endSessionFor(generation)) {
    throw { success: false, error_code: 'SESSION_EXPIRED', message: 'Please log in again.' } as ApiError;
  }
}

/** Not signed in any more, or never was: stop retrying and leave it to the login screen. */
export function isSignedOutError(err: any): boolean {
  return err?.error_code === 'SESSION_EXPIRED' || err?.error_code === 'NOT_SIGNED_IN';
}

// Asked while signed out (a screen still open behind the login screen): not
// "Signed out" — there was no session to end.
const NOT_SIGNED_IN: ApiError = {
  success: false,
  error_code: 'NOT_SIGNED_IN',
  message: 'Please log in.',
  details: {},
};

async function _parseResponse<T>(response: Response): Promise<T> {
  let json: any;
  try {
    json = await response.json();
  } catch {
    // The server didn't return valid JSON at all — most often a proxy/
    // tunnel's own error page (e.g. ngrok's branded HTML page when the
    // tunnel is down or over its bandwidth cap) instead of our API's JSON
    // error shape. Unguarded, response.json() throws a raw SyntaxError
    // ("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON") straight
    // into whatever alert the caller shows — exactly the kind of internals
    // leaking into the UI this was meant to stop.
    throw {
      success: false,
      error_code: 'INVALID_RESPONSE',
      message: "Couldn't reach the server. Please check your connection and try again.",
    } as ApiError;
  }
  if (!response.ok) {
    // Our side broke (a 500): the message says so, with a short reference
    // the person can quote to support — the server's logs carry the full ID.
    if (json?.error_code === 'INTERNAL_ERROR' && typeof json.request_id === 'string') {
      json.message = `${json.message} (Ref: ${json.request_id.slice(0, 8)})`;
    }
    throw json as ApiError;
  }
  // Backend wraps all responses in { success: true, data: ... }
  return json.data !== undefined ? json.data : json;
}

async function _refreshAccessToken(): Promise<string | null> {
  if (isRefreshing) return refreshPromise;
  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const refreshToken = await TokenStore.getRefreshToken();
      if (!refreshToken) return null;
      const response = await timedFetch(`${BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      // Only a refusal ends the session. A server error (a 502 mid-deploy)
      // says nothing about the token, so it's thrown as "couldn't reach the
      // server" and the user stays signed in.
      if (response.status >= 500) {
        throw {
          success: false,
          error_code: 'NETWORK_ERROR',
          message: "Couldn't reach the server. Please check your connection and try again.",
        } as ApiError;
      }
      if (!response.ok) return null;
      const json = await response.json();
      const newToken: string = json.data?.access_token;
      // The backend now rotates the refresh token on every use (consumes
      // the one just presented, issues a fresh one) — this MUST be stored
      // in place of the old one, or the next refresh attempt replays an
      // already-rotated-away token, which the backend now treats as a
      // stolen-token signal and revokes every session for this role.
      const newRefreshToken: string | undefined = json.data?.refresh_token;
      if (newToken) {
        await SecureStore.setItemAsync(TOKEN_KEY, newToken, KEYCHAIN);
      }
      if (newRefreshToken) {
        await SecureStore.setItemAsync(REFRESH_KEY, newRefreshToken, KEYCHAIN);
      }
      return newToken ?? null;
    } catch (err: any) {
      // No answer (offline, timed out) isn't a refusal either: keep the
      // tokens. Nor is a keychain that's shut, or one that wouldn't take the
      // renewed pair: the server hands it over again when the old refresh
      // token comes back (app/domain/refresh_reuse.py).
      if (['TIMEOUT', 'NETWORK_ERROR', 'KEYCHAIN_LOCKED'].includes(err?.error_code)) throw err;
      if (!err?.error_code) throw KEYCHAIN_LOCKED;
      return null;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

/** Jobs per tab of the customer's Your Jobs page (GET /jobs/counts). */
export interface JobTabCounts {
  open: number;
  ongoing: number;
  completed: number;
  cancelled: number;
}

// ─── JOB SHAPE ───────────────────────────────────────────────────────────────
// Mirrors the backend's JobShapeIn (app/schemas/job.py).
/** An online job's meeting (skofy-backend app/services/meeting_service.py):
 * the link, and the short address that opens it in a laptop's browser. */
/** One thing Dodorez checked on a job (server app/domain/job_facts.py). */
export interface JobFact {
  key: string;
  text: string;
  tone: 'GOOD' | 'NOTE' | 'CONCERN';
}

export interface MeetingInfo {
  url: string;
  code: string;
  /** Null when the server has no public address set — no "on a computer" then. */
  short_link: string | null;
  set_by: 'customer' | 'provider' | null;
}

export interface JobShapePayload {
  venue: 'CUSTOMER_PLACE' | 'PROVIDER_PLACE' | 'ROUTE' | 'ONLINE';
  timing: 'ONCE' | 'WINDOW' | 'STAY' | 'RECURRING';
  custody: 'NONE' | 'ITEM' | 'LIVING_BEING' | 'HOME';
  pricing_unit: 'VISIT' | 'HOUR' | 'DAY' | 'NIGHT' | 'ITEM' | 'FIXED' | 'QUOTE';
  ends_at?: string | null;
  recurrence?: Record<string, unknown> | null;
  requirements?: string[];
  details?: Record<string, string>;
  /** What's left in care — each pet's needs, or the item (services/care-sheet.ts).
   * Sent when posting; read back without the vet and emergency contact
   * unless you're the customer or the hired provider. */
  care_sheet?: Record<string, unknown> | null;
}

// ─── LOGOUT ON THE SERVER ────────────────────────────────────────────────────
// After this phone has signed out: the server revokes the login and forgets
// this phone's push tokens. With the tokens captured before they were
// cleared, so nothing here can sign anyone in again or show "Signed out".
// An access token past its 15 minutes is renewed first, or the server would
// refuse the logout and the login would live on there. Best effort: offline,
// the phone is signed out all the same, and it deleted its own push token.
// The server's logout revokes every login for the role, so one still on its
// way could end a login made after it: signing in (any /auth/ call) waits
// for it first — normally well under a second, at most its two timeouts.
let pendingServerLogout: Promise<void> | null = null;

async function _logoutOnServer(access: string | null, refresh: string | null, body: object): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' };
  try {
    let token = access;
    if ((!token || _expiresWithin(token, 30)) && refresh) {
      const renewed = await timedFetch(`${BASE_URL}/auth/refresh`, {
        method: 'POST', headers, body: JSON.stringify({ refresh_token: refresh }),
      }, 10_000);
      if (renewed.ok) token = (await renewed.json())?.data?.access_token ?? token;
    }
    if (!token) return;
    await timedFetch(`${BASE_URL}/auth/logout`, {
      method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
    }, 10_000);
  } catch {
    // Offline or refused: signed out on this phone regardless.
  }
}

// ─── TOKEN FOR LIVE CONNECTIONS ──────────────────────────────────────────────
// request() refreshes on a 401, but a WebSocket gets no 401 — the server just
// closes it (4401) when the token in the auth message has expired (access
// tokens live 15 minutes). Screens that opened their socket with the stored,
// expired token silently lost live chat and calls: offers were never
// delivered and nothing rang. Every socket gets its token from here.
export async function getFreshAccessToken(): Promise<string | null> {
  const generation = loginGeneration;
  const token = await TokenStore.getAccessToken();
  if (token && !_expiresWithin(token, 60)) return token;
  // Never signed in on this phone at all (a fresh install, or signed out):
  // no refresh token to try, and nothing to call "Signed out" on — a socket
  // started unconditionally at root mount (app-config, calls) used to reach
  // this with literally no session and still trigger the session-expired
  // alert, which read as a lie to someone who'd never logged in.
  if (!(await TokenStore.getRefreshToken())) return null;
  try {
    const fresh = await _refreshAccessToken();
    if (fresh) return fresh;
    // Refused: the session is over — signed out, not left half-working
    // (unless they signed in again meanwhile: then that login is the answer).
    if (await endSessionFor(generation)) return null;
    return TokenStore.getAccessToken();
  } catch {
    // Offline: hand back the stored token; the socket just retries later.
    return token;
  }
}

function _expiresWithin(token: string, seconds: number): boolean {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof exp !== 'number' || exp * 1000 - Date.now() < seconds * 1000;
  } catch {
    return true;
  }
}

// ─── API SURFACE ─────────────────────────────────────────────────────────────
/** A voice call on a support ticket (backend: app/services/support_call_service.py). */
export interface SupportCallView {
  id: string;
  ticket_id: string;
  subject: string | null;
  status: 'RINGING' | 'ACTIVE' | 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED';
  /** 'user' = this person called; 'agent' = support called them. */
  started_by: 'user' | 'agent';
  agent_name: string;
  answered_at: string | null;
  duration_seconds: number | null;
}

export interface SupportCallStatus {
  can_call: boolean;
  /** Why they can't call right now (closed, nobody has the ticket yet, agent away). */
  reason: string | null;
  agent_name: string | null;
  live_call: SupportCallView | null;
}

/** Job-cost checkout amounts — see the backend's offer_pricing.py. An offer
 * and a credit are Dodorez's cost; the provider's share never changes. */
export interface CheckoutBreakdown {
  /** The agreed quote, and the visiting fee already paid that counts toward
   * it (job_amount is what's left of it) — the invoice preview only. */
  quote?: number;
  visit_credit?: number;
  job_amount: number;
  discount: number;
  /** The customer fee: 3%, at most $15, the same however they pay. */
  service_fee: number;
  /** The old pass-through card fee — only when the server is set to it. */
  processing_fee: number;
  /** A Dodorez credit used on this payment. */
  credit: number;
  total: number;
  /** A booking: what's held on the card now (total is what they pay with no waiting). */
  hold?: { most: number; wait_hold: number; on_card: boolean };
}

/** The middle half of accepted quotes for a kind of job nearby (§11). */
export interface PriceRange { low: number; typical: number | null; high: number; samples: number; source?: 'LOCAL' | 'US' }
/** One way a job is paid and what it usually comes to — nearby, or typical in the US. */
export interface PricePart { pricing: 'QUOTE' | 'HOUR' | 'VISIT' | 'NIGHT' | 'DAY'; low: number; high: number; source: 'LOCAL' | 'US'; samples: number; typical: number | null }
export interface HowYoullPay { parts: PricePart[]; fee: Omit<PricePart, 'pricing'> | null }

/** How long the agent waits for better applicants. */
export type AgentPatience = 'FAST' | 'BALANCED' | 'BEST';
export type AgentProfessionMode = 'OFF' | 'SUGGEST' | 'HIRE';

/** What the agent may do alone (docs/AI_CUSTOMER_AGENT_DESIGN.md §13). Money
 *  arrives as strings (exact decimals); the screen reads them with Number(). */
export interface AgentAutonomy {
  /** Off on the server: Book for me isn't offered yet. */
  available: boolean;
  per_job_limit: string | null;
  monthly_limit: string | null;
  spent_this_month: string;
  undo_minutes: number;
  accept_quotes: boolean;
  contact_name: string | null;
  contact_phone: string | null;
  /** The person replied YES to our text asking them. */
  contact_agreed: boolean;
  /** Asked, no YES yet. */
  contact_pending?: boolean;
  text_codes: boolean;
  /** Jobs that can be done with nobody home (outdoor work, deliveries) start with it on. */
  nobody_home_default?: boolean;
  /** §18: added work approved and paid like a quote, within the limits. */
  accept_extra_work?: boolean;
  /** §18: the hired provider's questions answered in chat from house_notes. */
  answer_providers?: boolean;
  house_notes?: string | null;
  has_card: boolean;
  /** A test server without texting: the app shows what the person would get. */
  test_texts?: boolean;
}

/** The agent offers to book a provider regularly (§18). */
export interface AgentRepeatOffer {
  job_id: string;
  title: string;
  provider_name: string | null;
  cadence: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';
  headline: string;
  detail: string;
  last_price: number | null;
}

/** Quiet hours: minutes after local midnight; null for none. */
export interface AgentQuietHours {
  quiet_from: number | null;
  quiet_to: number | null;
  timezone: string | null;
}

/** A text a test server kept instead of sending (only the customer's own person's). */
/** Nobody will be home: the proof in place of the code, and when the pay goes. */
export interface NobodyHomeView {
  since: string;
  arrival_photo_url: string | null;
  work_photos: string[];
  /** The vision check of the after photos; null when it couldn't check. */
  work_photos_related: boolean | null;
  approved_at: string | null;
  pay_release_at: string | null;
}

export interface NobodyHomeStatus {
  available: boolean;
  /** Why it can't be done with nobody home. */
  reason: string | null;
  /** Until the provider arrives. */
  changeable: boolean;
  on: boolean;
  /** A delivery: left at the door with its drop-off photo (shown with the trip). */
  delivery?: boolean;
  view: NobodyHomeView | null;
}

export interface AgentTestText {
  to: string;
  body: string;
  at: string;
  /** Their reply (played on the test server), not a text to them. */
  from_them?: boolean;
}

export interface AgentAutonomyUpdate {
  per_job_limit: number | null;
  monthly_limit: number | null;
  undo_minutes: number;
  accept_quotes: boolean;
  contact_name: string | null;
  contact_phone: string | null;
  contact_agreed: boolean;
  text_codes: boolean;
  nobody_home_default: boolean;
  accept_extra_work?: boolean;
  answer_providers?: boolean;
  /** Left out: kept as saved. '' clears them. */
  house_notes?: string;
}

/** What the customer calls their agent (§19). custom: false while it's the default, Rez. */
export interface AgentName {
  name: string;
  custom: boolean;
  /** Their first name, as providers see it before the agent's. */
  owner?: string | null;
  /** Exactly what providers see, e.g. "Sam's Rez (AI)". */
  seen_as?: string;
}

/** What the agent did alone on a job: its hire, and whether it can still be undone. */
export interface AgentJobAction {
  status: 'DONE' | 'UNDONE';
  hired_at: string;
  paid: string;
  can_undo: boolean;
  undo_until: string | null;
}

/** The customer's hiring agent. `min_rating` applies to providers with reviews only. */
export interface AgentSettings {
  enabled: boolean;
  wishes: string | null;
  min_rating: number | null;
  patience: AgentPatience;
  /** Only professions set apart from the main choice; the rest follow it.
   *  HIRE ("Book for me"): hires and pays alone within the limits (AgentAutonomy). */
  by_profession: Record<string, AgentProfessionMode>;
  /** The main choice for every kind of job: suggest, or book for me. */
  default_mode?: 'SUGGEST' | 'HIRE';
  /** Read-only: professions worth offering a setting for (the customer's own first). */
  professions?: string[];
}

export interface AgentSuggestion {
  id: string;
  /** SUGGEST: hire this applicant. NONE_SUITABLE: nobody fits; the customer decides. */
  kind: 'SUGGEST' | 'NONE_SUITABLE';
  application_id: string | null;
  provider_id: string | null;
  provider_name: string | null;
  reason: string;
  created_at: string;
}

/** What the hiring agent is doing on one job (docs/AI_CUSTOMER_AGENT_DESIGN.md §12). */
export type JobAgentState =
  | 'OFF' | 'PAUSED' | 'WATCHING' | 'WEIGHING' | 'RECHECKING' | 'PICKED' | 'NEEDS_YOU' | 'DONE';

export interface JobAgent {
  job_id: string;
  title: string;
  profession: string | null;
  state: JobAgentState;
  /** One line in the customer's words; times are the app's to show. */
  headline: string;
  started_at: string;
  /** It decides by then at the latest; null when it isn't working on it. */
  deadline: string | null;
  applicants: number;
  still_deciding: number;
  /** What applies to this job: its own, else the customer's. */
  patience: AgentPatience;
  own_patience: AgentPatience | null;
  paused: boolean;
  pick_application_id: string | null;
  reason: string | null;
  /** It hires alone on this job (Book for me). */
  hands_off?: boolean;
  /** This job's code texted to their trusted person; null: their usual. */
  code_to_contact?: boolean | null;
  /** The most it may spend on this job alone; null: their default per job. */
  spend_limit?: string | null;
}

/** A job's own spending limit, and what to suggest for it. */
export interface AgentJobLimit {
  limit: string | null;
  default: string | null;
  monthly_limit: string | null;
  suggested: string | null;
  /** NEARBY: from what jobs like it cost nearby. DEFAULT: their default per job. */
  source: 'NEARBY' | 'DEFAULT' | 'NONE';
  usual_low: string | null;
  usual_high: string | null;
  samples: number;
}

/** Why the agent chose who it chose (§17): its reason, and how they compared
 *  with everyone it weighed — counted from what it was shown, not guessed. */
export interface AgentPickWhy {
  provider_name: string | null;
  hired: boolean;
  by_agent: boolean;
  reason: string;
  decided_at: string;
  weighed: number | null;
  points: { key: string; text: string; tone: 'BEST' | 'GOOD' | 'NOTE' }[];
  checked: string[];
  others: { rating: number | null; reviews: number; jobs_done: number; price: number | null; miles: number | null }[];
}

/** A job where the agent's pick was hired (§17). */
export interface AgentHire {
  job_id: string;
  title: string;
  status: string;
  hired_at: string | null;
  provider_name: string | null;
  /** True: the agent hired alone. False: they tapped Hire on its pick. */
  by_agent: boolean;
  /** The job's steps and where it is (as its lock-screen tracker shows). */
  steps: string[];
  at: number;
  /** What the agent is doing on it now (app/domain/agent_after_hire.py). */
  headline: string;
  detail: string | null;
  mood: 'WORKING' | 'WAITING' | 'NEEDS_YOU' | 'DONE' | 'STOPPED';
  /** Done, cancelled or disputed (by status): in Finished, paged. */
  finished?: boolean;
  /** Where the next page of finished ones starts (with job_id). */
  sort_at?: string;
}

/** What the professions they book usually cost nearby, and a per-job limit
 *  that lets the agent hire most applicants (§17). */
export interface AgentBudgetGuide {
  /** What they book first (yours), then what else is most available nearby. */
  professions: { profession: string; basis: 'JOBS' | 'HOURLY'; low: string; high: string; samples: number; yours?: boolean }[];
  suggested_per_job: string | null;
  /** What Book for me's limits are filled in with when none are set — from
   * prices near them, else starter amounts. Reviewed before it's saved. */
  starting?: { per_job: string; monthly: string; source: 'NEARBY' | 'STARTER' };
}

/** Several skills charged by time, nearby (price_guide several_skills_guide). */
export interface SeveralSkillsGuide extends PriceRange { unit: 'HOUR' | 'DAY' | 'NIGHT'; providers: number; sets_price: string | null }

/** A saved card (skofy-backend app/domain/saved_cards.py). `default` is the
 * one that pays while the customer is away: regular bookings, Book for me. */
export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  expired: boolean;
  default: boolean;
}

export interface SavedCards {
  cards: SavedCard[];
  /** What pays from the saved card without them, in words ("Book for me"). */
  relies_on: string[];
  /** Stripe test keys: "Add test card" is offered. */
  test_cards: boolean;
}

/** A repeat booking (§13). */
export interface Series {
  id: string; title: string; provider_name: string | null; customer_name: string | null;
  cadence: 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY'; next_at: string; ends_on: string | null;
  auto_accept_up_to: number | null; status: 'PROPOSED' | 'ACTIVE' | 'PAUSED' | 'ENDED' | 'DECLINED';
}

/** A guarantee claim on a job, and whether one can be made (§12). */
export interface GuaranteeInfo {
  can_claim: boolean; reason: string | null; days: number;
  claim: {
    status: 'OPEN' | 'FIX_OFFERED' | 'FIXED' | 'REFUNDED' | 'DECLINED';
    description: string; provider_note: string | null; decision_note: string | null; refund_amount: number | null;
  } | null;
}

/** A payment opened on the server, for the PaymentSheet. */
export interface ChargeIntent {
  requires_payment: boolean; client_secret: string | null; payment_intent_id: string | null; amount: number;
  bank_payment?: boolean;
  /** Held on the card, not charged: only what's used is taken (skofy-backend app/domain/card_hold.py). */
  hold?: boolean;
}

/** Booking a job priced up front, in the customer's figures (app/domain/card_hold.py). */
export interface BookingSummary {
  price: number; fee: number;
  /** What they pay if nothing else is used (no waiting). */
  pay: number;
  /** The most waiting can add (0 without waiting). */
  wait_hold: number;
  /** Everything, if waiting is used up — what's held (or charged) now. */
  most: number;
  /** Held on the card — only what's used is taken. */
  on_card: boolean;
  /** Their Dodorez credit, already taken off `pay` and `most`. */
  credit?: number;
}

/** Work the provider asked to add mid-job (§11). */
export interface ExtraWork {
  amount: number; description: string;
  status: 'PROPOSED' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'PAID';
}

/** The hand-over photos and the updates while something is in care. */
export interface CareRecord {
  handover_at: string | null;
  handover_photos: { url: string; taken_at: string }[];
  updates: { id: string; note: string | null; photo_urls: string[]; created_at: string }[];
}

/** Whether a tip can be added, and three suggestions (§11). */
export interface TipInfo { allowed: boolean; reason: string | null; tipped: number | null; suggestions: number[] }

/** What cancelling now would do with the visiting fee (docs/MONEY_RULES_DESIGN.md §3). */
export interface CancelPreview {
  provider_gets: number;
  you_get_back: number;
  credit: number;
  explanation: string;
  stage: 'HIRED' | 'ON_THE_WAY' | 'ARRIVED' | null;
}

/** A customer's strikes: a claim contradicted by evidence (§5), or asking to
 * pay outside the app (§10). */
export interface StrikeView {
  id: string; reason: 'CONTRADICTED_CLAIM' | 'OFF_APP_PAYMENT'; job_id: string | null; note: string; created_at: string; expires_at: string;
  active: boolean; appealed_at: string | null; revoked_at: string | null; revoke_note: string | null;
  can_appeal: boolean; cannot_appeal_reason: string | null;
}

/** A photo for a form upload. */
export type PhotoFile = { uri: string; mimeType: string };

function photosForm(fields: Record<string, string>, photos: PhotoFile[]): FormData {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  photos.forEach((p, i) => {
    const ext = p.mimeType.split('/')[1] || 'jpg';
    form.append('photos', { uri: p.uri, name: `photo-${i}.${ext}`, type: p.mimeType } as any);
  });
  return form;
}

export interface CheckoutOffer {
  offer_id: string;
  code: string;
  title: string;
  description: string;
  discount: number;
  usable: boolean;
  unusable_reason: string | null;
}

export interface RTCIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/** Deleting the account (docs/ACCOUNT_DELETION_DESIGN.md). */
export interface AccountDeletionStatus {
  deletion_due_at: string | null;
  /** What has to be finished first — empty when it can be deleted now. */
  blockers: string[];
  grace_days: number;
}

/** Remote app configuration, set from the admin portal (app_config router) —
 * logo, maintenance mode, feature-module toggles, and Terms & Conditions. */
export interface AppConfig {
  logo_url: string | null;
  maintenance: { enabled: boolean; message: string | null; until: string | null; scheduled_at: string | null };
  modules: Record<string, boolean>;
  terms: { version: number; content: string; updated_at: string; needs_review?: boolean };
  version?: {
    android: { min_version: string | null; latest_version: string | null; store_url: string | null };
    ios: { min_version: string | null; latest_version: string | null; store_url: string | null };
  };
}

export const SkoFyApi = {
  account: {
    deletionStatus: async (): Promise<AccountDeletionStatus> => request('/account/deletion') as any,
    /** Texts a code to the number they log in with. */
    sendDeletionCode: async (): Promise<{ sent_to: string; mock_otp?: string | null }> =>
      request('/account/deletion/code', { method: 'POST' }) as any,
    deleteAccount: async (code: string): Promise<{ deletion_due_at: string; message: string }> =>
      request('/account/deletion', { method: 'POST', body: JSON.stringify({ code }) }) as any,
  },

  // ── Auth ──────────────────────────────────────────────────────────────────
  auth: {
    /** Is this phone still the signed-in one? A 401 here runs the normal
     * "Signed Out" flow (the account signed in on another phone). */
    checkSession: async (): Promise<{ active: boolean }> => request('/auth/session'),
    /**
     * Send OTP to phone number.
     * In dev mode (OTP_MOCK_MODE=true on backend) returns mock_otp: "123456".
     */
    // purpose: the server sends a code only if this number is (login) or
    // isn't yet (register) registered in this app — NO_ACCOUNT,
    // OTHER_ROLE_ONLY or ALREADY_REGISTERED otherwise.
    // email (register only): checked with the phone before any code is sent.
    sendOTP: async (phone: string, purpose?: 'login' | 'register'): Promise<{ message: string; expires_in_seconds: number; mock_otp?: string }> => {
      const normalised = phone.startsWith('+1') ? phone : `+1${phone.replace(/[\s\-\(\)\.]/g, '')}`;
      return request('/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: normalised, role: 'customer', purpose }),
        skipAuth: true,
      });
    },

    /** Register form: is this email free for me? Needs the signed-in session. */
    checkEmail: async (email: string): Promise<{ available: boolean }> =>
      request('/auth/email-check', { method: 'POST', body: JSON.stringify({ email }) }),

    /**
     * Verify OTP. Returns tokens + user info.
     * Automatically stores tokens and user in SecureStore.
     */
    // purpose: same check sendOTP's own purpose already ran — re-enforced
    // here too (not just trusted from that earlier call) so this endpoint
    // doesn't silently auto-create/auto-add-a-role for a phone this screen
    // never actually intended to register. Optional for the same backward-
    // compatibility reason sendOTP's is.
    verifyOTP: async (phone: string, otp: string, purpose?: 'login' | 'register'): Promise<AuthUser> => {
      const normalised = phone.startsWith('+1') ? phone : `+1${phone.replace(/[\s\-\(\)\.]/g, '')}`;
      const data = await request<{
        tokens: { access_token: string; refresh_token: string };
        user_id: string;
        role: string;
        is_new_user: boolean;
        is_new_role: boolean;
        profile_complete: boolean;
        account_restored?: boolean;
      }>('/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: normalised, otp, role: 'customer', purpose }),
        skipAuth: true,
      });
      // Defensive only — the backend already grants exactly the role
      // requested (or auto-adds a Customer profile to an existing
      // Provider-only account and returns 'customer' either way), so this
      // should never actually fire. Kept as a safety net in case the
      // contract ever changes.
      if (data.role !== 'customer') {
        throw { success: false, error_code: 'WRONG_APP', message: 'This number is registered as a Service Provider account. Please use the Dodorez Provider app.' } as ApiError;
      }
      await TokenStore.setTokens(data.tokens.access_token, data.tokens.refresh_token);
      const user: AuthUser = {
        user_id: data.user_id,
        role: 'customer',
        is_new_user: data.is_new_user,
        is_new_role: data.is_new_role,
        profile_complete: data.profile_complete,
        account_restored: !!data.account_restored,
      };
      await TokenStore.setUser(user);
      return user;
    },

    /** Login with phone number OR email + password. Stores tokens on success. */
    loginWithPassword: async (identifier: string, password: string): Promise<AuthUser> => {
      const isEmail = identifier.includes('@');
      const normalised = isEmail
        ? identifier.trim().toLowerCase()
        : (identifier.startsWith('+1') ? identifier : `+1${identifier.replace(/[\s\-\(\)\.]/g, '')}`);
      const data = await request<{
        tokens: { access_token: string; refresh_token: string };
        user_id: string;
        role: string;
        is_new_user: boolean;
        is_new_role: boolean;
        profile_complete: boolean;
        account_restored?: boolean;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: normalised, password, role: 'customer' }),
        skipAuth: true,
      });
      if (data.role !== 'customer') {
        throw { success: false, error_code: 'WRONG_APP', message: 'This number is registered as a Service Provider account. Please use the Dodorez Provider app.' } as ApiError;
      }
      await TokenStore.setTokens(data.tokens.access_token, data.tokens.refresh_token);
      const user: AuthUser = {
        user_id: data.user_id,
        role: 'customer',
        is_new_user: data.is_new_user,
        is_new_role: data.is_new_role,
        profile_complete: data.profile_complete,
        account_restored: !!data.account_restored,
      };
      await TokenStore.setUser(user);
      return user;
    },

    /** Set or update password for the logged-in user. currentPassword is
     * required when actually changing an existing password (not needed for
     * first-time setup, e.g. right after registration). A real change
     * revokes the calling session's own token server-side (along with every
     * other device's, as a security measure) and returns a fresh pair in
     * its place — stored here so the user isn't immediately bounced to
     * "Signed Out" by the very change they just made. */
    setPassword: async (password: string, currentPassword?: string) => {
      const data = await request<{
        message: string;
        tokens?: { access_token: string; refresh_token: string };
      }>('/auth/set-password', {
        method: 'POST',
        body: JSON.stringify({ password, current_password: currentPassword }),
      });
      if (data.tokens) {
        await TokenStore.setTokens(data.tokens.access_token, data.tokens.refresh_token);
      }
      return data;
    },

    /**
     * Forgot password, step 1 — separate from sendOTP (shared with login/
     * registration) because this one confirms an account exists before
     * sending anything, rather than silently allowing "no account yet"
     * the way first-time signup needs to.
     */
    sendResetOTP: async (phone: string): Promise<{ message: string; expires_in_seconds: number; mock_otp?: string }> => {
      const normalised = phone.startsWith('+1') ? phone : `+1${phone.replace(/[\s\-\(\)\.]/g, '')}`;
      return request('/auth/send-reset-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: normalised, role: 'customer' }),
        skipAuth: true,
      });
    },

    /**
     * Forgot password, step 2: no auth required — the freshly-sent OTP
     * stands in for the current password. Send it with sendResetOTP
     * first, then submit the code and the new password together here.
     */
    resetPassword: async (phone: string, otp: string, newPassword: string) => {
      const normalised = phone.startsWith('+1') ? phone : `+1${phone.replace(/[\s\-\(\)\.]/g, '')}`;
      return request('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ phone: normalised, otp, role: 'customer', new_password: newPassword }),
        skipAuth: true,
      });
    },

    /** Complete profile after first login. */
    updateProfile: async (data: { name: string; first_name?: string; middle_name?: string; last_name?: string; email?: string; id_number?: string }) =>
      request('/auth/profile/customer', { method: 'POST', body: JSON.stringify(data) }),

    /** Register FCM push token for this device. */
    registerFCMToken: async (token: string, platform: 'IOS' | 'ANDROID') =>
      request('/auth/fcm-token', {
        method: 'POST',
        body: JSON.stringify({ token, platform }),
      }),

    /** fcmToken/voipToken: this device's own push token(s), so the backend
     * can delete exactly the rows this app instance registered — a
     * logged-out device that keeps its token registered keeps receiving
     * calls/notifications for the account indefinitely. Best-effort: if
     * fetching them fails, logout still proceeds. */
    /** Signs out at once on this phone — the login is gone before anything
     * else, so a dead connection can never hold someone in. The server is
     * told in the background (_logoutOnServer). */
    logout: async (fcmToken?: string, voipToken?: string) => {
      const access = await TokenStore.getAccessToken().catch(() => null);
      const refresh = await TokenStore.getRefreshToken().catch(() => null);
      signedOutOnPurpose = true;
      await TokenStore.clear();
      pendingServerLogout = _logoutOnServer(access, refresh, { fcm_token: fcmToken, voip_token: voipToken })
        .finally(() => { pendingServerLogout = null; });
    },
  },

  // ── Customer Profile ──────────────────────────────────────────────────────
  /** The customer's hiring agent (docs/AI_CUSTOMER_AGENT_DESIGN.md): it suggests
   * whom to hire; the customer hires with the usual hire. */
  agent: {
    getSettings: async (): Promise<AgentSettings> => agentRequest('/customers/me/agent'),

    /** Wishes are checked before they're saved; a refusal comes back as an error with the reason. */
    updateSettings: async (settings: AgentSettings): Promise<AgentSettings> =>
      agentRequest('/customers/me/agent', { method: 'PUT', body: JSON.stringify(settings) }),

    /** The agent's open suggestion on a job, or null. */
    getSuggestion: async (jobId: string): Promise<AgentSuggestion | null> =>
      agentRequest(`/jobs/${jobId}/agent-suggestion`),

    /** "Not this one": never suggested again on this job. */
    dismissSuggestion: async (jobId: string): Promise<{ message: string }> =>
      agentRequest(`/jobs/${jobId}/agent-suggestion/dismiss`, { method: 'POST' }),

    /** What it's doing on each job still taking applicants, newest first. */
    jobs: async (): Promise<JobAgent[]> => agentRequest('/customers/me/agent/jobs'),

    job: async (jobId: string): Promise<JobAgent> => agentRequest(`/jobs/${jobId}/agent`),

    /** Pause it on one job, give one job its own patience (null: theirs), and
     *  whether its code goes to their trusted person (null: their usual).
     *  Send all three: each is set as given. spend_limit only when changing
     *  it (null: back to their default); left out, it's kept. */
    setJob: async (jobId: string, controls: {
      paused: boolean; patience: AgentPatience | null; code_to_contact: boolean | null; spend_limit?: number | null;
    }): Promise<JobAgent> =>
      agentRequest(`/jobs/${jobId}/agent`, { method: 'PUT', body: JSON.stringify(controls) }),

    /** This job's own limit, with a suggestion from what it costs nearby. */
    jobLimit: async (jobId: string): Promise<AgentJobLimit> => agentRequest(`/jobs/${jobId}/agent/limit`),

    getAutonomy: async (): Promise<AgentAutonomy> => agentRequest('/customers/me/agent/autonomy'),

    updateAutonomy: async (body: AgentAutonomyUpdate): Promise<AgentAutonomy> =>
      agentRequest('/customers/me/agent/autonomy', { method: 'PUT', body: JSON.stringify(body) }),

    /** Texts their person asking; they count once they reply YES. */
    askContact: async (name: string, phone: string): Promise<AgentAutonomy> =>
      agentRequest('/customers/me/agent/autonomy/contact', { method: 'POST', body: JSON.stringify({ name, phone }) }),

    /** On a test server: reply as their person would ("YES", "STOP"). */
    testReply: async (body: string): Promise<AgentAutonomy> =>
      agentRequest('/customers/me/agent/autonomy/test-reply', { method: 'POST', body: JSON.stringify({ body }) }),

    /** On a test server: the texts their person would have got. */
    testTexts: async (): Promise<AgentTestText[]> => agentRequest('/customers/me/agent/autonomy/test-texts'),

    /** Why it chose who it chose on this job (null: no pick standing). */
    why: async (jobId: string): Promise<AgentPickWhy | null> => agentRequest(`/jobs/${jobId}/agent/why`),

    /** Jobs where its pick was hired: every one still going, then the first finished ones. */
    hires: async (): Promise<AgentHire[]> => agentRequest('/customers/me/agent/hires'),
    /** The next finished ones, after the last one shown (its sort_at and job_id). */
    finishedHires: async (before: string, beforeId: string, limit = 20): Promise<AgentHire[]> =>
      agentRequest(`/customers/me/agent/hires/finished?before=${encodeURIComponent(before)}&before_id=${beforeId}&limit=${limit}`),

    /** Good providers it offers to keep coming, on the rhythm they keep (§18). */
    repeatOffers: async (): Promise<AgentRepeatOffer[]> => agentRequest('/customers/me/agent/repeat-offers'),
    dismissRepeatOffer: async (jobId: string): Promise<{ message: string }> =>
      agentRequest(`/jobs/${jobId}/agent/repeat-offer/dismiss`, { method: 'POST' }),

    /** When it doesn't bother them (§18): minutes after local midnight, both or neither. */
    quietHours: async (): Promise<AgentQuietHours> => agentRequest('/customers/me/agent/quiet-hours'),
    setQuietHours: async (body: AgentQuietHours): Promise<AgentQuietHours> =>
      agentRequest('/customers/me/agent/quiet-hours', { method: 'PUT', body: JSON.stringify(body) }),

    /** What jobs usually cost around them, for setting its budget. */
    budgetGuide: async (lat?: number, lng?: number): Promise<AgentBudgetGuide> =>
      agentRequest(`/customers/me/agent/budget-guide${lat != null && lng != null ? `?lat=${lat}&lng=${lng}` : ''}`),

    /** What it did alone on this job (null: nothing). */
    jobAction: async (jobId: string): Promise<AgentJobAction | null> => agentRequest(`/jobs/${jobId}/agent/action`),

    /** Take back its hire: free inside the undo window, before the provider sets off. */
    undoHire: async (jobId: string): Promise<{ reopened: number }> =>
      agentRequest(`/jobs/${jobId}/agent/undo`, { method: 'POST' }),

    /** What they call it (§19): Rez until they choose. Kept for the whole app. */
    name: async (): Promise<AgentName> => {
      const got = await request<AgentName>('/customers/me/agent/name');
      setAgentName(got.name);
      return got;
    },
    /** Checked before it's kept (providers see it); null or blank: back to Rez. */
    setName: async (name: string | null): Promise<AgentName> => {
      const got = await request<AgentName>('/customers/me/agent/name', { method: 'PUT', body: JSON.stringify({ name }) });
      setAgentName(got.name);
      return got;
    },
  },

  customers: {
    getProfile: async (): Promise<{
      user_id: string;
      name: string;
      first_name?: string;
      middle_name?: string;
      last_name?: string;
      phone: string;
      email?: string;
      profile_image_url?: string;
      id_number?: string;
      id_document_url?: string;
      created_at: string;
      avg_overall_rating: number | null;
      review_count: number;
    }> => request('/customers/me'),

    updateProfile: async (data: { name?: string; first_name?: string; middle_name?: string; last_name?: string; email?: string; id_number?: string; id_document_url?: string; profile_image_url?: string }) =>
      request('/customers/me', { method: 'PATCH', body: JSON.stringify(data) }),

    /** Providers this customer has booked more than once, most-booked first
     * — Repeat Provider dashboard feature (find/re-book someone you've used
     * before, instead of needing their number saved off-platform). */
    getRepeatProviders: async (): Promise<Array<{
      provider_id: string;
      name: string;
      profile_image_url: string | null;
      profession: string | null;
      avg_rating: number;
      is_identity_verified: boolean;
      // Set False the moment this provider is hired onto any job, True
      // again on completion — a reliable "can you book them right now"
      // signal, not a manual online/offline toggle.
      is_available: boolean;
      jobs_with_you_count: number;
    }>> => request('/customers/me/repeat-providers'),
  },

  // ── Dashboard ─────────────────────────────────────────────────────────────
  dashboard: {
    getNearbyProviders: async (lat: number, lon: number, radiusKm?: number, includeAll?: boolean): Promise<Array<{
      provider_id: string;
      name: string;
      lat: number | null;
      lng: number | null;
      distance_km: number;
      avg_rating: number;
      jobs_completed: number;
      hci_score: number;
      hci_confidence: number;
      is_identity_verified: boolean;
      is_available: boolean;
      profile_image_url?: string;
      profession?: string | null;
    }>> => {
      let url = `/providers/nearby?lat=${lat}&lon=${lon}`;
      if (radiusKm != null) url += `&radius_km=${radiusKm}`;
      if (includeAll) url += `&include_all=true`;
      return request(url);
    },

    getActiveJobs: async (): Promise<any[]> =>
      request('/jobs'),
  },

  // ── Remote app configuration (admin portal) ─────────────────────────────
  // Works logged out (maintenance gating at launch) and logged in (the
  // "terms updated" banner, via terms.needs_review) — request() already
  // attaches a bearer token whenever one exists, no skipAuth needed.
  appConfig: {
    get: async (): Promise<AppConfig> => request('/app-config?app=customer'),
    /** Explicit consent — the checkbox + Accept button on /terms. */
    acceptTerms: async (): Promise<{ accepted_version: number }> =>
      request('/app-config/customer/terms-accept', { method: 'POST' }),
    /** The live line an admin save broadcasts "app_config_changed" on
     * (app/api/v1/ws.py) — same {type:'auth', token} first message as
     * chat.getSocketUrl; the app is derived from the token's role, not a URL
     * param. Signed-in only, same as every other job/support socket here. */
    getSocketUrl: (): string => `${BASE_URL.replace(/^http/, 'ws')}/ws/app-config`,
  },

  // ── Jobs ──────────────────────────────────────────────────────────────────
  jobs: {
    create: async (payload: {
      title: string;
      description: string;
      // What kind of situation the job is (docs/JOB_SHAPE_DESIGN.md). When
      // sent, the server derives job_type/service_mode from it.
      shape?: JobShapePayload;
      skill_id?: string;
      skill_ids?: string[];
      address_id?: string;
      urgency?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
      budget_min?: number;
      budget_max?: number;
      scheduled_at?: string;
      notes?: string;
      lat?: number;
      lng?: number;
      images?: string[];
      target_provider_id?: string;
      // Backup providers asked in order if target_provider_id declines or
      // doesn't respond within the timeout. Ignored unless target_provider_id is set.
      direct_request_queue?: string[];
      posted_via?: 'MANUAL' | 'VOICE';
      // The customer's time zone — nights and days are counted in it.
      timezone?: string;
      // "STANDARD" (default) or "PICKUP_DROPOFF" — see dropoff_lat/lng and
      // pickup_place_id/pickup_place_type below. lat/lng above is the
      // pickup point for a PICKUP_DROPOFF job.
      job_type?: 'STANDARD' | 'PICKUP_DROPOFF';
      dropoff_lat?: number;
      dropoff_lng?: number;
      pickup_place_id?: string;
      pickup_place_type?: string;
      // Pickup & Drop: the drop-off as typed, how to find the door, and who
      // pays for the goods (services/pickupOptions.ts).
      dropoff_address?: string;
      pickup_address?: string;
      dropoff_notes?: string;
      /** Pickup & Delivery: what it takes to carry it — prices the trip's size extra. */
      item_size?: 'SMALL' | 'MEDIUM' | 'LARGE' | 'BULKY';
      pickup_purchase?: 'PREPAID' | 'BUY_FOR_ME';
      purchase_limit?: number | null;
      pickup_details?: PickupDetails;
      shopping_list?: ShoppingItem[];
      // From a store (an allowlisted business) or a person (any address):
      // a person pickup carries the item, its value and the declaration.
      pickup_source?: PickupSource;
      pickup_item?: string;
      item_value?: number;
      item_declared?: boolean;
      /** Which wording of the declaration was shown (GET /jobs/pickup-from-person). */
      declaration_version?: string;
      // "ON_SITE" (default) or "REMOTE" — no physical location/distance
      // matching at all (e.g. hiring a developer/consultant).
      service_mode?: 'ON_SITE' | 'REMOTE';
    }) => {
      const key = postKeyFor(payload);
      const made = await request('/jobs', { method: 'POST', body: JSON.stringify({ ...payload, post_key: key }) });
      postKeys.delete(JSON.stringify(payload));
      return made;
    },

    /** A pickup from a person: the value cap and what's never carried. */
    getPersonPickupRules: async (): Promise<PersonPickupRules> =>
      request('/jobs/pickup-from-person'),

    /** A location shared (WhatsApp, Google Maps), pasted as a link: its pin
     * and, when the link names it, the place (`name`); or — with no pin — the
     * place's name to search for. services/location-link.ts uses it. */
    resolveLocationLink: async (link: string): Promise<{ lat: number | null; lng: number | null; query: string | null; name?: string | null }> =>
      request('/jobs/pickup-location-link', { method: 'POST', body: JSON.stringify({ link }) }),

    /** Pickup & Drop: add or change the store's pickup code until the order is collected. */
    updatePickupCode: async (jobId: string, pickupCode: string) =>
      request(`/jobs/${jobId}/pickup-code`, { method: 'PATCH', body: JSON.stringify({ pickup_code: pickupCode }) }),

    /** Pickup & Drop: the code the customer gives the provider at the drop-off. */
    getDeliveryCode: async (jobId: string): Promise<{ code: string | null; expires_in_seconds: number | null }> =>
      request(`/jobs/${jobId}/delivery/code`),

    /** The server-side allowlist of Google Places types a PICKUP_DROPOFF
     * job's pickup location may be — the actual enforcement happens on the
     * backend at create() time; this is just so the app doesn't hand-
     * maintain a duplicate list that could drift from what's accepted. */
    getPickupPlaceTypes: async (): Promise<string[]> =>
      request('/jobs/pickup-place-types'),

    uploadMedia: async (files: Array<{ uri: string; type: string; name: string }>): Promise<string[]> => {
      const form = new FormData();
      for (const f of files) {
        form.append('files', { uri: f.uri, type: f.type, name: f.name } as any);
      }
      // Renewed first: these bypass request()'s renewal, and a stored token
      // past its 15 minutes was refused — the job then posted without its
      // photos, and voice posting failed, after the app sat idle a while.
      // A failure is said, never returned as "no photos": the job used to
      // post without them and nobody was told. The server's own reason (too
      // large, wrong type) is kept when it gave one.
      const failed = (message?: string): ApiError => ({
        success: false,
        error_code: 'MEDIA_UPLOAD_FAILED',
        message: message || "Your photos didn't upload. Check your connection and try again, or remove them to post without.",
        details: {},
      });
      const generation = loginGeneration;
      const token = await getFreshAccessToken().catch(() => null);
      let res: Response;
      try {
        res = await timedFetch(`${BASE_URL}/jobs/upload-media`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        }, UPLOAD_TIMEOUT_MS);
      } catch {
        throw failed();
      }
      await endSessionIfRefused(res, generation);
      const json = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(json?.data)) throw failed(res.ok ? undefined : json?.message);
      return json.data;
    },

    list: async (status?: string) =>
      request(`/jobs${status ? `?status=${status}` : ''}`),

    /** Jobs in any of these statuses, newest first, a page at a time (`after`
     * as for listTab) — for screens that show only some: job history, the
     * active-job banner. Filtering list() on the phone saw only the newest 50. */
    listByStatus: async (
      statuses: string[], limit: number, after?: { created_at: string; id: string },
    ): Promise<any[]> => {
      const q = new URLSearchParams({ limit: String(limit) });
      for (const s of statuses) q.append('status', s);
      if (after) { q.set('before_created_at', after.created_at); q.set('before_id', after.id); }
      return request(`/jobs?${q.toString()}`);
    },

    /** One tab of Your Jobs, newest first, a page at a time. `after`: the
     * last job already shown — its created_at exactly as the server sent it
     * (to the microsecond; a JS Date would round it and skip or repeat one). */
    /** One tab of Your Jobs; 'all' is every job (every status falls in one tab). */
    listTab: async (
      tab: keyof JobTabCounts | 'all', limit: number, after?: { created_at: string; id: string },
    ): Promise<any[]> => {
      const q = new URLSearchParams({ limit: String(limit) });
      if (tab !== 'all') q.set('tab', tab);
      if (after) { q.set('before_created_at', after.created_at); q.set('before_id', after.id); }
      return request(`/jobs?${q.toString()}`);
    },

    /**
     * Purpose-built for the profile screen — an accurate total job count
     * (list()'s backend query caps at 50, undercounting anyone with more)
     * plus a lightweight completed/cancelled history, instead of fetching
     * every job fully hydrated just to compute a count and filter it down.
     */
    /** How many jobs each tab of Your Jobs holds — counted on the server,
     * since list() sends only the newest 50. */
    getTabCounts: async (): Promise<JobTabCounts> =>
      request('/jobs/counts'),

    getSummary: async (): Promise<{
      total_jobs: number;
      history: Array<{
        id: string; title: string; status: string;
        inspection_fee: number; budget_min: number | null;
        created_at: string; updated_at: string;
        provider_name: string | null;
        review: { skill_rating: number; punctuality_rating: number; behaviour_rating: number; communication_rating: number; overall_rating: number; comment: string | null } | null;
        customer_review: { payment_rating: number; behaviour_rating: number; negotiation_rating: number; environment_rating: number; overall_rating: number; comment: string | null } | null;
      }>;
    }> => request('/jobs/summary'),

    get: async (jobId: string) =>
      request(`/jobs/${jobId}`),

    /** A fingerprint of the job, one cheap query (server: JobService.job_stamp)
     * — an open job screen polls this and reloads the job only when it changes. */
    stamp: async (jobId: string): Promise<{ stamp: string }> =>
      request(`/jobs/${jobId}/stamp`),
    /** An online job's meeting link (Zoom, Meet, Teams, Webex) — set or replace it. */
    setMeeting: async (jobId: string, url: string): Promise<MeetingInfo> =>
      request(`/jobs/${jobId}/meeting`, { method: 'PUT', body: JSON.stringify({ url }) }),
    clearMeeting: async (jobId: string): Promise<{ message: string }> =>
      request(`/jobs/${jobId}/meeting`, { method: 'DELETE' }),

    /** Before posting a Pickup & Delivery job: its miles and what nearby
     * providers charge (each one's exact fare shows on their application). */
    pickupEstimate: async (from: { lat: number; lng: number }, to: { lat: number; lng: number }, size = 'SMALL',
      buyLimit: number | null = null): Promise<{
      miles: number; source: 'ROAD' | 'ESTIMATE'; low: number; high: number; providers: number; typical: boolean; text: string;
      note: string | null;
      /** Where nearby fares start — a starting price, not the price. */
      from_price?: number;
      /** The trip's miles, and what most nearby providers charge. */
      detail?: string;
      /** Buy it for me: how many nearby buy for customers up to the limit, said in a line. */
      buyers?: number; buy_note?: string;
    }> => request(`/jobs/pickup-estimate?from_lat=${from.lat}&from_lng=${from.lng}&to_lat=${to.lat}&to_lng=${to.lng}&size=${size}`
      + (buyLimit ? `&buy_limit=${buyLimit}` : '')) as any,

    // Only allowed before a provider is hired (status POSTED/DISTRIBUTED) —
    // the backend rejects this once the job has moved past that.
    update: async (jobId: string, payload: {
      title?: string;
      description?: string;
      urgency?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
      budget_min?: number;
      budget_max?: number;
      scheduled_at?: string;
      /** The end of a window or a stay. */
      ends_at?: string;
      notes?: string;
      /** Pickup & Delivery only. */
      dropoff_notes?: string;
      skill_ids?: string[];
      images?: string[];
    }) => request(`/jobs/${jobId}`, { method: 'PATCH', body: JSON.stringify(payload) }),

    getApplicants: async (jobId: string) => {
      const job = await request(`/jobs/${jobId}`);
      return (job as any)?.applicants ?? [];
    },

    /** `providerId`: who the customer saw — refused if a business changed the person since. */
    hireApplicant: async (jobId: string, applicationId: string, providerId?: string) =>
      request(`/jobs/${jobId}/hire`, {
        method: 'POST',
        body: JSON.stringify({ application_id: applicationId, provider_id: providerId }),
      }),

    rejectApplicant: async (jobId: string, applicationId: string) =>
      request(`/jobs/${jobId}/applications/${applicationId}/reject`, { method: 'POST' }),

    /** Takes back a rejection. `restored` false: the time changed since, so they were asked to apply again. */
    undoRejectApplicant: async (jobId: string, applicationId: string): Promise<{ restored: boolean; message: string }> =>
      request(`/jobs/${jobId}/applications/${applicationId}/undo-reject`, { method: 'POST' }),

    dismiss: async (jobId: string) =>
      request(`/jobs/${jobId}/dismiss`, { method: 'POST' }),

    cancel: async (jobId: string, reason: string) =>
      request(`/jobs/${jobId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),

    /** What cancelling now would do with the visiting fee — shown before confirming. */
    cancelPreview: async (jobId: string): Promise<CancelPreview> =>
      request(`/jobs/${jobId}/cancel-preview`),

    // Coming earlier than a booked visit's time — asked by one of you, agreed
    // by the other (skofy-backend app/services/early_start_service.py).
    askEarlyStart: async (jobId: string, startAt: Date) =>
      request(`/jobs/${jobId}/early-start`, { method: 'POST', body: JSON.stringify({ start_at: startAt.toISOString() }) }),
    answerEarlyStart: async (jobId: string, accept: boolean) =>
      request(`/jobs/${jobId}/early-start/answer`, { method: 'POST', body: JSON.stringify({ accept }) }),
    cancelEarlyStart: async (jobId: string) =>
      request(`/jobs/${jobId}/early-start/cancel`, { method: 'POST' }),

    /** Nobody will be home (docs/AI_CUSTOMER_AGENT_DESIGN.md §15): can this job be done that way. */
    nobodyHome: async (jobId: string): Promise<NobodyHomeStatus> => request(`/jobs/${jobId}/nobody-home`),

    /** Turn it on (agreeing photos stand in for being there) or off, before the provider arrives. */
    setNobodyHome: async (jobId: string, on: boolean, agreed: boolean): Promise<NobodyHomeStatus> =>
      request(`/jobs/${jobId}/nobody-home`, { method: 'PUT', body: JSON.stringify({ on, agreed }) }),

    /** The after photos look right: the provider is paid now, not after the hold. */
    approveNobodyHomeWork: async (jobId: string): Promise<NobodyHomeStatus> =>
      request(`/jobs/${jobId}/nobody-home/approve`, { method: 'POST' }),

    /** The provider's inspection report: "Yes, it's done" or "Not done yet". */
    respondToInspection: async (jobId: string, done: boolean) =>
      request(`/jobs/${jobId}/inspection/respond`, { method: 'POST', body: JSON.stringify({ done }) }),

    /** The code to read the provider to confirm the inspection. */
    getInspectionEndCode: async (jobId: string): Promise<{ code: string }> =>
      request(`/jobs/${jobId}/inspection/end-code`),

    // Backend only accepts this for a job that's IN_PROGRESS or COMPLETED —
    // either the customer or the assigned provider may file one.
    disputeJob: async (jobId: string, reason: string) =>
      request(`/jobs/${jobId}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),

    complete: async (jobId: string) =>
      request(`/jobs/${jobId}/complete`, { method: 'POST' }),

    submitReview: async (jobId: string, review: {
      behaviour_rating: number;
      skill_rating: number;
      punctuality_rating: number;
      communication_rating: number;
      comment?: string;
      // "Did the provider ask you to pay outside the app?" (§10)
      provider_asked_off_app?: boolean | null;
      off_app_note?: string;
    }) => request(`/jobs/${jobId}/review`, { method: 'POST', body: JSON.stringify(review) }),

    /** What Dodorez itself checked on the job, shown as the customer rates:
     * arrival against the time due, photos, the inspection, disputes. Facts,
     * never stars: only the customer rates (server app/domain/job_facts.py). */
    facts: async (jobId: string): Promise<{ facts: JobFact[] }> =>
      request(`/jobs/${jobId}/facts`),

    // Finished jobs (completed or disputed) the customer hasn't rated yet.
    pendingRatings: async (): Promise<{ job_id: string; title: string; counterpart_name: string; status: string }[]> =>
      request('/jobs/pending-ratings') as any,

    broadcast: async (jobId: string) =>
      request(`/jobs/${jobId}/broadcast`, { method: 'POST' }),

    // Manually skip the current direct-request target and advance to the
    // next provider in the shortlist (or broadcast if none left).
    skipDirect: async (jobId: string) =>
      request(`/jobs/${jobId}/skip-direct`, { method: 'POST' }),

    // ── On-site inspection + invoice (bidding is retired — price is only
    // ever set after the provider inspects the job in person) ─────────────

    /** The 4-digit code to read aloud to the provider — fetched here rather
     * than relying solely on the push notification, which can be missed. */
    getInspectionOtp: async (jobId: string): Promise<{ otp: string | null; expires_in_seconds: number | null }> =>
      request(`/jobs/${jobId}/inspection/otp`),

    respondToInvoice: async (jobId: string, action: 'ACCEPT' | 'REJECT' | 'COUNTER', counterAmount?: number, counterNote?: string) =>
      request(`/jobs/${jobId}/invoice/respond`, {
        method: 'POST',
        body: JSON.stringify({ action, counter_amount: counterAmount, counter_note: counterNote }),
      }),

    /** Creates the job-cost escrow for whatever amount was actually agreed
     * (the invoice, or a counter-offer) — call once invoice.status is
     * ACCEPTED, before presenting the PaymentSheet. */
    payInvoice: async (jobId: string, offerCode?: string): Promise<{
      requires_payment: boolean; client_secret: string | null; payment_intent_id: string | null; amount: number;
      /** Bank payment (ACH) is offered too — a big job's payment. */
      bank_payment?: boolean;
    } & Partial<CheckoutBreakdown>> => request(`/jobs/${jobId}/invoice/pay`, {
      method: 'POST',
      body: JSON.stringify({ offer_code: offerCode ?? null }),
    }),

    // ── Work added mid-job, and tips (docs/MONEY_RULES_DESIGN.md §11) ─────
    extraWork: async (jobId: string): Promise<ExtraWork | null> => request(`/jobs/${jobId}/extra-work`) as any,
    declineExtraWork: async (jobId: string) => request(`/jobs/${jobId}/extra-work/decline`, { method: 'POST' }),
    /** Approves the added work and opens its payment. */
    payExtraWork: async (jobId: string): Promise<ChargeIntent> =>
      request(`/jobs/${jobId}/extra-work/pay`, { method: 'POST' }) as any,
    confirmExtraWork: async (jobId: string) => request(`/jobs/${jobId}/extra-work/confirm`, { method: 'POST' }),
    tipInfo: async (jobId: string): Promise<TipInfo> => request(`/jobs/${jobId}/tip`) as any,
    // ── A job priced up front: book and pay; check in; care (§ phase 4) ──
    /** "It's handed over": stops the waiting clock at the stop the provider is
     * at (skofy-backend app/domain/trip_wait.py). */
    stopWaiting: async (jobId: string): Promise<{ stopped_at: string; stop: 'PICKUP' | 'DROPOFF' }> =>
      request(`/jobs/${jobId}/wait/stop`, { method: 'POST' }) as any,

    payBooking: async (jobId: string, offerCode?: string | null): Promise<ChargeIntent> =>
      request(`/jobs/${jobId}/book/pay`, {
        method: 'POST', body: JSON.stringify({ offer_code: offerCode ?? null }),
      }) as any,
    /** The offers the customer can use on booking it (on its price). */
    bookingOffers: async (jobId: string): Promise<CheckoutOffer[]> =>
      request(`/jobs/${jobId}/book/offers`) as any,
    /** The bill for booking it, with or without an offer code — `total` is
     * what they pay with no waiting; `hold` says what's held on the card. */
    previewBooking: async (jobId: string, offerCode?: string): Promise<CheckoutBreakdown & {
      offer: { code: string; title: string } | null;
    }> => request(`/jobs/${jobId}/book/preview`, {
      method: 'POST', body: JSON.stringify({ offer_code: offerCode ?? null }),
    }) as any,
    confirmBooking: async (jobId: string) => request(`/jobs/${jobId}/book/confirm`, { method: 'POST' }),
    checkInCode: async (jobId: string): Promise<{ code: string | null; expires_in_seconds: number | null }> =>
      request(`/jobs/${jobId}/check-in/code`) as any,
    careRecord: async (jobId: string): Promise<CareRecord> => request(`/jobs/${jobId}/care-updates`) as any,
    /** At the provider's place, nobody to check you in — reported from there. */
    reportProviderAbsent: async (jobId: string, lat: number, lng: number): Promise<{ message: string; terms: string }> =>
      request(`/jobs/${jobId}/provider-absent`, { method: 'POST', body: JSON.stringify({ lat, lng }) }) as any,
    startTip: async (jobId: string, amount: number): Promise<ChargeIntent> =>
      request(`/jobs/${jobId}/tip`, { method: 'POST', body: JSON.stringify({ amount }) }) as any,
    confirmTip: async (jobId: string) => request(`/jobs/${jobId}/tip/confirm`, { method: 'POST' }),

    /** Offers the customer can use on this invoice, each with its discount. */
    invoiceOffers: async (jobId: string): Promise<CheckoutOffer[]> =>
      request(`/jobs/${jobId}/invoice/offers`) as any,

    /** What the customer would pay with (or without) a code — nothing is
     * charged. Rejects with the reason if the code can't be used. */
    previewInvoicePayment: async (jobId: string, offerCode?: string): Promise<CheckoutBreakdown & {
      offer: { code: string; title: string } | null;
    }> => request(`/jobs/${jobId}/invoice/preview`, {
      method: 'POST',
      body: JSON.stringify({ offer_code: offerCode ?? null }),
    }) as any,

    /** Confirms the job-cost payment landed and starts the job. Self-heals
     * against Stripe directly if the webhook hasn't arrived yet. */
    confirmJobCostPayment: async (jobId: string) =>
      request(`/jobs/${jobId}/confirm-job-cost-payment`, { method: 'POST' }),
  },

  // ── Addresses ─────────────────────────────────────────────────────────────
  addresses: {
    list: async () => request('/customers/me/addresses'),
    add: async (address: {
      label: string;
      full_address: string;
      lat?: number;
      lng?: number;
      city?: string;
      zip_code?: string;
      is_default?: boolean;
    }) => request('/customers/me/addresses', { method: 'POST', body: JSON.stringify(address) }),
    update: async (id: string, data: { label?: string; full_address?: string }) =>
      request(`/customers/me/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    setDefault: async (id: string) =>
      request(`/customers/me/addresses/${id}/default`, { method: 'PATCH' }),
    delete: async (id: string) =>
      request(`/customers/me/addresses/${id}`, { method: 'DELETE' }),
  },

  // ── Tracking ──────────────────────────────────────────────────────────────
  tracking: {
    track: async (jobId: string): Promise<{
      job_status: string;
      provider_lat: number | null;
      provider_lng: number | null;
      heading: number | null;
      destination_lat: number | null;
      destination_lng: number | null;
      distance_km: number | null;
      eta_minutes: number | null;
      /** The provider's own figures (their navigation screen), not an estimate. */
      figures_from_provider?: boolean;
      /** They've set off (missing from an older server: taken as yes). */
      set_off?: boolean;
      /** Set once the job is cancelled — shown to the customer (e.g. a refused pickup). */
      cancellation_reason?: string | null;
      /** Who called it off (CUSTOMER, PROVIDER, NO_SHOW, PICKUP_REFUSED…) — services/tracking-stage.ts cancelledLine. */
      cancel_cause?: string | null;
    }> => request(`/jobs/${jobId}/track`),
  },

  // ── Chat ──────────────────────────────────────────────────────────────────
  chat: {
    send: async (jobId: string, message: string, messageType: string = 'TEXT', imageUrl?: string) =>
      request(`/jobs/${jobId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message, message_type: messageType, image_url: imageUrl }),
      }),
    getMessages: async (jobId: string, before?: string) =>
      request(`/jobs/${jobId}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`),
    // Caller owns the WebSocket lifecycle (open/onmessage/close). No token in
    // the URL — RN's WebSocket can't set headers, and query params tend to
    // end up in proxy/tunnel access logs, so the caller must send
    // {type:'auth', token: await TokenStore.getAccessToken()} as the very
    // first message right after the socket opens instead.
    getSocketUrl: async (jobId: string): Promise<string> => {
      const wsBase = BASE_URL.replace(/^http/, 'ws');
      return `${wsBase}/ws/jobs/${jobId}`;
    },
  },

  // ── Support tickets ──────────────────────────────────────────────────────
  // No WebSocket for this one (unlike job chat above) — screens polling for
  // new admin replies do so on a plain interval.
  // Voice calls with the agent handling a support ticket (backend:
  // app/services/support_call_service.py).
  supportCalls: {
    /** Can this person call their agent now (and why not), and any live call. */
    status: async (ticketId: string): Promise<SupportCallStatus> => request(`/support-tickets/${ticketId}/call`),
    /** Ring the agent handling this ticket. */
    call: async (ticketId: string): Promise<SupportCallView> =>
      request(`/support-tickets/${ticketId}/call`, { method: 'POST' }),
    answer: async (callId: string): Promise<SupportCallView> =>
      request(`/support-calls/${callId}/answer`, { method: 'POST' }),
    /** Hang up, cancel (still ringing, the caller) or decline (still ringing, the callee). */
    end: async (callId: string): Promise<SupportCallView> =>
      request(`/support-calls/${callId}/end`, { method: 'POST' }),
    /** A pass to this call's audio on our own media server. */
    media: async (callId: string): Promise<{ url: string; token: string; room: string; recorded: boolean }> =>
      request(`/support-calls/${callId}/media`, { method: 'POST' }),
    getSocketUrl: (ticketId: string): string => `${BASE_URL.replace(/^http/, 'ws')}/ws/support/${ticketId}`,
  },

  supportTickets: {
    // openingIsSystem: the message is an automatic note (e.g. which FAQs were
    // viewed), not something the user typed — shown as from support.
    // topic: what they picked (payment, job, behaviour, account, other) —
    // decides which support team gets it.
    create: async (subject: string, message: string, jobId?: string, openingIsSystem = false, topic?: string) =>
      request('/support-tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, message, job_id: jobId, opening_is_system: openingIsSystem, topic }),
      }),
    list: async () => request('/support-tickets'),
    get: async (ticketId: string) => request(`/support-tickets/${ticketId}`),
    addMessage: async (ticketId: string, message: string) =>
      request(`/support-tickets/${ticketId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    // A photo (or PDF) with an optional caption — the paperclip in the chat.
    addAttachment: async (ticketId: string, file: { uri: string; mimeType: string; name?: string }, message = '') => {
      const form = new FormData();
      form.append('message', message);
      const ext = file.mimeType === 'application/pdf' ? 'pdf' : file.mimeType.split('/')[1] || 'jpg';
      form.append('file', { uri: file.uri, name: file.name ?? `attachment.${ext}`, type: file.mimeType } as any);
      return request(`/support-tickets/${ticketId}/attachments`, { method: 'POST', body: form });
    },
    // Records the canned self-help answer shown before any human is
    // involved, so it's part of the ticket's real conversation history —
    // an admin (or a self-resolved ticket nobody ever opens) still has a
    // full record of what was actually shown.
    addSystemMessage: async (ticketId: string, message: string) =>
      request(`/support-tickets/${ticketId}/system-message`, {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
    selfResolve: async (ticketId: string) =>
      request(`/support-tickets/${ticketId}/self-resolve`, { method: 'PATCH' }),
  },

  // ── Promotional offers ───────────────────────────────────────────────────
  offers: {
    list: async () => request('/offers'),
    get: async (offerId: string) => request(`/offers/${offerId}`),
    claim: async (offerId: string) => request(`/offers/${offerId}/claim`, { method: 'POST' }),
  },

  // ── Push notifications ──────────────────────────────────────────────────
  fcm: {
    registerToken: async (token: string, platform: 'IOS' | 'ANDROID', tokenType: 'FCM' | 'VOIP' = 'FCM') =>
      request('/auth/fcm-token', {
        method: 'POST',
        body: JSON.stringify({ token, platform, token_type: tokenType }),
      }),
  },

  // ── Payments ──────────────────────────────────────────────────────────────
  payments: {
    /** Creates the (usually small) inspection-fee escrow — call right after
     * hireApplicant() succeeds, before the provider can request the
     * inspection OTP. Bidding is retired: there's no agreed job cost yet at
     * hire time, only this fee. requires_payment is false for a "Free
     * Inspection" ($0) job — skip PaymentSheet entirely in that case. */
    createInspectionFeeIntent: async (jobId: string): Promise<{
      requires_payment: boolean; client_secret: string | null; payment_intent_id: string | null; amount: number;
    }> => request('/payments/inspection-intent', {
      method: 'POST',
      body: JSON.stringify({ job_id: jobId }),
    }),
    /** Buy it for me: holds the spending limit + the most the shopping fee
     * can be, right after hiring. Only what's bought is paid out; the rest
     * comes back (app/domain/pickup.py on the server). */
    createGoodsHoldIntent: async (jobId: string): Promise<{
      requires_payment: boolean; client_secret: string | null; payment_intent_id: string | null; amount: number;
    }> => request('/payments/goods-hold-intent', {
      method: 'POST',
      body: JSON.stringify({ job_id: jobId }),
    }),
    createEphemeralKey: async (): Promise<{ ephemeral_key_secret: string; stripe_customer_id: string }> =>
      request('/payments/ephemeral-key', { method: 'POST' }),
    // ── Payment methods: saved cards (skofy-backend app/services/saved_card_service.py) ──
    cards: async (): Promise<SavedCards> => request('/payments/cards') as any,
    /** Stripe's card form, set up to save a card without paying. */
    startAddingCard: async (): Promise<{
      setup_intent_client_secret: string; ephemeral_key_secret: string; stripe_customer_id: string;
    }> => request('/payments/cards/setup', { method: 'POST' }) as any,
    /** Stripe test keys only: saves Stripe's test Visa. */
    addTestCard: async (): Promise<SavedCards> => request('/payments/cards/test', { method: 'POST' }) as any,
    makeCardDefault: async (cardId: string): Promise<SavedCards> =>
      request(`/payments/cards/${cardId}/default`, { method: 'POST' }) as any,
    removeCard: async (cardId: string): Promise<SavedCards> =>
      request(`/payments/cards/${cardId}`, { method: 'DELETE' }) as any,
    /** Stripe test keys only: pays this open payment with Stripe's test card
     * — testing without a card. The server refuses it everywhere else. */
    payWithTestCard: async (paymentIntentId: string): Promise<{ status: string }> =>
      request('/payments/test-card', {
        method: 'POST',
        body: JSON.stringify({ payment_intent_id: paymentIntentId }),
      }),
    getStatus: async (jobId: string, purpose: 'INSPECTION_FEE' | 'JOB_COST' | 'GOODS_ADVANCE' = 'JOB_COST'): Promise<{
      status: 'PENDING_CAPTURE' | 'HELD' | 'RELEASED' | 'REFUNDED' | 'FAILED';
      /** A bank payment on its way — it takes days to clear. */
      processing?: boolean;
      amount: number;
      held_at: string | null;
      released_at: string | null;
      refunded_at: string | null;
    }> => request(`/payments/${jobId}?purpose=${purpose}`),
    /** Dodorez credits (from a provider letting them down) — used up at checkout. */
    credits: async (): Promise<{ available: number; credits: { reason: string; amount: number; remaining: number; created_at: string }[] }> =>
      request('/payments/credits'),
  },

  // ── Disputes and strikes (docs/MONEY_RULES_DESIGN.md §5) ─────────────────
  disputes: {
    /** "The inspection wasn't done" — the visiting fee is held while support reviews it. */
    disputeInspection: async (jobId: string, reason: string, photos: PhotoFile[]) =>
      request(`/disputes/jobs/${jobId}/inspection`, { method: 'POST', body: photosForm({ reason }, photos) }),
    /** Your side, while a dispute is open. */
    addStatement: async (jobId: string, body: string, photos: PhotoFile[]) =>
      request(`/disputes/jobs/${jobId}/statements`, { method: 'POST', body: photosForm({ body }, photos) }),
  },
  // ── Repeat bookings (docs/MONEY_RULES_DESIGN.md §13) ─────────────────────
  series: {
    mine: async (): Promise<Series[]> => request('/series/me') as any,
    propose: async (body: {
      job_id: string; cadence: Series['cadence']; first_at: string; ends_on?: string; auto_accept_up_to?: number;
      timezone?: string;
    }): Promise<{ id: string; message: string }> => request('/series', { method: 'POST', body: JSON.stringify(body) }) as any,
    change: async (seriesId: string, action: 'PAUSE' | 'RESUME' | 'END') =>
      request(`/series/${seriesId}/change`, { method: 'POST', body: JSON.stringify({ action }) }),
  },

  // ── The Dodorez guarantee (docs/MONEY_RULES_DESIGN.md §12) ───────────────
  guarantee: {
    get: async (jobId: string): Promise<GuaranteeInfo> => request(`/protection/jobs/${jobId}/guarantee`) as any,
    claim: async (jobId: string, description: string, photos: PhotoFile[]): Promise<{ message: string }> =>
      request(`/protection/jobs/${jobId}/guarantee`, { method: 'POST', body: photosForm({ description }, photos) }) as any,
    /** After the provider's fix: fixed, or still not. */
    result: async (jobId: string, fixed: boolean, note?: string): Promise<{ message: string }> =>
      request(`/protection/jobs/${jobId}/guarantee/result`, { method: 'POST', body: JSON.stringify({ fixed, note }) }) as any,
  },

  // ── What a job usually costs nearby (docs/MONEY_RULES_DESIGN.md §11) ────
  priceGuide: {
    forRequest: async (skillIds: string[], lat: number, lng: number): Promise<PriceRange | null> =>
      request(`/price-guide?${skillIds.map((id) => `skill_id=${id}`).join('&')}&lat=${lat}&lng=${lng}`) as any,
    /** Before posting: how it's paid, what it usually comes to, and the fee to come and look. */
    howYoullPay: async (skillIds: string[], where: 'MY_PLACE' | 'THEIR_PLACE' | 'ONLINE', lat: number | null, lng: number | null, pricing?: string | null): Promise<HowYoullPay | null> =>
      request(`/price-guide/how-youll-pay?${skillIds.map((id) => `skill_id=${id}`).join('&')}&where=${where}${lat != null && lng != null ? `&lat=${lat}&lng=${lng}` : ''}${pricing ? `&pricing=${pricing}` : ''}`) as any,
    forJob: async (jobId: string): Promise<{ range: PriceRange | null; quote_level: 'BELOW' | 'TYPICAL' | 'ABOVE' | null }> =>
      request(`/price-guide/jobs/${jobId}`) as any,
    /** Several skills charged by time: what providers nearby who do all of
     *  them charge per unit (each at their highest among them), and the skill
     *  that usually sets it — null with too few providers. */
    forSeveral: async (skillIds: string[], unit: 'HOUR' | 'DAY' | 'NIGHT', lat: number, lng: number): Promise<SeveralSkillsGuide | null> =>
      request(`/price-guide/several?${skillIds.map((id) => `skill_id=${id}`).join('&')}&unit=${unit}&lat=${lat}&lng=${lng}`) as any,
  },

  // ── Countdowns and lock-screen cards (docs/NOTIFICATIONS_DESIGN.md) ───────
  countdowns: {
    /** Their Rez's hires they can still undo, free, soonest first. */
    list: async (): Promise<Countdown[]> => request('/customers/me/countdowns') as any,
    /** The Undo on a notification: the token is the key, no login needed. */
    stop: async (token: string): Promise<{ stopped: boolean; key: string }> =>
      request('/countdowns/stop', { method: 'POST', body: JSON.stringify({ token }), skipAuth: true }) as any,
  },
  liveActivities: {
    saveStartToken: async (attributes: 'Countdown' | 'JobTracker', token: string, previous: string | null) =>
      request('/me/live-activities/start-token', { method: 'PUT', body: JSON.stringify({ attributes, token, previous }) }),
    saveActivityToken: async (key: string, token: string) =>
      request('/me/live-activities/activity-token', { method: 'PUT', body: JSON.stringify({ key, token }) }),
    forget: async (key: string) => request(`/me/live-activities/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  },  /** A hired job's steps, the same fields a push carries ({} when not theirs to track). */
  jobProgress: async (jobId: string): Promise<Record<string, string>> => request(`/jobs/${jobId}/progress`) as any,


  strikes: {
    mine: async (): Promise<{ level: number; consequences_enabled: boolean; strikes: StrikeView[] }> =>
      request('/strikes/me'),
    appeal: async (strikeId: string, reason: string): Promise<{ ticket_id: string; message: string }> =>
      request(`/strikes/me/${strikeId}/appeal`, { method: 'POST', body: JSON.stringify({ reason }) }),
  },

  // ── Skills ────────────────────────────────────────────────────────────────
  skills: {
    professions: async (): Promise<string[]> => request('/skills/professions'),
    list: async (profession?: string) =>
      request(`/skills${profession ? `?profession=${encodeURIComponent(profession)}` : ''}`),
  },

  // ── Providers (public profile — viewing an applicant's full details) ────────
  providers: {
    getDetail: async (providerId: string) => request(`/providers/${providerId}`),
    getDocuments: async (providerId: string, docType?: string) =>
      request(`/providers/${providerId}/documents${docType ? `?doc_type=${encodeURIComponent(docType)}` : ''}`),
    getReviews: async (providerId: string) => request(`/providers/${providerId}/reviews`),
    getHistory: async (providerId: string) => request(`/providers/${providerId}/history`),
  },

  // ── AI ────────────────────────────────────────────────────────────────────
  ai: {
    analyzeProblem: async (images: string[], description: string): Promise<{
      problem_summary: string;
      // '' when the suggestion wasn't a catalogue profession — the customer picks.
      profession: string;
      skills: string[];
      urgency: string;
      // Where the work happens: ONLINE when it can be done remotely
      // (websites, design, writing, online lessons), else CUSTOMER_PLACE.
      venue?: 'CUSTOMER_PLACE' | 'ONLINE';
    }> => request('/ai/analyze-problem', {
      method: 'POST',
      body: JSON.stringify({ images, description }),
    }) as any,

    voiceChat: async (messages: { role: string; content: string }[], language?: string): Promise<{
      reply: string;
      is_complete: boolean;
      job_data: {
        title: string;
        description: string;
        profession?: string;
        skill_name: string;
        skill_names?: string[];
        skill_id: string;
        skill_ids: string[];
        urgency: string;
        scheduled_at: string | null;
        notes: string;
        // The job's shape, checked server-side, plus a plain-language summary
        // of it ("At your place · one visit · price agreed after they see the job").
        shape?: JobShapePayload;
        summary?: string;
      } | null;
      // The customer asked for something Dodorez can't take yet. The app
      // offers `alternative_profession` (a real catalogue profession, or null).
      coming_soon?: boolean;
      alternative_profession?: string | null;
      // True on the turn where the assistant states its own diagnosis
      // (profession/skill inferred from the problem) and asks the customer
      // to confirm it, or asks whether they'd like to add a photo/video —
      // the frontend surfaces quick-tap buttons for these instead of
      // relying purely on speech recognition for a yes/no.
      diagnosis_check: boolean;
      ask_photo: boolean;
    }> => request('/ai/voice-chat', {
      // An AI reply can take longer than an ordinary request when the model is busy.
      timeoutMs: 60_000,
      method: 'POST',
      // The phone's time zone, so "tomorrow at 9" is the customer's 9.
      body: JSON.stringify({ messages, ...(language ? { language } : {}), ...(deviceTimeZone() ? { timezone: deviceTimeZone() } : {}) }),
    }) as any,

    // language: an ISO-639-1 code (e.g. "en", "te") echoed back from a PRIOR
    // call's response — pins Whisper to that language instead of letting it
    // re-guess from scratch on every short clip, which could (and did) flip
    // languages mid-conversation. Omit on the first call of a session.
    transcribe: async (audioUri: string, language?: string): Promise<{ text: string; language: string | null }> => {
      const token = await getFreshAccessToken();  // renewed — see uploadMedia
      const form = new FormData();
      form.append('file', { uri: audioUri, name: 'audio.m4a', type: 'audio/m4a' } as any);
      if (language) form.append('language', language);
      const res = await timedFetch(`${BASE_URL}/ai/transcribe`, {
        method: 'POST',
        headers: {
          'ngrok-skip-browser-warning': 'true',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: form,
      }, UPLOAD_TIMEOUT_MS);
      if (!res.ok) {
        // Previously threw a bare Error with no error_code at all — every
        // failure (a real rate limit, a Groq outage, an actual network drop)
        // looked identical to the caller, which is why a 429 got shown to
        // the customer as "check your internet" instead of the real reason.
        const body = await res.json().catch(() => null);
        throw {
          success: false,
          error_code: body?.error_code ?? 'UNKNOWN_ERROR',
          message: body?.message ?? `Transcription failed: ${res.status}`,
        } as ApiError;
      }
      const json = await res.json();
      return json.data;
    },
  },

  // ── Notifications ─────────────────────────────────────────────────────────
  notifications: {
    list: async (): Promise<Array<{
      id: string;
      title: string;
      body: string;
      notif_type: string;
      job_id: string | null;
      is_read: boolean;
      created_at: string;
      image_url: string | null;
    }>> => request('/notifications'),
    unreadCount: async (): Promise<number> => {
      const data: any = await request('/notifications/unread-count');
      return data?.unread_count ?? 0;
    },
    /** This app's "Push Notifications" switch (Settings). */
    getPushPreference: async (): Promise<boolean> => {
      const data: any = await request('/notifications/push-preference');
      return data?.enabled !== false;
    },
    setPushPreference: async (enabled: boolean) =>
      request('/notifications/push-preference', { method: 'PUT', body: JSON.stringify({ enabled }) }),
    readAll: async () => request('/notifications/read-all', { method: 'POST' }),
    /** "Clear all": hides every notification from the list for good (kept on
     * the server for support). Marking read alone brought them all back. */
    clearAll: async (upTo?: string) =>
      request('/notifications/clear-all', { method: 'POST', body: JSON.stringify({ up_to: upTo ?? null }) }),
  },

  // ── Job rating status ─────────────────────────────────────────────────────
  calls: {
    /** STUN/TURN servers for in-app calls, with short-lived credentials for
     * Dodorez's own relay (see backend app/services/ice_servers.py). */
    iceServers: async (): Promise<RTCIceServerConfig[]> => request('/calls/ice-servers') as any,
    /** This phone is showing the incoming call — the caller's screen switches
     * to "Ringing…". Used where there's no live socket (a push notification). */
    ringing: async (jobId: string, callId: string) =>
      request(`/calls/${jobId}/ringing`, { method: 'POST', body: JSON.stringify({ call_id: callId }) }),
    /** A pass to join this call's audio on our own media server (only for
     * the call's caller or callee). docs/CALL_RECORDING_DESIGN.md. */
    media: async (callId: string): Promise<{ url: string; token: string; room: string; recorded: boolean }> =>
      request(`/calls/${callId}/media`, { method: 'POST' }),
  },

  ratingStatus: {
    get: async (jobId: string): Promise<{ customer_has_rated: boolean; provider_has_rated: boolean }> =>
      request(`/jobs/${jobId}/rating-status`),
  },
};
