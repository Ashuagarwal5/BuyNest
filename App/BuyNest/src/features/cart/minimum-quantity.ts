import type { Product } from '../../types/catalog';

/**
 * A product's minimum order quantity in the cart. The server checks the same rule when the order is placed
 * (Backend src/modules/catalog/minimum-quantity.ts); this copy only guides the customer.
 *
 * - Counted in pieces per product across all its cart lines: a plain line counts its quantity, a pack line counts
 *   quantity x unitsPerPack. A combo counts combo units toward its own minimum.
 * - Older servers and carts saved before this existed have no minimum: it is then 1.
 */
type Entry = { product: Product; quantity: number };

export function minimumOf(product: Product): number {
  const value = product.minOrderQuantity;
  return value !== undefined && Number.isInteger(value) && value > 1 ? value : 1;
}

/** Pieces one unit of this cart line holds. */
export function piecesPerUnit(product: Product): number {
  return product.kind === 'COMBO' ? 1 : Math.max(product.unitsPerPack ?? 1, 1);
}

function sameLine(a: Product, b: Product): boolean {
  return a.id === b.id && (a.variantId ?? null) === (b.variantId ?? null);
}

/** Pieces of `product` (all its packs together) in the cart, leaving out the line for `product` itself if asked. */
export function piecesInCart(product: Product, entries: Entry[], excludeOwnLine = false): number {
  return entries
    .filter((entry) => entry.product.id === product.id && !(excludeOwnLine && sameLine(entry.product, product)))
    .reduce((sum, entry) => sum + entry.quantity * piecesPerUnit(entry.product), 0);
}

/**
 * The quantity this line starts at: enough units to reach the minimum together with the product's other lines,
 * and at least 1. With a minimum of 3: 3 single pieces; for a pack of 5, 1 pack.
 */
export function startingQuantity(product: Product, entries: Entry[]): number {
  const missing = minimumOf(product) - piecesInCart(product, entries, true);
  return Math.max(1, Math.ceil(missing / piecesPerUnit(product)));
}

/** True when taking one unit off this line would leave the product below its minimum, so "−" removes the line. */
export function decreaseRemovesLine(product: Product, entries: Entry[]): boolean {
  const line = entries.find((entry) => sameLine(entry.product, product));
  if (!line || line.quantity <= 1) return true;
  return piecesInCart(product, entries) - piecesPerUnit(product) < minimumOf(product);
}

/** Pieces of the product that can be ordered now (for a pack line, the loose stock behind it). */
export function availablePieces(product: Product): number {
  return product.kind === 'COMBO' ? product.stockQuantity : (product.physicalStockQuantity ?? product.stockQuantity);
}

/** False when fewer than the minimum can be ordered, so the product counts as out of stock. */
export function canMeetMinimum(product: Product): boolean {
  return product.stockQuantity > 0 && availablePieces(product) >= minimumOf(product);
}

/** "Minimum order: 3 pieces" (or combos), or null when there is no minimum. */
export function describeMinimum(product: Product): string | null {
  const minimum = minimumOf(product);
  if (minimum <= 1) return null;
  return `Minimum order: ${minimum} ${product.kind === 'COMBO' ? 'combos' : 'pieces'}`;
}

/** Why the cart cannot be ordered as it stands for this product's minimum, or null. Quantities are never raised for the customer. */
export function minimumIssue(product: Product, entries: Entry[]): string | null {
  const minimum = minimumOf(product);
  const pieces = piecesInCart(product, entries);
  if (pieces >= minimum) return null;
  const unit = product.kind === 'COMBO' ? 'combos' : 'pieces';
  return `Minimum order is ${minimum} ${unit}. Add ${minimum - pieces} more.`;
}
