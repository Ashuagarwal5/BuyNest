import Constants from 'expo-constants';
import { useSyncExternalStore } from 'react';

/**
 * This build's version ("1.0.0", from app.json), sent on every API request so the shop can ask outdated apps to
 * update. Undefined when the build has none: then nothing is sent and the server never asks.
 */
export const APP_VERSION: string | undefined = Constants.expoConfig?.version ?? undefined;

/** Set when the server answers APP_UPDATE_REQUIRED: the app then shows "Please update DoorKart" over everything. */
let required: { minimumVersion: string | null } | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function reportUpdateRequired(minimumVersion: string | null): void {
  if (required?.minimumVersion === minimumVersion) return;
  required = { minimumVersion };
  notify();
}

/** Lets the customer try again (after updating, or if the shop lowered its minimum). The next refusal shows it again. */
export function dismissUpdateRequired(): void {
  if (required === null) return;
  required = null;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUpdateRequired(): { minimumVersion: string | null } | null {
  return useSyncExternalStore(subscribe, () => required, () => null);
}
