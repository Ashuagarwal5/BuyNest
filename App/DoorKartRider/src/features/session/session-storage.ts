import * as SecureStore from 'expo-secure-store';

import { parseSignIn } from '@/services/api/rider-parse';
import type { RiderSession } from '@/types/rider';

/**
 * The sign-in lives in the phone's secure store (Android Keystore), not in AsyncStorage, so other apps and
 * backups cannot read it. It holds the token, when it ends, and the rider's own name and email; nothing about
 * customers.
 */
const SESSION_KEY = 'doorkart-rider.session';

/** Null when nobody is signed in, or when what is stored cannot be read. */
export async function readSession(): Promise<RiderSession | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_KEY);
    return raw === null ? null : parseSignIn(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** False if the phone could not keep it, so the app does not pretend someone is signed in. */
export async function saveSession({ token, expiresAt, rider, apiVersion }: RiderSession): Promise<boolean> {
  try {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify({ token, expiresAt, rider, api: { version: apiVersion } }));
    return true;
  } catch {
    return false;
  }
}

/** False when the phone could not remove it. */
export async function clearSession(): Promise<boolean> {
  try {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}
