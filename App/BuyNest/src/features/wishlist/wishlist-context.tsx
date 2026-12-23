import {
  createContext,
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { loadWishlist, saveWishlist } from '@/features/wishlist/wishlist-storage';
import {
  changeWishlist,
  emptyWishlist,
  MAX_WISHLIST_ITEMS,
  syncWishlist,
  type WishlistState,
} from '@/features/wishlist/wishlist-sync';
import { accountWishlist } from '@/services/api/wishlist-api';

type WishlistContextValue = {
  /** Saved product ids, newest first. */
  ids: string[];
  count: number;
  /** False until the saved list has been read; the wishlist is usable (and empty) meanwhile. */
  isHydrated: boolean;
  /** True once everything on this list is in the signed-in customer's account. */
  isInAccount: boolean;
  has: (productId: string) => boolean;
  /** Saves the product, or removes it if it is already saved. 'full' means the limit was reached. */
  toggle: (productId: string) => 'added' | 'removed' | 'full';
  remove: (productId: string) => void;
  clear: () => void;
  /** Takes over what was changed on another device or the website, and sends what is still waiting here. */
  refresh: () => void;
};

const WishlistContext = createContext<WishlistContextValue | null>(null);

/**
 * The customer's saved products: kept on the phone for a guest, and in the account once they sign in, the same
 * list as on the website. The phone always has its own copy, so it opens at once and works without a connection.
 * Only ids are kept: the wishlist screen asks the server for the current price and stock.
 */
export function WishlistProvider({ children }: PropsWithChildren) {
  const { state: auth, expireSession } = useAuth();
  const token = auth.status === 'signedIn' ? auth.token : null;
  const accountId = auth.status === 'signedIn' ? auth.account.id : null;
  const [state, setState] = useState<WishlistState>(emptyWishlist);
  const [isHydrated, setIsHydrated] = useState(false);
  // The newest state, for work that runs between two renders.
  const latest = useRef(state);
  // The sign-in being kept in step, and whether something changed while that was running.
  const session = useRef<{ isRunning: boolean; runAgain: boolean; run: () => void } | null>(null);

  const update = useCallback((next: WishlistState) => {
    latest.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    let isActive = true;
    loadWishlist().then((saved) => {
      if (isActive) {
        update(saved);
        setIsHydrated(true);
      }
    });
    return () => {
      isActive = false;
    };
  }, [update]);

  useEffect(() => {
    // Saving before the stored list has been read would overwrite it with an empty one.
    if (isHydrated) {
      void saveWishlist(state);
    }
  }, [isHydrated, state]);

  useEffect(() => {
    if (!isHydrated || !token || !accountId) return;
    const server = accountWishlist(token);
    const current = {
      isRunning: false,
      runAgain: false,
      run: () => {
        if (current.isRunning) {
          current.runAgain = true;
          return;
        }
        current.isRunning = true;
        const store = { get: () => latest.current, set: update, isCurrent: () => session.current === current };
        void syncWishlist(accountId, server, store, (error) => Alert.alert('Wishlist', error.message)).then((problem) => {
          current.isRunning = false;
          if (session.current !== current) return;
          if (problem?.code === 'UNAUTHENTICATED') void expireSession(token);
          // Without a connection there is no point in trying again at once: the next change or visit does.
          else if (current.runAgain && !problem) current.run();
          current.runAgain = false;
        });
      },
    };
    session.current = current;
    current.run();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') current.run();
    });
    return () => {
      session.current = null;
      subscription.remove();
    };
  }, [isHydrated, token, accountId, update, expireSession]);

  const refresh = useCallback(() => session.current?.run(), []);

  const change = useCallback((productId: string, saved: boolean) => {
    // A guest's list belongs to no account yet, so there is nobody to tell.
    const hasAccount = latest.current.owner !== null || session.current !== null;
    update(changeWishlist(latest.current, { id: productId, saved }, hasAccount));
  }, [update]);

  const toggle = useCallback(
    (productId: string): 'added' | 'removed' | 'full' => {
      const { ids } = latest.current;
      const isSaved = ids.includes(productId);
      if (!isSaved && ids.length >= MAX_WISHLIST_ITEMS) {
        return 'full';
      }
      change(productId, !isSaved);
      refresh();
      return isSaved ? 'removed' : 'added';
    },
    [change, refresh],
  );

  const remove = useCallback((productId: string) => {
    change(productId, false);
    refresh();
  }, [change, refresh]);

  const clear = useCallback(() => {
    latest.current.ids.forEach((id) => change(id, false));
    refresh();
  }, [change, refresh]);

  const { ids } = state;
  const isInAccount = accountId !== null && state.owner === accountId && state.changes.length === 0;
  const has = useCallback((productId: string) => ids.includes(productId), [ids]);
  const value = useMemo(
    () => ({ ids, count: ids.length, isHydrated, isInAccount, has, toggle, remove, clear, refresh }),
    [ids, isHydrated, isInAccount, has, toggle, remove, clear, refresh],
  );

  return <WishlistContext value={value}>{children}</WishlistContext>;
}

export function useWishlist(): WishlistContextValue {
  const value = use(WishlistContext);
  if (!value) {
    throw new Error('useWishlist must be used inside <WishlistProvider>');
  }
  return value;
}
