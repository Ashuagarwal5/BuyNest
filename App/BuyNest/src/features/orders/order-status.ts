import type { ThemeColor } from '@/constants/theme';
import type { OrderStatus, PaymentMethod, PaymentStatus } from '@/types/order';

type StatusDisplay = { label: string; color: ThemeColor };

export const ORDER_STATUS_DISPLAY: Record<OrderStatus, StatusDisplay> = {
  PLACED: { label: 'Order placed', color: 'accent' },
  CONFIRMED: { label: 'Confirmed', color: 'primary' },
  PACKED: { label: 'Packed', color: 'primary' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', color: 'primary' },
  DELIVERED: { label: 'Delivered', color: 'success' },
  CANCELLED: { label: 'Cancelled', color: 'danger' },
  DELIVERY_FAILED: { label: 'Delivery failed', color: 'danger' },
};

const PAYMENT_STATUS_DISPLAY: Record<PaymentStatus, StatusDisplay> = {
  PENDING: { label: 'Pay on delivery', color: 'textSecondary' },
  COLLECTED: { label: 'Paid', color: 'success' },
  REFUNDED: { label: 'Refunded', color: 'textSecondary' },
};

/** The payment label for an order, or null when it was cancelled before anything was paid: there is nothing to pay. */
export function paymentDisplay(paymentStatus: PaymentStatus, orderStatus: OrderStatus): StatusDisplay | null {
  if (paymentStatus === 'PENDING' && orderStatus === 'CANCELLED') return null;
  // The shop records the cash separately, so a delivered order can wait for that a little while.
  if (paymentStatus === 'PENDING' && orderStatus === 'DELIVERED') {
    return { label: 'Payment not recorded yet', color: 'textSecondary' };
  }
  return PAYMENT_STATUS_DISPLAY[paymentStatus];
}

export const PAYMENT_METHOD_DISPLAY: Record<PaymentMethod, { label: string; description: string }> =
  {
    COD: { label: 'Cash on Delivery', description: 'Pay when your order arrives' },
  };

/**
 * Whether to offer the Cancel button. This is a display hint only: the server decides
 * whether a cancellation is actually allowed and may still refuse.
 */
export function mayBeCancellable(status: OrderStatus): boolean {
  return status === 'PLACED';
}

/** The normal path of an order, in sequence, for the timeline. */
export const ORDER_PROGRESS_STEPS: OrderStatus[] = [
  'PLACED',
  'CONFIRMED',
  'PACKED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];
