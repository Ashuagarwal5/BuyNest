import { useRouter } from 'expo-router';
import { ScrollView, SectionList, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingState } from '@/components/ui/loading-state';
import { PrimaryButton } from '@/components/ui/primary-button';
import { useRefreshControl } from '@/components/ui/refreshable';
import { Screen } from '@/components/ui/screen';
import { StatusNotices } from '@/components/ui/status-notices';
import { Strings } from '@/constants/strings';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { pendingFor } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { hidesMoney } from '@/features/operations/pending-text';
import { UpdatesBanner } from '@/features/operations/updates-banner';
import { DeliveryCard, PickupCard } from '@/features/today/task-card';
import { useToday } from '@/features/today/today-context';
import { cashTotals, groupToday, type TodayGroups } from '@/features/today/today-model';
import { useNow } from '@/hooks/use-now';
import { useTheme } from '@/hooks/use-theme';
import type { Delivery, Pickup, Today } from '@/types/rider';
import { formatCurrency } from '@/utils/money';

const EDGES = ['left', 'right'] as const;

type Row = { kind: 'delivery'; task: Delivery } | { kind: 'pickup'; task: Pickup };
type Section = { title: string; hint?: string; data: Row[] };

const deliveries = (tasks: Delivery[]): Row[] => tasks.map((task) => ({ kind: 'delivery', task }));
const pickups = (tasks: Pickup[]): Row[] => tasks.map((task) => ({ kind: 'pickup', task }));

function toSections(groups: TodayGroups): Section[] {
  const all: Section[] = [
    { title: Strings.today.onTheWay, data: deliveries(groups.onTheWay) },
    { title: Strings.today.ready, data: deliveries(groups.ready) },
    { title: Strings.today.pickupsDue, data: pickups(groups.pickupsDue) },
    { title: Strings.today.preparing, hint: Strings.today.preparingHint, data: deliveries(groups.preparing) },
    { title: Strings.today.pickupsLater, data: pickups(groups.pickupsLater) },
    { title: Strings.today.pickupsWaiting, hint: Strings.today.pickupsWaitingHint, data: pickups(groups.pickupsWaiting) },
  ];
  return all.filter((section) => section.data.length > 0);
}

export function TodayScreen() {
  const today = useToday();
  return (
    <Screen edges={EDGES}>
      {today.status === 'loading' ? <LoadingState /> : null}
      {today.status === 'error' ? (
        <ScrollView contentContainerStyle={styles.failed}>
          <UpdatesBanner />
          <ErrorState error={today.error} onRetry={() => today.reload()} />
        </ScrollView>
      ) : null}
      {today.status === 'success' ? <TodayList today={today.data} /> : null}
    </Screen>
  );
}

function TodayList({ today }: { today: Today }) {
  const router = useRouter();
  const data = useToday();
  const refreshControl = useRefreshControl(data);
  const now = useNow();
  const { operations } = useOperations();

  return (
    <SectionList
      sections={toSections(groupToday(today, now))}
      keyExtractor={(row) => `${row.kind}:${row.task.id}`}
      renderItem={({ item }) => item.kind === 'delivery'
        ? <DeliveryCard delivery={item.task} pending={pendingFor(operations, item.task.id)} onPress={() => router.push({ pathname: '/delivery/[id]', params: { id: item.task.id } })} />
        : <PickupCard pickup={item.task} pending={pendingFor(operations, item.task.id)} now={now} onPress={() => router.push({ pathname: '/pickup/[id]', params: { id: item.task.id } })} />}
      renderSectionHeader={({ section }) => (
        <View style={styles.sectionHeader}>
          <AppText variant="heading" accessibilityRole="header">{`${section.title} (${section.data.length})`}</AppText>
          {section.hint ? <AppText variant="caption" color="textSecondary">{section.hint}</AppText> : null}
        </View>
      )}
      ListHeaderComponent={
        <View style={styles.header}>
          <StatusNotices data={data} />
          <UpdatesBanner />
          <CashFigures today={today} />
        </View>
      }
      ListEmptyComponent={<EmptyState icon="success" title={Strings.today.emptyTitle} message={Strings.today.emptyMessage} />}
      ListFooterComponent={
        <View style={styles.footer}>
          <PrimaryButton title={Strings.today.doneToday} variant="secondary" onPress={() => router.push('/history')} />
        </View>
      }
      ItemSeparatorComponent={Separator}
      stickySectionHeadersEnabled={false}
      contentContainerStyle={styles.content}
      refreshControl={refreshControl}
    />
  );
}

const Separator = () => <View style={styles.separator} />;

function CashFigures({ today }: { today: Today }) {
  const { operations } = useOperations();
  const { toCollectPaise, toHandBackPaise } = cashTotals(today, (taskId) => hidesMoney(pendingFor(operations, taskId)));
  return (
    <View style={styles.figures}>
      <Figure label={Strings.today.cashWithYou} value={formatCurrency(today.cashInHandPaise)} />
      <Figure label={Strings.today.toCollect} value={formatCurrency(toCollectPaise)} color="primary" />
      {toHandBackPaise > 0 ? <Figure label={Strings.today.toHandBack} value={formatCurrency(toHandBackPaise)} color="accentStrong" /> : null}
    </View>
  );
}

function Figure({ label, value, color = 'text' }: { label: string; value: string; color?: ThemeColor }) {
  const theme = useTheme();
  return (
    <View accessible style={[styles.figure, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <AppText variant="caption" color="textSecondary">{label}</AppText>
      <AppText variant="heading" color={color}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { flexGrow: 1, padding: Spacing.three },
  content: { padding: Spacing.three, paddingBottom: Spacing.five },
  header: { gap: Spacing.three },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  figure: {
    flexGrow: 1,
    flexBasis: 100,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionHeader: { paddingTop: Spacing.four, paddingBottom: Spacing.two },
  separator: { height: Spacing.two },
  footer: { paddingTop: Spacing.four },
});
