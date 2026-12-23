import { createContext, type PropsWithChildren, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { clearSession, readSession, saveSession } from '@/features/session/session-storage';
import { fetchMe, signInRequest, signOutRequest } from '@/services/api/rider-api';
import { ApiError, toApiError } from '@/services/api/rider-errors';
import { StorageKeys, writeJson } from '@/services/storage';
import type { RiderSession } from '@/types/rider';

type SessionState =
  | { status: 'loading' }
  /** `reason` is set when the server ended it, not when the rider signed out. */
  | { status: 'signedOut'; reason: 'ended' | 'notRider' | null }
  | { status: 'signedIn'; session: RiderSession };

type SessionContextValue = {
  state: SessionState;
  /** Rejects with an ApiError when refused, or when the phone could not keep the sign-in. */
  signIn: (email: string, password: string) => Promise<void>;
  /** Rejects only when the sign-in is still usable afterwards: not removed here, and not ended on the server. */
  signOut: () => Promise<void>;
  /**
   * Runs a request with the rider's token. An answer that ends the sign-in signs out at once. `riderId` is whose
   * token it is: work that belongs to one rider checks it, because someone else may have signed in meanwhile.
   */
  authorized: <T>(request: (token: string, riderId: string) => Promise<T>) => Promise<T>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

/**
 * Who is signed in. Every signed-in screen, and all customer data with it, is mounted only while this says
 * 'signedIn' (see app/_layout.tsx), so signing out or an ended sign-in removes all of it from memory.
 */
export function SessionProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const current = useRef<SessionState>(state);
  const writes = useRef<Promise<unknown>>(Promise.resolve());

  /** The newest state, also from inside a request that started earlier. */
  const latest = useCallback((): SessionState => current.current, []);
  const commit = useCallback((next: SessionState) => {
    current.current = next;
    setState(next);
  }, []);

  // One secure-store change at a time, in order, so a late sign-out cannot erase a newer sign-in.
  const write = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const result = writes.current.then(work, work);
    writes.current = result.then(() => undefined, () => undefined);
    return result;
  }, []);

  /** Ends `token`'s sign-in here; does nothing when it is no longer the current one. */
  const endSession = useCallback(async (token: string, error: ApiError) => {
    const now = latest();
    if (now.status !== 'signedIn' || now.session.token !== token) return;
    commit({ status: 'signedOut', reason: error.category === 'NOT_A_RIDER' ? 'notRider' : 'ended' });
    await write(clearSession);
  }, [commit, latest, write]);

  const authorized = useCallback(async <T,>(request: (token: string, riderId: string) => Promise<T>): Promise<T> => {
    const now = latest();
    if (now.status !== 'signedIn') throw new ApiError('UNAUTHENTICATED', { status: 401 });
    const { token, rider } = now.session;
    try {
      return await request(token, rider.id);
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.endsSession) await endSession(token, apiError);
      throw apiError;
    }
  }, [endSession, latest]);

  // Opening the app: the saved sign-in is used at once, so a rider without signal is not sent to the sign-in
  // screen, and checked with the server in the background. Only a definite "ended" answer signs out.
  useEffect(() => {
    let isStale = false;
    (async () => {
      const saved = await readSession();
      if (isStale || latest().status !== 'loading') return;
      if (!saved) {
        commit({ status: 'signedOut', reason: null });
        return;
      }
      commit({ status: 'signedIn', session: saved });
      try {
        const me = await authorized((token) => fetchMe({ token }));
        const now = latest();
        if (isStale || now.status !== 'signedIn' || now.session.token !== saved.token) return;
        const session = { ...saved, ...me };
        commit({ status: 'signedIn', session });
        await write(async () => {
          const newest = latest();
          if (newest.status === 'signedIn' && newest.session.token === session.token) await saveSession(session);
        });
      } catch {
        // Ended: already handled in `authorized`. Anything else, such as no signal: the sign-in stays.
      }
    })();
    return () => {
      isStale = true;
    };
  }, [authorized, commit, latest, write]);

  const signIn = useCallback(async (email: string, password: string) => {
    const session = await signInRequest(email, password);
    if (!(await write(() => saveSession(session)))) {
      await signOutRequest(session.token).catch(() => undefined);
      throw new ApiError('STORAGE_ERROR');
    }
    void writeJson(StorageKeys.lastEmail, session.rider.email);
    commit({ status: 'signedIn', session });
  }, [commit, write]);

  const signOut = useCallback(async () => {
    const now = latest();
    if (now.status !== 'signedIn') return;
    commit({ status: 'signedOut', reason: null });
    const removed = await write(clearSession);
    // Without signal the server keeps the session until it expires, but the only copy of its token is gone.
    const ended = await signOutRequest(now.session.token).then(() => true, (error: unknown) => toApiError(error).endsSession);
    if (!removed && !ended) throw new ApiError('SIGN_OUT_FAILED');
  }, [commit, latest, write]);

  const value = useMemo(() => ({ state, signIn, signOut, authorized }), [state, signIn, signOut, authorized]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}

/** For screens that exist only while signed in. Null for the moment they are being taken down after a sign-out. */
export function useRiderSession(): RiderSession | null {
  const { state } = useSession();
  return state.status === 'signedIn' ? state.session : null;
}
