import { randomUUID } from 'node:crypto';

import type { OrderStatus, ReturnCustomerReason, ReturnGoodsStage } from '../../generated/prisma/client.js';
import { conflict, forbidden, unprocessable } from '../../lib/errors.js';
import { prisma, type TransactionClient } from '../../lib/prisma.js';
import { shopDateRange } from '../../lib/time.js';
import type { AdminContext } from '../admin/auth/session.js';
import { physicalLines } from '../catalog/product-offers.js';
import { addStatusHistory, releaseReservations, reverseSale } from '../orders/order-lifecycle.js';
import { generateTrackingToken, hashTrackingToken, issueOrderNumber } from '../orders/order-number.js';
import { recordSecurityEvent } from '../security/audit.service.js';
import { codeRuleForNewTrip, retireVerifications } from '../delivery/delivery-verification.service.js';
import { emitReturnEvents } from '../notifications/emitters.js';
import { EVENT_KEYS } from '../notifications/events.js';
import {
  CLOSED_WITHOUT_RETURN, completeCaseIfDone, deliveryRefunded, fail, fingerprint, GOODS_WITH_CUSTOMER, hasOpenCase, moneySummary, purchasedLines, quoteChainRefund,
  recordReturnEvent, staffActor,
  type CaseRow, type OrderRow, type PurchasedLine,
} from './return-cases.js';

/**
 * Replacing a faulty item. The case (kind REPLACEMENT) stays on the order first bought; approving it creates a second
 * order (Order.kind REPLACEMENT) at Rs 0 that is packed and delivered like any other. The original order, its bill and
 * its payments never change.
 *
 * Every function that changes something is called with the original order locked (lockOrder, or lockOrderForChange in
 * order-lifecycle.ts), then locks the replacement order: always in that order, so two actions cannot block each other.
 *
 * The faulty item is collected either first (PICKUP_FIRST) or in the same visit (SWAP). A swap is one status change of
 * the replacement order that also moves the case: DELIVERED with the old item collected, or DELIVERY_FAILED with only
 * the old item collected. After that second one, or if the customer brought the item in, a plain delivery is left.
 *
 * Stock: a replacement only ever holds real, free stock, unlike a sale, which may go below zero on backorder. Without
 * it the order is `awaitingStock`: it holds nothing, so it cannot be packed, and cancelling it releases nothing.
 */

/** After this many replacements of one unit, only a super admin may allow another. */
export const MAX_REPLACEMENTS = 2;

