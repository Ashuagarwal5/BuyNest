/**
 * What the server supports, from `api.version` in the sign-in answers. Version 3 has what every action relies on: the
 * request and attempt keys (from version 2), and "Send to the shop" for one the server refuses. Compared as a minimum,
 * so a later version of the app can ask for more.
 */
export const MIN_ACTION_API_VERSION = 3;

/** Servers from before the version field existed send nothing: version 1. */
export function apiVersionOf(api: unknown): number {
  if (typeof api !== 'object' || api === null) return 1;
  const version = (api as { version?: unknown }).version;
  return typeof version === 'number' && Number.isSafeInteger(version) && version > 0 ? version : 1;
}

/** False means the app may only show the rider's work; they record it in My day. */
export const supportsActions = (apiVersion: number): boolean => apiVersion >= MIN_ACTION_API_VERSION;
