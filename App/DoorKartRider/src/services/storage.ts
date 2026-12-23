/**
 * Thin JSON wrapper over AsyncStorage. It never throws: callers get a result they must
 * handle, so a storage failure never crashes the app.
 *
 * Settings only. The sign-in is in the secure store (features/session/session-storage.ts), and
 * customer names, phones and addresses are never written to the phone at all.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const StorageKeys = {
  /** The app theme the rider chose: 'light', 'dark' or 'system'. */
  themePreference: 'doorkart-rider:theme-preference:v1',
  /** The last email that signed in on this phone, to save typing it. */
  lastEmail: 'doorkart-rider:last-email:v1',
} as const;

export type StorageKey = (typeof StorageKeys)[keyof typeof StorageKeys];

/** `value` is null when nothing is stored, or when what is stored is not valid JSON. */
export type StorageReadResult = { ok: true; value: unknown } | { ok: false };

export async function readJson(key: StorageKey): Promise<StorageReadResult> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(key);
  } catch {
    return { ok: false };
  }
  if (raw === null) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: true, value: null };
  }
}

export async function writeJson(key: StorageKey, value: unknown): Promise<boolean> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export async function removeItem(key: StorageKey): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
