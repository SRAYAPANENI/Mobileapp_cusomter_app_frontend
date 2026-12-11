import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** The time, ticking every `everyMs` while the app is in front — for
 *  countdowns. Stops in the background, catches up on return. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = setInterval(() => setNow(Date.now()), everyMs);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(Date.now());
        if (!timer) timer = setInterval(() => setNow(Date.now()), everyMs);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => { if (timer) clearInterval(timer); sub.remove(); };
  }, [everyMs]);
  return now;
}
