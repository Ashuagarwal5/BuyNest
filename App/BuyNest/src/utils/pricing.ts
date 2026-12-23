/**
 * The one place order amounts are calculated, shared by Cart, Checkout and order creation.
 * Everything is integer paise, so there is no floating point money arithmetic.
 * These are client-side figures: once the backend exists it recalculates every amount
 * and its numbers are the authoritative ones.
 */

// Relative, not '@/': the backend's tests import this file to check it matches the server's rule.
import type { DeliveryArea } from '../types/delivery';

type PricedLine = {
  unitPrice: number;
  quantity: number;
  /** The product's part in the delivery charge; missing (older carts) means the area's charge. */
  deliveryMode?: 'DEFAULT' | 'FREE' | 'CUSTOM';
  /** CUSTOM only. */
  deliveryCharge?: number;
};

type DeliveryRule = Pick<DeliveryArea, 'deliveryCharge' | 'freeDeliveryThreshold' | 'minimumOrder'>;

export type OrderTotals = {
  subtotal: number;
  deliveryCharge: number;
  discount: number;
  grandTotal: number;
};

export function calculateLineTotal(unitPrice: number, quantity: number): number {
  return unitPrice * quantity;
}

export function calculateSubtotal(lines: PricedLine[]): number {
  return lines.reduce((sum, line) => sum + calculateLineTotal(line.unitPrice, line.quantity), 0);
}

/** True when some item uses the area's charge (older lines without a mode count as such). */
function usesAreaCharge(lines: PricedLine[]): boolean {
  return lines.length === 0 || lines.some((line) => (line.deliveryMode ?? 'DEFAULT') === 'DEFAULT');
}

/**
 * The same rule as the server (Backend src/lib/pricing.ts): one charge per order, the highest that applies. Items
 * marked free add none; the area charge applies when an item uses it and the subtotal is below the free-delivery
 * threshold; a custom charge stays even above the threshold. Only an estimate: the server's quote is the real one.
 */
export function calculateDeliveryCharge(subtotal: number, area: DeliveryRule, lines: PricedLine[] = []): number {
  if (lines.length > 0 && lines.every((line) => line.deliveryMode === 'FREE')) return 0;
  const reachesThreshold = area.freeDeliveryThreshold !== undefined && subtotal >= area.freeDeliveryThreshold;
  const areaCharge = usesAreaCharge(lines) && !reachesThreshold ? area.deliveryCharge : 0;
  const customCharge = lines.reduce((highest, line) => (line.deliveryMode === 'CUSTOM' ? Math.max(highest, line.deliveryCharge ?? 0) : highest), 0);
  return Math.max(areaCharge, customCharge);
}

export function calculateGrandTotal(amounts: Omit<OrderTotals, 'grandTotal'>): number {
  return amounts.subtotal + amounts.deliveryCharge - amounts.discount;
}

export function calculateOrderTotals(lines: PricedLine[], area: DeliveryRule): OrderTotals {
  const subtotal = calculateSubtotal(lines);
  const deliveryCharge = calculateDeliveryCharge(subtotal, area, lines);
  // Only the server knows what a coupon takes off, so the app's own estimate never includes one.
  const discount = 0;

  return {
    subtotal,
    deliveryCharge,
    discount,
    grandTotal: calculateGrandTotal({ subtotal, deliveryCharge, discount }),
  };
}

/** How much more to spend for free delivery in this area; 0 if already free or not offered. */
export function getAmountToFreeDelivery(subtotal: number, area: DeliveryRule, lines: PricedLine[] = []): number {
  // Only the area's charge is ever waived, so this matters only while an item uses it.
  if (area.freeDeliveryThreshold === undefined || !usesAreaCharge(lines)) {
    return 0;
  }
  return Math.max(area.freeDeliveryThreshold - subtotal, 0);
}

/** How far the subtotal is below the area's minimum order; 0 when the minimum is met. */
export function getAmountToMinimumOrder(subtotal: number, area: DeliveryRule): number {
  if (area.minimumOrder === undefined) {
    return 0;
  }
  return Math.max(area.minimumOrder - subtotal, 0);
}
