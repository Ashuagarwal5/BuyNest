/**
 * One update a rider confirmed (Start, Delivered, Couldn't deliver, the two ends of a swap, Picked up, Couldn't pick up), and the rules for
 * what may happen to it. It is saved on the phone before it is sent and kept until the server's answer is known, so
 * a lost answer can never lose cash or record it twice. Plan sections 4.1 to 4.6; Backend/docs/rider-app.md.
 *
 * Plain TypeScript with relative imports only: the backend's tests run this file.
 */
import type { ApiError } from '../../services/api/rider-errors';

/** Later kinds of update (such as "cash in hand" before Delivered) are added here; stored records keep working. */
export const OPERATION_ACTIONS = ['START', 'DELIVERED', 'FAILED', 'SWAPPED', 'COLLECTED', 'PICKED_UP', 'MISSED'] as const;
export type OperationAction = (typeof OPERATION_ACTIONS)[number];

export const OPERATION_STATES = [
  /** Saved while there was no signal. Nothing reached the server; only the rider sends it. */
  'NOT_SENT',
  'SENDING',
  /** Sent, but no definite answer. It may have been recorded. */
  'UNCONFIRMED',
  /** The server definitely did not record it. */
  'REFUSED',
  /** The shop closed it; shown until the rider has read it. */
  'SETTLED',
] as const;
export type OperationState = (typeof OPERATION_STATES)[number];

export type OperationBody = {
  cashCollectedPaise?: number;
  /** With Delivered or Swap completed: the customer looked at the open-box items and accepts them. */
  openBoxAccepted?: true;
  reason?: string;
  /** With Couldn't deliver, or only the faulty item collected: the customer refused the open-box items, so the shop checks them. */
  openBoxReason?: string;
  receiptNumber?: string;
  note?: string;
};

export type SettlementResult = { resolution: string; recordedAmountPaise: number | null; settledByName: string; settledAt: string };

export type Operation = {
  /** The request key (a UUID) every repeat is sent with. */
  id: string;
  riderId: string;
  /** The task as the rider saw it: the server refuses the update when the task has changed since. */
  attemptKey: string;
  action: OperationAction;
  taskId: string;
  /** The order or return number shown to people. No customer details are kept. */
  reference: string;
  body: OperationBody;
  /** Cash that changed hands: collected, or refunded at the door. 0 when none did. */
  amountPaise: number;
  state: OperationState;
  createdAt: string;
  firstSentAt: string | null;
  lastTriedAt: string | null;
  tries: number;
  problem: { code: string; message: string } | null;
  /** When the shop got it through "Send to the shop". */
  reportedAt: string | null;
  settlement: SettlementResult | null;
};

export type OperationDraft = Pick<Operation, 'riderId' | 'action' | 'taskId' | 'reference' | 'body' | 'amountPaise'> & { attemptKey: string | null };

export const taskTypeOf = (action: OperationAction): 'ORDER' | 'RETURN' => (action === 'PICKED_UP' || action === 'MISSED' ? 'RETURN' : 'ORDER');

/** Cash changed hands, so it is never dropped by time or by hand: only the server or the shop closes it. */
export const isFinancial = (operation: Pick<Operation, 'amountPaise'>): boolean => operation.amountPaise > 0;

export const iso = (time: number): string => new Date(time).toISOString();

/** Null when a key is missing: an update without both keys is never made, so it is never sent. */
export function newOperation(draft: OperationDraft, id: string, now: number, send: boolean): Operation | null {
  if (!id || !draft.riderId || !draft.attemptKey) return null;
  return {
    ...draft, attemptKey: draft.attemptKey, id, createdAt: iso(now), state: send ? 'SENDING' : 'NOT_SENT', firstSentAt: null, lastTriedAt: null, tries: 0,
    problem: null, reportedAt: null, settlement: null,
  };
}

const PATHS: Record<OperationAction, (taskId: string) => string> = {
  START: (id) => `/rider/orders/${id}/start`,
  DELIVERED: (id) => `/rider/orders/${id}/delivered`,
  FAILED: (id) => `/rider/orders/${id}/failed`,
  SWAPPED: (id) => `/rider/orders/${id}/swapped`,
  COLLECTED: (id) => `/rider/orders/${id}/collected`,
  PICKED_UP: (id) => `/rider/pickups/${id}/picked-up`,
  MISSED: (id) => `/rider/pickups/${id}/missed`,
};

