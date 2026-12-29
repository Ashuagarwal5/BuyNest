/**
 * The code a customer reads out at the door. Shown while the order is out for delivery and never saved: not on the
 * phone, and not inside the order.
 * Relative imports only: the backend's tests read this file too, and cannot follow the app's "@/" paths.
 */
import { ApiError, type ApiErrorCode } from '../../services/api/api-error';
import { asNullableString, asObject, asOneOf } from '../../services/api/parse';
import type { OrderItem, OrderStatus } from '../../types/order';

const CODE_STATES = ['NOT_NEEDED', 'WAITING', 'READY', 'VERIFIED'] as const;

export type DeliveryCode =
  | { state: 'NOT_NEEDED' | 'WAITING' | 'VERIFIED' }
  | { state: 'READY'; code: string; /** ISO 8601 timestamp. */ expiresAt: string };

/** How often an open order page asks again: the code appears only once the delivery person is at the door. */
export const CODE_REFRESH_MS = 15_000;

export function parseDeliveryCode(value: unknown): DeliveryCode {
  const dto = asObject(value);
  const state = asOneOf(dto.state, CODE_STATES);
  if (state !== 'READY') return { state };
  const code = asNullableString(dto.code);
  const expiresAt = asNullableString(dto.expiresAt);
  if (!code || !/^\d{6}$/.test(code) || !expiresAt) throw new ApiError('MALFORMED_RESPONSE');
  return { state, code, expiresAt };
}

export type CodeCardView =
  | 'hidden'
  /** The code belongs to the account that placed the order, so it is never shown to a signed-out phone. */
  | 'signIn'
  | 'otherAccount'
  | 'loading'
  | 'failed'
  | 'waiting'
  | 'ready'
  | 'verified';

type CodeCardInput = {
  usesDeliveryCode: boolean;
  isSignedIn: boolean;
  /** The last answer. It stays when a later request fails: a code already on screen must not vanish with the signal. */
  answer: DeliveryCode | null;
  errorCode: ApiErrorCode | undefined;
};

export function codeCardView({ usesDeliveryCode, isSignedIn, answer, errorCode }: CodeCardInput): CodeCardView {
  if (!usesDeliveryCode) return 'hidden';
  if (!isSignedIn) return 'signIn';
  if (errorCode === 'ORDER_NOT_FOUND') return 'otherAccount';
  if (!answer) return errorCode ? 'failed' : 'loading';
  if (answer.state === 'NOT_NEEDED') return 'hidden';
  if (answer.state === 'WAITING') return 'waiting';
  return answer.state === 'READY' ? 'ready' : 'verified';
}

/** "482 913": two short groups are easier to read out. */
export const groupedCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;
/** Digit by digit, so a screen reader does not read it as one large number. */
export const spokenCode = (code: string): string => code.split('').join(' ');

/** Whether the shop may still move this order on, so a copy on screen can go out of date. */
export function isUnderway(status: OrderStatus): boolean {
  return status !== 'DELIVERED' && status !== 'CANCELLED';
}

/** The terms a line was bought with, under its name. Undefined when the server sent none. */
export function itemTerms(item: Pick<OrderItem, 'isReturnable' | 'returnWindowDays' | 'openBox'>): string | undefined {
  const terms = [
    ...(item.isReturnable === false ? ['Non-returnable'] : item.returnWindowDays !== undefined ? [`${item.returnWindowDays}-day return`] : []),
    ...(item.openBox ? ['Open-box delivery'] : []),
  ];
  return terms.length > 0 ? terms.join(' · ') : undefined;
}
