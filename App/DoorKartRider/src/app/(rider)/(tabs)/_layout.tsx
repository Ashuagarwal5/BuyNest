import { Tabs } from 'expo-router/js-tabs';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/ui/icon';
import { Strings } from '@/constants/strings';
import { useTheme } from '@/hooks/use-theme';

function tabIcon(name: IconName) {
  function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return <Icon name={name} size={size} color={focused ? 'primary' : 'textSecondary'} />;
  }
  return TabIcon;
}

const TODAY_ICON = tabIcon('today');
const CASH_ICON = tabIcon('cash');
const ME_ICON = tabIcon('account');

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: theme.surface },
        headerTitleStyle: { fontWeight: '700', color: theme.text },
        headerShadowVisible: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          // Room for the icon, and for the label at the phone's own text size.
          height: 56 + 20 * fontScale + insets.bottom,
          paddingTop: 8,
          paddingBottom: 8 + insets.bottom,
        },
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
      }}>
      <Tabs.Screen name="index" options={{ title: Strings.tabs.today, tabBarIcon: TODAY_ICON }} />
      <Tabs.Screen name="cash" options={{ title: Strings.tabs.cash, tabBarIcon: CASH_ICON }} />
      <Tabs.Screen name="me" options={{ title: Strings.tabs.me, tabBarIcon: ME_ICON }} />
    </Tabs>
  );
}
