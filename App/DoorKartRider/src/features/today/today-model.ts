import type { Delivery, Pickup, Today } from '../../types/rider';
import { shopDayKey } from '../../utils/date';

/** Today's list in the order a rider works through it. Within a group the server's order is kept. */
export type TodayGroups = {
  onTheWay: Delivery[];
  ready: Delivery[];
  preparing: Delivery[];
  /** Planned for today, or for an earlier day and still open. */
  pickupsDue: Pickup[];
  pickupsLater: Pickup[];
  /** The shop has not chosen a day (new, or after a missed pickup). */
  pickupsWaiting: Pickup[];
};

export const pickupDay = (pickup: Pickup): string | null =>
  pickup.isScheduled && pickup.scheduledFor !== null ? shopDayKey(Date.parse(pickup.scheduledFor)) : null;

export function isOverdue(pickup: Pickup, now: number): boolean {
  const day = pickupDay(pickup);
  return day !== null && day < shopDayKey(now);
}

export function groupToday(today: Today, now: number): TodayGroups {
  const groups: TodayGroups = { onTheWay: [], ready: [], preparing: [], pickupsDue: [], pickupsLater: [], pickupsWaiting: [] };
  for (const delivery of today.deliveries) {
    if (delivery.orderStatus === 'OUT_FOR_DELIVERY') groups.onTheWay.push(delivery);
    else if (delivery.orderStatus === 'PACKED') groups.ready.push(delivery);
    else groups.preparing.push(delivery);
  }
  const todayKey = shopDayKey(now);
  for (const pickup of today.pickups) {
    const day = pickupDay(pickup);
    if (day === null) groups.pickupsWaiting.push(pickup);
    else if (day <= todayKey) groups.pickupsDue.push(pickup);
    else groups.pickupsLater.push(pickup);
  }
  return groups;
}

/**
 * Cash still to collect and to hand back over the whole list, the same figures as My day. `isDone` leaves out tasks
 * whose cash already changed hands in an update that is not confirmed yet.
 */
export function cashTotals(today: Today, isDone: (taskId: string) => boolean = () => false): { toCollectPaise: number; toHandBackPaise: number } {
  return {
    toCollectPaise: today.deliveries.reduce((sum, delivery) => (isDone(delivery.id) ? sum : sum + delivery.amountDuePaise), 0),
    toHandBackPaise: today.pickups.reduce((sum, pickup) => (isDone(pickup.id) ? sum : sum + pickup.refundAtDoorPaise), 0),
  };
}

/** The shop flagged the customer, and there is money to collect: with nothing due there is no risk. */
export const showsCashWarning = (delivery: Pick<Delivery, 'cashRisk' | 'amountDuePaise'>): boolean =>
  delivery.cashRisk && delivery.amountDuePaise > 0;

/** Only with a pin: without one the button searches the typed address, and there is no pin to be wrong. */
export const showsPinWarning = (place: { latitude: number | null; pinPincodeMismatch: boolean }): boolean =>
  place.latitude !== null && place.pinPincodeMismatch;