/** What can be wrong with goods to replace. A change of mind is a return. */
export const FAULT_REASONS = ['DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'MISSING_PARTS', 'OTHER'] as const satisfies readonly ReturnCustomerReason[];

/** The replacement has not left the shop, or is back there: it can still be stopped. */
const STOPPABLE: readonly OrderStatus[] = ['CONFIRMED', 'PACKED', 'DELIVERY_FAILED'];

const linesSelect = { productId: true, quantity: true, components: { select: { productId: true, unitsPerPack: true } } } as const;

/** Checks before a replacement is asked for or approved: paid for, and one line per product. */
export function assertReplaceable(order: OrderRow, lines: readonly PurchasedLine[], items: readonly { orderItemId: string }[]) {
  if (order.paymentStatus !== 'COLLECTED' || order.amountPaidPaise < order.grandTotalPaise) {
    throw unprocessable('REPLACEMENT_NOT_ELIGIBLE', 'This order is not fully paid yet. Record the payment first, then replace the item.');
  }
  const products = new Set<string>();
  for (const item of items) {
    const line = lines.find((candidate) => candidate.id === item.orderItemId)!;
    const key = `${line.productId}|${line.variantId ?? ''}`;
    if (products.has(key)) {
      throw unprocessable('REPLACEMENT_NOT_ELIGIBLE', `${line.productName} is listed twice: as bought and as already replaced. Replace them one after the other.`, { orderItemId: line.id });
    }
    products.add(key);
  }
}

/** What one unit costs the shop now, by the goods inside it. Null when any of those costs is not filled in. */
async function unitCosts(tx: TransactionClient, lines: readonly PurchasedLine[]) {
  const contents = (line: PurchasedLine) => (line.components.length ? line.components : [{ productId: line.productId, unitsPerPack: 1 }]);
  const products = await tx.product.findMany({
    where: { id: { in: lines.flatMap((line) => contents(line).map((part) => part.productId)) } },
    select: { id: true, procurementCostPaise: true },
  });
  const costs = new Map(products.map((product) => [product.id, product.procurementCostPaise]));
  return new Map(lines.map((line) => {
    const parts = contents(line).map((part) => ({ cost: costs.get(part.productId) ?? null, units: part.unitsPerPack }));
    return [line.id, parts.some((part) => part.cost === null) ? null : parts.reduce((sum, part) => sum + part.cost! * part.units, 0)];
  }));
}

/**
 * Holds real stock for every line, or nothing at all. Whether the product is still on sale does not matter, and
 * backorders do not count as stock. Products are locked in id order, like checkout.
 */
async function holdRealStock(tx: TransactionClient, orderId: string, items: Parameters<typeof physicalLines>[0], adminId: string): Promise<boolean> {
  const needed = physicalLines(items);
  for (const line of needed) await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${line.productId} FOR UPDATE`;
  const products = await tx.product.findMany({ where: { id: { in: needed.map((line) => line.productId) } }, select: { id: true, stockQuantity: true, reservedQuantity: true } });
  const free = new Map(products.map((product) => [product.id, product.stockQuantity - product.reservedQuantity]));
  if (needed.some((line) => (free.get(line.productId) ?? 0) < line.quantity)) return false;
  for (const line of needed) await tx.product.update({ where: { id: line.productId }, data: { reservedQuantity: { increment: line.quantity } } });
  await tx.inventoryTransaction.createMany({
    data: needed.map((line) => ({ productId: line.productId, orderId, type: 'RESERVE' as const, quantity: line.quantity, adminUserId: adminId, note: 'Held for a replacement' })),
  });
  return true;
}

/**
 * Creates the Rs 0 replacement order for an approved case: the original address and purchase terms, the contents that
 * were bought, and stock if there is any. It starts as CONFIRMED (the shop decided it), so nothing that happens to an
 * order waiting for confirmation applies. Returns whether it waits for stock.
 */
export async function createReplacementOrder(tx: TransactionClient, row: CaseRow, order: OrderRow, admin: AdminContext) {
  const lines = await purchasedLines(tx, order.id);
  assertReplaceable(order, lines, row.items);
  const chosen = row.items.map((item) => ({ item, line: lines.find((line) => line.id === item.orderItemId)! }));
  const generation = Math.max(...chosen.map(({ line }) => line.replacementGeneration)) + 1;
  if (generation > MAX_REPLACEMENTS) {
    if (admin.role !== 'SUPER_ADMIN') {
      throw forbidden(`This item was already replaced ${MAX_REPLACEMENTS} times. Only a super admin can replace it again. You can offer a refund instead.`);
    }
    await recordSecurityEvent(tx, {
      action: 'REPLACEMENT_LIMIT_OVERRIDDEN', actor: admin, target: { id: order.id, name: order.orderNumber }, details: { replacementNumber: generation },
    });
  }
  const costs = await unitCosts(tx, chosen.map(({ line }) => line));
  const from = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
  const now = new Date();
  const created = await tx.order.create({
    data: {
      orderNumber: await issueOrderNumber(tx, now),
      kind: 'REPLACEMENT', replacementCaseId: row.id,
      // Nobody holds this token: the customer reaches a replacement through their account or the original order.
      clientRequestId: randomUUID(), trackingTokenHash: hashTrackingToken(generateTrackingToken()),
      customerId: from.customerId, accountId: from.accountId, customerName: from.customerName, customerPhone: from.customerPhone,
      addressLine1: from.addressLine1, addressLine2: from.addressLine2, landmark: from.landmark, area: from.area, city: from.city,
      pincode: from.pincode, state: from.state, deliveryInstructions: from.deliveryInstructions,
      latitude: from.latitude, longitude: from.longitude, deliveryAreaId: from.deliveryAreaId,
      subtotalPaise: 0, deliveryChargePaise: 0, discountPaise: 0, grandTotalPaise: 0,
      paymentMethod: from.paymentMethod, paymentStatus: 'COLLECTED', orderStatus: 'CONFIRMED',
      items: { create: chosen.map(({ item, line }) => ({
        productId: line.productId, variantId: line.variantId, packLabel: line.packLabel, productName: line.productName, sku: line.sku, productImage: line.productImage,
        unitPricePaise: 0, quantity: item.quantity, lineTotalPaise: 0,
        isReturnable: line.isReturnable, returnWindowDays: line.returnWindowDays, openBoxPromised: line.openBoxPromised,
        isReplaceable: line.isReplaceable, replacementWindowDays: line.replacementWindowDays,
        replacesOrderItemId: line.id, rootOrderItemId: line.rootOrderItemId ?? line.id, replacementGeneration: line.replacementGeneration + 1,
        unitCostPaise: costs.get(line.id) ?? null,
        components: { create: line.components.map(({ productId, productName, sku, unitsPerPack }) => ({ productId, productName, sku, unitsPerPack })) },
      })) },
    },
    include: { items: { select: linesSelect } },
  });
  await addStatusHistory(tx, created.id, 'CONFIRMED', `Replacement for order ${order.orderNumber}`, admin.id);
  const held = await holdRealStock(tx, created.id, created.items, admin.id);
  if (!held) await tx.order.update({ where: { id: created.id }, data: { awaitingStock: true } });
  return { orderId: created.id, orderNumber: created.orderNumber, awaitingStock: !held };
}

/** The case's replacement order that is not cancelled, locked. Null before approval. */
async function lockReplacement(tx: TransactionClient, caseId: string) {
  const found = await tx.order.findFirst({ where: { replacementCaseId: caseId, orderStatus: { not: 'CANCELLED' } }, select: { id: true } });
  if (!found) return null;
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${found.id} FOR UPDATE`;
  return tx.order.findUniqueOrThrow({
    where: { id: found.id },
    select: { id: true, orderNumber: true, orderStatus: true, awaitingStock: true, goodsNeedChecking: true, items: { select: linesSelect } },
  });
}
type Replacement = NonNullable<Awaited<ReturnType<typeof lockReplacement>>>;

/**
 * Whether the customer can still have a refund instead: the case is open and its replacement is at the shop, with no
 * refused goods left to check. The same two rules as `assertStoppable`, for showing the offer.
 */
export function refundStillPossible(row: Pick<CaseRow, 'kind' | 'status' | 'replacementOrders'>) {
  if (row.kind !== 'REPLACEMENT' || (row.status !== 'REQUESTED' && row.status !== 'APPROVED')) return false;
  return row.replacementOrders.every((order) => order.orderStatus === 'CANCELLED' || (STOPPABLE.includes(order.orderStatus) && !order.goodsNeedChecking));
}

function assertStoppable(replacement: Replacement) {
  if (!STOPPABLE.includes(replacement.orderStatus)) {
    throw fail(replacement.orderStatus === 'DELIVERED' ? 'The replacement has already been delivered.' : 'The replacement is on its way. Wait until it is delivered or comes back.');
  }
  if (replacement.goodsNeedChecking) {
    throw conflict('GOODS_NEED_CHECKING', `The customer refused the goods of ${replacement.orderNumber}. Check them on that order first.`);
  }
}

/** Who changed something: a staff member, or null for the customer in the app. */
type By = { id: string } | null;

/** Stops a replacement that is still at the shop, releasing the stock it holds (none while it waits for stock). */
export async function cancelReplacementOrder(tx: TransactionClient, caseId: string, note: string, by: By) {
  const replacement = await lockReplacement(tx, caseId);
  if (!replacement) return;
  assertStoppable(replacement);
  await tx.order.update({ where: { id: replacement.id }, data: { orderStatus: 'CANCELLED', cancelledAt: new Date() } });
  if (!replacement.awaitingStock) await releaseReservations(tx, replacement.id, replacement.items, by?.id);
  await retireVerifications(tx, [replacement.id]);
  await addStatusHistory(tx, replacement.id, 'CANCELLED', note, by?.id);
}

/** "Reserve now": holds stock for a waiting replacement, or changes nothing and says it is still short. */
export async function reserveReplacement(tx: TransactionClient, caseId: string, admin: AdminContext) {
  const replacement = await lockReplacement(tx, caseId);
  if (!replacement?.awaitingStock) throw fail('This replacement is not waiting for stock.');
  if (!(await holdRealStock(tx, replacement.id, replacement.items, admin.id))) {
    throw conflict('AWAITING_STOCK', 'There is not enough free stock for this replacement yet. Add the received stock in Inventory first.');
  }
  await tx.order.update({ where: { id: replacement.id }, data: { awaitingStock: false } });
}

/** Gives the held stock back and waits for more, for example when the last one on the shelf turns out damaged. */
export async function waitForStock(tx: TransactionClient, caseId: string, admin: AdminContext) {
  const replacement = await lockReplacement(tx, caseId);
  if (!replacement || replacement.awaitingStock) throw fail('This replacement holds no stock.');
  assertStoppable(replacement);
  if (replacement.orderStatus === 'PACKED') throw fail('This replacement is already packed.');
  await releaseReservations(tx, replacement.id, replacement.items, admin.id);
  await tx.order.update({ where: { id: replacement.id }, data: { awaitingStock: true } });
}

/** What the customer gets back if they take a refund instead. Refused once the replacement has left the shop. */
export async function quoteInsteadOfReplacement(tx: TransactionClient, row: CaseRow, order: OrderRow) {
  if (row.kind !== 'REPLACEMENT' || !['REQUESTED', 'APPROVED'].includes(row.status)) throw fail('Only an open replacement can become a refund.');
  const replacement = await lockReplacement(tx, row.id);
  if (replacement) assertStoppable(replacement);
  const summary = await moneySummary(tx, order);
  const quote = quoteChainRefund(order, await purchasedLines(tx, order.id), row.items, {
    refundedPaise: summary.completedRefundPaise + summary.approvedAwaitingPaise, delivery: await deliveryRefunded(tx, order.id),
  });
  if (quote.refundPaise <= 0) throw unprocessable('NOTHING_TO_REFUND', 'There is nothing left to refund for these items.');
  return quote;
}

/**
 * Turns a replacement into an ordinary return with a refund, with the customer's recorded agreement: the replacement
 * order is cancelled and the same case continues, so collecting, checking and paying work as for every other return.
 */
export async function convertToRefund(tx: TransactionClient, row: CaseRow, order: OrderRow, agreed: { by: 'APP' | 'PHONE'; name: string; amountPaise: number }, by: By) {
  const quote = await quoteInsteadOfReplacement(tx, row, order);
  if (quote.refundPaise !== agreed.amountPaise) {
    throw fail(`The refund is now Rs ${(quote.refundPaise / 100).toFixed(2)}. Refresh, tell the customer the new amount and try again.`);
  }
  await cancelReplacementOrder(tx, row.id, 'Refund instead of a replacement', by);
  const now = new Date();
  await tx.returnCase.update({
    where: { id: row.id },
    data: {
      kind: 'RETURN_REFUND', status: 'APPROVED', approvedAt: row.approvedAt ?? now, convertedAt: now,
      requestedAmountPaise: quote.refundPaise, approvedAmountPaise: quote.refundPaise, deliveryRefundPaise: quote.deliveryPaise,
      refundAgreedBy: agreed.by, refundAgreedByName: agreed.name,
    },
  });
  return quote;
}

type SwapCase = { kind?: string; replacementMode: string | null; goodsStage: ReturnGoodsStage };
type StatusGuard = { kind: string; awaitingStock: boolean; replacementCase: (SwapCase & { receivedAt: Date | null }) | null };

/** Whether the faulty item is still to be collected in the same visit that brings the replacement. */
export const swapPending = (row: SwapCase | null) =>
  row?.replacementMode === 'SWAP' && (row.kind ?? 'REPLACEMENT') === 'REPLACEMENT' && (GOODS_WITH_CUSTOMER as readonly string[]).includes(row.goodsStage);

/** A swap collects the faulty item with the delivery, so its case has no pickup of its own. */
export function refuseSwapPickup(row: SwapCase) {
  if (swapPending(row)) throw fail('This is a swap: the faulty item is collected when the replacement is handed over, so it needs no pickup of its own.');
}

/**
 * Why a replacement cannot go to `to` yet, or null. A replacement is only ever cancelled through its case.
 * `oldItemCollected`: the faulty item was collected in this same visit.
 */
export function replacementBlock(order: StatusGuard, to: OrderStatus, oldItemCollected = false) {
  if (oldItemCollected && !(order.kind === 'REPLACEMENT' && swapPending(order.replacementCase))) {
    return conflict('RETURN_CONFLICT', 'There is no faulty item to collect with this order. Refresh to see where it stands.');
  }
  if (order.kind !== 'REPLACEMENT') return null;
  if (to === 'DELIVERED' && !oldItemCollected && swapPending(order.replacementCase)) {
    return conflict('SWAP_REQUIRED', 'This is a swap. Collect the faulty item, hand over the new one, and record it as "Swap completed".');
  }
  if (to === 'CANCELLED') {
    return conflict('INVALID_ORDER_TRANSITION', 'This is a replacement. To stop it, open the original order and reject the replacement or agree a refund.');
  }
  if (to !== 'PACKED' && to !== 'OUT_FOR_DELIVERY') return null;
  if (order.awaitingStock) return conflict('AWAITING_STOCK', 'This replacement is waiting for stock. Reserve stock for it on the original order first.');
  if (order.replacementCase?.replacementMode === 'PICKUP_FIRST' && !order.replacementCase.receivedAt) {
    return conflict('RETURN_CONFLICT', 'Collect the faulty item and check it at the shop before sending this replacement.');
  }
  return null;
}

type DoorReplacement = { id: string; orderNumber: string; replacementCaseId: string };
/** The case's own entry for a status change of the replacement order (the row that also keeps the rider's request key). */
export const doorEventId = (historyId: string) => `delivered:${historyId}`;

/**
 * The replacement was handed over: written on its case, which closes once the faulty item is checked too. With
 * `collectedBy` the faulty item was collected in the same visit (a swap); it is now on its way to the shop.
 */
export async function recordReplacementDelivered(tx: TransactionClient, replacement: DoorReplacement, historyId: string, admin: AdminContext, collectedBy: string | null = null) {
  const now = new Date();
  const requestId = doorEventId(historyId);
  const action = collectedBy === null ? 'REPLACEMENT_DELIVERED' : 'SWAP_COMPLETED';
  const hash = fingerprint({ action, orderId: replacement.id });
  await tx.returnCase.update({
    where: { id: replacement.replacementCaseId },
    data: { replacedAt: now, ...(collectedBy === null ? {} : { goodsStage: 'PICKED_UP', pickedUpAt: now, pickedUpByName: collectedBy }) },
  });
  await recordReturnEvent(tx, {
    caseId: replacement.replacementCaseId, requestId, hash, action,
    note: collectedBy === null ? `Replacement ${replacement.orderNumber} delivered.` : `Faulty item collected and replacement ${replacement.orderNumber} handed over.`,
    actor: staffActor(admin), details: { orderNumber: replacement.orderNumber }, performedByName: collectedBy,
  });
  await completeCaseIfDone(tx, replacement.replacementCaseId, { requestId, hash }, staffActor(admin));
}

/** Only the faulty item changed hands: it goes to the shop, and the replacement still has to be delivered. */
export async function recordOldItemCollected(tx: TransactionClient, replacement: DoorReplacement, historyId: string, admin: AdminContext, collectedBy: string) {
  const row = await tx.returnCase.update({
    where: { id: replacement.replacementCaseId }, data: { goodsStage: 'PICKED_UP', pickedUpAt: new Date(), pickedUpByName: collectedBy }, select: { orderId: true, status: true },
  });
  const eventId = await recordReturnEvent(tx, {
    caseId: replacement.replacementCaseId, requestId: doorEventId(historyId), hash: fingerprint({ action: 'OLD_ITEM_COLLECTED', orderId: replacement.id }), action: 'OLD_ITEM_COLLECTED',
    note: `Faulty item collected. Replacement ${replacement.orderNumber} was not handed over.`, actor: staffActor(admin), details: { orderNumber: replacement.orderNumber }, performedByName: collectedBy,
  });
  await emitReturnEvents(tx, row.orderId, eventId, [EVENT_KEYS.RETURN_PICKED_UP], {
    caseId: replacement.replacementCaseId, status: row.status, amountPaise: null, reference: null, kind: 'REPLACEMENT',
  });
}

/**
 * Corrects something recorded at the door by mistake, for a super admin. What is undone is the last thing recorded:
 *  - a swap, until the shop has checked the faulty item: the item is with the customer again, the replacement is out;
 *  - a plain delivery of a replacement (its case may have closed with it): the replacement is out for delivery again;
 *  - "faulty item collected": the item is with the customer again. The replacement order stays where it is.
 * The replacement can then be recorded properly, or marked as not delivered. Its stock is held again. The
 * customer gets no message about a correction.
 */
export async function undoReplacementDelivery(tx: TransactionClient, row: CaseRow, order: OrderRow, reason: string, admin: AdminContext) {
  if (admin.role !== 'SUPER_ADMIN') throw forbidden('Only a super admin can undo what was recorded at the door.');
  const replacement = row.kind === 'REPLACEMENT' && ['APPROVED', 'COMPLETED'].includes(row.status) ? await lockReplacement(tx, row.id) : null;
  if (!replacement) throw fail('There is no replacement delivery to undo on this case.');
  const delivered = replacement.orderStatus === 'DELIVERED';
  const handedOver = row.events.filter((event) => ['SWAP_COMPLETED', 'REPLACEMENT_DELIVERED'].includes(event.action)).at(-1)?.action;
  // Only a swap visit collects the item of a swap case, so without a delivery that visit is what there is to undo.
  const undone = delivered ? (handedOver ?? 'REPLACEMENT_DELIVERED') : 'OLD_ITEM_COLLECTED';
  const undoneItem = undone !== 'REPLACEMENT_DELIVERED';
  if (undoneItem && row.receivedAt) throw fail('The faulty item was already checked at the shop, so this can no longer be undone.');
  if (!delivered && !(row.replacementMode === 'SWAP' && row.goodsStage === 'PICKED_UP')) throw fail('There is no replacement delivery to undo on this case.');

  if (delivered) {
    // The replacement itself was returned or replaced since, or another case is open: that rests on this delivery.
    const later = await tx.returnCase.count({ where: { id: { not: row.id }, status: { notIn: [...CLOSED_WITHOUT_RETURN] }, items: { some: { orderItem: { orderId: replacement.id } } } } });
    if (later > 0 || (row.status === 'COMPLETED' && await hasOpenCase(tx, order.id))) {
      throw fail('Another return was recorded after this delivery, so it can no longer be undone.');
    }
    await tx.order.update({
      where: { id: replacement.id },
      data: {
        orderStatus: 'OUT_FOR_DELIVERY', deliveredAt: null, returnWindowStartsAt: null,
        deliveryCodeRule: await codeRuleForNewTrip(tx), deliveryVerifiedBy: null, openBoxOutcome: null, openBoxReason: null,
      },
    });
    await reverseSale(tx, replacement.id, replacement.items, `Delivery undone by ${admin.name}: ${reason}`.slice(0, 500), admin.id);
    await addStatusHistory(tx, replacement.id, 'OUT_FOR_DELIVERY', 'Correction: this was not delivered yet', admin.id);
  }
  await tx.returnCase.update({
    where: { id: row.id },
    data: {
      replacedAt: null, ...(row.status === 'COMPLETED' ? { status: 'APPROVED', completedAt: null } : {}),
      ...(undoneItem ? { goodsStage: 'WAITING', pickedUpAt: null, pickedUpByName: null } : {}),
    },
  });
  await recordSecurityEvent(tx, {
    action: 'REPLACEMENT_SWAP_UNDONE', actor: admin, target: { id: replacement.id, name: replacement.orderNumber },
    details: { undone, reason: reason.slice(0, 200) },
  });
  return { orderNumber: replacement.orderNumber, undone };
}

/** For replacements waiting for stock: whether everything they need is free now. */
export async function stockReady(client: TransactionClient | typeof prisma, orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, boolean>();
  const orders = await client.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, items: { select: linesSelect } } });
  const needed = orders.map((order) => ({ id: order.id, lines: physicalLines(order.items) }));
  const products = await client.product.findMany({
    where: { id: { in: [...new Set(needed.flatMap((order) => order.lines.map((line) => line.productId)))] } },
    select: { id: true, stockQuantity: true, reservedQuantity: true },
  });
  const free = new Map(products.map((product) => [product.id, product.stockQuantity - product.reservedQuantity]));
  return new Map(needed.map((order) => [order.id, order.lines.every((line) => (free.get(line.productId) ?? 0) >= line.quantity)]));
}

