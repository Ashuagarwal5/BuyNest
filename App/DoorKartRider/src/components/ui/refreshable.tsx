import type { PropsWithChildren } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';

import { Spacing } from '@/constants/theme';
import type { ApiData } from '@/hooks/use-api-data';
import { useTheme } from '@/hooks/use-theme';

/** Pull down to refresh, in the app's colours. Clone-safe: pass it as a list's `refreshControl`. */
export function useRefreshControl(data: ApiData<unknown>, onRefresh: () => void = () => data.reload()) {
  const theme = useTheme();
  return (
    <RefreshControl
      refreshing={data.status === 'success' && data.isRefreshing}
      onRefresh={onRefresh}
      tintColor={theme.primary}
      colors={[theme.primary]}
      progressBackgroundColor={theme.surface}
    />
  );
}

/** A scrolling page that can be pulled down to refresh. */
export function RefreshableScroll({ data, onRefresh, children }: PropsWithChildren<{ data: ApiData<unknown>; onRefresh?: () => void }>) {
  const refreshControl = useRefreshControl(data, onRefresh);
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.three },
});
