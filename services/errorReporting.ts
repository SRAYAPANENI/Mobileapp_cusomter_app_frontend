/**
 * Crash and error reports, to our own server (POST /client-errors,
 * docs/ERROR_HANDLING.md) — which logs them with the server's own errors,
 * and passes them to Sentry and the ops alert when those are on. No extra
 * library in the app, and nothing about the person but who they are when
 * signed in (the server reads that from the login, and scrubs the rest).
 *
 * What's reported:
 * - a screen that crashed (the crash screen, components/crash-screen.tsx);
 * - an error nothing caught, the app's last moment included (the global
 *   handler waits up to 2 s for the report, then lets the app close as before);
 * - a promise that failed with no .catch — in release builds (in development
 *   the red box shows those).
 * Never throws, never retries, and the same error is sent once a minute at most.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { BASE_URL, TokenStore } from './api';

const APP = 'customer';
const ENDPOINT = `${BASE_URL}/client-errors`;
const SAME_ERROR_GAP_MS = 60_000;
const sentAt = new Map<string, number>();
let currentScreen = '';

type Kind = 'crash' | 'error' | 'unhandled_rejection';

/** The screen open now — sent with a report (app/_layout.tsx keeps it). */
export function setReportScreen(path: string): void {
  currentScreen = path;
}

function describe(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack };
  if (typeof error === 'object' && error && 'message' in error) {
    const e = error as { message?: unknown; error_code?: unknown };
    return { message: `${String(e.error_code ?? 'Error')}: ${String(e.message)}` };
  }
  return { message: String(error) };
}

export async function reportError(error: unknown, kind: Kind = 'error', fatal = false): Promise<void> {
  try {
    const { message, stack } = describe(error);
    const key = `${kind}:${message}`;
    const now = Date.now();
    if (now - (sentAt.get(key) ?? -Infinity) < SAME_ERROR_GAP_MS) return;
    sentAt.set(key, now);
    const token = await TokenStore.getAccessToken().catch(() => null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      await fetch(ENDPOINT, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          app: APP, kind, fatal,
          message: message.slice(0, 1000) || 'Unknown error',
          stack: stack?.slice(0, 8000),
          screen: currentScreen.slice(0, 200) || undefined,
          app_version: Constants.expoConfig?.version ?? undefined,
          platform: Platform.OS,
          os_version: String(Platform.Version).slice(0, 40),
        }),
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Offline, or the server down: nothing to do about it here.
  }
}

/** An answer from our server (services/api.ts ApiError), not a bug in the app. */
function isApiError(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'error_code' in value && 'message' in value;
}

let installed = false;

/** Once, at start-up (app/_layout.tsx). */
export function installErrorReporting(): void {
  if (installed) return;
  installed = true;
  const errorUtils = (global as any).ErrorUtils;
  const previous = errorUtils?.getGlobalHandler?.();
  errorUtils?.setGlobalHandler?.((error: unknown, isFatal?: boolean) => {
    // The report first (a fatal error closes the app), then what happened before.
    const sent = reportError(error, isFatal ? 'crash' : 'error', !!isFatal);
    const wait = isFatal ? Promise.race([sent, new Promise((r) => setTimeout(r, 2_000))]) : Promise.resolve();
    wait.finally(() => previous?.(error, isFatal));
  });
  if (!__DEV__) {
    // A rejection counts once it's still unhandled 2 s on: a .catch added a
    // moment later is common and fine. The server's own answers (an ApiError,
    // services/api.ts) aren't reported — the server already knows its errors.
    const pending = new Map<number, ReturnType<typeof setTimeout>>();
    (global as any).HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (id: number, rejection: unknown) => {
        if (isApiError(rejection)) return;
        pending.set(id, setTimeout(() => { pending.delete(id); reportError(rejection, 'unhandled_rejection'); }, 2_000));
      },
      onHandled: (id: number) => {
        clearTimeout(pending.get(id));
        pending.delete(id);
      },
    });
  }
}
