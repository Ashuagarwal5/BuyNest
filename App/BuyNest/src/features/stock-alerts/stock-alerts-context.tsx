import {
  createContext,
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { isPendingAsk, type PendingAsk, type StockAlerts } from '@/features/stock-alerts/stock-alerts-state';
import { toApiError } from '@/services/api/api-error';
import { fetchShopInfo } from '@/services/api/catalog-api';
import { askForStockAlert, fetchStockAlerts, removeStockAlert } from '@/services/api/stock-alerts-api';

type StockAlertsContextValue = {
  /** False until the shop says it can send these messages: then nothing about them is shown. */
  isAvailable: boolean;
  /** The signed-in customer's requests; null while signed out or not read yet. */
  alerts: StockAlerts | null;
  /** The product whose request is on its way, if any. */
  busyId: string | null;
  isWaiting: (productId: string) => boolean;
  /** Called by every screen that shows a request, so an app without sold-out products on screen asks nothing. */
  ensureLoaded: () => void;
  ask: (productId: string) => void;
  stop: (productId: string) => void;
  /** Keeps a request made while signed out; it is sent once they have signed in. */
  askAfterSignIn: (productId: string) => void;
};

const StockAlertsContext = createContext<StockAlertsContextValue | null>(null);

/** Whether the shop sends these messages and, for a signed-in customer, what they are waiting for. */
async function readStockAlerts(token: string | null, isShopKnown: boolean, signal: AbortSignal) {
  const sends = isShopKnown || (await fetchShopInfo(signal)).stockAlerts;
  return { sends, alerts: sends && token ? await fetchStockAlerts(token, signal) : null };
}

/** Which sold-out products the customer wants a message about. The list lives in the account, never on the phone. */
export function StockAlertsProvider({ children }: PropsWithChildren) {
  const { state: auth, expireSession } = useAuth();
  const token = auth.status === 'signedIn' ? auth.token : null;
  const [isNeeded, setIsNeeded] = useState(false);
  const [shopSends, setShopSends] = useState(false);
  const [book, setBook] = useState<{ token: string; alerts: StockAlerts } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const isBusy = useRef(false);
  const pendingAsk = useRef<PendingAsk | null>(null);
  // Counts requests, so a slow read cannot undo a change made after it started.
  const sequence = useRef(0);

  const load = useEffectEvent((signal: AbortSignal) => {
    const id = ++sequence.current;
    readStockAlerts(token, shopSends, signal).then(
      ({ sends, alerts }) => {
        if (signal.aborted) return;
        setShopSends(sends);
        if (token && alerts && id === sequence.current) setBook({ token, alerts });
      },
      (error: unknown) => {
        // Without an answer the buttons only start as "not asked yet"; the next visit tries again.
        if (!signal.aborted && token && toApiError(error).code === 'UNAUTHENTICATED') void expireSession(token);
      }
    );
  });

  useEffect(() => {
    if (!isNeeded) return;
    let controller = new AbortController();
    load(controller.signal);
    // They may have been told about a product, or changed the list on the website, since.
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      controller.abort();
      controller = new AbortController();
      load(controller.signal);
    });
    return () => {
      controller.abort();
      subscription.remove();
    };
  }, [isNeeded, token]);

  const change = useCallback(async (productId: string, isAsking: boolean) => {
    if (!token || isBusy.current) return;
    isBusy.current = true;
    setBusyId(productId);
    ++sequence.current;
    try {
      const alerts = await (isAsking ? askForStockAlert : removeStockAlert)(token, productId);
      setBook({ token, alerts });
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === 'UNAUTHENTICATED') void expireSession(token);
      // Switched off since the app asked: the buttons go away.
      if (apiError.code === 'STOCK_ALERTS_OFF') setShopSends(false);
      Alert.alert(apiError.code === 'PRODUCT_IN_STOCK' ? 'Back in stock' : 'Notify me', apiError.message);
    } finally {
      isBusy.current = false;
      setBusyId(null);
    }
  }, [token, expireSession]);

  // Back from signing in: finish what was asked before it.
  const finishAsk = useEffectEvent(() => {
    const ask = pendingAsk.current;
    pendingAsk.current = null;
    if (isPendingAsk(ask, Date.now())) void change(ask.productId, true);
  });
  useEffect(() => {
    if (token) finishAsk();
  }, [token]);

  const alerts = book !== null && book.token === token ? book.alerts : null;
  const ensureLoaded = useCallback(() => setIsNeeded(true), []);
  const value = useMemo<StockAlertsContextValue>(
    () => ({
      isAvailable: shopSends && alerts?.enabled !== false,
      alerts,
      busyId,
      isWaiting: (productId) => alerts?.productIds.includes(productId) ?? false,
      ensureLoaded,
      ask: (productId) => void change(productId, true),
      stop: (productId) => void change(productId, false),
      askAfterSignIn: (productId) => {
        pendingAsk.current = { productId, at: Date.now() };
      },
    }),
    [shopSends, alerts, busyId, ensureLoaded, change],
  );

  return <StockAlertsContext value={value}>{children}</StockAlertsContext>;
}

export function useStockAlerts(): StockAlertsContextValue {
  const value = use(StockAlertsContext);
  if (!value) {
    throw new Error('useStockAlerts must be used inside <StockAlertsProvider>');
  }
  return value;
}
