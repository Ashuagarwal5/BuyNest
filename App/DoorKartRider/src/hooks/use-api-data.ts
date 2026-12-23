import { useEffect, useEffectEvent, useState } from 'react';

import { type ApiError, toApiError } from '@/services/api/rider-errors';

type Settled<T> = {
  key: string;
  attempt: number;
  /** The last good answer for this key, kept when a later refresh fails. */
  loaded: { data: T; at: number } | null;
  error: ApiError | null;
};

type Reload = (options?: { silent?: boolean }) => void;

export type ApiData<T> =
  | { status: 'loading'; reload: Reload }
  | { status: 'error'; error: ApiError; reload: Reload }
  | {
      status: 'success';
      data: T;
      /** When this data arrived. */
      loadedAt: number;
      /** Set when the newest refresh failed and `data` is from before it. */
      refreshError: ApiError | null;
      /** A refresh the rider asked for is running (not a silent one). */
      isRefreshing: boolean;
      reload: Reload;
    };

/**
 * Loads server data for a screen and exposes exactly one of loading / error / success.
 *
 * Copied from the customer app, with one change: a failed refresh keeps the data already on screen and reports
 * `refreshError`, because the list reloads by itself every minute and riders are often without signal.
 *
 * `key` identifies what is being loaded: when it changes, the old data is dropped and the new data loads. Requests
 * are aborted when the screen goes away or the key changes, so a slow answer can never overwrite a newer one.
 */
export function useApiData<T>(key: string, load: (signal: AbortSignal) => Promise<T>): ApiData<T> {
  const [request, setRequest] = useState({ attempt: 0, silent: false });
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const { attempt } = request;

  // The loader is recreated every render; only `key` and `attempt` should restart a load.
  const runLoad = useEffectEvent(load);

  useEffect(() => {
    const controller = new AbortController();

    runLoad(controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setSettled({ key, attempt, loaded: { data, at: Date.now() }, error: null });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setSettled((previous) => ({
          key,
          attempt,
          loaded: previous?.key === key ? previous.loaded : null,
          error: toApiError(error),
        }));
      }
    );

    return () => controller.abort();
  }, [key, attempt]);

  const reload: Reload = ({ silent = false } = {}) => setRequest((current) => ({ attempt: current.attempt + 1, silent }));

  const current = settled?.key === key ? settled : null;
  const isPending = current?.attempt !== attempt;

  if (current?.loaded) {
    return {
      status: 'success',
      data: current.loaded.data,
      loadedAt: current.loaded.at,
      refreshError: current.error,
      isRefreshing: isPending && !request.silent,
      reload,
    };
  }
  // A silent retry leaves the error on screen until it has an answer, instead of flashing a spinner.
  if (current?.error && (!isPending || request.silent)) {
    return { status: 'error', error: current.error, reload };
  }
  return { status: 'loading', reload };
}
