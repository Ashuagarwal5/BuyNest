import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { StatusBadge } from '@/components/ui/status-badge';
import { Strings } from '@/constants/strings';
import { Radius, Shadows, Spacing, type ThemeColor } from '@/constants/theme';
import type { Operation } from '@/features/operations/operation-model';
import { hidesMoney, pendingText } from '@/features/operations/pending-text';
import { isSwap } from '@/features/record/door-model';
import { isOverdue, pickupDay, showsCashWarning, showsPinWarning } from '@/features/today/today-model';
import { useTheme } from '@/hooks/use-theme';
import type { Delivery, Pickup, TaskPlace } from '@/types/rider';
import { formatDay } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

type Mark = { label: string; color: ThemeColor };

/** Small marks for what the rider should open the task to read. */
function placeMarks(place: TaskPlace): Mark[] {
  return [
    ...(place.deliveryInstructions ? [{ label: Strings.today.note, color: 'primary' as const }] : []),
    ...(showsPinWarning(place) ? [{ label: Strings.today.checkPin, color: 'accentStrong' as const }] : []),
  ];
}

/** `pending` is an unfinished update for this task: it is shown, and money it covers is not asked for again. */
export function DeliveryCard({ delivery, pending, onPress }: { delivery: Delivery; pending?: Operation; onPress: () => void }) {
  const isMoneyHidden = hidesMoney(pending);
  const marks = [
    ...(delivery.replacement ? [{ label: isSwap(delivery) ? Strings.swap.label : Strings.swap.replacement, color: 'accentStrong' as const }] : []),
    ...(showsCashWarning(delivery) && !isMoneyHidden ? [{ label: Strings.today.cashRisk, color: 'danger' as const }] : []),
    ...placeMarks(delivery),
  ];
  return (
    <TaskCard reference={delivery.orderNumber} place={delivery} marks={marks} onPress={onPress}>
      {pending ? <AppText variant="bodyStrong" color="accentStrong">{pendingText(pending)}</AppText> : null}
      {isMoneyHidden ? null : delivery.amountDuePaise > 0 ? (
        <AppText variant="heading" color="primary">{Strings.today.collect(formatCurrency(delivery.amountDuePaise))}</AppText>
      ) : (
        <AppText variant="bodyStrong" color="success">{delivery.replacement ? Strings.swap.nothingToPay : Strings.today.paid}</AppText>
      )}
    </TaskCard>
  );
}

export function PickupCard({ pickup, pending, now, onPress }: { pickup: Pickup; pending?: Operation; now: number; onPress: () => void }) {
  const day = pickupDay(pickup);
  const marks = [
    ...(isOverdue(pickup, now) ? [{ label: Strings.today.overdue, color: 'danger' as const }] : []),
    ...placeMarks(pickup.order),
  ];
  return (
    <TaskCard reference={pickup.reference} place={pickup.order} marks={marks} onPress={onPress}>
      {day ? (
        <AppText variant="caption" color="textSecondary">{[formatDay(day), pickup.slot].filter(Boolean).join(' · ')}</AppText>
      ) : null}
      {pending ? <AppText variant="bodyStrong" color="accentStrong">{pendingText(pending)}</AppText> : null}
      {hidesMoney(pending) ? null : (
        <AppText variant="bodyStrong" color={pickup.refundAtDoorPaise > 0 ? 'accentStrong' : 'textSecondary'}>
          {pickup.refundAtDoorPaise > 0 ? Strings.today.handBack(formatCurrency(pickup.refundAtDoorPaise)) : Strings.today.noRefundAtDoor}
        </AppText>
      )}
    </TaskCard>
  );
}

function TaskCard({ reference, place, marks, onPress, children }: {
  reference: string; place: TaskPlace; marks: Mark[]; onPress: () => void; children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, pressed && styles.pressed]}>
      <View style={styles.body}>
        <AppText variant="heading">{place.customerName}</AppText>
        <AppText color="textSecondary">{place.area}</AppText>
        {children}
        <AppText variant="caption" color="textSecondary">{reference}</AppText>
        {marks.length > 0 ? (
          <View style={styles.marks}>
            {marks.map((mark) => <StatusBadge key={mark.label} label={mark.label} color={mark.color} />)}
          </View>
        ) : null}
      </View>
      <Icon name="chevron" color="textSecondary" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.large,
    borderWidth: StyleSheet.hairlineWidth,
    ...Shadows.card,
  },
  body: { flex: 1, gap: Spacing.one },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.one },
  pressed: { opacity: 0.7 },
});
