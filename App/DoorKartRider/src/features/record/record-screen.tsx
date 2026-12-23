import { Stack, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';

import { Notice } from '@/components/ui/notice';
import { Strings } from '@/constants/strings';
import { pendingFor } from '@/features/operations/operation-model';
import { useOperations } from '@/features/operations/operations-context';
import { PendingCard } from '@/features/operations/pending-card';
import { DeliveredForm } from '@/features/record/delivered-form';
import { PickedUpForm } from '@/features/record/picked-up-form';
import { ReasonForm } from '@/features/record/reason-form';
import { deliveryActions, failedDraft, FAILED_REASONS, missedDraft, MISSED_REASONS, pickupActions, RECORD_ACTIONS, type RecordAction } from '@/features/record/record-model';
import { RecordResult } from '@/features/record/record-result';
import { TaskScreen } from '@/features/today/task-screen';
import type { Delivery, Pickup } from '@/types/rider';

const TITLES: Record<RecordAction, string> = {
  delivered: Strings.record.delivered,
  failed: Strings.record.failed,
  'picked-up': Strings.record.pickedUp,
  missed: Strings.record.missed,
};

type Task = { kind: 'delivery'; delivery: Delivery } | { kind: 'pickup'; pickup: Pickup; cashInHandPaise: number };

/** One of the four updates that need more than a tap. Once saved, the same screen shows what became of it. */
export function RecordScreen() {
  const params = useLocalSearchParams<{ action: string; id: string; reason?: string }>();
  const { operations } = useOperations();
  const [saved, setSaved] = useState<{ id: string; summary: string } | null>(null);
  const action = RECORD_ACTIONS.find((entry) => entry === params.action);
  const pending = pendingFor(operations, params.id);

  const save = (reference: string) => (id: string) => setSaved({ id, summary: `${action ? TITLES[action] : ''} · ${reference}` });

  const form = (task: Task): ReactNode => {
    if (pending) return <PendingCard operation={pending} />;
    if (task.kind === 'delivery') {
      const { delivery } = task;
      if (!deliveryActions(delivery).finish) return <Notice tone="warning">{Strings.errors.staleTask}</Notice>;
      if (action === 'delivered') return <DeliveredForm delivery={delivery} onSaved={save(delivery.orderNumber)} />;
      return (
        <ReasonForm
          customerName={delivery.customerName}
          reasons={FAILED_REASONS}
          title={Strings.record.confirmFailed}
          makeDraft={(reason) => failedDraft(delivery, reason)}
          onSaved={save(delivery.orderNumber)}
        />
      );
    }
    const { pickup } = task;
    if (!pickupActions(pickup)) return <Notice tone="warning">{Strings.record.waitingForDay}</Notice>;
    if (action === 'picked-up') return <PickedUpForm pickup={pickup} cashInHandPaise={task.cashInHandPaise} onSaved={save(pickup.reference)} />;
    return (
      <ReasonForm
        customerName={pickup.order.customerName}
        reasons={MISSED_REASONS}
        initial={MISSED_REASONS.find((reason) => reason.code === params.reason)?.code}
        title={Strings.record.confirmMissed}
        makeDraft={(reason) => missedDraft(pickup, reason)}
        onSaved={save(pickup.reference)}
      />
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: action ? TITLES[action] : '' }} />
      {saved ? (
        <RecordResult id={saved.id} summary={saved.summary} />
      ) : (
        <TaskScreen<Task>
          find={(today) => {
            if (action === 'delivered' || action === 'failed') {
              const delivery = today.deliveries.find((entry) => entry.id === params.id);
              return delivery && { kind: 'delivery', delivery };
            }
            const pickup = action && today.pickups.find((entry) => entry.id === params.id);
            return pickup ? { kind: 'pickup', pickup, cashInHandPaise: today.cashInHandPaise } : undefined;
          }}>
          {form}
        </TaskScreen>
      )}
    </>
  );
}
