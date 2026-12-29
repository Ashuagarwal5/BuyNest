/**
 * What the server's answers already changed, until the list has been loaded again. Without this, a delivery just
 * recorded would still offer "Collect ₹450" on a weak signal, and one just started could not be delivered.
 * Plain TypeScript with relative imports only: the backend's tests run this file.
 */
import { DELIVERY_STATUSES, type Today } from '../../types/rider';
import type { Operation } from './operation-model';
import type { ActionAnswer } from './operation-sender';

/** `answer` is null when the app only learnt that it was recorded, not how the task looks now. */
export type AppliedTask = { action: Operation['action']; answer: ActionAnswer | null; at: number };
export type AppliedTasks = ReadonlyMap<string, AppliedTask>;

export function withApplied(today: Today, loadedAt: number, applied: AppliedTasks): Today {
  const newer = new Map([...applied].filter(([, task]) => task.at >= loadedAt));
  if (newer.size === 0) return today;
  // Started: still the rider's delivery, with the status, attempt key and delivery code from the answer. Without them the
  // delivery stays on the list, but nothing can be recorded on it until it has been loaded again.
  const deliveries = today.deliveries.flatMap((delivery) => {
    const task = newer.get(delivery.id);
    if (!task) return [delivery];
    if (task.action !== 'START') return [];
    const orderStatus = DELIVERY_STATUSES.find((status) => status === task.answer?.orderStatus);
    return [{
      ...delivery, orderStatus: orderStatus ?? delivery.orderStatus, attemptKey: orderStatus ? (task.answer?.attemptKey ?? null) : null,
      verification: task.answer?.verification ?? null,
    }];
  });
  const latest = [...newer.values()].filter((task) => task.answer !== null).sort((a, b) => b.at - a.at)[0];
  return {
    // The server's own figure, never one worked out here.
    cashInHandPaise: latest?.answer?.cashInHandPaise ?? today.cashInHandPaise,
    deliveries,
    pickups: today.pickups.filter((pickup) => !newer.has(pickup.id)),
  };
}
