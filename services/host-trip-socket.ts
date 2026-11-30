import { BASE_URL, getFreshAccessToken } from './api';

// The customer's trip to the provider's place, shared while their in-app
// directions are open (app/navigate-to-host.tsx): where they are and what's
// left, over the job's live socket. The provider sees them coming
// (skofy-backend app/domain/host_trip.py) — only inside the window the
// address is given, and never kept for long. The mirror of the provider app's
// services/location-socket.ts.

const WS_BASE = BASE_URL.replace(/^https:\/\//, 'wss://').replace(/^http:\/\//, 'ws://');

let socket: WebSocket | null = null;
let openJobId: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 1000;

/** What's left of the trip — the provider's phone shows exactly these. */
export interface HostTripFigures {
  eta_min: number;
  distance_mi: number;
  dest_lat: number;
  dest_lng: number;
  /** The road when it's new (and now and then): Google's encoding and its time. */
  route?: string;
  route_mins?: number;
}

function send(message: Record<string, unknown>): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

export function shareHostPosition(lat: number, lng: number, heading?: number | null): boolean {
  const message: Record<string, unknown> = { type: 'location', lat, lng };
  if (heading != null && heading >= 0) message.heading = heading;
  return send(message);
}

export function shareHostTrip(jobId: string, trip: HostTripFigures): boolean {
  return openJobId === jobId && send({ type: 'trip', ...trip });
}

export async function openHostTripSocket(jobId: string): Promise<void> {
  if (openJobId === jobId && socket?.readyState === WebSocket.OPEN) return;
  openJobId = jobId;
  retryDelay = 1000;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  await connect();
}

/** Stops sharing: the screen closed, they arrived, or the trip is over. */
export function closeHostTripSocket(): void {
  openJobId = null;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (socket) {
    const old = socket;
    socket = null;
    old.onclose = null;
    old.close();
  }
  retryDelay = 1000;
}

function retry(): void {
  if (!openJobId) return;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    retryDelay = Math.min(retryDelay * 2, 30000);
    void connect();
  }, retryDelay);
}

async function connect(): Promise<void> {
  if (!openJobId) return;
  let token: string | null;
  try {
    token = await getFreshAccessToken();
  } catch {
    retry();
    return;
  }
  if (!token || !openJobId) return;
  if (socket) {
    const stale = socket;
    stale.onopen = null;
    stale.onclose = null;
    stale.onerror = null;
    stale.close();
  }
  const ws = new WebSocket(`${WS_BASE}/ws/jobs/${openJobId}`);
  socket = ws;
  ws.onopen = () => {
    // The first message: the server waits for it before anything else (ws.py).
    ws.send(JSON.stringify({ type: 'auth', token }));
    retryDelay = 1000;
  };
  ws.onclose = () => {
    if (socket === ws) socket = null;
    retry();
  };
  ws.onerror = () => {};
}
