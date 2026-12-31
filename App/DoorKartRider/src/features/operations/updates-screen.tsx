import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadingState } from '@/components/ui/loading-state';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Screen } from '@/components/ui/screen';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { StatusNotices } from '@/components/ui/status-notices';
import { ValueRow } from '@/components/ui/value-row';
import { Strings } from '@/constants/strings';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { canDismiss, isFinancial, needsShop, type Operation, operationCode, type SettlementResult } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { pendingText } from '@/features/operations/pending-text';
import { ShopButtons } from '@/features/shop/shop-buttons';
import { useToday } from '@/features/today/today-context';
import { formatDateTime } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

const EDGES = ['left', 'right', 'bottom'] as const;

/** Every update on this phone that is not finished, and the way to finish each. */
export function UpdatesScreen() {
  const { status, operations, othersCount } = useOperations();
  if (status === 'loading') return <Screen edges={EDGES}><LoadingState /></Screen>;
  const isEmpty = status === 'ready' && operations.length === 0;

  return (
    <Screen edges={EDGES}>
      <ScrollView contentContainerStyle={styles.content}>
        <StatusNotices />
        {status === 'unreadable' ? <Notice tone="danger">{Strings.notices.updatesUnreadable}</Notice> : null}
        {operations.map((operation) => <UpdateCard key={operation.id} operation={operation} />)}
        {isEmpty ? <EmptyState icon="success" title={Strings.updates.emptyTitle} message={Strings.updates.emptyMessage} /> : null}
        {othersCount > 0 ? <Notice tone="info">{Strings.updates.others(othersCount)}</Notice> : null}
        {isEmpty ? null : <ShopButtons />}
      </ScrollView>
    </Screen>
  );
}

function badgeOf(operation: Operation): { label: string; color: ThemeColor } {
  if (needsShop(operation)) {
    return operation.reportedAt ? { label: Strings.updates.withShop, color: 'accentStrong' } : { label: Strings.updates.needsShop, color: 'danger' };
  }
  const colors = { NOT_SENT: 'accentStrong', SENDING: 'primary', UNCONFIRMED: 'accentStrong', REFUSED: 'danger', SETTLED: 'success' } as const;
  return { label: Strings.updates.states[operation.state], color: colors[operation.state] };
}

