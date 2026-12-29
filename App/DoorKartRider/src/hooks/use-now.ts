import { useState } from 'react';

import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';

/** The current time, moved on every half minute (or `everyMs`) and when the rider returns to the app. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useForegroundRefresh(() => setNow(Date.now()), everyMs);
  return now;
}
