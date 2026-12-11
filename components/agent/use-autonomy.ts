import { AgentAutonomy, SkoFyApi, forgetOnSignOut } from '@/services/api';
import { useCallback, useEffect, useState } from 'react';

// What the agent may do alone (docs/AI_CUSTOMER_AGENT_DESIGN.md §13), shared by
// the screens that show it: the settings, each job's controls, the job cards.
// Kept for the session and refreshed on demand, so a card doesn't fetch it again.
let cached: AgentAutonomy | null = null;
const listeners = new Set<(a: AgentAutonomy | null) => void>();

export function setAutonomy(next: AgentAutonomy | null) {
  cached = next;
  listeners.forEach((l) => l(next));
}
forgetOnSignOut(() => setAutonomy(null));   // they're this account's limits

export async function loadAutonomy(): Promise<AgentAutonomy | null> {
  try {
    setAutonomy(await SkoFyApi.agent.getAutonomy());
  } catch {
    // An older server without it: nothing is offered.
  }
  return cached;
}

export function useAutonomy() {
  const [value, setValue] = useState<AgentAutonomy | null>(cached);
  useEffect(() => {
    listeners.add(setValue);
    if (!cached) loadAutonomy();
    return () => { listeners.delete(setValue); };
  }, []);
  const refresh = useCallback(() => loadAutonomy(), []);
  return { autonomy: value, refresh };
}

/** "$150" — a limit as the customer typed it. */
export function money(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}
