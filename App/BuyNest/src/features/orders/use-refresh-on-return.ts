import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';

/** Asks again when the customer comes back to the app with this screen open. */
export function useRefreshOnReturn(refresh: () => void, isEnabled: boolean) {
  const onReturn = useEffectEvent(refresh);
  useEffect(() => {
    if (!isEnabled) return undefined;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') onReturn();
    });
    return () => subscription.remove();
  }, [isEnabled]);
}
