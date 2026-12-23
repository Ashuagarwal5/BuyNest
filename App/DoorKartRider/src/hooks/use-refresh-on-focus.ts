import { useIsFocused } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';

import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { useOnReconnect } from '@/hooks/use-network';

/**
 * For a tab, which stays mounted while another one is open: refreshes when the rider comes back to it, and, while it
 * is showing, on return to the app, when the signal comes back and every minute.
 */
export function useRefreshOnFocus(refresh: () => void) {
  const isFocused = useIsFocused();
  const hasShown = useRef(false);
  const run = useEffectEvent(refresh);
  const refreshIfShowing = () => {
    if (isFocused) refresh();
  };

  useEffect(() => {
    if (!isFocused) return;
    // The first time, the screen is already loading its data.
    if (hasShown.current) run();
    hasShown.current = true;
  }, [isFocused]);
  useForegroundRefresh(refreshIfShowing, 60_000);
  useOnReconnect(refreshIfShowing);
}
