import { Stack } from 'expo-router';

import { Strings } from '@/constants/strings';
import { OperationsProvider } from '@/features/operations/operations-context';
import { TodayProvider } from '@/features/today/today-context';
import { useTheme } from '@/hooks/use-theme';

// Opening a task link directly still puts the tabs underneath it.
export const unstable_settings = {
  anchor: '(tabs)',
};

/** Everything a signed-in rider sees. The customer details live in TodayProvider and go with this layout. */
export default function RiderLayout() {
  const theme = useTheme();
  return (
    <TodayProvider>
      <OperationsProvider>
        <Stack screenOptions={{ headerTintColor: theme.primary, headerTitleStyle: { color: theme.text } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="delivery/[id]" options={{ title: Strings.delivery.title }} />
          <Stack.Screen name="pickup/[id]" options={{ title: Strings.pickup.title }} />
          <Stack.Screen name="history" options={{ title: Strings.history.title }} />
          <Stack.Screen name="record/[action]/[id]" options={{ title: '' }} />
          <Stack.Screen name="updates" options={{ title: Strings.updates.title }} />
        </Stack>
      </OperationsProvider>
    </TodayProvider>
  );
}
