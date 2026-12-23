/**
 * How updates are kept in the phone's secure store (plan section 4.5): one record per update, an index per rider, and
 * a list of riders. The index entry is written before the record and removed after it, so a record can never exist
 * outside its index. An index entry without a record was interrupted while being saved, so it was never sent.
 *
 * Something that cannot be read is never treated as absent: loading then fails as a whole, nothing is deleted, and no
 * new update can be saved (or sent). Every change goes through one queue, so two can never overwrite each other.
 *
 * Plain TypeScript with relative imports only: the backend's tests run this with a store that fails on purpose.
 */
import { isExpired, type Operation, parseOperation, restored } from './operation-model';

/** `get` gives null for an absent key and rejects when the store cannot be read. */
export type KeyValueStore = {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
};

export const MAX_OPERATIONS = 20;

const RIDERS_KEY = 'doorkart-rider.updates.riders';
const indexKey = (riderId: string) => `doorkart-rider.updates.of.${riderId}`;
const recordKey = (id: string) => `doorkart-rider.update.${id}`;

export type LoadResult =
  /** `othersCount`: updates other riders left on this phone. Only counted; never opened, shown or sent. */
  | { ok: true; operations: Operation[]; othersCount: number }
  | { ok: false };

export type CreateResult = 'SAVED' | 'FULL' | 'FAILED';

function parseList(raw: string | null): string[] {
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) throw new Error('unreadable list');
  return value as string[];
}

export class OperationStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: KeyValueStore) {}

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private readList = async (key: string) => parseList(await this.store.get(key));
  private writeList = (key: string, list: string[]) => this.store.set(key, JSON.stringify(list));

  load(riderId: string, now: number): Promise<LoadResult> {
    return this.inTurn(async () => {
      try {
        const ids = await this.readList(indexKey(riderId));
        const operations: Operation[] = [];
        const kept: string[] = [];
        for (const id of ids) {
          const raw = await this.store.get(recordKey(id));
          if (raw === null) continue;
          const operation = parseOperation(JSON.parse(raw));
          if (!operation || operation.id !== id || operation.riderId !== riderId) return { ok: false };
          if (isExpired(operation, now)) {
            await this.store.remove(recordKey(id));
            continue;
          }
          kept.push(id);
          operations.push(restored(operation));
        }
        if (kept.length !== ids.length) await this.writeList(indexKey(riderId), kept);
        let othersCount = 0;
        for (const other of await this.readList(RIDERS_KEY)) {
          if (other !== riderId) othersCount += (await this.readList(indexKey(other))).length;
        }
        return { ok: true, operations, othersCount };
      } catch {
        return { ok: false };
      }
    });
  }

  /** Index first, then the record. Only 'SAVED' may be sent. */
  create(operation: Operation): Promise<CreateResult> {
    return this.inTurn(async () => {
      try {
        const riders = await this.readList(RIDERS_KEY);
        const ids = await this.readList(indexKey(operation.riderId));
        if (ids.length >= MAX_OPERATIONS) return 'FULL';
        if (!riders.includes(operation.riderId)) await this.writeList(RIDERS_KEY, [...riders, operation.riderId]);
        await this.writeList(indexKey(operation.riderId), [...ids, operation.id]);
        await this.store.set(recordKey(operation.id), JSON.stringify(operation));
        return 'SAVED';
      } catch {
        return 'FAILED';
      }
    });
  }

  /**
   * Rewrites one record. False when it could not be written; the older record is then still there. One that was
   * removed meanwhile stays removed: a late answer must not bring back a record outside its index.
   */
  update(operation: Operation): Promise<boolean> {
    return this.inTurn(async () => {
      try {
        const ids = await this.readList(indexKey(operation.riderId));
        if (ids.includes(operation.id)) await this.store.set(recordKey(operation.id), JSON.stringify(operation));
        return true;
      } catch {
        return false;
      }
    });
  }

  /** The record first, then its index entry. If that is interrupted, the next load tidies up. */
  remove(operation: Pick<Operation, 'id' | 'riderId'>): Promise<boolean> {
    return this.inTurn(async () => {
      try {
        await this.store.remove(recordKey(operation.id));
        const ids = await this.readList(indexKey(operation.riderId));
        await this.writeList(indexKey(operation.riderId), ids.filter((id) => id !== operation.id));
        return true;
      } catch {
        return false;
      }
    });
  }
}
