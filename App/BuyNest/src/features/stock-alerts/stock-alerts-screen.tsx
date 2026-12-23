import { Link, Stack, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-context';
import { canMeetMinimum } from '@/features/cart/minimum-quantity';
import { ProductImage } from '@/features/catalog/components/product-image';
import { useStockAlerts } from '@/features/stock-alerts/stock-alerts-context';
import { useApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';
import { fetchProductsByIds } from '@/services/api/catalog-api';
import { fetchStockAlerts } from '@/services/api/stock-alerts-api';
import { formatCurrency } from '@/utils/money';

const SCREEN_EDGES = ['left', 'right', 'bottom'] as const;

/** Sold-out products the customer asked to be told about, each with a way to stop waiting. */
export function StockAlertsScreen() {
  const router = useRouter();
  const { state, retrySession } = useAuth();

  return (
    <Screen edges={SCREEN_EDGES}>
      <Stack.Screen options={{ title: 'Waiting for stock' }} />
      {state.status === 'loading' ? (
        <LoadingState />
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} onRetry={retrySession} />
      ) : state.status === 'signedOut' ? (
        <EmptyState
          icon="bell"
          title="Sign in to see your list"
          message="Sold-out products you asked us to tell you about appear here."
          actionLabel="Sign in"
          onAction={() => router.push('/sign-in')}
        />
      ) : (
        <WaitingProducts key={state.token} token={state.token} />
      )}
    </Screen>
  );
}

function WaitingProducts({ token }: { token: string }) {
  const theme = useTheme();
  const router = useRouter();
  const { expireSession } = useAuth();
  const { alerts, busyId, ensureLoaded, stop } = useStockAlerts();
  useEffect(() => ensureLoaded(), [ensureLoaded]);

  const result = useApiData(`stock-alerts:${token}`, async (signal) => {
    const list = await fetchStockAlerts(token, signal);
    return { list, products: await fetchProductsByIds(list.productIds, signal) };
  });
  const isSignedOutElsewhere = result.status === 'error' && result.error.code === 'UNAUTHENTICATED';
  useEffect(() => {
    if (isSignedOutElsewhere) void expireSession(token);
  }, [isSignedOutElsewhere, expireSession, token]);

  if (result.status === 'loading') return <LoadingState />;
  if (result.status === 'error') return <ErrorState error={result.error} onRetry={result.reload} />;

  const { list, products } = result.data;
  // Taken off here or on a product screen since this list was read.
  const waitingFor = alerts?.productIds ?? list.productIds;
  const byId = new Map(products.map((product) => [product.id, product]));
  const shown = list.productIds.filter((id) => waitingFor.includes(id)).flatMap((id) => byId.get(id) ?? []);

  if (shown.length === 0) {
    return (
      <EmptyState
        icon="bell"
        title="You’re not waiting for anything"
        message="Tap “Notify me” on a sold-out product and we’ll tell you when it’s back."
        actionLabel="Browse products"
        onAction={() => router.navigate('/products')}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={result.isRefreshing} onRefresh={result.reload} tintColor={theme.primary} colors={[theme.primary]} />
      }>
      <AppText variant="caption" color="textSecondary">
        {list.enabled
          ? `You get one ${list.byEmail ? 'email and one message in your notifications' : 'message in your notifications'} for each. We stop waiting after ${list.days} days.`
          : 'The shop has paused these messages. Your requests are kept and answered when they start again.'}
      </AppText>
      {shown.map((product) => (
        <View key={product.id} style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Link href={{ pathname: '/product/[id]', params: { id: product.id } }} asChild>
            {/* Link's asChild overrides a function `style`, so pressed feedback lives on the inner View. */}
            <Pressable accessibilityRole="link" accessibilityLabel={`Open ${product.name}`} style={styles.link}>
              {({ pressed }) => (
                <View style={[styles.product, pressed && styles.pressed]}>
                  <ProductImage product={product} iconSize={24} style={styles.image} />
                  <View style={styles.text}>
                    <AppText variant="bodyStrong" numberOfLines={2}>{product.name}</AppText>
                    <AppText variant="caption" color="textSecondary">{formatCurrency(product.sellingPrice)}</AppText>
                    <AppText variant="captionStrong" color={canMeetMinimum(product) ? 'success' : 'textSecondary'}>
                      {canMeetMinimum(product) ? 'In stock now' : 'Sold out'}
                    </AppText>
                  </View>
                </View>
              )}
            </Pressable>
          </Link>
          <PrimaryButton
            title="Remove"
            size="small"
            variant="secondary"
            accessibilityLabel={`Stop waiting for ${product.name}`}
            loading={busyId === product.id}
            disabled={busyId !== null}
            onPress={() => stop(product.id)}
          />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  link: {
    flex: 1,
  },
  product: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  pressed: {
    opacity: 0.6,
  },
  image: {
    width: 64,
    height: 64,
    borderRadius: Radius.medium,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