/** The request, always built from the saved record alone, so every repeat is identical. */
export const requestOf = (operation: Operation): { path: string; body: Record<string, unknown> } => ({
  path: PATHS[operation.action](encodeURIComponent(operation.taskId)),
  body: { requestId: operation.id, attemptKey: operation.attemptKey, ...operation.body },
});

/** "Send to the shop", or null for an update no cash changed hands in. */
export function reportOf(operation: Operation): Record<string, unknown> | null {
  if (!isFinancial(operation)) return null;
  const receipt = operation.body.receiptNumber;
  return {
    requestId: operation.id,
    amountPaise: operation.amountPaise,
    phoneTime: operation.createdAt,
    ...(operation.problem && /^[A-Z][A-Z0-9_]{2,59}$/.test(operation.problem.code) ? { refusalCode: operation.problem.code } : {}),
    ...(taskTypeOf(operation.action) === 'ORDER'
      ? { action: 'DELIVERED', orderId: operation.taskId }
      : { action: 'PICKED_UP', returnCaseId: operation.taskId, ...(receipt ? { receiptNumber: receipt } : {}) }),
  };
}

/** The short code for people, the same one the shop sees: the key's first 8 characters, as "3F2A-91C0". */
export function operationCode(id: string): string {
  const hex = id.replace(/-/g, '').slice(0, 8).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

/* ---- What an answer means ---- */

/** Answers that say nothing about whether an earlier try was recorded: the update stays unconfirmed. */
const NOT_AN_ANSWER: ReadonlySet<string> = new Set(['OUTCOME_UNKNOWN', 'SESSION_ENDED', 'NOT_A_RIDER', 'RATE_LIMITED', 'OUT_OF_STEP', 'DEVICE', 'SIGN_IN_REFUSED']);

const problemOf = (error: ApiError) => ({ code: error.code, message: error.message.slice(0, 200) });

export const sending = (operation: Operation, now: number): Operation => ({
  ...operation, state: 'SENDING', tries: operation.tries + 1, firstSentAt: operation.firstSentAt ?? iso(now), lastTriedAt: iso(now),
});

/** After a try that did not succeed. A definite no is final: the same request could only get the same answer. */
export const afterError = (operation: Operation, error: ApiError): Operation => ({
  ...operation, state: NOT_AN_ANSWER.has(error.category) ? 'UNCONFIRMED' : 'REFUSED', problem: problemOf(error),
});

/** A saved, never sent update whose task has changed: it can no longer be sent. */
export const taskChanged = (operation: Operation, message: string): Operation => ({ ...operation, state: 'REFUSED', problem: { code: 'TASK_CHANGED', message } });

/** What the app last wrote may be SENDING when it was closed mid-way: whether it arrived is not known. */
export const restored = (operation: Operation): Operation => (operation.state === 'SENDING' ? { ...operation, state: 'UNCONFIRMED' } : operation);

export type LookupAnswer = {
  applied: { action: string; taskId: string } | null;
  report: { reportedAt: string } | null;
  settlement: (SettlementResult & { action: string; taskId: string }) | null;
};

/**
 * What the read-only lookup says about this update. A settlement counts only when it names the same task and action.
 * An update the shop has is never recorded from the phone any more, so it waits for the shop from then on.
 */
export function afterLookup(operation: Operation, answer: LookupAnswer): 'CONFIRMED' | 'NOT_FOUND' | Operation {
  const isSame = (found: { action: string; taskId: string }) => found.action === operation.action && found.taskId === operation.taskId;
  if (answer.applied && isSame(answer.applied)) return 'CONFIRMED';
  if (answer.settlement && isSame(answer.settlement)) {
    const { resolution, recordedAmountPaise, settledByName, settledAt } = answer.settlement;
    return { ...operation, state: 'SETTLED', reportedAt: operation.reportedAt ?? answer.report?.reportedAt ?? null, settlement: { resolution, recordedAmountPaise, settledByName, settledAt } };
  }
  if (answer.report) return { ...operation, state: 'REFUSED', reportedAt: answer.report.reportedAt };
  return 'NOT_FOUND';
}

/* ---- Repeats ---- */

/** After the first send. Then the rider checks by hand, or returning to the app or the signal does it once. */
export const REPEAT_AFTER_MS = [2_000, 10_000, 30_000, 120_000, 300_000] as const;

/** When the identical request goes out again by itself, or null when it does not. */
export function nextTryAt(operation: Operation, now: number): number | null {
  if (operation.state !== 'UNCONFIRMED' || operation.firstSentAt === null || operation.lastTriedAt === null) return null;
  const delay = REPEAT_AFTER_MS[operation.tries - 1];
  if (delay === undefined) return null;
  const planned = Math.max(Date.parse(operation.firstSentAt) + delay, Date.parse(operation.lastTriedAt) + REPEAT_AFTER_MS[0]);
  // A phone clock set back would otherwise put the next try hours away.
  return Math.min(planned, now + delay);
}

/* ---- What the rider may do ---- */

/** Only what no cash changed hands in, and what the server has not possibly recorded. */
export const canDismiss = (operation: Operation): boolean =>
  operation.state === 'SETTLED' || (!isFinancial(operation) && (operation.state === 'REFUSED' || operation.state === 'NOT_SENT'));

/** The shop has to look at it: cash changed hands and the server will not record it. */
export const needsShop = (operation: Operation): boolean => isFinancial(operation) && operation.state === 'REFUSED';

const REMINDER_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/** The only thing time removes: a reminder without cash that was never sent. */
export const isExpired = (operation: Operation, now: number): boolean =>
  operation.state === 'NOT_SENT' && !isFinancial(operation) && now - Date.parse(operation.createdAt) > REMINDER_KEPT_MS;

/** The update that blocks a task, if any. A closed one does not. */
export const pendingFor = (operations: readonly Operation[], taskId: string): Operation | undefined =>
  operations.find((operation) => operation.taskId === taskId && operation.state !== 'SETTLED');

/** Cash on this phone's updates that the server's figure does not include (yet). */
export function unconfirmedCash(operations: readonly Operation[]): { collectedPaise: number; refundedPaise: number } {
  const sum = (action: OperationAction) =>
    operations.reduce((total, operation) => (operation.action === action && operation.state !== 'SETTLED' ? total + operation.amountPaise : total), 0);
  return { collectedPaise: sum('DELIVERED'), refundedPaise: sum('PICKED_UP') };
}

/* ---- Reading a saved record ---- */

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isTime = (value: unknown): value is string => isText(value) && !Number.isNaN(Date.parse(value));
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Null for anything this app cannot fully understand: it is then treated as unreadable, never as absent. */
export function parseOperation(value: unknown): Operation | null {
  if (!isRecord(value) || !isRecord(value.body)) return null;
  const { body, problem, settlement } = value;
  const isWhole = isText(value.id) && isText(value.riderId) && isText(value.attemptKey) && isText(value.taskId) && isText(value.reference)
    && OPERATION_ACTIONS.includes(value.action as OperationAction) && OPERATION_STATES.includes(value.state as OperationState)
    && isCount(value.amountPaise) && isCount(value.tries) && isTime(value.createdAt)
    && (value.firstSentAt === null || isTime(value.firstSentAt)) && (value.lastTriedAt === null || isTime(value.lastTriedAt))
    && (value.reportedAt === null || isTime(value.reportedAt))
    && (body.cashCollectedPaise === undefined || isCount(body.cashCollectedPaise))
    && (body.openBoxAccepted === undefined || body.openBoxAccepted === true)
    && [body.reason, body.openBoxReason, body.receiptNumber, body.note].every((text) => text === undefined || typeof text === 'string')
    && (problem === null || (isRecord(problem) && isText(problem.code) && typeof problem.message === 'string'))
    && (settlement === null || (isRecord(settlement) && isText(settlement.resolution) && isText(settlement.settledByName) && isTime(settlement.settledAt)
      && (settlement.recordedAmountPaise === null || isCount(settlement.recordedAmountPaise))));
  return isWhole ? (value as Operation) : null;
}
