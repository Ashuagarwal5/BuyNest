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
import { hasOpenBox, isSwap } from '@/features/record/door-model';
import {
  COLLECTED_REASONS, collectedDraft, deliveryActions, failedDraft, FAILED_REASONS, missedDraft, MISSED_REASONS, OPEN_BOX_REASONS, pickupActions, RECORD_ACTIONS,
  type RecordAction, refusedDraft, SWAP_FAILED_REASONS,
} from '@/features/record/record-model';
import { RecordResult } from '@/features/record/record-result';
import { TaskScreen } from '@/features/today/task-screen';
import type { Delivery, Pickup } from '@/types/rider';

const TITLES: Record<RecordAction, string> = {
  delivered: Strings.record.delivered,
  swapped: Strings.swap.done,
  collected: Strings.swap.only,
  failed: Strings.record.failed,
  refused: Strings.door.refused,
  'picked-up': Strings.record.pickedUp,
  missed: Strings.record.missed,
};

type Task = { kind: 'delivery'; delivery: Delivery } | { kind: 'pickup'; pickup: Pickup; cashInHandPaise: number };

/** One of the updates that need more than a tap. Once saved, the same screen shows what became of it. */
export function RecordScreen() {
  const params = useLocalSearchParams<{ action: string; id: string; reason?: string }>();
  const { operations } = useOperations();
  const [saved, setSaved] = useState<{ id: string; summary: string; note?: string } | null>(null);
  const action = RECORD_ACTIONS.find((entry) => entry === params.action);
  const pending = pendingFor(operations, params.id);

  const save = (reference: string, note?: string) => (id: string) => setSaved({ id, summary: `${action ? TITLES[action] : ''} · ${reference}`, note });

  const form = (task: Task): ReactNode => {
    if (pending) return <PendingCard operation={pending} />;
    if (task.kind === 'delivery') {
      const { delivery } = task;
      const isSwapping = isSwap(delivery);
      // A swap has its own actions, and only a swap: the list may have changed since the button was tapped.
      const isWrongKind = action === 'delivered' ? isSwapping : (action === 'swapped' || action === 'collected') && !isSwapping;
      if (!deliveryActions(delivery).finish || isWrongKind) return <Notice tone="warning">{Strings.errors.staleTask}</Notice>;
      if (action === 'delivered' || action === 'swapped') {
        return <DeliveredForm delivery={delivery} onSaved={save(delivery.orderNumber, isSwapping ? Strings.swap.bringOld : undefined)} />;
      }
      if (action === 'collected') {
        return (
          <ReasonForm
            customerName={delivery.customerName}
            reasons={COLLECTED_REASONS}
            warning={Strings.swap.onlyWarning}
            title={Strings.swap.confirmOnly}
            makeDraft={(reason, code) => collectedDraft(delivery, reason, code)}
            onSaved={save(delivery.orderNumber, Strings.swap.bringBoth)}
          />
        );
      }
      if (action === 'refused') {
        if (!hasOpenBox(delivery)) return <Notice tone="warning">{Strings.errors.staleTask}</Notice>;
        return (
          <ReasonForm
            customerName={delivery.customerName}
            reasons={OPEN_BOX_REASONS}
            warning={isSwapping ? Strings.swap.failedWarning : delivery.replacement ? Strings.door.bringBack : Strings.door.refusedWarning}
            title={delivery.replacement ? Strings.swap.confirmRefused : Strings.door.confirmRefused}
            makeDraft={(reason, code) => refusedDraft(delivery, reason, code)}
            onSaved={save(delivery.orderNumber, Strings.door.bringBack)}
          />
        );
      }
      return (
        <ReasonForm
          customerName={delivery.customerName}
          reasons={isSwapping ? SWAP_FAILED_REASONS : FAILED_REASONS}
          initial={isSwapping ? SWAP_FAILED_REASONS.find((reason) => reason.code === params.reason)?.code : undefined}
          warning={isSwapping ? Strings.swap.failedWarning : undefined}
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
        <RecordResult id={saved.id} summary={saved.summary} note={saved.note} />
      ) : (
        <TaskScreen<Task>
          find={(today) => {
            if (action === 'picked-up' || action === 'missed') {
              const pickup = today.pickups.find((entry) => entry.id === params.id);
              return pickup && { kind: 'pickup', pickup, cashInHandPaise: today.cashInHandPaise };
            }
            const delivery = action && today.deliveries.find((entry) => entry.id === params.id);
            return delivery ? { kind: 'delivery', delivery } : undefined;
          }}>
          {form}
        </TaskScreen>
      )}
    </>
  );
}
