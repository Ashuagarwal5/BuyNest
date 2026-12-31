/**
 * What the rider can record on a task, and the checks before it is saved. The server checks everything again.
 * Plain TypeScript with relative imports only: the backend's tests run this file.
 */
import { Strings } from '../../constants/strings';
import type { Delivery, Pickup } from '../../types/rider';
import { parseRupees } from '../../utils/money';
import type { OperationDraft } from '../operations/operation-model';
import { hasOpenBox } from './door-model';

export type Draft = Omit<OperationDraft, 'riderId'>;
export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

/** The route's names for the screens that record something. */
export const RECORD_ACTIONS = ['delivered', 'swapped', 'collected', 'failed', 'refused', 'picked-up', 'missed'] as const;
export type RecordAction = (typeof RECORD_ACTIONS)[number];

/** Codes never change, so later versions can send them; today the server gets the text. */
export const FAILED_REASONS = [
  { code: 'CUSTOMER_NOT_HOME', text: Strings.reasons.customerNotHome },
  { code: 'PHONE_NOT_ANSWERED', text: Strings.reasons.phoneNotAnswered },
  { code: 'ADDRESS_NOT_FOUND', text: Strings.reasons.addressNotFound },
  { code: 'CUSTOMER_REFUSED', text: Strings.reasons.customerRefused },
  { code: 'ANOTHER_DAY', text: Strings.reasons.anotherDay },
  { code: 'OTHER', text: Strings.reasons.other },
] as const;
/** For a swap, the customer may also keep the faulty item. */
export const SWAP_FAILED_REASONS = [{ code: 'FAULTY_ITEM_KEPT', text: Strings.reasons.faultyItemKept }, ...FAILED_REASONS] as const;
/**
 * Why only the faulty item changed hands. `openBox`: what the server is told as well when the new item was an open-box
 * one, so that the shop checks it.
 */
export const COLLECTED_REASONS = [
  { code: 'NEW_ITEM_FAULTY', text: Strings.reasons.newItemFaulty, openBox: 'DAMAGED' },
  { code: 'NEW_ITEM_NOT_ACCEPTED', text: Strings.reasons.newItemNotAccepted, openBox: 'REFUSED' },
  { code: 'NEW_ITEM_NOT_WITH_ME', text: Strings.reasons.newItemNotWithMe, openBox: null },
  { code: 'OTHER', text: Strings.reasons.other, openBox: null },
] as const;
export const MISSED_REASONS = [
  { code: 'CUSTOMER_NOT_HOME', text: Strings.reasons.customerNotHome },
  { code: 'PHONE_NOT_ANSWERED', text: Strings.reasons.phoneNotAnswered },
  { code: 'ADDRESS_NOT_FOUND', text: Strings.reasons.addressNotFound },
  { code: 'ITEMS_NOT_MATCHING', text: Strings.reasons.itemsNotMatching },
  { code: 'NOT_ENOUGH_CASH', text: Strings.reasons.notEnoughCash },
  { code: 'ANOTHER_DAY', text: Strings.reasons.anotherDay },
  { code: 'OTHER', text: Strings.reasons.other },
] as const;
/** Why the customer refused open-box items. The server knows only these codes, and gets the code and the text. */
export const OPEN_BOX_REASONS = [
  { code: 'DAMAGED', text: Strings.reasons.damaged },
  { code: 'WRONG_ITEM', text: Strings.reasons.wrongItem },
  { code: 'MISSING_PARTS', text: Strings.reasons.missingParts },
  { code: 'WRONG_QUANTITY', text: Strings.reasons.wrongQuantity },
  { code: 'REFUSED', text: Strings.reasons.didNotWant },
] as const;
export type SwapFailedReason = (typeof SWAP_FAILED_REASONS)[number]['code'];
export type CollectedReason = (typeof COLLECTED_REASONS)[number]['code'];
export type MissedReason = (typeof MISSED_REASONS)[number]['code'];
export type OpenBoxReason = (typeof OPEN_BOX_REASONS)[number]['code'];

export const EXTRA_MAX = 120;
const OTHER_MIN = 5;

export function reasonText<C extends string>(reasons: readonly { code: C; text: string }[], code: C | null, extra: string): Checked<string> {
  const reason = reasons.find((entry) => entry.code === code);
  const more = extra.trim();
  if (!reason) return { ok: false, message: Strings.record.pickReason };
  if (reason.code === 'OTHER') return more.length >= OTHER_MIN ? { ok: true, value: more } : { ok: false, message: Strings.record.writeReason };
  return { ok: true, value: more ? `${reason.text}: ${more}` : reason.text };
}

