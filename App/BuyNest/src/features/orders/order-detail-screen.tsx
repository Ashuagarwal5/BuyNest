import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PriceSummary } from '@/components/ui/price-summary';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { Spacing } from '@/constants/theme';
import { DeliveryCodeCard } from '@/features/orders/components/delivery-code-card';
import { OrderAddress } from '@/features/orders/components/order-address';
import { OrderItemRow } from '@/features/orders/components/order-item-row';
import { OrderTimeline } from '@/features/orders/components/order-timeline';
import { OrderStatusBadge, PaymentStatusBadge } from '@/features/orders/components/status-badges';
import { isUnderway, itemTerms } from '@/features/orders/delivery-code';
import { useOrders } from '@/features/orders/order-context';
import { OrderReturnsSection, useOrderReturns } from '@/features/returns/order-returns-section';
import { mayBeCancellable, PAYMENT_METHOD_DISPLAY } from '@/features/orders/order-status';
import { paymentDisplay } from '@/features/orders/payment-status';
import { useDeliveryCode } from '@/features/orders/use-delivery-code';
import { useRefreshOnReturn } from '@/features/orders/use-refresh-on-return';
import { type TrackedOrderView, useTrackedOrder } from '@/features/orders/use-tracked-order';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/utils/date';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

export function OrderDetailScreen() {
  const router = useRouter();
  const { id: orderNumber } = useLocalSearchParams<{ id: string }>();
  const view = useTrackedOrder(orderNumber, true);

  if (view.status === 'ready') {
    return <OrderDetails view={view} />;
  }

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title: 'Order details' }} />
      {view.status === 'loading' ? (
        <LoadingState />
      ) : view.status === 'error' ? (
        <ErrorState error={view.error} onRetry={view.refresh} />
      ) : (
        <EmptyState
          icon="orders"
          title="Order not found"
          message="Sign in to the account used for this order, or open it on the device used for guest checkout."
          actionLabel="View my orders"
          onAction={() => router.dismissTo('/orders')}
        />
      )}
    </Screen>
  );
}

