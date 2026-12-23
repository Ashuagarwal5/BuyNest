import { createContext, type PropsWithChildren, use } from 'react';

import type { ApiData } from '@/hooks/use-api-data';
import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';
import { useOnReconnect } from '@/hooks/use-network';
import { useRiderData } from '@/hooks/use-rider-data';
import { fetchToday } from '@/services/api/rider-api';
import type { Today } from '@/types/rider';

const REFRESH_EVERY_MS = 60_000;

const TodayContext = createContext<ApiData<Today> | null>(null);

/**
 * The rider's open work, shared by the list and the detail screens. It lives in memory only and only while someone
 * is signed in. Refreshes when the app opens, on return to it, when the signal comes back and every minute.
 */
export function TodayProvider({ children }: PropsWithChildren) {
  const today = useRiderData('today', fetchToday);
  const refresh = () => today.reload({ silent: true });
  useForegroundRefresh(refresh, REFRESH_EVERY_MS);
  useOnReconnect(refresh);
  return <TodayContext value={today}>{children}</TodayContext>;
}

export function useToday(): ApiData<Today> {
  const value = use(TodayContext);
  if (!value) throw new Error('useToday must be used inside <TodayProvider>');
  return value;
}
