import { cartProductKey, cartRemainingPacks, selectProductPack } from './product-pack';
import { fingerprintCartItems } from './cart-fingerprint';
import { startingQuantity } from './minimum-quantity';
import type { Product } from '../../types/catalog';

/**
 * A cart line keeps the product as the server last described it. That snapshot is only
 * for showing the cart; it can be stale, and the server re-prices and re-checks stock
 * when the order is placed.
 */
export type CartEntry = {
  product: Product;
  quantity: number;
};

export type CartState = {
  entries: CartEntry[];
};

export type CartAction =
  | { type: 'add'; product: Product; quantity: number }
  | { type: 'setQuantity'; productId: string; quantity: number }
  | { type: 'remove'; productId: string }
  | { type: 'clear' }
  /** Clears the cart only if it still holds exactly what `fingerprint` describes. */
  | { type: 'clearIfMatches'; fingerprint: string }
  | { type: 'hydrate'; entries: CartEntry[] }
  /** Fresh server data for products in the cart; `unavailableIds` no longer exist or are inactive. */
  | { type: 'sync'; products: Product[]; unavailableIds: string[] };

export const initialCartState: CartState = { entries: [] };

function withoutEntry(state: CartState, productId: string): CartState {
  return { entries: state.entries.filter((entry) => cartProductKey(entry.product) !== productId) };
}

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add': {
      const { product } = action;
      const current = getEntryQuantity(state, cartProductKey(product));
      const remaining = cartRemainingPacks(product, state.entries);
      // A new line starts at the product's minimum order quantity (with its other lines counted), never below.
      // If even that many are not available, nothing is added: a line below the minimum could not be ordered.
      // Above the minimum, a request for more than is left is trimmed to what is left, as before.
      const start = current === 0 ? startingQuantity(product, state.entries) : 0;
      if (start > remaining) {
        return state;
      }
      const requested = Math.max(action.quantity, start);
      // Never above the stock the server last reported for this product.
      const quantity = current + Math.min(Math.max(requested, 0), remaining);
      if (quantity <= 0) {
        return state;
      }
      if (current === 0) {
        return { entries: [...state.entries, { product, quantity }] };
      }
      return {
        entries: state.entries.map((entry) =>
          cartProductKey(entry.product) === cartProductKey(product) ? { product, quantity } : entry
        ),
      };
    }
    case 'setQuantity': {
      const entry = state.entries.find((candidate) => cartProductKey(candidate.product) === action.productId);
      if (!entry) {
        return state;
      }
      const quantity = Math.min(action.quantity, cartRemainingPacks(entry.product, state.entries.filter(candidate => candidate !== entry)));
      if (quantity <= 0) {
        return withoutEntry(state, action.productId);
      }
      return {
        entries: state.entries.map((candidate) =>
          candidate === entry ? { ...candidate, quantity } : candidate
        ),
      };
    }
    case 'remove':
      return withoutEntry(state, action.productId);
    case 'clear':
      return initialCartState;
    case 'clearIfMatches': {
      // Decided against the cart as it is NOW, not as it was when the order was sent: the
      // customer may have changed it since, and a newer cart must never be erased.
      const current = fingerprintCartItems(
        state.entries.map((entry) => ({ productId: entry.product.id, variantId: entry.product.variantId, quantity: entry.quantity }))
      );
      return current === action.fingerprint ? initialCartState : state;
    }
    case 'hydrate': {
      // Anything added while storage was still loading wins over the saved copy.
      const current = new Set(state.entries.map((entry) => cartProductKey(entry.product)));
      const restored = action.entries.filter((entry) => !current.has(cartProductKey(entry.product)));
      return restored.length === 0 ? state : { entries: [...restored, ...state.entries] };
    }
    case 'sync': {
      const fresh = new Map(action.products.map((product) => [product.id, product]));
      const unavailable = new Set(action.unavailableIds);
      return {
        // Quantities are left alone: the cart shows what needs attention instead of
        // silently changing what the customer chose.
        entries: state.entries.map((entry) => {
          if (unavailable.has(entry.product.id)) {
            return { ...entry, product: { ...entry.product, stockQuantity: 0 } };
          }
          const product = fresh.get(entry.product.id);
          return product ? { ...entry, product: selectProductPack(product, entry.product.variantId) } : entry;
        }),
      };
    }
  }
}

export function getEntryQuantity(state: CartState, productId: string): number {
  return state.entries.find((entry) => cartProductKey(entry.product) === productId)?.quantity ?? 0;
}
