import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { sleepDeadline, sleepSecondsRemaining } from '../entities/settings';
import type { SleepMinutes } from '../entities/settings';

export function useSleepTimer(onElapsed: () => boolean) {
  const activeDeadline = useRef<number | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const elapsed = useRef(onElapsed);
  elapsed.current = onElapsed;

  const armed = seconds !== null;
  useEffect(() => {
    if (!armed) return;
    function check() {
      const deadline = activeDeadline.current;
      if (deadline === null) return;
      const remaining = sleepSecondsRemaining(deadline, Date.now());
      if (remaining === 0 && elapsed.current()) {
        activeDeadline.current = null;
        setSeconds(null);
        return;
      }
      setSeconds(remaining);
    }
    const interval = setInterval(check, 250);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => { clearInterval(interval); subscription.remove(); };
  }, [armed]);

  return {
    seconds,
    isDue: () => activeDeadline.current !== null && Date.now() >= activeDeadline.current,
    start: (minutes: SleepMinutes) => {
      activeDeadline.current = sleepDeadline(Date.now(), minutes);
      setSeconds(minutes * 60);
    },
    cancel: () => {
      activeDeadline.current = null;
      setSeconds(null);
    },
  };
}
