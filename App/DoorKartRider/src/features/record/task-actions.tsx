import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Notice } from '@/components/ui/notice';
import { PrimaryButton } from '@/components/ui/primary-button';
import { Strings } from '@/constants/strings';
import { Spacing } from '@/constants/theme';
import { pendingFor } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { PendingCard } from '@/features/operations/pending-card';
import { hasOpenBox, isSwap } from '@/features/record/door-model';
import { deliveryActions, pickupActions, type RecordAction, startDraft } from '@/features/record/record-model';
import { SubmitButton } from '@/features/record/submit-button';
import type { Delivery, Pickup } from '@/types/rider';

type TaskActionsProps = { delivery: Delivery; pickup?: undefined } | { pickup: Pickup; delivery?: undefined };

/** What can be recorded on a task now. While an update for it is unfinished, that is shown and nothing else is offered. */
export function TaskActions({ delivery, pickup }: TaskActionsProps) {
  const router = useRouter();
  const { status, canRecord, operations } = useOperations();
  const id = delivery ? delivery.id : pickup.id;
  const pending = pendingFor(operations, id);
  const open = (action: RecordAction) => router.push({ pathname: '/record/[action]/[id]', params: { action, id } });

  if (status === 'unreadable') return <Notice tone="danger">{Strings.notices.updatesUnreadable}</Notice>;
  if (pending) return <PendingCard operation={pending} />;
  // An older server: the screen already says that the app can only show work.
  if (!canRecord || status === 'loading') return null;

  if (pickup) {
    if (!pickupActions(pickup)) return <Notice tone="info">{Strings.record.waitingForDay}</Notice>;
    return (
      <View style={styles.stack}>
        <PrimaryButton title={Strings.record.pickedUp} onPress={() => open('picked-up')} />
        <PrimaryButton title={Strings.record.missed} variant="danger" onPress={() => open('missed')} />
      </View>
    );
  }
  const { start, finish } = deliveryActions(delivery);
  if (start) {
    return (
      <View style={styles.stack}>
        <SubmitButton title={Strings.record.start} draft={startDraft(delivery)} />
        <AppText variant="caption" color="textSecondary" style={styles.centered}>{Strings.record.startHint}</AppText>
      </View>
    );
  }
  if (!finish) return <Notice tone="info">{Strings.record.preparing}</Notice>;
  return (
    <View style={styles.stack}>
      {isSwap(delivery) ? (
        <>
          <PrimaryButton title={Strings.swap.done} onPress={() => open('swapped')} />
          <PrimaryButton title={Strings.swap.only} variant="secondary" onPress={() => open('collected')} />
        </>
      ) : <PrimaryButton title={Strings.record.delivered} onPress={() => open('delivered')} />}
      <PrimaryButton title={Strings.record.failed} variant="danger" onPress={() => open('failed')} />
      {hasOpenBox(delivery) ? <PrimaryButton title={Strings.door.refused} variant="danger" onPress={() => open('refused')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.two },
  centered: { textAlign: 'center' },
});
