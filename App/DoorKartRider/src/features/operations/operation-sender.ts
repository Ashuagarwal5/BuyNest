/**
 * Sends one rider's saved updates, one at a time, and finds out what became of the ones without an answer (plan
 * sections 4.2 to 4.4). Saves first, always; repeats the identical request; never sends a "not sent" reminder or one
 * that needs the shop by itself.
 *
 * It belongs to one signed-in rider. `stop()` at sign-out ends everything it might still do; an answer that arrives
 * later is still saved on that rider's record.
 *
 * Plain TypeScript with relative imports only: the backend's tests drive it with a fake server, store and clock.
 */
import { Strings } from '../../constants/strings';
import { ApiError, toApiError } from '../../services/api/rider-errors';
import type { Verification } from '../../types/rider';
import {
  afterError, afterLookup, canDismiss, type LookupAnswer, needsShop, newOperation, nextTryAt, type Operation, type OperationDraft, pendingFor, reportOf,
  requestOf, sending, taskChanged,
} from './operation-model';
import type { OperationStore } from './operation-store-protocol';

/** What the server said about the task when it recorded an update. Null when it is not the rider's any more. */
export type ActionAnswer = { attemptKey: string | null; orderStatus: string | null; verification: Verification | null; cashInHandPaise: number };
export type ReportAnswer = LookupAnswer & { result: string };

export type SenderApi = {
  act: (request: { path: string; body: Record<string, unknown> }) => Promise<ActionAnswer>;
  lookup: (requestId: string) => Promise<LookupAnswer>;
  report: (body: Record<string, unknown>) => Promise<ReportAnswer>;
  /** The attempt key each of the rider's open tasks has now, by task id. */
  currentKeys: () => Promise<Map<string, string | null>>;
};

type SenderOptions = {
  riderId: string;
  store: OperationStore;
  api: SenderApi;
  now: () => number;
  newId: () => string;
  /** Runs `work` after `ms`; returns how to cancel it. */
  later: (work: () => void, ms: number) => () => void;
  onChange: () => void;
  /** The server recorded it. `answer` is null when that was learnt from the lookup. */
  onConfirmed: (operation: Operation, answer: ActionAnswer | null) => void;
  /** The task is not as the phone shows it, so the list needs loading again. */
  onRefused: () => void;
};

export type SenderState = {
  status: 'loading' | 'ready' | 'unreadable';
  operations: readonly Operation[];
  othersCount: number;
  /** Updates the server confirmed since the app opened, by id. */
  confirmed: ReadonlySet<string>;
  /** Updates being checked or reported right now. */
  busy: ReadonlySet<string>;
};

export type SubmitResult = { ok: true; id: string } | { ok: false; reason: 'NOT_READY' | 'TASK_BUSY' | 'FULL' | 'STORAGE' | 'NO_KEYS' };
export type SendNowResult = 'READY' | 'CHANGED' | 'NO_ANSWER';

type Job = { id: string; run: () => Promise<void>; done: () => void };

export class OperationSender {
  private state: SenderState = { status: 'loading', operations: [], othersCount: 0, confirmed: new Set(), busy: new Set() };
  private jobs: Job[] = [];
  private isWorking = false;
  private isStopped = false;
  private canRepeat = false;
  private cancelTimer: (() => void) | null = null;
  private submitting = false;
  private checks = new Map<string, Promise<void>>();

  constructor(private readonly options: SenderOptions) {}

  getState = (): SenderState => this.state;

  async start(): Promise<void> {
    const loaded = await this.options.store.load(this.options.riderId, this.options.now());
    if (this.isStopped) return;
    if (!loaded.ok) return this.set({ status: 'unreadable' });
    this.set({ status: 'ready', operations: loaded.operations, othersCount: loaded.othersCount });
    this.nudge();
  }

  stop() {
    this.isStopped = true;
    this.cancelTimer?.();
    for (const job of this.jobs.splice(0)) job.done();
  }

  /** Whether updates may go out by themselves: the phone has signal and the server supports it. */
  setCanRepeat(canRepeat: boolean) {
    const isBack = canRepeat && !this.canRepeat;
    this.canRepeat = canRepeat;
    if (isBack) this.nudge();
    else this.schedule();
  }

