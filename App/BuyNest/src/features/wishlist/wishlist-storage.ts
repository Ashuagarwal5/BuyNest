import { parseWishlist, type WishlistState } from '@/features/wishlist/wishlist-sync';
import { readJson, StorageKeys, writeJson } from '@/services/storage';

export async function loadWishlist(): Promise<WishlistState> {
  const result = await readJson(StorageKeys.wishlist);
  return parseWishlist(result.ok ? result.value : null);
}

export function saveWishlist(state: WishlistState): Promise<boolean> {
  return writeJson(StorageKeys.wishlist, state);
}
