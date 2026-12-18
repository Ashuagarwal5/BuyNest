import {
  createContext, Fragment, type PropsWithChildren, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState,
} from 'react';

import { clearToken, readToken, saveToken } from '@/features/auth/auth-storage';
import { clearCustomerData, hasUnsentOrder } from '@/features/auth/customer-data';
import { signOutGoogle } from '@/features/auth/google-sign-in';
import { unregisterThisDevice } from '@/features/notifications/push-registration';
import { validatePurchaseSession } from '@/features/auth/purchase-session';
import {
  type Account,
  deleteAccountRequest,
  fetchAccount,
  linkGoogleAccountRequest,
  type SignInResult,
  signOutRequest,
  updateAccountRequest,
} from '@/services/api/auth-api';
import { ApiError, toApiError } from '@/services/api/api-error';

type AuthState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'signedOut'; reason?: 'expired' }
  | { status: 'signedIn'; account: Account; token: string };

/**
 * Signing out and deleting the account remove an order that may not have reached the shop only when the
 * customer agreed to it: without `discardUnsentOrder` they reject with UNSENT_ORDER and change nothing.
 */
export type SignOutOptions = { discardUnsentOrder?: boolean };

/** The part of the app that holds one customer's data (see CustomerDataScope). */
type DataScope = { generation: number; mounted: boolean };

