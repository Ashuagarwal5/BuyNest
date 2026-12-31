import { apiRequest } from '@/services/api/client';
import {
  parseActionAnswer, parseCash, parseCodeAnswer, parseHistory, parseLedger, parseLookup, parseMe, parseReport, parseShop, parseSignIn, parseToday,
} from '@/services/api/rider-parse';

/** A signed-in read: the token, and a way to cancel. */
type Read = { token: string; signal?: AbortSignal };

const PAGE_SIZE = 25;

export const signInRequest = (email: string, password: string) =>
  apiRequest('/rider/auth/login', { method: 'POST', body: { email, password }, parse: parseSignIn });

export const fetchMe = ({ token, signal }: Read) => apiRequest('/rider/auth/me', { token, signal, parse: parseMe });

export const signOutRequest = (token: string) =>
  apiRequest('/rider/auth/logout', { method: 'POST', token, parse: () => undefined });

export const fetchToday = ({ token, signal }: Read) => apiRequest('/rider/today', { token, signal, parse: parseToday });

export const fetchCash = ({ token, signal }: Read) => apiRequest('/rider/cash', { token, signal, parse: parseCash });

/** The rider's cash entries, newest first; `day` (an IST shop day) limits them to that day. */
export function fetchLedger({ token, signal }: Read, { page, day }: { page: number; day: string | null }) {
  const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), ...(day ? { from: day, to: day } : {}) });
  return apiRequest(`/rider/ledger?${query.toString()}`, { token, signal, parse: parseLedger });
}

/** What the rider finished on one IST shop day, with that day's cash. */
export function fetchHistory({ token, signal }: Read, { page, day }: { page: number; day: string }) {
  const query = new URLSearchParams({ from: day, to: day, page: String(page), limit: String(PAGE_SIZE) });
  return apiRequest(`/rider/history?${query.toString()}`, { token, signal, parse: parseHistory });
}

/** One of the rider's actions, exactly as its saved record says (features/operations/operation-model.ts). */
export const sendAction = (token: string, { path, body }: { path: string; body: Record<string, unknown> }) =>
  apiRequest(path, { method: 'POST', body, token, parse: parseActionAnswer });

/*
 * The customer's delivery code. These only work online and are not saved as updates: no cash moves, and each is safe to
 * repeat (sent again within a minute is refused, and a code that was right stays right).
 */
const codePath = (orderId: string, step: 'code' | 'verify') => `/rider/orders/${encodeURIComponent(orderId)}/${step}`;

export const fetchCodeState = (token: string, orderId: string) => apiRequest(codePath(orderId, 'code'), { token, parse: parseCodeAnswer });
export const sendCode = (token: string, orderId: string, attemptKey: string | null) =>
  apiRequest(codePath(orderId, 'code'), { method: 'POST', body: { attemptKey }, token, parse: parseCodeAnswer });
export const checkCode = (token: string, orderId: string, attemptKey: string | null, code: string) =>
  apiRequest(codePath(orderId, 'verify'), { method: 'POST', body: { attemptKey, code }, token, parse: parseCodeAnswer });

/** Whether one of the rider's own updates was recorded, sent to the shop or closed. Changes nothing. */
export const lookupOperation = (token: string, requestId: string) =>
  apiRequest(`/rider/operations/${encodeURIComponent(requestId)}`, { token, parse: parseLookup });

/** "Send to the shop": a cash update the server refused. */
export const sendReport = (token: string, body: Record<string, unknown>) =>
  apiRequest('/rider/reports', { method: 'POST', body, token, parse: parseReport });

/** The shop's public contact details; no sign-in needed. */
export const fetchShopContact = (signal?: AbortSignal) => apiRequest('/shop', { signal, parse: parseShop });
