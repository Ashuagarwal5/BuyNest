/** Riders get a warning this long before their sign-in ends, so it does not end at a customer's door. */
export const EXPIRY_WARNING_MS = 30 * 60 * 1000;

/**
 * Only for the warning. The server decides when a sign-in has really ended (a phone's clock can be wrong), so
 * 'ended' here never signs anyone out.
 */
export function expiryState(expiresAt: string, now: number): 'ok' | 'soon' | 'ended' {
  const left = Date.parse(expiresAt) - now;
  if (Number.isNaN(left)) return 'ok';
  if (left <= 0) return 'ended';
  return left <= EXPIRY_WARNING_MS ? 'soon' : 'ok';
}