export type CashChoice = 'full' | 'less';

/** Cash taken at the door. The whole amount needs no typing. */
export function cashCollected(duePaise: number, choice: CashChoice, typed: string): Checked<number> {
  if (duePaise <= 0) return { ok: true, value: 0 };
  if (choice === 'full') return { ok: true, value: duePaise };
  const paise = parseRupees(typed);
  if (paise === null) return { ok: false, message: Strings.record.typeAmount };
  if (paise > duePaise) return { ok: false, message: Strings.record.tooMuch };
  return { ok: true, value: paise };
}

const RECEIPT_MIN = 3;
export const RECEIPT_MAX = 40;

export function receiptNumber(typed: string): Checked<string> {
  const text = typed.trim();
  return text.length >= RECEIPT_MIN ? { ok: true, value: text } : { ok: false, message: Strings.record.receiptMissing };
}

/** What the rider would add from their own money to pay a door refund; 0 when they hold enough. */
export const ownMoneyPaise = (refundPaise: number, cashInHandPaise: number): number => Math.max(0, refundPaise - Math.max(0, cashInHandPaise));

const forDelivery = (delivery: Delivery) => ({ taskId: delivery.id, reference: delivery.orderNumber, attemptKey: delivery.attemptKey });
const forPickup = (pickup: Pickup) => ({ taskId: pickup.id, reference: pickup.reference, attemptKey: pickup.attemptKey });

export const startDraft = (delivery: Delivery): Draft => ({ ...forDelivery(delivery), action: 'START', body: {}, amountPaise: 0 });
/** Only made after the customer accepted the open-box items, if there are any. */
export const deliveredDraft = (delivery: Delivery, cashPaise: number): Draft => ({
  ...forDelivery(delivery), action: 'DELIVERED', amountPaise: cashPaise,
  body: { cashCollectedPaise: cashPaise, ...(hasOpenBox(delivery) ? { openBoxAccepted: true as const } : {}) },
});
/** Only made after the rider said that every faulty item is in their hands. No cash is part of a swap. */
export const swappedDraft = (delivery: Delivery): Draft => ({
  ...forDelivery(delivery), action: 'SWAPPED', body: hasOpenBox(delivery) ? { openBoxAccepted: true } : {}, amountPaise: 0,
});
/** The faulty item goes to the shop, the new one was not handed over. */
export function collectedDraft(delivery: Delivery, reason: string, code: CollectedReason): Draft {
  const openBox = hasOpenBox(delivery) ? COLLECTED_REASONS.find((entry) => entry.code === code)?.openBox : null;
  return { ...forDelivery(delivery), action: 'COLLECTED', body: { reason, ...(openBox ? { openBoxReason: openBox } : {}) }, amountPaise: 0 };
}
export const failedDraft = (delivery: Delivery, reason: string): Draft => ({ ...forDelivery(delivery), action: 'FAILED', body: { reason }, amountPaise: 0 });
/** The customer refused open-box items: nothing is delivered, no cash is taken, and the shop checks the goods. */
export const refusedDraft = (delivery: Delivery, reason: string, code: OpenBoxReason): Draft =>
  ({ ...forDelivery(delivery), action: 'FAILED', body: { reason: Strings.reasons.refusedAtDoor(reason), openBoxReason: code }, amountPaise: 0 });
export const missedDraft = (pickup: Pickup, reason: string): Draft => ({ ...forPickup(pickup), action: 'MISSED', body: { reason }, amountPaise: 0 });

/** The refund is the shop's amount: the rider never types it. A note under 3 characters is left out: the server refuses it. */
export function pickedUpDraft(pickup: Pickup, receipt: string, note: string): Draft {
  const text = note.trim();
  const isPaid = pickup.refundAtDoorPaise > 0;
  return {
    ...forPickup(pickup), action: 'PICKED_UP', amountPaise: pickup.refundAtDoorPaise,
    body: { ...(isPaid ? { receiptNumber: receipt } : {}), ...(text.length >= 3 ? { note: text } : {}) },
  };
}

/** Which screens a task offers now. Start is a single button and has none. */
export const deliveryActions = (delivery: Delivery): { start: boolean; finish: boolean } =>
  ({ start: delivery.orderStatus === 'PACKED', finish: delivery.orderStatus === 'OUT_FOR_DELIVERY' });
/** Like My day: a pickup without a day is waiting for the shop. */
export const pickupActions = (pickup: Pickup): boolean => pickup.isScheduled;
