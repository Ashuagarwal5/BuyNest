import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';

import { AddressesProvider } from '@/features/addresses/addresses-context';
import { AuthProvider, CustomerDataScope } from '@/features/auth/auth-context';
import { UpdateRequiredOverlay } from '@/features/app-update/update-required-overlay';
import { CartProvider } from '@/features/cart/cart-context';
import { DeliveryPincodeProvider } from '@/features/delivery/delivery-pincode-context';
import { NotificationsProvider } from '@/features/notifications/notifications-context';
import { OrdersProvider } from '@/features/orders/order-context';
import { StockAlertsProvider } from '@/features/stock-alerts/stock-alerts-context';
import { ThemePreferenceProvider } from '@/features/theme/theme-context';
import { WishlistProvider } from '@/features/wishlist/wishlist-context';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

// Opening a product or category link directly still puts the tabs underneath it.
export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  return (
    <ThemePreferenceProvider>
      <AppNavigator />
    </ThemePreferenceProvider>
  );
}

function AppNavigator() {
  const colorScheme = useColorScheme();
  const theme = useTheme();

  const baseTheme = colorScheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: theme.primary,
      background: theme.background,
      card: theme.surface,
      text: theme.text,
      border: theme.border,
    },
  };

  return (
    <AuthProvider>
      <NotificationsProvider>
      {/* Taken down and mounted fresh after a sign-out or account deletion (see CustomerDataScope). */}
      <CustomerDataScope placeholder={<View style={{ flex: 1, backgroundColor: theme.background }} />}>
      <CartProvider>
        <OrdersProvider>
          <WishlistProvider>
            <StockAlertsProvider>
            <AddressesProvider>
            <DeliveryPincodeProvider>
              <ThemeProvider value={navigationTheme}>
                <Stack
                  screenOptions={{
                    headerTintColor: theme.primary,
                    headerBackTitle: 'Back',
                  }}>
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen name="search" options={{ title: 'Search' }} />
                  <Stack.Screen name="delivery-pincode" options={{ title: 'Delivery pincode' }} />
                  <Stack.Screen name="product/[id]" options={{ title: '' }} />
                  <Stack.Screen name="checkout/index" options={{ title: 'Checkout' }} />
                  <Stack.Screen
                    name="order-success/[id]"
                    // No way back: the checkout form it came from has already been replaced.
                    options={{
                      title: 'Order placed',
                      headerBackVisible: false,
                      headerLeft: () => null,
                      gestureEnabled: false,
                    }}
                  />
                  <Stack.Screen name="orders/[id]" options={{ title: 'Order details' }} />
                  <Stack.Screen name="return-request/[id]" options={{ title: 'Return items' }} />
                  <Stack.Screen name="replacement-request/[id]" options={{ title: 'Replace an item' }} />
                  <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
                  <Stack.Screen name="register" options={{ title: 'Create account' }} />
                  <Stack.Screen name="profile" options={{ title: 'My profile' }} />
                  <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
                  <Stack.Screen name="account-settings" options={{ title: 'Account settings' }} />
                  <Stack.Screen name="wishlist" options={{ title: 'My wishlist' }} />
                  <Stack.Screen name="stock-alerts" options={{ title: 'Waiting for stock' }} />
                  <Stack.Screen name="my-reviews" options={{ title: 'My reviews' }} />
                  <Stack.Screen name="review/[productId]" options={{ title: 'Your review' }} />
                  <Stack.Screen name="addresses" options={{ title: 'Saved addresses' }} />
                  <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
                  <Stack.Screen name="help" options={{ title: 'Help & support' }} />
                  <Stack.Screen name="about" options={{ title: 'About DoorKart' }} />
                  <Stack.Screen name="address/[id]" options={{ title: 'Address' }} />
                  <Stack.Screen name="appearance" options={{ title: 'Appearance' }} />
                </Stack>
                <UpdateRequiredOverlay />
                <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
              </ThemeProvider>
            </DeliveryPincodeProvider>
            </AddressesProvider>
            </StockAlertsProvider>
          </WishlistProvider>
        </OrdersProvider>
      </CartProvider>
      </CustomerDataScope>
      </NotificationsProvider>
    </AuthProvider>
  );
}
