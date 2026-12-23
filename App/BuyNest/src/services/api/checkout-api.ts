import type { OfferedCoupon } from '@/features/checkout/coupons';
import { ApiError } from '@/services/api/api-error';
import { apiRequest } from '@/services/api/client';
import { asArray, asBoolean, asInteger, asNullableInteger, asObject, asOneOf, asString } from '@/services/api/parse';
import type { OrderTotals } from '@/utils/pricing';

/** The cart line as the server prices it: only what the customer chose, never a price. */
export type QuoteItem = { productId: string; variantId?: string; quantity: number };

/**
 * The exact total the cart would be charged now, worked out by the server the same way it prices a placed order.
 * Nothing is reserved or written.
 */
export type CheckoutQuote = {
  totals: OrderTotals;
  /** How much more would waive the area's delivery charge, while it applies; undefined otherwise. */
  amountToFreeDelivery?: number;
  /** True when the free-delivery amount was reached but some items keep their own charge. */
  freeByThreshold: boolean;
  /** Items whose own delivery charge stays even above the free-delivery amount. */
  customItems: { productId: string; productName: string; charge: number }[];
  /** How far the subtotal is below the area's minimum order (0 when met). */
  minimumOrderShortfall: number;
  /** What the shop says about the coupon that was sent; null when none was (or the server has no coupons). */
  coupon: QuotedCoupon | null;
};

export type QuotedCoupon = {
  code: string;
  applied: boolean;
  discount: number;
  /** Why it does not apply, written for customers by the server. */
  problem: { reason: string; message: string } | null;
};

function parseCoupon(value: unknown): QuotedCoupon | null {
  if (value === null || value === undefined) return null;
  const dto = asObject(value);
  const problem = dto.problem === null || dto.problem === undefined ? null : asObject(dto.problem);
  return {
    code: asString(dto.code),
    applied: asBoolean(dto.applied),
    discount: asInteger(dto.discountPaise),
    problem: problem && { reason: asString(problem.reason), message: asString(problem.message) },
  };
}

function parseQuote(value: unknown): CheckoutQuote {
  const data = asObject(value);
  const delivery = asObject(data.delivery);
  const toFree = asNullableInteger(delivery.amountToFreeDeliveryPaise);
  return {
    totals: {
      subtotal: asInteger(data.subtotalPaise),
      deliveryCharge: asInteger(data.deliveryChargePaise),
      discount: asInteger(data.discountPaise),
      grandTotal: asInteger(data.grandTotalPaise),
    },
    amountToFreeDelivery: toFree === null || toFree <= 0 ? undefined : toFree,
    freeByThreshold: asBoolean(delivery.freeByThreshold),
    customItems: asArray(delivery.customItems, (item) => {
      const entry = asObject(item);
      return { productId: asString(entry.productId), productName: asString(entry.productName), charge: asInteger(entry.chargePaise) };
    }),
    minimumOrderShortfall: asInteger(data.minimumOrderShortfallPaise),
    coupon: parseCoupon(data.coupon),
  };
}

type QuoteRequest = { deliveryAreaId?: string; pincode?: string; latitude?: number; longitude?: number; items: QuoteItem[] };

/** With a coupon the server must know who asks: some are for a first order, or once per customer. */
export async function fetchCheckoutQuote(
  body: QuoteRequest,
  coupon: { code: string; token: string } | null,
  signal?: AbortSignal
): Promise<CheckoutQuote> {
  const ask = (couponCode?: string) => apiRequest('/checkout/quote', {
    method: 'POST',
    body: couponCode ? { ...body, couponCode } : body,
    headers: couponCode && coupon ? { Authorization: `Bearer ${coupon.token}` } : undefined,
    signal,
    parse: parseQuote,
  });
  if (!coupon) return ask();
  try {
    return await ask(coupon.code);
  } catch (error) {
    // After too many wrong codes the customer has to wait for the coupon, but never to order.
    if (!(error instanceof ApiError) || error.code !== 'TOO_MANY_REQUESTS') throw error;
    const problem = { reason: 'TOO_MANY_TRIES', message: error.message };
    return { ...(await ask()), coupon: { code: coupon.code, applied: false, discount: 0, problem } };
  }
}

/** The coupons the shop shows to this customer. Rejects with ROUTE_NOT_FOUND on a server without coupons. */
export function fetchOfferedCoupons(token: string, signal?: AbortSignal): Promise<OfferedCoupon[]> {
  return apiRequest('/checkout/coupons', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    parse: (data) => asArray(data, (item) => {
      const dto = asObject(item);
      return {
        code: asString(dto.code),
        type: asOneOf(dto.type, ['AMOUNT', 'PERCENT'] as const),
        amount: asNullableInteger(dto.amountPaise),
        percent: asNullableInteger(dto.percent),
        maxDiscount: asNullableInteger(dto.maxDiscountPaise),
        minimumOrder: asInteger(dto.minimumOrderPaise),
        firstOrderOnly: asBoolean(dto.firstOrderOnly),
        endsOn: asString(dto.endsOn),
      };
    }),
  });
}