function UpdateCard({ operation }: { operation: Operation }) {
  const { busy, canRecord, check, dismiss, prepareToSend, report, sendSaved } = useOperations();
  const today = useToday();
  const [isAsking, setIsAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isBusy = busy.has(operation.id) || operation.state === 'SENDING';
  const badge = badgeOf(operation);
  const receipt = operation.body.receiptNumber;
  // The name is not kept with the update; it comes from the list while the task is still on it.
  const customerName = today.status !== 'success' ? undefined
    : (today.data.deliveries.find((delivery) => delivery.id === operation.taskId)
      ?? today.data.pickups.find((pickup) => pickup.id === operation.taskId)?.order)?.customerName;

  const run = (work: () => Promise<string | null>) => () => {
    setProblem(null);
    void work().then(setProblem);
  };
  const askToSend = run(async () => {
    const result = await prepareToSend(operation.id);
    setIsAsking(result === 'READY');
    return result === 'NO_ANSWER' ? Strings.updates.cannotCheck : null;
  });
  const send = run(async () => {
    setIsAsking(false);
    await sendSaved(operation.id);
    return null;
  });
  const checkAgain = run(async () => {
    await check(operation.id);
    return null;
  });
  const sendToShop = run(async () => (await report(operation.id))?.message ?? null);
  const remove = run(async () => ((await dismiss(operation.id)) ? null : Strings.updates.cannotRemove));

  return (
    <SectionCard title={`${Strings.updates.actions[operation.action]} · ${operation.reference}`}>
      <View style={styles.badge}><StatusBadge label={badge.label} color={badge.color} /></View>
      {customerName ? <AppText variant="heading">{customerName}</AppText> : null}
      <View style={styles.rows}>
        {isFinancial(operation) ? (
          <ValueRow
            label={operation.action === 'DELIVERED' ? Strings.updates.collected : Strings.updates.handedBack}
            value={formatCurrency(operation.amountPaise)}
            strong
          />
        ) : null}
        {receipt ? <ValueRow label={Strings.updates.receipt} value={receipt} /> : null}
        {operation.body.reason ? <ValueRow label={Strings.record.whatHappened} value={operation.body.reason} /> : null}
        <ValueRow label={Strings.updates.recordedAt} value={formatDateTime(operation.createdAt)} />
        {isFinancial(operation) ? <ValueRow label={Strings.updates.code} value={operationCode(operation.id)} /> : null}
      </View>

      {operation.settlement ? <SettlementText settlement={operation.settlement} /> : <AppText variant="bodyStrong">{pendingText(operation)}</AppText>}
      {operation.problem && operation.state !== 'SETTLED' ? <AppText color="textSecondary">{operation.problem.message}</AppText> : null}
      {needsShop(operation) ? <AppText>{operation.reportedAt ? Strings.updates.waitForShop : Strings.updates.showShop}</AppText> : null}
      {problem ? <AppText color="danger" accessibilityLiveRegion="polite">{problem}</AppText> : null}

      {operation.state === 'NOT_SENT' && canRecord ? (
        isAsking ? (
          <>
            <AppText variant="bodyStrong">{Strings.updates.sendNowQuestion}</AppText>
            <PrimaryButton title={confirmTitle(operation)} loading={isBusy} onPress={send} />
            <PrimaryButton title={Strings.common.cancel} variant="secondary" onPress={() => setIsAsking(false)} />
          </>
        ) : <PrimaryButton title={Strings.updates.sendNow} loading={isBusy} onPress={askToSend} />
      ) : null}
      {needsShop(operation) && !operation.reportedAt ? <PrimaryButton title={Strings.updates.sendToShop} loading={isBusy} onPress={sendToShop} /> : null}
      {operation.state === 'SENDING' || operation.state === 'UNCONFIRMED' || needsShop(operation) ? (
        <PrimaryButton title={Strings.updates.checkAgain} variant="secondary" loading={isBusy} onPress={checkAgain} />
      ) : null}
      {canDismiss(operation) ? (
        <PrimaryButton title={operation.state === 'NOT_SENT' ? Strings.updates.delete : Strings.updates.dismiss} variant="secondary" onPress={remove} />
      ) : null}
    </SectionCard>
  );
}

/** The final button repeats what is being recorded, with the amount, as on the first confirmation. */
function confirmTitle(operation: Operation): string {
  const amount = formatCurrency(operation.amountPaise);
  switch (operation.action) {
    case 'START': return Strings.record.start;
    case 'DELIVERED': return isFinancial(operation) ? Strings.record.confirmDelivered(amount) : Strings.record.confirmDeliveredNoCash;
    case 'FAILED': return Strings.record.confirmFailed;
    case 'SWAPPED': return Strings.swap.confirm;
    case 'COLLECTED': return Strings.swap.confirmOnly;
    case 'PICKED_UP': return isFinancial(operation) ? Strings.record.confirmPickedUpPaid(amount) : Strings.record.confirmPickedUp;
    case 'MISSED': return Strings.record.confirmMissed;
  }
}

function SettlementText({ settlement }: { settlement: SettlementResult }) {
  return (
    <View style={styles.rows}>
      <AppText variant="bodyStrong">{Strings.updates.resolutions[settlement.resolution] ?? Strings.updates.otherResolution}</AppText>
      {settlement.recordedAmountPaise !== null ? (
        <ValueRow label={Strings.updates.recordedAmount} value={formatCurrency(settlement.recordedAmountPaise)} strong />
      ) : null}
      <AppText color="textSecondary">{Strings.updates.closedBy(settlement.settledByName, formatDateTime(settlement.settledAt))}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.three },
  badge: { flexDirection: 'row' },
  rows: { gap: Spacing.one },
});
