import type { AgentPatience, JobAgentState } from '@/services/api';

// How the hiring agent's status looks everywhere it appears — its screen, the
// strip on a job's applicants, the home card and the live notification — so
// they never disagree (docs/AI_CUSTOMER_AGENT_DESIGN.md §12).

export interface StateLook {
  /** Short label for a chip. */
  label: string;
  /** Text and dot colour. */
  color: string;
  /** Chip background. */
  tint: string;
  /** Working on it: the orb pulses and a countdown shows. */
  working: boolean;
}

export const STATE_LOOK: Record<JobAgentState, StateLook> = {
  WATCHING: { label: 'Watching', color: '#2563EB', tint: '#EFF6FF', working: true },
  WEIGHING: { label: 'Weighing', color: '#7C3AED', tint: '#F5F3FF', working: true },
  RECHECKING: { label: 'Re-checking', color: '#B45309', tint: '#FFFBEB', working: true },
  PICKED: { label: 'Pick ready', color: '#047857', tint: '#ECFDF5', working: false },
  NEEDS_YOU: { label: 'Needs you', color: '#B91C1C', tint: '#FEF2F2', working: false },
  PAUSED: { label: 'Paused', color: '#4B5563', tint: '#F3F4F6', working: false },
  OFF: { label: 'Off', color: '#6B7280', tint: '#F3F4F6', working: false },
  DONE: { label: 'Done', color: '#6B7280', tint: '#F3F4F6', working: false },
};

/** Where the job is on the way to a pick: 0 watching, 1 weighing, 2 a pick (or "needs you"). */
export function stageOf(state: JobAgentState): number {
  if (state === 'PICKED' || state === 'NEEDS_YOU') return 2;
  if (state === 'WEIGHING' || state === 'RECHECKING') return 1;
  return 0;
}

export const STAGES = ['Watching', 'Weighing', 'Pick'] as const;

export const PATIENCE_LABEL: Record<AgentPatience, string> = {
  FAST: 'Fastest',
  BALANCED: 'Balanced',
  BEST: 'Best match',
};

export const PATIENCE_DETAIL: Record<AgentPatience, string> = {
  FAST: 'Decides quickly. Best for urgent jobs.',
  BALANCED: 'Waits briefly for stronger applicants, then decides.',
  BEST: 'Takes the most time to find the strongest applicant.',
};

/** "4:30 PM", or "Tue 4:30 PM" when it isn't today — the phone's own clock. */
export function clockTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (at.toDateString() === now.toDateString()) return time;
  return `${at.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** "12 min left", "3 h 5 min left", "any moment now". */
export function timeLeft(iso: string, now: number = Date.now()): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return 'any moment now';
  if (mins < 60) return `${mins} min left`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 48) return `${Math.round(h / 24)} days left`;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}

/** 0 → 1 from when its window began to when it decides. */
export function progressOf(startedAt: string, deadline: string, now: number = Date.now()): number {
  const start = new Date(startedAt).getTime();
  const end = new Date(deadline).getTime();
  if (end <= start) return 1;
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}
