/**
 * What signing out or deleting the account removes from this phone, and what it keeps.
 *
 * Kept, because they are about the phone, not the person:
 *  - the light/dark theme choice;
 *  - the random id of this install. It lets push notifications follow whoever signs in next (the server
 *    moves the device to the new account) and holds nothing about anyone.
 *
 * Removed, because they belonged to the customer: the cart, the wishlist, saved addresses, checkout
 * details, links to guest orders, an order that has not reached the shop (only after the customer agreed),
 * and orders saved on the phone before the shop's server existed. The sign-in token lives in the secure
 * store and is removed by the sign-out itself.
 *
 * A new storage key is removed unless it is added to KEPT_ON_SIGN_OUT: forgetting to classify one errs on
 * the side of privacy.
 */

import { readJson, removeItems, type StorageKey, StorageKeys } from '../../services/storage';

export const KEPT_ON_SIGN_OUT: readonly StorageKey[] = [StorageKeys.themePreference, StorageKeys.installationId];

export const CUSTOMER_DATA_KEYS: readonly StorageKey[] = Object.values(StorageKeys).filter(
  (key) => !KEPT_ON_SIGN_OUT.includes(key)
);

/** True when an order on this phone may not have reached the shop yet, or when the phone cannot tell. */
export async function hasUnsentOrder(): Promise<boolean> {
  const pending = await readJson(StorageKeys.pendingOrder);
  return !pending.ok || pending.value !== null;
}

/** Removes everything the previous customer left on the phone. False when the phone refused. */
export function clearCustomerData(): Promise<boolean> {
  return removeItems(CUSTOMER_DATA_KEYS);
}
