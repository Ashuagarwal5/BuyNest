import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { StatusBadge } from '@/components/ui/status-badge';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { OrderStatusBadge, PaymentStatusBadge } from '@/features/orders/components/status-badges';
import type { OrderDetail } from '@/features/orders/order-reducer';
import { ORDER_STATUS_DISPLAY } from '@/features/orders/order-status';
import { useTheme } from '@/hooks/use-theme';
import { resolveMediaUrl } from '@/services/api/config';
import type { OrderItem, TrackedOrder } from '@/types/order';
import { formatDateTime } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

type OrderCardProps = {
  tracked: Pick<TrackedOrder, 'orderNumber' | 'createdAt'>;
  /** Server data for this order, once fetched. */
  detail: OrderDetail | undefined;
};

/**
 * One row of the Orders tab. The order number and date come from the device's index, so
 * the card can always be shown; everything else needs the server and has its own loading
 * and error state, so one unreachable order does not affect the others.
 */
export function OrderCard({ tracked, detail }: OrderCardProps) {
  const theme = useTheme();
  const order = detail?.order;
  const firstItem = order?.items[0];
  const moreProducts = order ? order.items.length - 1 : 0;
  const moreLabel = moreProducts > 0 ? `and ${moreProducts} more ${moreProducts === 1 ? 'product' : 'products'}` : null;

  return (
    <Link href={{ pathname: '/orders/[id]', params: { id: tracked.orderNumber } }} asChild>
      {/* Link's asChild overrides a function `style`, so pressed feedback lives on the inner View. */}
      <Pressable
        accessibilityLabel={[
          order?.replacementFor ? 'Replacement' : null,
          firstItem?.productName,
          moreLabel,
          `Order ${tracked.orderNumber}`,
          order ? ORDER_STATUS_DISPLAY[order.orderStatus].label : null,
        ].filter(Boolean).join(', ')}>
        {({ pressed }) => (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border },
              pressed && styles.pressed,
            ]}>
            {order && firstItem ? (
              <>
                <View style={styles.product}>
                  <OrderPhoto item={firstItem} />
                  <View style={styles.grow}>
                    <AppText variant="bodyStrong" numberOfLines={2}>
                      {firstItem.productName}
                    </AppText>
                    {moreLabel ? <AppText variant="caption">{moreLabel}</AppText> : null}
                    <AppText variant="caption" color="textSecondary">
                      {formatDateTime(order.createdAt)} · {countItems(order.items)}
                    </AppText>
                  </View>
                  {order.replacementFor ? null : <AppText variant="bodyStrong">{formatCurrency(order.grandTotal)}</AppText>}
                </View>
                <View style={styles.badges}>
                  <OrderStatusBadge status={order.orderStatus} />
                  {order.replacementFor ? <StatusBadge label="Replacement" color="accent" /> : <PaymentStatusBadge order={order} />}
                </View>
                {order.usesDeliveryCode ? (
                  <AppText variant="captionStrong" color="primary">Open to see your delivery code</AppText>
                ) : null}
                <AppText variant="caption" color="textSecondary">
                  {tracked.orderNumber}
                </AppText>
              </>
            ) : (
              <>
                <AppText variant="bodyStrong">{tracked.orderNumber}</AppText>
                <AppText variant="caption" color="textSecondary">
                  {formatDateTime(tracked.createdAt)}
                </AppText>
              </>
            )}

            {detail?.error ? (
              <AppText variant="caption" color="danger">
                {order ? 'Could not refresh. ' : ''}
                {detail.error.message}
              </AppText>
            ) : !order ? (
              <View style={styles.row}>
                <ActivityIndicator size="small" color={theme.primary} />
                <AppText variant="caption" color="textSecondary">
                  Loading order details
                </AppText>
              </View>
            ) : null}
          </View>
        )}
      </Pressable>
    </Link>
  );
}

/** The photo kept with the order, or an icon when the product had none. */
function OrderPhoto({ item }: { item: OrderItem }) {
  const theme = useTheme();

  return (
    <View style={[styles.photo, { backgroundColor: theme.primarySoft }]}>
      {item.productImage ? (
        <Image source={{ uri: resolveMediaUrl(item.productImage) }} contentFit="cover" style={StyleSheet.absoluteFill} />
      ) : (
        <Icon name="orders" size={28} color="primary" />
      )}
    </View>
  );
}

function countItems(items: { quantity: number }[]): string {
  const count = items.reduce((total, item) => total + item.quantity, 0);
  return `${count} ${count === 1 ? 'item' : 'items'}`;
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
    ...Shadows.card,
  },
  pressed: {
    opacity: 0.7,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
    gap: Spacing.half,
  },
  product: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
  },
  photo: {
    width: 64,
    height: 64,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
