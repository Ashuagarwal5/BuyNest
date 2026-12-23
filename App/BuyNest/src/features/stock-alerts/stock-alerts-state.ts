/** Rules of "Notify me when it's back", without React so they can be tested on their own. */

/** What the shop knows about this customer's requests. */
export type StockAlerts = {
  /** False while the shop has these messages switched off. */
  enabled: boolean;
  /** Whether an email comes too, so no screen promises one that cannot be sent. */
  byEmail: boolean;
  /** A request ends after this many days. */
  days: number;
  /** Sold-out products they wait for, newest first. */
  productIds: string[];
};

/** A request made while signed out, finished after signing in. */
export type PendingAsk = { productId: string; at: number };

const ASK_LASTS_MS = 15 * 60 * 1000;

/** An old request is forgotten: signing in much later, for something else, must not send it by surprise. */
export const isPendingAsk = (ask: PendingAsk | null, now: number): ask is PendingAsk =>
  ask !== null && now >= ask.at && now - ask.at < ASK_LASTS_MS;

/** What happens next, in plain words. Never a promise the shop cannot keep. */
export function describeStockAlert(isWaiting: boolean, byEmail: boolean): string {
  if (!isWaiting) return 'We’ll tell you once, when it can be ordered again.';
  return `${byEmail ? 'You’ll get one email and a message in your notifications.' : 'You’ll get a message in your notifications.'} We can’t reserve it for you. Tap again to stop.`;
}
