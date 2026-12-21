import { apiRequest } from '@/services/api/client';
import { asArray, asBoolean, asInteger, asNullableInteger, asObject, asString } from '@/services/api/parse';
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
};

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
  };
}

export function fetchCheckoutQuote(
  body: { deliveryAreaId?: string; pincode?: string; latitude?: number; longitude?: number; items: QuoteItem[] },
  signal?: AbortSignal
): Promise<CheckoutQuote> {
  return apiRequest('/checkout/quote', { method: 'POST', body, signal, parse: parseQuote });
}
