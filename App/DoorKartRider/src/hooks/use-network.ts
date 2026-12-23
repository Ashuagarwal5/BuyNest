import { useNetworkState } from 'expo-network';
import { useEffect, useEffectEvent, useRef } from 'react';

/** True only when the phone itself reports no connection; an unknown state counts as connected. */
export function useIsOffline(): boolean {
  return useNetworkState().isConnected === false;
}

/** Runs `action` when the phone gets its connection back. */
export function useOnReconnect(action: () => void) {
  const isOffline = useIsOffline();
  const wasOffline = useRef(isOffline);
  const run = useEffectEvent(action);

  useEffect(() => {
    if (wasOffline.current && !isOffline) run();
    wasOffline.current = isOffline;
  }, [isOffline]);
}
