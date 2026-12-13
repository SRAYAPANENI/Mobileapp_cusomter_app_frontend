// What the customer calls their agent (docs/AI_CUSTOMER_AGENT_DESIGN.md §19).
// "Rez" until they choose. The server writes the agent's sentences with "your
// agent" as a plain noun phrase; `speak` puts the name in them, by the same
// rule as the server's app/domain/agent_name.py (which names its pushes).
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';

export const DEFAULT_AGENT_NAME = 'Rez';

// Kept on the phone too: notifications drawn in the background (the
// lock-screen board, a job's tracker) speak in its name before any screen loads it.
const KEY = 'agent_name';

let current = DEFAULT_AGENT_NAME;
let loaded = false;
const listeners = new Set<(name: string) => void>();

export function agentName(): string {
  return current;
}

export function setAgentName(name: string | null | undefined): void {
  const next = (name ?? '').trim() || DEFAULT_AGENT_NAME;
  loaded = true;
  (next === DEFAULT_AGENT_NAME ? SecureStore.deleteItemAsync(KEY) : SecureStore.setItemAsync(KEY, next)).catch(() => {});
  if (next === current) return;
  current = next;
  listeners.forEach((l) => l(next));
}

/** The name, read from the phone if this run hasn't had it yet. */
export async function loadAgentName(): Promise<string> {
  if (!loaded) {
    loaded = true;
    try {
      const kept = await SecureStore.getItemAsync(KEY);
      if (kept && kept.trim() && kept.trim() !== current) {
        current = kept.trim();
        listeners.forEach((l) => l(current));
      }
    } catch {
      // Rez, then.
    }
  }
  return current;
}

/** The name, kept current when it's changed anywhere in the app. */
export function useAgentName(): string {
  const [name, setName] = useState(current);
  useEffect(() => {
    listeners.add(setName);
    setName(current);
    loadAgentName().catch(() => {});
    return () => { listeners.delete(setName); };
  }, []);
  return name;
}

const YOUR_AGENT = /\b[Yy]our agent(?:'s|’s)?(?!\w)/g;

/** "Your agent's pick" → "Rez's pick"; "your agent won't" → "Rez won't". */
export function speak(text: string, name: string = current): string {
  return text.replace(YOUR_AGENT, (said) => (said.endsWith("'s") || said.endsWith('’s') ? `${name}'s` : name));
}

/**
 * `speak` for a screen: redrawn when the name changes. The React Compiler
 * keeps what a component drew until something it watches changes — a plain
 * `speak(...)` reads the name from outside, so a card first drawn before the
 * name loaded said "Rez" for good. Use this in components; plain `speak` only
 * outside them (notifications, API replies).
 */
export function useSpeak(): (text: string) => string {
  const name = useAgentName();
  return useCallback((text: string) => speak(text, name), [name]);
}

// What the customer wrote themselves is never rewritten.
const THEIRS = new Set(['wishes', 'house_notes', 'title', 'description', 'contact_name']);

/** An agent API response in its name: every string of the agent's, deep. */
export function speakDeep<T>(value: T, key?: string): T {
  if (typeof value === 'string') return (key && THEIRS.has(key) ? value : speak(value)) as T;
  if (Array.isArray(value)) return value.map((v) => speakDeep(v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = speakDeep(v, k);
    return out as T;
  }
  return value;
}