type AuthContextValue = {
  state: AuthState;
  /** Keeps a successful sign-in. Rejects if the phone could not store it. */
  completeSignIn: (result: SignInResult) => Promise<void>;
  /** Signs out and removes everything the customer left on the phone (see customer-data). */
  signOut: (options?: SignOutOptions) => Promise<void>;
  /** Deletes the account on the server, then signs out the same way. Rejects with an ApiError if the server refuses. */
  deleteAccount: (options?: SignOutOptions) => Promise<void>;
  dataScope: DataScope;
  dataScopeUnmounted: () => void;
  updateProfile: (profile: { fullName: string; mobile: string }) => Promise<void>;
  linkGoogle: (idToken: string) => Promise<void>;
  expireSession: (token: string) => Promise<void>;
  continueAsGuest: () => void;
  retrySession: () => void;
  validateSession: (signal?: AbortSignal) => Promise<{ account: Account; token: string }>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const currentState = useRef<AuthState>(state);
  const revision = useRef(0);
  const tokenWrites = useRef<Promise<unknown>>(Promise.resolve());
  const [dataScope, setDataScope] = useState<DataScope>({ generation: 0, mounted: true });
  const scopeGone = useRef<(() => void) | null>(null);
  const dataScopeUnmounted = useCallback(() => {
    scopeGone.current?.();
    scopeGone.current = null;
  }, []);

  /**
   * Takes down everything that holds the customer's data, removes that data from storage while nothing can
   * write it back, then mounts it again fresh (empty cart, no addresses, no previous screens).
   */
  const forgetCustomerData = useCallback(async () => {
    await new Promise<void>((resolve) => {
      scopeGone.current = resolve;
      // Never wait for ever if no scope is mounted: that only shortens the wait, it never skips the removal.
      setTimeout(resolve, 1000);
      setDataScope((scope) => ({ ...scope, mounted: false }));
    });
    const cleared = await clearCustomerData();
    setDataScope((scope) => ({ generation: scope.generation + 1, mounted: true }));
    return cleared;
  }, []);
  const commit = useCallback((next: AuthState) => {
    currentState.current = next;
    setState(next);
  }, []);
  // Serialize SecureStore changes so a late logout cannot erase a newer sign-in.
  const writeToken = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const result = tokenWrites.current.then(work, work);
    tokenWrites.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  // Restore the sign-in when the app opens. A 401 means it ended (signed out elsewhere, expired,
  // account deleted). Any other failure, such as no signal, keeps the token for the next launch.
  useEffect(() => {
    let isStale = false;
    const startedAt = revision.current;
    (async () => {
      const token = await readToken();
      if (!token) {
        if (!isStale && revision.current === startedAt) commit({ status: 'signedOut' });
        return;
      }
      try {
        const account = await fetchAccount(token);
        if (!isStale && revision.current === startedAt) commit({ status: 'signedIn', account, token });
      } catch (error) {
        const expired = toApiError(error).code === 'UNAUTHENTICATED';
        if (!isStale && revision.current === startedAt) {
          if (expired) await writeToken(clearToken);
          if (!isStale && revision.current === startedAt) commit(expired
            ? { status: 'signedOut', reason: 'expired' }
            : { status: 'error', error: toApiError(error) });
        }
      }
    })();
    return () => {
      isStale = true;
    };
  }, [commit, writeToken, restoreAttempt]);

  const retrySession = useCallback(() => {
    ++revision.current;
    commit({ status: 'loading' });
    setRestoreAttempt((value) => value + 1);
  }, [commit]);

  const completeSignIn = useCallback(async (result: SignInResult) => {
    const startedAt = ++revision.current;
    const isSaved = await writeToken(() => saveToken(result.token));
    if (!isSaved) {
      await signOutRequest(result.token).catch(() => undefined);
      throw new ApiError('STORAGE_ERROR');
    }
    if (revision.current !== startedAt) {
      await signOutRequest(result.token).catch(() => undefined);
      throw new ApiError('UNAUTHENTICATED');
    }
    commit({ status: 'signedIn', account: result.account, token: result.token });
  }, [commit, writeToken]);

  const endSession = useCallback(async () => {
    ++revision.current;
    commit({ status: 'signedOut' });
    const cleared = await writeToken(clearToken);
    await signOutGoogle();
    return cleared;
  }, [commit, writeToken]);

  const expireSession = useCallback(async (token: string) => {
    const current = currentState.current;
    if (current.status !== 'signedIn' || current.token !== token) return;
    ++revision.current;
    commit({ status: 'signedOut', reason: 'expired' });
    await writeToken(clearToken);
  }, [commit, writeToken]);

  const signOut = useCallback(async (options: SignOutOptions = {}) => {
    // An order that may not have reached the shop is never thrown away without the customer saying so.
    if (!options.discardUnsentOrder && (await hasUnsentOrder())) throw new ApiError('UNSENT_ORDER');
    const current = currentState.current;
    // Stop pushes for this account on this phone; best effort, never blocks signing out.
    if (current.status === 'signedIn') void unregisterThisDevice(current.token);
    const cleared = await endSession();
    const dataCleared = await forgetCustomerData();
    if (current.status === 'signedIn') {
      const revoked = await signOutRequest(current.token).then(() => true, (error: unknown) =>
        toApiError(error).code === 'UNAUTHENTICATED');
      if (!cleared && !revoked) throw new ApiError('SIGN_OUT_FAILED');
    }
    if (!dataCleared) throw new ApiError('DATA_CLEAR_FAILED');
  }, [endSession, forgetCustomerData]);

  const deleteAccount = useCallback(async (options: SignOutOptions = {}) => {
    const current = currentState.current;
    if (current.status !== 'signedIn') {
      return;
    }
    // Asked before anything is deleted, so a customer who says no keeps both the account and the order.
    if (!options.discardUnsentOrder && (await hasUnsentOrder())) throw new ApiError('UNSENT_ORDER');
    await deleteAccountRequest(current.token);
    if (currentState.current.status === 'signedIn' && currentState.current.token === current.token) {
      await endSession();
      if (!(await forgetCustomerData())) throw new ApiError('DATA_CLEAR_FAILED');
    }
  }, [endSession, forgetCustomerData]);

  const changeProfile = useCallback(async (request: (token: string) => Promise<Account>) => {
    const current = currentState.current;
    if (current.status !== 'signedIn') throw new ApiError('UNAUTHENTICATED');
    try {
      const account = await request(current.token);
      const latest = currentState.current;
      if (latest.status !== 'signedIn' || latest.token !== current.token) throw new ApiError('UNAUTHENTICATED');
      commit({ ...latest, account });
    } catch (error) {
      if (toApiError(error).code === 'UNAUTHENTICATED') await expireSession(current.token);
      throw error;
    }
  }, [commit, expireSession]);

  const validateSession = useCallback(async (signal?: AbortSignal) => {
    const current = currentState.current;
    try {
      return await validatePurchaseSession(current, (token) => fetchAccount(token, signal), () => currentState.current);
    } catch (error) {
      if (current.status === 'signedIn' && toApiError(error).code === 'UNAUTHENTICATED') await expireSession(current.token);
      throw error;
    }
  }, [expireSession]);

  const updateProfile = useCallback((profile: { fullName: string; mobile: string }) =>
    changeProfile((token) => updateAccountRequest(token, profile)), [changeProfile]);
  const linkGoogle = useCallback((idToken: string) =>
    changeProfile((token) => linkGoogleAccountRequest(token, idToken)), [changeProfile]);
  const continueAsGuest = useCallback(() => {
    if (currentState.current.status === 'signedOut') commit({ status: 'signedOut' });
  }, [commit]);

  const value = useMemo(
    () => ({ state, completeSignIn, signOut, deleteAccount, dataScope, dataScopeUnmounted, updateProfile, linkGoogle, expireSession, continueAsGuest, retrySession, validateSession }),
    [state, completeSignIn, signOut, deleteAccount, dataScope, dataScopeUnmounted, updateProfile, linkGoogle, expireSession, continueAsGuest, retrySession, validateSession]
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

/**
 * Wraps everything that holds one customer's data: the cart, wishlist, addresses and orders, and the screens
 * that show them. After a sign-out or account deletion it is taken down while that data is removed, then
 * mounted fresh, so nothing of the previous customer stays in memory, on screen or in the back stack. (An
 * expired session does not do this: that is the same person, who signs in again.)
 */
export function CustomerDataScope({ children, placeholder = null }: PropsWithChildren<{ placeholder?: ReactNode }>) {
  const { dataScope, dataScopeUnmounted } = useAuth();
  if (!dataScope.mounted) return <ScopeTakenDown onDone={dataScopeUnmounted}>{placeholder}</ScopeTakenDown>;
  return <Fragment key={dataScope.generation}>{children}</Fragment>;
}

/** Its effect runs after React has removed the previous customer's screens and providers. */
function ScopeTakenDown({ onDone, children }: PropsWithChildren<{ onDone: () => void }>) {
  useEffect(() => {
    onDone();
  }, [onDone]);
  return children;
}

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
