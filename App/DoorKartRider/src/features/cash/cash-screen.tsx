import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { ChoiceRow } from '@/components/ui/choice-row';
import { DayStepper } from '@/components/ui/day-stepper';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { Pager } from '@/components/ui/pager';
import { useRefreshControl } from '@/components/ui/refreshable';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { StatusNotices } from '@/components/ui/status-notices';
import { Strings } from '@/constants/strings';
import { Radius, Spacing } from '@/constants/theme';

import { CashSummaryCard } from '@/features/cash/cash-summary-card';
import { UpdatesBanner } from '@/features/operations/updates-banner';
import { useNow } from '@/hooks/use-now';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { useRiderData } from '@/hooks/use-rider-data';
import { useTheme } from '@/hooks/use-theme';
import { fetchCash, fetchHistory, fetchLedger } from '@/services/api/rider-api';
import { toApiError } from '@/services/api/rider-errors';
import type { CashSummary, LedgerEntry } from '@/types/rider';
import { formatDateTime, shopDayKey } from '@/utils/date';
import { formatCurrency, formatSigned } from '@/utils/money';

const EDGES = ['left', 'right'] as const;
const FILTERS = [{ value: 'all', title: Strings.cash.allDays }, { value: 'day', title: Strings.cash.oneDay }] as const;

type Read = { token: string; signal: AbortSignal };

/** Cash in hand with today's movements. A server from before the history has none: the balance still shows. */
async function loadCash(read: Read, today: string): Promise<{ inHandPaise: number; summary: CashSummary | null }> {
  const [inHandPaise, summary] = await Promise.all([
    fetchCash(read),
    fetchHistory(read, { page: 1, day: today }).then((history) => history.cash, (error: unknown) => {
      if (toApiError(error).category === 'OUT_OF_STEP') return null;
      throw error;
    }),
  ]);
  return { inHandPaise, summary };
}

export function CashScreen() {
  const today = shopDayKey(useNow());
  const [filter, setFilter] = useState<{ day: string | null; page: number }>({ day: null, page: 1 });
  const cash = useRiderData(`cash:${today}`, (read) => loadCash(read, today));
  const ledger = useRiderData(`ledger:${filter.day ?? 'all'}:${filter.page}`, (read) => fetchLedger(read, filter));

  const reloadAll = (options?: { silent?: boolean }) => {
    cash.reload(options);
    ledger.reload(options);
  };
  // The shop may record a handover while the rider is looking at this screen.
  useRefreshOnFocus(() => reloadAll({ silent: true }));
  const refreshControl = useRefreshControl(cash, () => reloadAll());

  if (cash.status === 'loading') return <Screen edges={EDGES}><LoadingState /></Screen>;
  if (cash.status === 'error') return <Screen edges={EDGES}><ErrorState error={cash.error} onRetry={() => reloadAll()} /></Screen>;

  return (
    <Screen edges={EDGES}>
      <FlatList
        data={ledger.status === 'success' ? ledger.data.items : []}
        keyExtractor={(entry) => entry.id}
        renderItem={({ item }) => <LedgerRow entry={item} />}
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.content}
        refreshControl={refreshControl}
        ListHeaderComponent={
          <View style={styles.header}>
            <StatusNotices data={cash} />
            <Balance paise={cash.data.inHandPaise} />
            <UpdatesBanner />
            {cash.data.summary ? <CashSummaryCard title={Strings.cash.todaySummary} cash={cash.data.summary} /> : null}
            <AppText variant="heading" accessibilityRole="header">{Strings.cash.entries}</AppText>
            <ChoiceRow
              label={Strings.cash.entries}
              options={FILTERS}
              value={filter.day === null ? 'all' : 'day'}
              onChange={(value) => setFilter({ day: value === 'all' ? null : (filter.day ?? today), page: 1 })}
            />
            {filter.day !== null ? <DayStepper day={filter.day} today={today} onChange={(day) => setFilter({ day, page: 1 })} /> : null}
          </View>
        }
        ListEmptyComponent={
          ledger.status === 'loading' ? <ActivityIndicator style={styles.loading} />
            : ledger.status === 'error' ? <ErrorState error={ledger.error} onRetry={() => ledger.reload()} />
              : <EmptyState icon="cash" title={Strings.cash.emptyTitle} message={Strings.cash.emptyMessage} />
        }
        ListFooterComponent={ledger.status === 'success'
          ? <Pager page={ledger.data.page} totalPages={ledger.data.totalPages} onChange={(page) => setFilter({ ...filter, page })} />
          : undefined}
      />
    </Screen>
  );
}

const Separator = () => <View style={styles.separator} />;

/** Below zero means the rider paid a customer from their own money, so the shop owes them. */
function Balance({ paise }: { paise: number }) {
  const isOwed = paise < 0;
  return (
    <SectionCard title={isOwed ? Strings.cash.shopOwes : Strings.cash.withYou}>
      <AppText variant="display" color={isOwed ? 'accentStrong' : 'text'}>{formatCurrency(Math.abs(paise))}</AppText>
      <AppText color="textSecondary">
        {isOwed ? Strings.cash.shopOwesHint : paise > 0 ? Strings.cash.handIn : Strings.cash.nothing}
      </AppText>
    </SectionCard>
  );
}

function LedgerRow({ entry }: { entry: LedgerEntry }) {
  const theme = useTheme();
  const reference = entry.returnReference ?? entry.orderNumber;
  return (
    <View accessible style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.rowText}>
        <AppText variant="bodyStrong">{Strings.cash.entryTypes[entry.type] ?? Strings.cash.otherEntry}</AppText>
        {reference ? <AppText variant="caption" color="textSecondary">{reference}</AppText> : null}
        <AppText variant="caption" color="textSecondary">{formatDateTime(entry.happenedAt)}</AppText>
        {entry.recordedByName ? <AppText variant="caption" color="textSecondary">{Strings.cash.recordedBy(entry.recordedByName)}</AppText> : null}
        {entry.note ? <AppText variant="caption">{entry.note}</AppText> : null}
      </View>
      <AppText variant="bodyStrong" color={entry.amountPaise > 0 ? 'success' : 'text'}>{formatSigned(entry.amountPaise)}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.five },
  header: { gap: Spacing.three, paddingBottom: Spacing.three },
  separator: { height: Spacing.two },
  loading: { padding: Spacing.four },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, gap: Spacing.half },
});
