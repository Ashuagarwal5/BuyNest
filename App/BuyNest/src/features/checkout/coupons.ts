// Relative, not '@/': the backend's tests import this file.
import { formatCurrency } from '../../utils/money';

/** A coupon the shop shows to this customer at checkout. Money is integer paise. */
export type OfferedCoupon = {
  code: string;
  type: 'AMOUNT' | 'PERCENT';
  /** AMOUNT only. */
  amount: number | null;
  /** PERCENT only, with the most it can take off. */
  percent: number | null;
  maxDiscount: number | null;
  /** What the items must be worth; 0 for no minimum. */
  minimumOrder: number;
  firstOrderOnly: boolean;
  /** Its last day, "2027-01-31". */
  endsOn: string;
};

/** The longest code the server accepts. */
export const MAX_COUPON_LENGTH = 40;

/** A typed code the way the server stores it. */
export const cleanCouponCode = (typed: string) => typed.trim().toUpperCase().slice(0, MAX_COUPON_LENGTH);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2027-01-31" as "31 Jan 2027". Read as written, so a phone in another time zone shows the same day. */
function formatDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  return year && name && date ? `${date} ${name} ${year}` : day;
}

/** "₹50 off" or "10% off, up to ₹100". */
export function couponTitle(coupon: OfferedCoupon): string {
  if (coupon.type === 'AMOUNT') return `${formatCurrency(coupon.amount ?? 0)} off`;
  return `${coupon.percent ?? 0}% off${coupon.maxDiscount === null ? '' : `, up to ${formatCurrency(coupon.maxDiscount)}`}`;
}

/** The conditions, with the coupon's real last day. */
export function couponTerms(coupon: OfferedCoupon): string {
  return [
    coupon.minimumOrder > 0 ? `On items worth ${formatCurrency(coupon.minimumOrder)} or more` : null,
    coupon.firstOrderOnly ? 'First order only' : null,
    `Until ${formatDay(coupon.endsOn)}`,
  ].filter((part) => part !== null).join(' · ');
}

/** Coupons the cart already qualifies for come first; otherwise the shop's order stays. */
export function sortCoupons(coupons: OfferedCoupon[], subtotal: number): OfferedCoupon[] {
  return [...coupons].sort((a, b) => Number(a.minimumOrder > subtotal) - Number(b.minimumOrder > subtotal));
}

/** What checkout knows about the chosen coupon. */
export type CouponState =
  | { status: 'none' }
  /** Chosen, but not confirmed for exactly this cart and address yet: the order must wait. */
  | { status: 'unconfirmed' }
  | { status: 'applied'; discount: number }
  | { status: 'problem'; message: string };

/**
 * Judges the chosen code by the shop's latest answer. Only an answer about this very code counts, so the
 * discount of one coupon can never be shown, or sent, for another.
 */
export function judgeCoupon(
  code: string,
  answer: { code: string; applied: boolean; discount: number; problem: { message: string } | null } | null | undefined
): CouponState {
  if (!code) return { status: 'none' };
  if (!answer || cleanCouponCode(answer.code) !== code) return { status: 'unconfirmed' };
  if (answer.applied) return { status: 'applied', discount: answer.discount };
  return { status: 'problem', message: answer.problem?.message ?? 'This coupon cannot be used.' };
}

let remembered: { token: string; code: string } | null = null;

/** The code chosen earlier in this sign-in, so it is still there after a visit to the cart. Never saved on the phone. */
export const recallCoupon = (token: string) => (remembered?.token === token ? remembered.code : '');
export function rememberCoupon(token: string, code: string): void {
  remembered = code ? { token, code } : null;
}
