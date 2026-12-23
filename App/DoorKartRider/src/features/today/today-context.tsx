import { createContext, type PropsWithChildren, use, useState } from 'react';

import { type AppliedTask, type AppliedTasks, withApplied } from '@/features/operations/applied-tasks';
import type { ApiData } from '@/hooks/use-api-data';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { useOnReconnect } from '@/hooks/use-network';
import { useRiderData } from '@/hooks/use-rider-data';
import { fetchToday } from '@/services/api/rider-api';
import type { Today } from '@/types/rider';

const REFRESH_EVERY_MS = 60_000;

type TodayValue = ApiData<Today> & {
  /** The server recorded something on a task: shown at once, while the list reloads. */
  markApplied: (taskId: string, task: AppliedTask) => void;
};

const TodayContext = createContext<TodayValue | null>(null);

/**
 * The rider's open work, shared by the list and the detail screens. It lives in memory only and only while someone
 * is signed in. Refreshes when the app opens, on return to it, when the signal comes back and every minute.
 */
export function TodayProvider({ children }: PropsWithChildren) {
  const today = useRiderData('today', fetchToday);
  const [applied, setApplied] = useState<AppliedTasks>(() => new Map());
  const refresh = () => today.reload({ silent: true });
  useForegroundRefresh(refresh, REFRESH_EVERY_MS);
  useOnReconnect(refresh);
  const markApplied = (taskId: string, task: AppliedTask) => {
    setApplied((earlier) => new Map(earlier).set(taskId, task));
    refresh();
  };
  const shown = today.status === 'success' ? { ...today, data: withApplied(today.data, today.loadedAt, applied) } : today;
  return <TodayContext value={{ ...shown, markApplied }}>{children}</TodayContext>;
}

export function useToday(): TodayValue {
  const value = use(TodayContext);
  if (!value) throw new Error('useToday must be used inside <TodayProvider>');
  return value;
}
