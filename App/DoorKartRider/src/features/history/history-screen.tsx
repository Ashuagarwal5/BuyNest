import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { DayStepper } from '@/components/ui/day-stepper';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { Pager } from '@/components/ui/pager';
import { useRefreshControl } from '@/components/ui/refreshable';
import { Screen } from '@/components/ui/screen';
import { StatusNotices } from '@/components/ui/status-notices';
import { Strings } from '@/constants/strings';
import { Radius, Spacing } from '@/constants/theme';
import { CashSummaryCard } from '@/features/cash/cash-summary-card';
import { useNow } from '@/hooks/use-now';
import { useRiderData } from '@/hooks/use-rider-data';
import { useTheme } from '@/hooks/use-theme';
import { fetchHistory } from '@/services/api/rider-api';
import type { HistoryEvent } from '@/types/rider';
import { formatTime, shopDayKey } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

const EDGES = ['left', 'right', 'bottom'] as const;

/** What the rider finished, one shop day at a time, with that day's cash. */
export function HistoryScreen() {
  const today = shopDayKey(useNow());
  const [shown, setShown] = useState<{ day: string | null; page: number }>({ day: null, page: 1 });
  // Null means "today", so a screen left open past midnight moves on with the day.
  const day = shown.day ?? today;
  const history = useRiderData(`history:${day}:${shown.page}`, (read) => fetchHistory(read, { day, page: shown.page }));
  const refreshControl = useRefreshControl(history);

  return (
    <Screen edges={EDGES}>
      <FlatList
        data={history.status === 'success' ? history.data.events.items : []}
        keyExtractor={(event) => `${event.type}:${event.at}:${event.returnReference ?? event.orderNumber}`}
        renderItem={({ item }) => <EventRow event={item} />}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.content}
        refreshControl={refreshControl}
        ListHeaderComponent={
          <View style={styles.header}>
            <StatusNotices data={history} />
            <DayStepper day={day} today={today} onChange={(next) => setShown({ day: next === today ? null : next, page: 1 })} />
            {history.status === 'success' ? (
              <>
                <CashSummaryCard title={Strings.history.summary} cash={history.data.cash} />
                <AppText variant="heading" accessibilityRole="header">{`${Strings.history.events} (${history.data.events.total})`}</AppText>
              </>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          history.status === 'loading' ? <ActivityIndicator style={styles.loading} />
            : history.status === 'error' ? <ErrorState error={history.error} onRetry={() => history.reload()} />
              : <EmptyState icon="history" title={Strings.history.emptyTitle} message={Strings.history.emptyMessage} />
        }
        ListFooterComponent={history.status === 'success'
          ? <Pager page={history.data.events.page} totalPages={history.data.events.totalPages} onChange={(page) => setShown({ ...shown, page })} />
          : undefined}
      />
    </Screen>
  );
}

const Separator = () => <View style={styles.separator} />;

function eventTitle({ type, oldItemCollected }: HistoryEvent): string {
  if (oldItemCollected) return type === 'DELIVERED' ? Strings.swap.done : Strings.swap.only;
  return Strings.history.types[type] ?? Strings.history.otherEvent;
}

function EventRow({ event }: { event: HistoryEvent }) {
  const theme = useTheme();
  const cash = event.cashPaise === null ? null
    : event.type === 'PICKED_UP' ? Strings.history.handedBack(formatCurrency(event.cashPaise))
      : Strings.history.collected(formatCurrency(event.cashPaise));
  return (
    <View accessible style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.rowTitle}>
        <AppText variant="bodyStrong" style={styles.rowName}>{eventTitle(event)}</AppText>
        <AppText color="textSecondary">{formatTime(event.at)}</AppText>
      </View>
      <AppText>{`${event.customerName}, ${event.area}`}</AppText>
      <AppText variant="caption" color="textSecondary">{event.returnReference ? `${event.returnReference} · ${event.orderNumber}` : event.orderNumber}</AppText>
      {cash ? <AppText variant="bodyStrong" color="primary">{cash}</AppText> : null}
      {event.reason ? <AppText variant="caption">{event.reason}</AppText> : null}
      {event.recordedBy === 'SHOP' ? <AppText variant="caption" color="textSecondary">{Strings.history.byShop}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.five },
  header: { gap: Spacing.three, paddingBottom: Spacing.three },
  separator: { height: Spacing.two },
  loading: { padding: Spacing.four },
  row: { gap: Spacing.half, padding: Spacing.three, borderRadius: Radius.large, borderWidth: StyleSheet.hairlineWidth },
  rowTitle: { flexDirection: 'row', gap: Spacing.two },
  rowName: { flex: 1 },
});
