import { StatusBadge } from '@/components/ui/status-badge';
import { ORDER_STATUS_DISPLAY, paymentDisplay } from '@/features/orders/order-status';
import type { Order, OrderStatus } from '@/types/order';

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <StatusBadge {...ORDER_STATUS_DISPLAY[status]} />;
}

export function PaymentStatusBadge({ order }: { order: Pick<Order, 'paymentStatus' | 'orderStatus'> }) {
  const display = paymentDisplay(order.paymentStatus, order.orderStatus);
  return display ? <StatusBadge {...display} /> : null;
}