  /** Checks everything that waits for an answer, once: on opening the app, on returning to it, when signal is back. */
  nudge() {
    if (this.state.status === 'unreadable') void this.start();
    if (!this.canRepeat || this.state.status !== 'ready') return;
    for (const operation of this.state.operations) {
      if (operation.state === 'UNCONFIRMED' || needsShop(operation)) void this.check(operation.id);
    }
  }

  /** Saves a new update and, with `send`, sends it. Resolves once it is saved; the answer arrives through the state. */
  async submit(draft: Omit<OperationDraft, 'riderId'>, { send }: { send: boolean }): Promise<SubmitResult> {
    if (this.isStopped || this.state.status !== 'ready') return { ok: false, reason: 'NOT_READY' };
    // Two quick taps: the second finds the first still being saved.
    if (this.submitting || pendingFor(this.state.operations, draft.taskId)) return { ok: false, reason: 'TASK_BUSY' };
    const operation = newOperation({ ...draft, riderId: this.options.riderId }, this.options.newId(), this.options.now(), send);
    if (!operation) return { ok: false, reason: 'NO_KEYS' };
    this.submitting = true;
    try {
      const saved = await this.options.store.create(operation);
      if (saved !== 'SAVED') return { ok: false, reason: saved === 'FULL' ? 'FULL' : 'STORAGE' };
      this.set({ operations: [...this.state.operations, operation] });
    } finally {
      this.submitting = false;
    }
    if (send) void this.enqueue(operation.id, () => this.trySend(operation.id), { first: true });
    return { ok: true, id: operation.id };
  }

  /** Before a reminder is sent: is the task still as it was? If not, it can never be sent. */
  async prepareToSend(id: string): Promise<SendNowResult> {
    let result: SendNowResult = 'NO_ANSWER';
    await this.enqueue(id, async () => {
      const operation = this.find(id);
      if (operation?.state !== 'NOT_SENT') return;
      let keys: Map<string, string | null>;
      try {
        keys = await this.options.api.currentKeys();
      } catch {
        return;
      }
      if (keys.get(operation.taskId) === operation.attemptKey) {
        result = 'READY';
      } else {
        result = 'CHANGED';
        await this.replace(taskChanged(operation, Strings.updates.taskChanged));
      }
    });
    return result;
  }

