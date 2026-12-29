/**
 * Thin JSON wrapper over AsyncStorage. It never throws: callers get a result they must
 * handle, so a storage failure can be shown to the customer instead of crashing the app.
 *
 * Only device-local state lives here (the cart, checkout convenience data and the
 * references needed to look orders up). Catalogue and order contents come from the API.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

export const StorageKeys = {
  /** Cart lines with a last-known product snapshot. v1 held mock product ids only. */
  cart: "doorkart:cart:v2",
  /** Order numbers and tracking tokens for orders placed from this device. */
  trackedOrders: "doorkart:tracked-orders:v1",
  /** The order submission that the server has not confirmed yet, with its full request. */
  pendingOrder: "doorkart:pending-order:v2",
  /** v1 kept only an id and a fingerprint, so it could not be replayed. Removed on load. */
  legacyPendingOrder: "doorkart:pending-order:v1",
  checkoutDetails: "doorkart:checkout-details:v1",
  /** Ids of the products saved to the wishlist, newest first. */
  wishlist: "doorkart:wishlist:v1",
  /** A random id for this install, used to tell this phone apart across push token refreshes. */
  installationId: "doorkart:installation-id:v1",
  /** The customer's saved delivery addresses. */
  addresses: "doorkart:addresses:v1",
  /** The app theme the customer chose: 'light', 'dark' or 'system'. */
  themePreference: "doorkart:theme-preference:v1",
  /** Orders created on-device before the backend existed. Read-only; never sent anywhere. */
  legacyLocalOrders: "doorkart:orders:v1",
  /** The pincode the customer typed on Home to see whether we deliver there. */
  deliveryPincode: "doorkart:delivery-pincode:v1",
  /** What the customer searched for, newest first. */
  recentSearches: "doorkart:recent-searches:v1",
} as const;

export type StorageKey = (typeof StorageKeys)[keyof typeof StorageKeys];

/** `value` is null when nothing is stored, or when what is stored is not valid JSON. */
export type StorageReadResult = { ok: true; value: unknown } | { ok: false };

// Keys only are logged below, never values: they hold tracking tokens and addresses.

export async function readJson(key: StorageKey): Promise<StorageReadResult> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch {
    console.warn(`[storage] Could not read "${key}"`);
    return { ok: false };
  }

  if (raw === null) {
    return { ok: true, value: null };
  }

  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    console.warn(`[storage] Ignoring corrupted data in "${key}"`);
    return { ok: true, value: null };
  }
}

export async function writeJson(
  key: StorageKey,
  value: unknown,
): Promise<boolean> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    console.warn(`[storage] Could not write "${key}"`);
    return false;
  }
}

/** Removes several keys in one call. False when the phone refused; nothing is thrown. */
export async function removeItems(keys: readonly StorageKey[]): Promise<boolean> {
  try {
    await AsyncStorage.multiRemove([...keys]);
    return true;
  } catch {
    console.warn(`[storage] Could not remove ${keys.length} keys`);
    return false;
  }
}

export async function removeItem(key: StorageKey): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(key);
    return true;
  } catch {
    console.warn(`[storage] Could not remove "${key}"`);
    return false;
  }
}
