import { useEffect, useState } from 'react';

import type { Product } from '@/types/catalog';

type SaleFields = Pick<Product, 'sellingPrice' | 'regularPrice' | 'saleEndsAt'>;

const HOUR = 3_600_000;

/**
 * Where a product's timed sale stands right now. While it runs, `remainingMs` counts down (every
 * second in the last hour, otherwise every 30 seconds, so a list of products stays cheap). Once it
 * ends, the price falls back to the regular price without waiting for the list to reload. The
 * server is still the authority: it charges the right price whatever this device's clock says.
 */
export function useSale(product: SaleFields): { sellingPrice: number; remainingMs: number | null } {
  const endsAt = product.saleEndsAt;
  const [now, setNow] = useState(() => Date.now());
  const remaining = endsAt === undefined ? 0 : endsAt - now;
  const isLive = endsAt !== undefined && remaining > 0;
  const isSlow = remaining > HOUR;

  useEffect(() => {
    if (!isLive) return undefined;
    const timer = setInterval(() => setNow(Date.now()), isSlow ? 30_000 : 1000);
    return () => clearInterval(timer);
  }, [isLive, isSlow]);

  if (endsAt === undefined) return { sellingPrice: product.sellingPrice, remainingMs: null };
  if (remaining <= 0) return { sellingPrice: product.regularPrice ?? product.sellingPrice, remainingMs: null };
  return { sellingPrice: product.sellingPrice, remainingMs: remaining };
}
