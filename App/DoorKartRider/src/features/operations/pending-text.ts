/**
 * What a task says while an update for it is unfinished. The one rule that matters: money that changed hands is never
 * asked for again. Plain TypeScript with relative imports only: the backend's tests run this file.
 */
import { Strings } from '../../constants/strings';
import { formatCurrency } from '../../utils/money';
import { isFinancial, needsShop, type Operation } from './operation-model';

export function pendingText(operation: Operation): string {
  const amount = formatCurrency(operation.amountPaise);
  const isCollected = operation.action === 'DELIVERED';
  if (needsShop(operation)) return isCollected ? Strings.updates.collectedNeedsShop(amount) : Strings.updates.refundNeedsShop;
  if (isFinancial(operation) && operation.state === 'NOT_SENT') return isCollected ? Strings.updates.collectedNotSent(amount) : Strings.updates.refundNotSent;
  if (isFinancial(operation)) return isCollected ? Strings.updates.collectedPending(amount) : Strings.updates.refundPending;
  const action = Strings.updates.actions[operation.action];
  if (operation.state === 'REFUSED') return Strings.updates.pendingRefused(action);
  return operation.state === 'NOT_SENT' ? Strings.updates.pendingNotSent(action) : Strings.updates.pending(action);
}

/** Whether the task must stop saying "Collect ₹450" or "Hand back ₹50". */
export const hidesMoney = (operation: Operation | undefined): boolean =>
  operation !== undefined && operation.action !== 'START' && (isFinancial(operation) || operation.state !== 'REFUSED');
