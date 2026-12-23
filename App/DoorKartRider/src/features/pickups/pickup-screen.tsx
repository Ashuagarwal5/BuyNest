import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { Strings } from '@/constants/strings';
import { ItemsCard } from '@/features/deliveries/items-card';
import { PlaceCard } from '@/features/deliveries/place-card';
import { pendingFor } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { hidesMoney, pendingText } from '@/features/operations/pending-text';
import { TaskActions } from '@/features/record/task-actions';
import { TaskScreen } from '@/features/today/task-screen';
import { isOverdue, pickupDay } from '@/features/today/today-model';
import { useNow } from '@/hooks/use-now';
import type { Pickup } from '@/types/rider';
import { formatDay } from '@/utils/date';
import { formatCurrency } from '@/utils/money';

export function PickupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <TaskScreen find={(today) => today.pickups.find((pickup) => pickup.id === id)}>
      {(pickup) => <PickupDetails pickup={pickup} />}
    </TaskScreen>
  );
}

function PickupDetails({ pickup }: { pickup: Pickup }) {
  const now = useNow();
  const { operations } = useOperations();
  const pending = pendingFor(operations, pickup.id);
  const day = pickupDay(pickup);
  return (
    <>
      <View>
        <AppText variant="heading" selectable>{pickup.reference}</AppText>
        <AppText color="textSecondary" selectable>{Strings.pickup.forOrder(pickup.order.orderNumber)}</AppText>
      </View>
      <SectionCard title={Strings.pickup.when}>
        <AppText>{day ? [formatDay(day), pickup.slot].filter(Boolean).join(' · ') : Strings.pickup.notPlanned}</AppText>
        {isOverdue(pickup, now) ? <StatusBadge label={Strings.today.overdue} color="danger" /> : null}
      </SectionCard>
      <PlaceCard place={pickup.order} />
      <ItemsCard title={Strings.pickup.items} items={pickup.items} />
      <SectionCard title={Strings.pickup.refund}>
        {pending && hidesMoney(pending) ? (
          <AppText variant="bodyStrong">{pendingText(pending)}</AppText>
        ) : pickup.refundAtDoorPaise > 0 ? (
          <AppText variant="heading" color="accentStrong">{Strings.pickup.refundDue(formatCurrency(pickup.refundAtDoorPaise))}</AppText>
        ) : (
          <AppText>{pickup.kind === 'RETURN_ONLY' ? Strings.pickup.returnOnly : Strings.pickup.noRefund}</AppText>
        )}
      </SectionCard>
      <TaskActions pickup={pickup} />
    </>
  );
}
