import { createContext, type PropsWithChildren, use } from 'react';

import { type ApiData, useApiData } from '@/hooks/use-api-data';
import { useOnReconnect } from '@/hooks/use-network';
import { fetchShopContact } from '@/services/api/rider-api';
import type { ShopContact } from '@/types/rider';

const ShopContext = createContext<ApiData<ShopContact> | null>(null);

/** The shop's phone numbers, loaded once when the app opens, so "Call the shop" still works when the signal is gone. */
export function ShopProvider({ children }: PropsWithChildren) {
  const shop = useApiData('shop', fetchShopContact);
  useOnReconnect(() => {
    if (shop.status !== 'success') shop.reload({ silent: true });
  });
  return <ShopContext value={shop}>{children}</ShopContext>;
}

export function useShop(): ApiData<ShopContact> {
  const value = use(ShopContext);
  if (!value) throw new Error('useShop must be used inside <ShopProvider>');
  return value;
}
