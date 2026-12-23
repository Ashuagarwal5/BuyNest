import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { useStockAlerts } from '@/features/stock-alerts/stock-alerts-context';

/**
 * One sold-out product's button. Signed-out customers sign in first and come back with the request sent.
 * Pass isSoldOut false for a product that can be ordered: then the shop is not asked anything.
 */
export function useNotifyMe(productId: string, isSoldOut = true) {
  const router = useRouter();
  const { state } = useAuth();
  const { isAvailable, alerts, busyId, isWaiting, ensureLoaded, ask, stop, askAfterSignIn } = useStockAlerts();
  const waiting = isWaiting(productId);

  useEffect(() => {
    if (isSoldOut) ensureLoaded();
  }, [isSoldOut, ensureLoaded]);

  const toggle = () => {
    if (state.status === 'signedIn') {
      if (waiting) stop(productId);
      else ask(productId);
    } else if (state.status === 'error') {
      Alert.alert('Notify me', state.error.message);
    } else if (state.status === 'signedOut') {
      askAfterSignIn(productId);
      router.push({ pathname: '/sign-in', params: { next: 'product', productId } });
    }
  };

  return { isAvailable: isSoldOut && isAvailable, isWaiting: waiting, byEmail: alerts?.byEmail ?? false, isBusy: busyId === productId || state.status === 'loading', toggle };
}
