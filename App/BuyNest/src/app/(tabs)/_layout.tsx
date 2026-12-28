import { Tabs } from 'expo-router/js-tabs';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/icon';
import { MinTouchTarget, Radius, Shadows } from '@/constants/theme';
import { useCart } from '@/features/cart/cart-context';
import { useNotifications } from '@/features/notifications/notifications-context';
import { useTheme } from '@/hooks/use-theme';

function tabIcon(name: IconName, theme: { primarySoft: string }) {
  function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return (
      <View style={{ paddingHorizontal: 18, paddingVertical: 3, borderRadius: Radius.pill, backgroundColor: focused ? theme.primarySoft : 'transparent' }}>
        <Icon name={name} size={size} color={focused ? 'primary' : 'textSecondary'} />
      </View>
    );
  }
  return TabIcon;
}

// Screens that keep the tab bar but have no button in it. `href: null` cannot be used here:
// Expo Router redirects to Home when such a tab is opened.
const HIDDEN_TAB_BUTTON = { tabBarItemStyle: { display: 'none' as const } };

function BrowseBackButton() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go back"
      onPress={() => router.canGoBack() ? router.back() : router.replace('/')}
      style={{ minWidth: MinTouchTarget, minHeight: MinTouchTarget, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="back" size={24} color="primary" />
    </Pressable>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { itemCount } = useCart();
  const { unreadCount } = useNotifications();

  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerTintColor: theme.primary,
        headerStyle: { backgroundColor: theme.surface },
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopWidth: 0,
          borderTopLeftRadius: Radius.xlarge - 4,
          borderTopRightRadius: Radius.xlarge - 4,
          // Explicit height: the pill and label need room above the system gesture area.
          height: 72 + insets.bottom,
          paddingTop: 8,
          paddingBottom: 8 + insets.bottom,
          ...Shadows.floating,
        },
        // Room for the tail of the "g" in "Bag".
        tabBarLabelStyle: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
        headerTitleStyle: { fontWeight: '700', color: theme.text },
        headerShadowVisible: false,
        tabBarBadgeStyle: { backgroundColor: theme.accent, color: theme.textOnPrimary },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Home', headerShown: false, tabBarIcon: tabIcon('home', theme) }}
      />
      <Tabs.Screen name="products" options={{ title: 'Products', tabBarIcon: tabIcon('store', theme) }} />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'Bag',
          tabBarIcon: tabIcon('cart', theme),
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
        }}
      />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarIcon: tabIcon('orders', theme) }} />
      <Tabs.Screen
        name="account"
        options={{ title: 'Account', tabBarIcon: tabIcon('account', theme), tabBarBadge: unreadCount > 0 ? unreadCount : undefined }}
      />
      <Tabs.Screen name="category/[slug]" options={{ ...HIDDEN_TAB_BUTTON, title: 'Category', headerLeft: BrowseBackButton }} />
      <Tabs.Screen name="collection/[kind]" options={{ ...HIDDEN_TAB_BUTTON, title: 'Products', headerLeft: BrowseBackButton }} />
    </Tabs>
  );
}