function OrderDetails({ view }: { view: Extract<TrackedOrderView, { status: 'ready' }> }) {
  const theme = useTheme();
  const { cancelOrder } = useOrders();
  const { order } = view;
  const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  // Only a delivered order of the signed-in customer can have returns from the app.
  // A replacement's own returns are asked for on the order first bought.
  const { replacementFor } = order;
  const returns = useOrderReturns(order.orderNumber, order.orderStatus === 'DELIVERED' && !replacementFor);
  const code = useDeliveryCode(order, view.refresh);
  // The order may have left the shop, or arrived, while the phone was in a pocket.
  useRefreshOnReturn(view.refresh, isUnderway(order.orderStatus));
  const refresh = () => {
    view.refresh();
    returns.reload();
    code.reload();
  };
  const hasOpenBox = order.orderStatus === 'OUT_FOR_DELIVERY' && order.items.some((item) => item.openBox);

  const handleCancel = async () => {
    setIsCancelling(true);
    setCancelError(null);
    const result = await cancelOrder(order.orderNumber);
    setIsCancelling(false);
    setIsConfirmingCancel(false);
    if (!result.ok) {
      setCancelError(result.error.message);
    }
  };

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title: 'Order details' }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={view.isRefreshing || returns.isRefreshing}
            onRefresh={refresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
          />
        }>
        {view.refreshError ? (
          <AppText variant="caption" color="danger" accessibilityLiveRegion="polite">
            Could not refresh this order. {view.refreshError.message}
          </AppText>
        ) : null}

        <SectionCard title={order.orderNumber}>
          <AppText variant="caption" color="textSecondary">
            {replacementFor ? 'Replacement made on' : 'Placed on'} {formatDateTime(order.createdAt)}
          </AppText>
          <OrderStatusBadge status={order.orderStatus} />
        </SectionCard>

        <DeliveryCodeCard code={code} />

        {replacementFor ? <ReplacementNotice originalOrderNumber={replacementFor} stopped={order.orderStatus === 'CANCELLED'} /> : null}

        {hasOpenBox ? (
          <SectionCard title="Open-box delivery">
            <AppText>Look at the items marked open-box at the door, before you accept them{replacementFor ? '' : ' and pay'}.</AppText>
            <AppText variant="caption" color="textSecondary">If something is wrong, tell the delivery person{replacementFor ? '' : ' and do not pay'}.</AppText>
          </SectionCard>
        ) : null}

        <SectionCard title="Order status">
          <OrderTimeline status={order.orderStatus} history={order.statusHistory} cancelledBy={order.cancelledBy} isReplacement={Boolean(replacementFor)} />
        </SectionCard>

        {/* Names and prices are the server's purchase-time snapshot, not today's catalogue. */}
        <SectionCard title="Items">
          {order.items.map((item) => (
            <OrderItemRow
              key={item.id ?? `${item.productId}:${item.variantId ?? "base"}`}
              name={`${item.productName}${item.packLabel ? ` - ${item.packLabel}` : ""}${item.components?.length ? ` (${item.components.map(c => `${c.productName} x ${c.unitsPerPack}`).join(", ")})` : ""}`}
              quantity={item.quantity}
              unitPrice={item.unitPrice}
              lineTotal={item.lineTotal}
              // A replacement's return days still count from the order first bought, so they are only shown there.
              note={itemTerms(replacementFor ? { openBox: item.openBox } : item)}
            />
          ))}
        </SectionCard>

        {replacementFor ? null : (
          <>
            <SectionCard title="Price details">
              <PriceSummary totals={order} couponCode={order.couponCode} />
            </SectionCard>

            <SectionCard title="Payment">
              <AppText>
                {paymentDisplay(order.paymentStatus, order.orderStatus)
                  ? PAYMENT_METHOD_DISPLAY[order.paymentMethod].label
                  : 'Nothing to pay'}
              </AppText>
              <PaymentStatusBadge order={order} />
            </SectionCard>
          </>
        )}

        <OrderReturnsSection orderNumber={order.orderNumber} returns={returns} />

        <SectionCard title="Delivery address">
          <OrderAddress recipientName={order.customerName} address={order.deliveryAddress} />
        </SectionCard>

        <SectionCard title="Customer contact">
          <View>
            <AppText>{order.customerName}</AppText>
            <AppText color="textSecondary">+91 {order.customerPhone}</AppText>
          </View>
        </SectionCard>

        {mayBeCancellable(order.orderStatus) ? (
          <SectionCard title="Cancel order">
            {isConfirmingCancel ? (
              <>
                <AppText color="textSecondary">Cancel this order? This cannot be undone.</AppText>
                <View style={styles.cancelActions}>
                  <View style={styles.grow}>
                    <PrimaryButton
                      title="Keep order"
                      variant="secondary"
                      disabled={isCancelling}
                      onPress={() => setIsConfirmingCancel(false)}
                    />
                  </View>
                  <View style={styles.grow}>
                    <PrimaryButton
                      title="Yes, cancel"
                      variant="danger"
                      loading={isCancelling}
                      onPress={handleCancel}
                    />
                  </View>
                </View>
              </>
            ) : (
              <>
                <AppText variant="caption" color="textSecondary">
                  You can cancel until the shop confirms your order.
                </AppText>
                <PrimaryButton
                  title="Cancel order"
                  variant="danger"
                  onPress={() => setIsConfirmingCancel(true)}
                />
              </>
            )}
          </SectionCard>
        ) : null}

        {cancelError ? (
          <AppText color="danger" accessibilityLiveRegion="polite">
            {cancelError}
          </AppText>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** What this Rs 0 order is, and the way back to the order where the replacement is followed. */
function ReplacementNotice({ originalOrderNumber, stopped }: { originalOrderNumber: string; stopped: boolean }) {
  const router = useRouter();
  // Set when this page was opened from the original order: going back is then enough, and keeps Back working as expected.
  const { from } = useLocalSearchParams<{ from?: string }>();
  return (
    <SectionCard title="Replacement">
      <AppText>This {stopped ? 'was meant to replace' : 'replaces'} a faulty item from order {originalOrderNumber}. There is nothing to pay.</AppText>
      <AppText variant="caption" color="textSecondary">
        {stopped ? 'See that order for what happens now.' : 'See that order for how it is going, or if something is wrong with this one.'}
      </AppText>
      <PrimaryButton
        title="Open the original order"
        variant="secondary"
        onPress={() =>
          from === originalOrderNumber && router.canGoBack()
            ? router.back()
            : router.push({ pathname: '/orders/[id]', params: { id: originalOrderNumber } })
        }
      />
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  cancelActions: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  grow: {
    flex: 1,
  },
});
