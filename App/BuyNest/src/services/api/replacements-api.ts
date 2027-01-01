import { parseOrderReplacements, parseReplacement } from '@/features/returns/replacement-model';
import { apiRequest } from '@/services/api/client';
import { parseCustomerReturn } from '@/services/api/returns-api';
import type { ReplacementRequestBody } from '@/types/returns';

/** Replacements of faulty items on the signed-in customer's own orders. Nothing here is saved on the phone. */

const headers = (token: string) => ({ Authorization: `Bearer ${token}` });
const base = (orderNumber: string) => `/account/orders/${encodeURIComponent(orderNumber)}/replacements`;

/** The order's replacement options and its replacements. Older servers answer ROUTE_NOT_FOUND. */
export function fetchOrderReplacements(token: string, orderNumber: string, signal?: AbortSignal) {
  return apiRequest(base(orderNumber), { headers: headers(token), signal, parse: parseOrderReplacements });
}

/** The same `clientRequestId` with the same contents returns the case it already opened, so a retry is safe. */
export function createReplacementRequest(token: string, orderNumber: string, body: ReplacementRequestBody) {
  return apiRequest(base(orderNumber), { method: 'POST', headers: headers(token), body, parse: parseReplacement });
}

/** Takes back the customer's own request while the shop has not decided. */
export function withdrawReplacementRequest(token: string, orderNumber: string, caseId: string, requestId: string) {
  return apiRequest(`${base(orderNumber)}/${encodeURIComponent(caseId)}/withdraw`, {
    method: 'POST', headers: headers(token), body: { requestId }, parse: parseReplacement,
  });
}

/** Takes the refund the shop offered. `amountPaise` is the offer on screen: the server refuses if it is no longer that. */
export function acceptReplacementRefund(token: string, orderNumber: string, caseId: string, body: { requestId: string; amountPaise: number }) {
  return apiRequest(`${base(orderNumber)}/${encodeURIComponent(caseId)}/accept-refund`, {
    method: 'POST', headers: headers(token), body, parse: parseCustomerReturn,
  });
}
