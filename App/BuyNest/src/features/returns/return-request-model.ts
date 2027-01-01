/**
 * Everything the return screens decide without the network: which items are chosen, whether a draft can be
 * sent, and how a case is described to the customer. Kept free of React Native so it can be tested on its
 * own (Backend/tests/customer-return-app.test.ts). Amounts always come from the server; nothing here adds
 * up money.
 */

import type { CustomerReturn, ReturnableItem, ReturnReason, ReturnRequestBody } from '../../types/returns';
import { formatCurrency } from '../../utils/money';

export const REASON_OPTIONS: readonly { value: ReturnReason; label: string }[] = [
  { value: 'DAMAGED', label: 'Damaged or broken' },
  { value: 'WRONG_ITEM', label: 'Wrong item sent' },
  { value: 'NOT_AS_DESCRIBED', label: 'Not as described' },
  { value: 'NO_LONGER_NEEDED', label: 'No longer needed' },
  { value: 'OTHER', label: 'Something else' },
];

export const DETAILS_MIN = 5;
export const DETAILS_MAX = 500;

/** Units chosen per order line, keyed by order item id. */
export type Selection = Readonly<Record<string, number>>;

export type ChosenItem = ReturnRequestBody['items'][number];

/** All a line needs for choosing units of it. */
type Choice = Pick<ReturnableItem, 'orderItemId' | 'returnableQuantity'>;

/** The chosen lines, each within what can still be returned, in the order's own order. */
export function chosenItems(selection: Selection, items: readonly Choice[]): ChosenItem[] {
  return items.flatMap((item) => {
    const wanted = Math.trunc(selection[item.orderItemId] ?? 0);
    const quantity = Math.min(item.returnableQuantity, Math.max(0, wanted));
    return quantity > 0 ? [{ orderItemId: item.orderItemId, quantity }] : [];
  });
}

/** One more or one fewer unit of a line, never below 0 or above what can be returned. */
export function changeQuantity(selection: Selection, item: Choice, delta: number): Selection {
  const current = Math.min(item.returnableQuantity, Math.max(0, selection[item.orderItemId] ?? 0));
  const next = Math.min(item.returnableQuantity, Math.max(0, current + delta));
  return { ...selection, [item.orderItemId]: next };
}

/** Every unit that can still be returned: the "return everything" shortcut. */
export function selectAll(items: readonly Choice[]): Selection {
  return Object.fromEntries(items.map((item) => [item.orderItemId, item.returnableQuantity]));
}

/** Spaces tidied the way the server tidies them, so the length checked here is the length it checks. */
export const tidyDetails = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

export type DraftCheck<Reason extends string = ReturnReason> =
  | { ok: true; body: { items: ChosenItem[]; reason: Reason; details?: string } }
  | { ok: false; message: string };

const RETURN_WORDS = { noItem: 'Choose at least one item to return.', noReason: 'Choose why you are returning it.' };

/** Whether the form can be sent, and the request it would send (without its retry key). */
export function checkDraft<Reason extends string>(draft: {
  selection: Selection;
  items: readonly Choice[];
  reason: Reason | null;
  details: string;
}, words = RETURN_WORDS): DraftCheck<Reason> {
  const items = chosenItems(draft.selection, draft.items);
  if (items.length === 0) return { ok: false, message: words.noItem };
  if (!draft.reason) return { ok: false, message: words.noReason };
  const details = tidyDetails(draft.details);
  if (draft.reason === 'OTHER' && details.length < DETAILS_MIN) {
    return { ok: false, message: `Tell the shop what is wrong (at least ${DETAILS_MIN} characters).` };
  }
  if (details.length > 0 && details.length < DETAILS_MIN) {
    return { ok: false, message: `Write at least ${DETAILS_MIN} characters, or leave the details empty.` };
  }
  if (details.length > DETAILS_MAX) return { ok: false, message: `Keep the details under ${DETAILS_MAX} characters.` };
  return { ok: true, body: { items, reason: draft.reason, ...(details ? { details } : {}) } };
}

/**
 * A retry key in the UUID form the server expects. It is not a secret: it only lets a resend be recognised
 * as the same request.
 */
