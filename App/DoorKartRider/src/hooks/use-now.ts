import { useState } from 'react';

import { useForegroundRefresh } from '@/hooks/use-foreground-refresh';

/** The current time, moved on every half minute and when the rider returns to the app. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useForegroundRefresh(() => setNow(Date.now()), 30_000);
  return now;
}