/** What needs the shop: requests to decide, replacements short of stock, and those whose stock has arrived. */
export async function replacementCounts() {
  const [requested, waiting, notReady] = await Promise.all([
    prisma.returnCase.count({ where: { kind: 'REPLACEMENT', status: 'REQUESTED' } }),
    prisma.order.findMany({ where: { awaitingStock: true, orderStatus: { not: 'CANCELLED' } }, select: { id: true } }),
    // Confirmed, but not to be packed yet: the same two reasons as in `replacementBlock`.
    prisma.order.count({
      where: {
        kind: 'REPLACEMENT', orderStatus: 'CONFIRMED',
        OR: [{ awaitingStock: true }, { replacementCase: { replacementMode: 'PICKUP_FIRST', receivedAt: null } }],
      },
    }),
  ]);
  const ready = await stockReady(prisma, waiting.map((order) => order.id));
  return { replacementsRequested: requested, replacementsNotReady: notReady, replacementsAwaitingStock: waiting.length, replacementsStockReady: [...ready.values()].filter(Boolean).length };
}

/**
 * Replacements handed over in a period: how many, why, and what they cost the shop. Units without a purchase cost are
 * counted apart, never as free.
 */
export async function replacementReport(from?: string, to?: string) {
  const { start, end } = shopDateRange(from, to);
  const orders = await prisma.order.findMany({
    where: { kind: 'REPLACEMENT', orderStatus: 'DELIVERED', deliveredAt: { ...(start ? { gte: start } : {}), ...(end ? { lt: end } : {}) } },
    select: {
      replacementCase: { select: { faultReason: true } },
      items: { select: { productId: true, quantity: true, unitCostPaise: true, product: { select: { name: true, sku: true } } } },
    },
  });
  type Totals = { units: number; costPaise: number; unitsWithoutCost: number };
  const totals: Totals = { units: 0, costPaise: 0, unitsWithoutCost: 0 };
  const reasons = new Map<ReturnCustomerReason, number>();
  const products = new Map<string, Totals & { id: string; name: string; sku: string; reasons: Partial<Record<ReturnCustomerReason, number>> }>();
  for (const order of orders) {
    const reason = order.replacementCase!.faultReason ?? 'OTHER';
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    for (const item of order.items) {
      const product = products.get(item.productId) ?? { id: item.productId, name: item.product.name, sku: item.product.sku, reasons: {}, units: 0, costPaise: 0, unitsWithoutCost: 0 };
      for (const row of [totals, product]) {
        row.units += item.quantity;
        if (item.unitCostPaise === null) row.unitsWithoutCost += item.quantity;
        else row.costPaise += item.unitCostPaise * item.quantity;
      }
      product.reasons[reason] = (product.reasons[reason] ?? 0) + item.quantity;
      products.set(item.productId, product);
    }
  }
  return {
    from: from ?? null, to: to ?? null, replacements: orders.length, ...totals,
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    products: [...products.values()].sort((a, b) => b.units - a.units || a.name.localeCompare(b.name)),
  };
}