export function newRequestId(random: () => number = Math.random): string {
  const native = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (random === Math.random && typeof native?.randomUUID === 'function') return native.randomUUID();
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = ((parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  const part = (from: number, to: number) => hex.slice(from, to).join('');
  return `${part(0, 8)}-${part(8, 12)}-${part(12, 16)}-${part(16, 20)}-${part(20, 32)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A shop day (YYYY-MM-DD) as "17 Dec 2026", the same on every phone whatever its time zone. */
export function formatShopDay(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${Number(match[3])} ${month} ${match[1]}` : day;
}

export const REASON_LABEL: Record<ReturnReason, string> = Object.fromEntries(
  REASON_OPTIONS.map((option) => [option.value, option.label])
) as Record<ReturnReason, string>;

/** Theme colours a stage is shown in (all of them are names in constants/theme). */
export type ReturnTone = 'primary' | 'success' | 'danger' | 'accent' | 'textSecondary';
export type ReturnStage = { label: string; tone: ReturnTone; detail: string };

/** Where a case stands, in the customer's words. */
export function describeReturn(row: CustomerReturn): ReturnStage {
  switch (row.status) {
    case 'WITHDRAWN':
      return { label: 'Withdrawn', tone: 'textSecondary', detail: 'You withdrew this request. You can ask again while returns are open for this order.' };
    case 'REJECTED':
      return {
        label: 'Not accepted',
        tone: 'danger',
        detail: row.rejectionReason
          ? `The shop could not accept this return: ${row.rejectionReason}`
          : 'The shop could not accept this return. Please call the shop if you have questions.',
      };
    case 'REQUESTED':
      return {
        label: 'Waiting for the shop',
        tone: 'accent',
        detail: row.canWithdraw
          ? 'The shop will review your request and may call you. You can withdraw it until the shop decides.'
          : 'The shop is reviewing this return.',
      };
    case 'COMPLETED':
      return {
        label: 'Completed',
        tone: 'success',
        detail: row.refundPaid ? `Your refund of ${formatCurrency(row.refundPaid)} was paid.` : 'This return is closed. No refund was due.',
      };
    case 'APPROVED':
      return describeApproved(row);
  }
}

function describeApproved(row: CustomerReturn): ReturnStage {
  const amount = row.approvedAmount ?? 0;
  if (row.refundPaid) {
    return {
      label: 'Refund paid',
      tone: 'success',
      detail: row.goodsStage === 'RECEIVED' || row.goodsStage === 'NOT_NEEDED'
        ? `Your refund of ${formatCurrency(row.refundPaid)} was paid.`
        : `Your refund of ${formatCurrency(row.refundPaid)} was paid. The shop is checking the items.`,
    };
  }
  const atDoor = row.refundTiming === 'AT_PICKUP' && amount > 0 ? ` You get ${formatCurrency(amount)} in cash when the items are picked up.` : '';
  switch (row.goodsStage) {
    case 'PICKUP_SCHEDULED':
      return {
        label: 'Pickup planned',
        tone: 'primary',
        detail: `The items will be picked up from your delivery address on ${row.pickupDate ? formatShopDay(row.pickupDate) : 'the planned day'}${row.pickupSlot ? `, ${row.pickupSlot}` : ''}.${atDoor}`,
      };
    case 'WAITING':
      return { label: 'Approved', tone: 'primary', detail: `The shop will contact you to pick up the items from your delivery address.${atDoor}` };
    case 'PICKED_UP':
      return { label: 'Picked up', tone: 'primary', detail: 'The shop is checking the items. Your refund follows.' };
    case 'RECEIVED':
    case 'NOT_NEEDED':
      return {
        label: 'Refund on the way',
        tone: 'primary',
        detail: amount > 0 ? `Your refund of ${formatCurrency(amount)} will be handed to you soon.` : 'The shop has the items back.',
      };
  }
}

/** The chosen items as a short text key ("id:2,id:1"), so a screen can wait for the choice to settle. */
export const selectionKey = (items: readonly ChosenItem[]) => items.map((item) => `${item.orderItemId}:${item.quantity}`).join(',');

/** The items back from a selectionKey. */
export function itemsFromKey(key: string): ChosenItem[] {
  if (key === '') return [];
  return key.split(',').flatMap((part) => {
    const [orderItemId = '', quantity = ''] = part.split(':');
    const units = Number(quantity);
    return orderItemId && Number.isSafeInteger(units) && units > 0 ? [{ orderItemId, quantity: units }] : [];
  });
}

/** The server's message about one field of a refused request (VALIDATION_ERROR details), if it sent one. */
export function fieldMessage(details: unknown, field: string): string | null {
  if (!Array.isArray(details)) return null;
  for (const entry of details) {
    if (typeof entry === 'object' && entry !== null) {
      const { field: name, message } = entry as Record<string, unknown>;
      if (name === field && typeof message === 'string') return message;
    }
  }
  return null;
}
