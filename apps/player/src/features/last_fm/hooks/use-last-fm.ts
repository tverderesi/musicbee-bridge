import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { lastFm } from '../service';

export function useLastFmRuntime() {
  const available = lastFm.getSnapshot().available;
  useEffect(() => {
    if (!available) return;
    void lastFm.restore();
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') void lastFm.flush();
    });
    const retry = setInterval(() => { if (AppState.currentState === 'active') void lastFm.flush(); }, 60_000);
    return () => { subscription.remove(); clearInterval(retry); };
  }, [available]);
}

export function useLastFm() {
  const state = useSyncExternalStore(lastFm.subscribe, lastFm.getSnapshot);
  return { state, connect: lastFm.connect, disconnect: lastFm.disconnect, finish: lastFm.finish };
}
