import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { ValueRow } from '@/components/ui/value-row';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { ItemsCard } from '@/features/deliveries/items-card';
import { PlaceCard } from '@/features/deliveries/place-card';
import { pendingFor } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { hidesMoney, pendingText } from '@/features/operations/pending-text';
import { doorNotes, isSwap } from '@/features/record/door-model';
import { TaskActions } from '@/features/record/task-actions';
import { TaskScreen } from '@/features/today/task-screen';
import { showsCashWarning } from '@/features/today/today-model';
import type { Delivery } from '@/types/rider';
import { formatCurrency } from '@/utils/money';

export function DeliveryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <TaskScreen find={(today) => today.deliveries.find((delivery) => delivery.id === id)}>
      {(delivery) => <DeliveryDetails delivery={delivery} />}
    </TaskScreen>
  );
}

function DeliveryDetails({ delivery }: { delivery: Delivery }) {
  const { operations } = useOperations();
  const pending = pendingFor(operations, delivery.id);
  const isMoneyHidden = hidesMoney(pending);
  const notes = pending ? [] : doorNotes(delivery);
  const { replacement } = delivery;
  return (
    <>
      <View style={styles.title}>
        <AppText variant="heading" selectable>{delivery.orderNumber}</AppText>
        <StatusBadge label={Strings.status[delivery.orderStatus]} color={delivery.orderStatus === 'OUT_FOR_DELIVERY' ? 'success' : 'primary'} />
      </View>
      {replacement ? (
        <View style={styles.replacement}>
          <StatusBadge label={isSwap(delivery) ? Strings.swap.label : Strings.swap.replacement} color="accentStrong" />
          <AppText color="textSecondary">{Strings.swap.forOrder(replacement.originalOrderNumber)}</AppText>
        </View>
      ) : null}
      {showsCashWarning(delivery) && !isMoneyHidden ? <Notice tone="danger">{Strings.notices.cashRisk}</Notice> : null}
      <PlaceCard place={delivery} />
      {replacement && isSwap(delivery) ? <ItemsCard title={Strings.swap.collect} items={replacement.collect} /> : null}
      <ItemsCard title={replacement ? Strings.swap.handOver : Strings.delivery.items} items={delivery.items} />
      <SectionCard title={Strings.delivery.money}>
        {replacement ? null : (
          <View style={styles.rows}>
            <ValueRow label={Strings.delivery.total} value={formatCurrency(delivery.totalPaise)} />
            <ValueRow label={Strings.delivery.paid} value={formatCurrency(delivery.totalPaise - delivery.amountDuePaise)} />
          </View>
        )}
        {pending && isMoneyHidden ? (
          <AppText variant="bodyStrong">{pendingText(pending)}</AppText>
        ) : delivery.amountDuePaise > 0 ? (
          <View accessible>
            <AppText color="textSecondary">{Strings.delivery.due}</AppText>
            <AppText variant="display" color="primary">{formatCurrency(delivery.amountDuePaise)}</AppText>
          </View>
        ) : (
          <AppText variant="bodyStrong" color="success">{replacement ? Strings.swap.nothingToPay : Strings.delivery.nothingDue}</AppText>
        )}
      </SectionCard>
      {notes.length > 0 ? (
        <SectionCard title={Strings.door.title}>
          {notes.map((note) => (
            <View key={note} accessible style={styles.note}>
              <Icon name="info" size={20} color="primary" />
              <AppText style={styles.noteText}>{note}</AppText>
            </View>
          ))}
        </SectionCard>
      ) : null}
      <TaskActions delivery={delivery} />
    </>
  );
}

const styles = StyleSheet.create({
  title: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  replacement: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.two },
  rows: { gap: Spacing.one },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  noteText: { flex: 1 },
});
