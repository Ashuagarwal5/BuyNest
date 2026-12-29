// Relative imports only: the backend's tests read this file too, and cannot follow the app's "@/" paths.
import type { OrderStatus, PaymentStatus } from '../../types/order';

type PaymentDisplay = { label: string; color: 'success' | 'textSecondary' };

const PAYMENT_STATUS_DISPLAY: Record<PaymentStatus, PaymentDisplay> = {
  PENDING: { label: 'Pay on delivery', color: 'textSecondary' },
  COLLECTED: { label: 'Paid', color: 'success' },
  REFUNDED: { label: 'Refunded', color: 'textSecondary' },
};

/** The payment label for an order, or null when it was cancelled before anything was paid: there is nothing to pay. */
export function paymentDisplay(paymentStatus: PaymentStatus, orderStatus: OrderStatus): PaymentDisplay | null {
  if (paymentStatus === 'PENDING' && orderStatus === 'CANCELLED') return null;
  // The shop records the cash separately, so a delivered order can wait for that a little while.
  if (paymentStatus === 'PENDING' && orderStatus === 'DELIVERED') {
    return { label: 'Payment not recorded yet', color: 'textSecondary' };
  }
  return PAYMENT_STATUS_DISPLAY[paymentStatus];
}
