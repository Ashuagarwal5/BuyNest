import { apiRequest } from '@/services/api/client';
import {
  asArray,
  asBoolean,
  asInteger,
  asNullableInteger,
  asNullableString,
  asObject,
  asOneOf,
  asString,
} from '@/services/api/parse';
import type {
  CustomerReturn,
  OrderReturns,
  RefundQuote,
  ReturnableItem,
  ReturnBlockedReason,
  ReturnGoodsStage,
  ReturnKind,
  ReturnReason,
  ReturnRefundTiming,
  ReturnRequestBody,
  ReturnRequester,
  ReturnStatus,
} from '@/types/returns';

/**
 * Return requests for the signed-in customer's own orders. The app never sends an amount: the server
 * works out what a return is worth from what was paid, and the shop confirms it after checking the items.
 * Nothing here is saved on the phone.
 */

export const RETURN_REASONS: readonly ReturnReason[] = ['DAMAGED', 'WRONG_ITEM', 'NOT_AS_DESCRIBED', 'NO_LONGER_NEEDED', 'OTHER'];
const RETURN_STATUSES: readonly ReturnStatus[] = ['REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED', 'WITHDRAWN'];
const GOODS_STAGES: readonly ReturnGoodsStage[] = ['NOT_NEEDED', 'WAITING', 'PICKUP_SCHEDULED', 'PICKED_UP', 'RECEIVED'];
const BLOCKED_REASONS: readonly ReturnBlockedReason[] = ['RETURNS_OFF', 'NOT_DELIVERED', 'NOT_PAID', 'WINDOW_CLOSED', 'RETURN_OPEN', 'NOTHING_RETURNABLE'];
const KINDS: readonly ReturnKind[] = ['RETURN_ONLY', 'REFUND_ONLY', 'RETURN_REFUND'];
const REQUESTERS: readonly ReturnRequester[] = ['SHOP', 'CUSTOMER'];
const REFUND_TIMINGS: readonly ReturnRefundTiming[] = ['AT_PICKUP', 'AFTER_INSPECTION'];

const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const base = (orderNumber: string) => `/account/orders/${encodeURIComponent(orderNumber)}/returns`;
const nullableOneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  value === null || value === undefined ? null : asOneOf(value, allowed);

function parseItem(value: unknown): ReturnableItem {
  const item = asObject(value);
  return {
    orderItemId: asString(item.orderItemId),
    productName: asString(item.productName),
    packLabel: asNullableString(item.packLabel),
    productImage: asNullableString(item.productImage),
    unitPrice: asInteger(item.unitPricePaise),
    purchasedQuantity: asInteger(item.purchasedQuantity),
    alreadyReturnedQuantity: asInteger(item.alreadyReturnedQuantity),
    isReturnable: asBoolean(item.isReturnable),
    returnableQuantity: asInteger(item.returnableQuantity),
    // Older servers send one window for the whole order only.
    lastDay: asNullableString(item.lastDay) ?? undefined,
  };
}

export function parseCustomerReturn(value: unknown): CustomerReturn {
  const row = asObject(value);
  return {
    id: asString(row.id),
    reference: asString(row.reference),
    status: asOneOf(row.status, RETURN_STATUSES),
    kind: asOneOf(row.kind, KINDS),
    requestedBy: asOneOf(row.requestedBy, REQUESTERS),
    reason: nullableOneOf(row.reason, RETURN_REASONS),
    details: asNullableString(row.details),
    requestedAmount: asInteger(row.requestedAmountPaise),
    approvedAmount: asNullableInteger(row.approvedAmountPaise),
    refundTiming: nullableOneOf(row.refundTiming, REFUND_TIMINGS),
    refundPaid: asNullableInteger(row.refundPaidPaise),
    refundPaidAt: asNullableString(row.refundPaidAt),
    goodsStage: asOneOf(row.goodsStage, GOODS_STAGES),
    pickupDate: asNullableString(row.pickupDate),
    pickupSlot: asNullableString(row.pickupSlot),
    pickedUpAt: asNullableString(row.pickedUpAt),
    receivedAt: asNullableString(row.receivedAt),
    rejectionReason: asNullableString(row.rejectionReason),
    createdAt: asString(row.createdAt),
    withdrawnAt: asNullableString(row.withdrawnAt),
    completedAt: asNullableString(row.completedAt),
    items: asArray(row.items, (entry) => {
      const item = asObject(entry);
      return {
        orderItemId: asString(item.orderItemId),
        productName: asString(item.productName),
        packLabel: asNullableString(item.packLabel),
        quantity: asInteger(item.quantity),
        receivedQuantity: asNullableInteger(item.receivedQuantity),
      };
    }),
    canWithdraw: asBoolean(row.canWithdraw),
  };
}

export function parseOrderReturns(value: unknown): OrderReturns {
  const dto = asObject(value);
  const eligibility = asObject(dto.eligibility);
  return {
    orderNumber: asString(dto.orderNumber),
    eligibility: {
      canRequest: asBoolean(eligibility.canRequest),
      blockedReason: nullableOneOf(eligibility.blockedReason, BLOCKED_REASONS),
      message: asNullableString(eligibility.message),
      windowDays: asInteger(eligibility.windowDays),
      lastDay: asNullableString(eligibility.lastDay),
      items: asArray(eligibility.items, parseItem),
    },
    cases: asArray(dto.cases, parseCustomerReturn),
  };
}

/** The order's return options and its return cases. */
export function fetchOrderReturns(token: string, orderNumber: string, signal?: AbortSignal) {
  return apiRequest(base(orderNumber), { headers: headers(token), signal, parse: parseOrderReturns });
}

/** What a return of these items would ask for. Changes nothing. */
export function quoteReturn(token: string, orderNumber: string, items: ReturnRequestBody['items'], signal?: AbortSignal) {
  return apiRequest(`${base(orderNumber)}/quote`, {
    method: 'POST', headers: headers(token), body: { items }, signal,
    parse: (value): RefundQuote => {
      const quote = asObject(value);
      return { items: asInteger(quote.itemsPaise), delivery: asInteger(quote.deliveryPaise), refund: asInteger(quote.refundPaise), limitedByPaid: asBoolean(quote.limitedByPaid) };
    },
  });
}

/**
 * Sends a return request. The same `clientRequestId` with the same contents returns the case it already
 * opened, so retrying after a lost answer can never open a second one.
 */
export function createReturnRequest(token: string, orderNumber: string, body: ReturnRequestBody) {
  return apiRequest(base(orderNumber), { method: 'POST', headers: headers(token), body, parse: parseCustomerReturn });
}

/** Takes back the customer's own request while the shop has not decided. */
export function withdrawReturnRequest(token: string, orderNumber: string, caseId: string, requestId: string) {
  return apiRequest(`${base(orderNumber)}/${encodeURIComponent(caseId)}/withdraw`, {
    method: 'POST', headers: headers(token), body: { requestId }, parse: parseCustomerReturn,
  });
}
