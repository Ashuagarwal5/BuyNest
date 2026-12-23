import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';

/** Runs `refresh` when the rider returns to the app, and every `intervalMs` (if any) while the app is on screen. */
export function useForegroundRefresh(refresh: () => void, intervalMs: number | null) {
  const run = useEffectEvent(refresh);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      if (intervalMs !== null) timer = setInterval(() => run(), intervalMs);
    };
    // Android reports 'active' again after the notification shade or a phone call; only a real return refreshes.
    let wasInBackground = false;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (wasInBackground) run();
        wasInBackground = false;
        start();
      } else if (state === 'background') {
        wasInBackground = true;
        clearInterval(timer);
      }
    });
    if (AppState.currentState !== 'background') start();
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [intervalMs]);
}
