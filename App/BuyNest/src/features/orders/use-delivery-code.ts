import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { CODE_REFRESH_MS, codeCardView, type CodeCardView, type DeliveryCode } from '@/features/orders/delivery-code';
import { type ApiError, toApiError } from '@/services/api/api-error';
import { fetchDeliveryCode } from '@/services/api/orders-api';
import type { Order } from '@/types/order';

type Loaded = { key: string; answer: DeliveryCode | null; error: ApiError | undefined };

export type DeliveryCodeData = {
  view: CodeCardView;
  answer: DeliveryCode | null;
  /** Set when the last request failed, also while an earlier answer is still on screen. */
  error: ApiError | undefined;
  reload: () => void;
};

/**
 * The delivery code of an order that is out for delivery, asked for again every few seconds while the page is on
 * screen. It lives only in this screen's memory. `onOver` is called once when the server says no code is needed any
 * more: the order has been delivered, or came back.
 */
export function useDeliveryCode(order: Pick<Order, 'orderNumber' | 'usesDeliveryCode'>, onOver: () => void): DeliveryCodeData {
  const { state: auth, expireSession } = useAuth();
  const token = auth.status === 'signedIn' ? auth.token : null;
  const usesDeliveryCode = order.usesDeliveryCode === true;
  const key = `${auth.status === 'signedIn' ? auth.account.id : 'none'}:${order.orderNumber}`;
  const [isFocused, setIsFocused] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Another account or order never sees the answer kept for this one.
  const current = loaded?.key === key ? loaded : null;

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );

  const load = useEffectEvent(async (signal: AbortSignal) => {
    if (!token) return;
    try {
      const answer = await fetchDeliveryCode(token, order.orderNumber, signal);
      if (signal.aborted) return;
      setLoaded({ key, answer, error: undefined });
      if (answer.state === 'NOT_NEEDED' && current?.answer?.state !== 'NOT_NEEDED') onOver();
    } catch (failure) {
      if (signal.aborted) return;
      const error = toApiError(failure);
      setLoaded({ key, answer: current?.answer ?? null, error });
      if (error.code === 'UNAUTHENTICATED') await expireSession(token);
    }
  });

  const isAsking = usesDeliveryCode && isFocused && token !== null;
  useEffect(() => {
    if (!isAsking) return undefined;
    const controller = new AbortController();
    let isLoading = false;
    const ask = async () => {
      if (isLoading) return;
      isLoading = true;
      await load(controller.signal);
      isLoading = false;
    };
    void ask();
    const timer = setInterval(() => {
      if (AppState.currentState !== 'background') void ask();
    }, CODE_REFRESH_MS);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void ask();
    });
    return () => {
      controller.abort();
      clearInterval(timer);
      subscription.remove();
    };
  }, [isAsking, key, attempt]);

  return {
    view: codeCardView({ usesDeliveryCode, isSignedIn: token !== null, answer: current?.answer ?? null, errorCode: current?.error?.code }),
    answer: current?.answer ?? null,
    error: current?.error,
    reload: () => setAttempt((value) => value + 1),
  };
}
