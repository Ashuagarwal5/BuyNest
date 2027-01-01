/**
 * Everything the replacement screens decide without the network, and the check of what the server sent.
 * Relative imports only: the backend's tests read this file too (Backend/tests/platform-phase-e-customer.test.ts),
 * and cannot follow the app's "@/" paths.
 */
import { asArray, asBoolean, asInteger, asNullableString, asObject, asOneOf, asString } from '../../services/api/parse';
import type {
  FaultReason, OrderReplacements, ReplaceableItem, Replacement, ReplacementBlock, ReplacementStage, ReturnableItem,
} from '../../types/returns';
import { formatShopDay, type ReturnStage } from './return-request-model';

export const FAULT_OPTIONS: readonly { value: FaultReason; label: string }[] = [
  { value: 'DAMAGED', label: 'Damaged or broken' },
  { value: 'DEFECTIVE', label: 'Not working' },
  { value: 'WRONG_ITEM', label: 'Wrong item sent' },
  { value: 'MISSING_PARTS', label: 'Parts missing' },
  { value: 'OTHER', label: 'Something else is wrong' },
];
export const FAULT_LABEL = Object.fromEntries(FAULT_OPTIONS.map((option) => [option.value, option.label])) as Record<FaultReason, string>;

const FAULTS: readonly FaultReason[] = FAULT_OPTIONS.map((option) => option.value);
const STAGES: readonly ReplacementStage[] = [
  'REQUESTED', 'WITHDRAWN', 'REJECTED', 'WAITING_FOR_STOCK', 'COLLECTING', 'CHECKING', 'PREPARING', 'ON_THE_WAY', 'NOT_DELIVERED', 'REPLACED',
];
const BLOCKS: readonly ReplacementBlock[] = ['NOT_REPLACEABLE', 'NONE_LEFT', 'LIMIT_REACHED', 'WINDOW_CLOSED'];

/** A word this version does not know becomes the fallback, so a newer server never empties the whole section. */
const knownOr = <T extends string, F>(value: unknown, allowed: readonly T[], fallback: F): T | F =>
  allowed.includes(value as T) ? (value as T) : fallback;

function parseItem(value: unknown): ReplaceableItem {
  const item = asObject(value);
  return {
    orderItemId: asString(item.orderItemId),
    productName: asString(item.productName),
    packLabel: asNullableString(item.packLabel),
    purchasedQuantity: asInteger(item.purchasedQuantity),
    replaceableQuantity: asInteger(item.replaceableQuantity),
    blocked: asNullableString(item.blockedReason) === null ? null : knownOr(item.blockedReason, BLOCKS, 'NOT_REPLACEABLE'),
    lastDay: asNullableString(item.lastDay),
    isReplacement: item.isReplacement === true,
    refundBy: item.refundBy === 'RETURN' ? 'RETURN' : 'CALL_SHOP',
  };
}

export function parseReplacement(value: unknown): Replacement {
  const row = asObject(value);
  const order = row.order === null || row.order === undefined ? null : asObject(row.order);
  const offer = row.refundOffer === null || row.refundOffer === undefined ? null : asObject(row.refundOffer);
  return {
    id: asString(row.id),
    reference: asString(row.reference),
    stage: knownOr(row.stage, STAGES, 'UNKNOWN'),
    requestedBy: asOneOf(row.requestedBy, ['SHOP', 'CUSTOMER'] as const),
    reason: knownOr(row.reason, FAULTS, null),
    swapsAtDoor: row.mode === 'SWAP' && (row.goodsStage === 'WAITING' || row.goodsStage === 'PICKUP_SCHEDULED'),
    pickupDate: asNullableString(row.pickupDate),
    pickupSlot: asNullableString(row.pickupSlot),
    orderNumber: order ? asString(order.orderNumber) : null,
    refundOffer: offer ? asInteger(offer.amountPaise) : null,
    rejectionReason: asNullableString(row.rejectionReason),
    createdAt: asString(row.createdAt),
    items: asArray(row.items, (entry) => {
      const item = asObject(entry);
      return { orderItemId: asString(item.orderItemId), productName: asString(item.productName), packLabel: asNullableString(item.packLabel), quantity: asInteger(item.quantity) };
    }),
    canWithdraw: asBoolean(row.canWithdraw),
  };
}

export function parseOrderReplacements(value: unknown): OrderReplacements {
  const dto = asObject(value);
  const eligibility = asObject(dto.eligibility);
  return {
    orderNumber: asString(dto.orderNumber),
    canRequest: asBoolean(eligibility.canRequest),
    blockedReason: asNullableString(eligibility.blockedReason),
    message: asNullableString(eligibility.message),
    items: asArray(eligibility.items, parseItem),
    cases: asArray(dto.cases, parseReplacement),
  };
}