  /** Sends a reminder the rider has just confirmed again. */
  sendSaved(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      if (this.find(id)?.state === 'NOT_SENT') await this.trySend(id);
    });
  }

  /**
   * "Check again": asks what became of it, and repeats the identical request when the server knows nothing of it.
   * Asked for twice, both wait for the one check.
   */
  check(id: string): Promise<void> {
    const running = this.checks.get(id);
    if (running) return running;
    const check = this.checkOnce(id).finally(() => this.checks.delete(id));
    this.checks.set(id, check);
    return check;
  }

  private checkOnce(id: string): Promise<void> {
    return this.enqueue(id, async () => {
      const operation = this.find(id);
      if (!operation || (operation.state !== 'UNCONFIRMED' && operation.state !== 'REFUSED')) return;
      let answer: LookupAnswer;
      try {
        answer = await this.options.api.lookup(id);
      } catch {
        return;
      }
      const next = afterLookup(operation, answer);
      if (next === 'CONFIRMED') await this.confirm(operation, null);
      else if (next !== 'NOT_FOUND') await this.replace(next);
      else if (operation.state === 'UNCONFIRMED') await this.trySend(id);
    });
  }

  /** "Send to the shop". Resolves to null, or to what went wrong. Safe to repeat. */
  async report(id: string): Promise<ApiError | null> {
    let problem: ApiError | null = null;
    await this.enqueue(id, async () => {
      const operation = this.find(id);
      const body = operation && needsShop(operation) ? reportOf(operation) : null;
      if (!operation || !body) return;
      try {
        const next = afterLookup(operation, await this.options.api.report(body));
        if (next === 'CONFIRMED') await this.confirm(operation, null);
        else if (next !== 'NOT_FOUND') await this.replace(next);
      } catch (error) {
        problem = toApiError(error);
      }
    });
    return problem;
  }

  /** Removes what the rider has read. Refuses anything with cash that is not closed. False when it is still there. */
  async dismiss(id: string): Promise<boolean> {
    const operation = this.find(id);
    if (!operation || !canDismiss(operation)) return false;
    if (!(await this.options.store.remove(operation))) return false;
    this.drop(id);
    return true;
  }

  /* ---- Inside ---- */

  private find = (id: string) => this.state.operations.find((operation) => operation.id === id);

  private set(change: Partial<SenderState>) {
    this.state = { ...this.state, ...change };
    if (!this.isStopped) this.options.onChange();
  }

  private drop(id: string, change: Partial<SenderState> = {}) {
    this.set({ operations: this.state.operations.filter((operation) => operation.id !== id), ...change });
  }

  /** False when the phone could not write it: the older record stays, and the next opening finds the same answer again. */
  private async replace(next: Operation): Promise<boolean> {
    const isNewRefusal = next.state === 'REFUSED' && this.find(next.id)?.state !== 'REFUSED';
    const isWritten = await this.options.store.update(next);
    this.set({ operations: this.state.operations.map((operation) => (operation.id === next.id ? next : operation)) });
    if (isNewRefusal && !this.isStopped) this.options.onRefused();
    return isWritten;
  }

  private async confirm(operation: Operation, answer: ActionAnswer | null) {
    // If it cannot be removed, the next opening asks again and hears the same.
    await this.options.store.remove(operation);
    this.drop(operation.id, { confirmed: new Set([...this.state.confirmed, operation.id]) });
    if (!this.isStopped) this.options.onConfirmed(operation, answer);
  }

  private async trySend(id: string) {
    const current = this.find(id);
    if (!current || this.isStopped) return;
    const attempt = sending(current, this.options.now());
    const isWritten = await this.replace(attempt);
    // The phone would still say "not sent" about something that may have been recorded: so it is not sent.
    if (!isWritten && current.state === 'NOT_SENT') {
      const error = new ApiError('STORAGE_ERROR');
      this.set({ operations: this.state.operations.map((operation) => (operation.id === id ? { ...current, problem: { code: error.code, message: Strings.record.notSaved } } : operation)) });
      return;
    }
    // Signed out while that was being written: this rider's update must not go out as someone else's.
    if (this.isStopped) return;
    try {
      const answer = await this.options.api.act(requestOf(attempt));
      await this.confirm(attempt, answer);
    } catch (error) {
      await this.replace(afterError(attempt, toApiError(error)));
    }
  }

  private enqueue(id: string, run: () => Promise<void>, { first = false } = {}): Promise<void> {
    if (this.isStopped) return Promise.resolve();
    return new Promise((done) => {
      const job = { id, run, done };
      if (first) this.jobs.unshift(job);
      else this.jobs.push(job);
      void this.work();
    });
  }

  private async work() {
    if (this.isWorking) return;
    this.isWorking = true;
    for (let job = this.jobs.shift(); job && !this.isStopped; job = this.jobs.shift()) {
      this.set({ busy: new Set([job.id]) });
      try {
        await job.run();
      } finally {
        this.set({ busy: new Set() });
        job.done();
      }
    }
    this.isWorking = false;
    this.schedule();
  }

  /** Plans the next repeat that is due by itself. */
  private schedule() {
    this.cancelTimer?.();
    this.cancelTimer = null;
    if (this.isStopped || this.isWorking || !this.canRepeat || this.state.status !== 'ready') return;
    const now = this.options.now();
    let next: { id: string; at: number } | null = null;
    for (const operation of this.state.operations) {
      const at = nextTryAt(operation, now);
      if (at !== null && (next === null || at < next.at)) next = { id: operation.id, at };
    }
    if (!next) return;
    const { id, at } = next;
    this.cancelTimer = this.options.later(() => {
      this.cancelTimer = null;
      void this.enqueue(id, async () => {
        if (this.canRepeat && this.find(id)?.state === 'UNCONFIRMED') await this.trySend(id);
      });
    }, Math.max(0, at - now));
  }
}
