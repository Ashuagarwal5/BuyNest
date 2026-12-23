/**
 * Keeps the wishlist on this phone and the one in the customer's account the same. No React here, so the
 * rules can be tested on their own.
 *
 * Hearts change on the phone at once. While somebody is signed in, or their sign-in ended by itself, every
 * change is also noted in `changes` until the server has it. So a change made without a connection is not lost:
 * it is sent the next time the phone reaches the shop.
 */

// Relative, not '@/': the backend's tests import this file.
import { type ApiError, toApiError } from '../../services/api/api-error';

/** The most products a wishlist holds, on the phone and in the account. */
export const MAX_WISHLIST_ITEMS = 100;

export type WishlistChange = { id: string; saved: boolean };

export type WishlistState = {
  /** The account this list belongs to; null while it was only ever kept on this phone. */
  owner: string | null;
  /** Saved product ids, newest first. */
  ids: string[];
  /** Not in the account yet, oldest first, at most one per product. */
  changes: WishlistChange[];
};

export const emptyWishlist: WishlistState = { owner: null, ids: [], changes: [] };

const withChange = (ids: string[], { id, saved }: WishlistChange): string[] =>
  saved ? (ids.includes(id) ? ids : [id, ...ids]) : ids.filter((entry) => entry !== id);

/** The state after a heart was tapped. `note` when the change also has to reach an account. */
export function changeWishlist(state: WishlistState, change: WishlistChange, note: boolean): WishlistState {
  return {
    ...state,
    ids: withChange(state.ids, change),
    changes: note ? [...state.changes.filter((entry) => entry.id !== change.id), change] : state.changes,
  };
}

/** The account's list, with what the server does not know yet on top. */
const withServerList = (state: WishlistState, owner: string, ids: string[]): WishlistState => ({
  owner,
  ids: state.changes.reduce(withChange, ids),
  changes: state.changes,
});

/** The account's wishlist on the server. Each call resolves with the whole list, newest first. */
export type WishlistServer = {
  load: () => Promise<string[]>;
  /** Adds these to the account. Unknown products and those over the limit are skipped, not refused. */
  merge: (ids: string[]) => Promise<string[]>;
  save: (id: string) => Promise<string[]>;
  remove: (id: string) => Promise<string[]>;
};

export type WishlistStore = {
  get: () => WishlistState;
  set: (state: WishlistState) => void;
  /** False once this sign-in is over or the screen is gone: a late answer must not touch the list any more. */
  isCurrent: () => boolean;
};

/** The server understood and said no; anything else (no signal, server trouble, a pause) is tried again later. */
const isRefusal = (error: ApiError) =>
  error.code === 'WISHLIST_FULL' || error.code === 'PRODUCT_NOT_FOUND' || error.code === 'VALIDATION_ERROR';

/**
 * Brings the phone and the account together:
 *  - saved before signing in: added to the account;
 *  - this account's list: what changed meanwhile is sent, then the account's list is taken;
 *  - somebody else's list (their sign-in ended by itself): dropped, never mixed in.
 * Resolves with why it stopped early, or null. The phone's list keeps working in every case.
 */
export async function syncWishlist(
  accountId: string,
  server: WishlistServer,
  store: WishlistStore,
  onRefused: (error: ApiError, change: WishlistChange) => void
): Promise<ApiError | null> {
  try {
    const before = store.get();
    let isFresh = false;
    if (before.owner !== null && before.owner !== accountId) store.set({ ...emptyWishlist, owner: accountId });
    if (before.owner === null && before.ids.length > 0) {
      // The whole list goes, so earlier notes say nothing new; what is tapped from here on is noted again.
      store.set({ ...before, changes: [] });
      const ids = await server.merge(before.ids);
      if (!store.isCurrent()) return null;
      store.set(withServerList(store.get(), accountId, ids));
      isFresh = true;
    }

    for (let change = store.get().changes[0]; change; change = store.get().changes[0]) {
      let ids: string[] | null = null;
      let refused: ApiError | null = null;
      try {
        ids = await (change.saved ? server.save(change.id) : server.remove(change.id));
      } catch (error) {
        refused = toApiError(error);
        if (!isRefusal(refused)) throw refused;
      }
      if (!store.isCurrent()) return null;
      const state = store.get();
      // Tapped again meanwhile: the newer change stays and is sent next.
      const isLatest = state.changes.includes(change);
      const rest = { ...state, changes: state.changes.filter((entry) => entry !== change) };
      if (ids) {
        store.set(withServerList(rest, accountId, ids));
        isFresh = true;
      } else if (refused) {
        store.set(isLatest ? { ...rest, ids: withChange(rest.ids, { id: change.id, saved: !change.saved }) } : rest);
        if (isLatest) onRefused(refused, change);
      }
    }

    if (!isFresh) {
      const ids = await server.load();
      if (!store.isCurrent()) return null;
      store.set(withServerList(store.get(), accountId, ids));
    }
    return null;
  } catch (error) {
    return toApiError(error);
  }
}

/** What the phone has stored. Older versions kept only the ids; anything unreadable counts as an empty wishlist. */
export function parseWishlist(value: unknown): WishlistState {
  const texts = (list: unknown): string[] =>
    Array.isArray(list) ? [...new Set(list.filter((entry): entry is string => typeof entry === 'string' && entry !== ''))] : [];
  if (Array.isArray(value)) return { ...emptyWishlist, ids: texts(value).slice(0, MAX_WISHLIST_ITEMS) };
  if (typeof value !== 'object' || value === null) return emptyWishlist;
  const { owner, ids, changes } = value as Record<string, unknown>;
  return {
    owner: typeof owner === 'string' && owner !== '' ? owner : null,
    ids: texts(ids).slice(0, MAX_WISHLIST_ITEMS),
    changes: Array.isArray(changes)
      ? changes.filter((entry): entry is WishlistChange =>
          typeof entry === 'object' && entry !== null && typeof entry.id === 'string' && typeof entry.saved === 'boolean')
      : [],
  };
}
