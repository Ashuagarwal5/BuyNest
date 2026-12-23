import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { LoadingState } from '@/components/ui/loading-state';
import { Screen } from '@/components/ui/screen';
import { SessionProvider, useSession } from '@/features/session/session-context';
import { ShopProvider } from '@/features/shop/shop-context';
import { ThemePreferenceProvider } from '@/features/theme/theme-context';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

export default function RootLayout() {
  return (
    <ThemePreferenceProvider>
      <SessionProvider>
        <ShopProvider>
          <AppNavigator />
        </ShopProvider>
      </SessionProvider>
    </ThemePreferenceProvider>
  );
}

function AppNavigator() {
  const colorScheme = useColorScheme();
  const theme = useTheme();
  const { state } = useSession();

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
    <ThemeProvider value={navigationTheme}>
      {state.status === 'loading' ? (
        <Screen><LoadingState /></Screen>
      ) : (
        <Stack screenOptions={{ headerShown: false }}>
          {/* Taken down as a whole when the sign-in ends, with every customer detail it holds. */}
          <Stack.Protected guard={state.status === 'signedIn'}>
            <Stack.Screen name="(rider)" />
          </Stack.Protected>
          <Stack.Protected guard={state.status === 'signedOut'}>
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
        </Stack>
      )}
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
    </ThemeProvider>
  );
}