/** The items as the shared choosing helpers (return-request-model.ts) take them. */
export const asChoices = (items: readonly ReplaceableItem[]): Pick<ReturnableItem, 'orderItemId' | 'returnableQuantity'>[] =>
  items.map((item) => ({ orderItemId: item.orderItemId, returnableQuantity: item.replaceableQuantity }));

export const itemName = (item: { productName: string; packLabel: string | null }) => `${item.productName}${item.packLabel ? ` - ${item.packLabel}` : ''}`;

/** The line under an item in the request form: how many and until when, or why it cannot be chosen. */
export function replaceableNote(item: ReplaceableItem): string {
  switch (item.blocked) {
    case 'NOT_REPLACEABLE':
      return 'This item cannot be replaced from the app. If something is wrong, please call the shop.';
    case 'NONE_LEFT':
      return 'Already returned or replaced.';
    case 'LIMIT_REACHED':
      return 'Already replaced twice. Please call the shop, so they can put it right.';
    case 'WINDOW_CLOSED':
      return `The time to replace this ended${item.lastDay ? ` on ${formatShopDay(item.lastDay)}` : ''}. If something is wrong, please call the shop.`;
    case null: {
      const have = item.isReplacement ? `A replacement you received (${item.purchasedQuantity})` : `You bought ${item.purchasedQuantity}`;
      const left = item.replaceableQuantity < item.purchasedQuantity ? `, ${item.replaceableQuantity} left to replace` : '';
      return `${have}${left}${item.lastDay ? ` · ask by ${formatShopDay(item.lastDay)}` : ''}`;
    }
  }
}

/**
 * How the customer gets their money back instead of a replacement: with a return from the app only when every item
 * concerned allows it. Before anything is chosen, one returnable item is enough to point the way.
 */
export function refundInstead(items: readonly ReplaceableItem[], chosenIds: readonly string[]): 'RETURN' | 'CALL_SHOP' {
  if (chosenIds.length === 0) return items.some((item) => item.refundBy === 'RETURN') ? 'RETURN' : 'CALL_SHOP';
  return chosenIds.every((id) => items.find((item) => item.orderItemId === id)?.refundBy === 'RETURN') ? 'RETURN' : 'CALL_SHOP';
}

const pickupText = (row: Replacement) =>
  row.pickupDate ? `The faulty item will be picked up on ${formatShopDay(row.pickupDate)}${row.pickupSlot ? `, ${row.pickupSlot}` : ''}.` : null;

/** Where a replacement stands, in the customer's words. */
export function describeReplacement(row: Replacement): ReturnStage {
  const swap = row.swapsAtDoor ? ' It is swapped at your door: keep the faulty item ready, with everything that came with it.' : '';
  switch (row.stage) {
    case 'REQUESTED':
      return {
        label: 'Waiting for the shop',
        tone: 'accent',
        detail: row.canWithdraw
          ? 'The shop will review your request and may call you. You can withdraw it until the shop decides.'
          : 'The shop is reviewing this replacement.',
      };
    case 'WITHDRAWN':
      return { label: 'Withdrawn', tone: 'textSecondary', detail: 'You withdrew this request.' };
    case 'REJECTED':
      return {
        label: 'Not accepted',
        tone: 'danger',
        detail: row.rejectionReason
          ? `The shop could not replace this: ${row.rejectionReason}`
          : 'The shop could not replace this. Please call the shop if you have questions.',
      };
    case 'WAITING_FOR_STOCK':
      return { label: 'Waiting for stock', tone: 'accent', detail: ['The shop will send you a good one as soon as it is back in stock.', pickupText(row)].filter(Boolean).join(' ') };
    case 'COLLECTING':
      return {
        label: row.pickupDate ? 'Pickup planned' : 'Approved',
        tone: 'primary',
        detail: `${pickupText(row) ?? 'The shop will contact you to pick up the faulty item.'} Once the shop has checked it, a good one is sent to you.`,
      };
    case 'CHECKING':
      return { label: 'Being checked', tone: 'primary', detail: 'The shop has the faulty item and is checking it. Then a good one is sent to you.' };
    case 'PREPARING':
      return { label: 'Being prepared', tone: 'primary', detail: `The shop is getting a good one ready for you.${swap}` };
    case 'ON_THE_WAY':
      return { label: 'On the way', tone: 'primary', detail: `A good one is on its way. There is nothing to pay.${swap}` };
    case 'NOT_DELIVERED':
      return { label: 'Not delivered', tone: 'danger', detail: 'The replacement could not be handed over. The shop will send it again or call you.' };
    case 'REPLACED':
      return { label: 'Replaced', tone: 'success', detail: 'You have the replacement. There was nothing to pay.' };
    case 'UNKNOWN':
      return { label: 'In progress', tone: 'primary', detail: 'The shop is working on this replacement. Please call the shop if you have questions.' };
  }
}
