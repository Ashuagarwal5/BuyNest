import type { Request } from 'express';

import { AppError, conflict, notFound } from '../../lib/errors.js';
import { prisma, type TransactionClient } from '../../lib/prisma.js';
import type { AdminContext } from '../admin/auth/session.js';
import { changeOrderStatusInTx } from '../admin/orders/admin-orders.service.js';
import { physicalLines } from '../catalog/product-offers.js';
import { lockOrderForChange } from '../orders/order-lifecycle.js';
import { waitForStock } from '../returns/replacements.service.js';
import { recordSecurityEvent } from '../security/audit.service.js';
import { linesSelect } from './goods-to-check.js';

/**
 * Open-box goods the customer refused came back (Order.goodsNeedChecking). Until staff check them the order can
 * neither go out again nor be cancelled, and its stock stays held, so nothing goes back on sale by itself.
 *
 * Staff say per physical item (a combo by its contents) how many are fine and how many to write off, then:
 *  - KEEP the order: written-off units leave the stock now. The order still holds its full quantity, so this is only
 *    possible while other stock covers it.
 *  - CANCEL the order: its hold is released and the damaged units are written off, in one step. Money already received
 *    must be refunded first, as for every cancellation.
 *  - WAIT_FOR_STOCK, only for a replacement (which is never cancelled here): the hold is released, damaged units are
 *    written off, and it waits until staff reserve stock for it again.
 */

export type GoodsCheckInput = {
  decision: 'KEEP' | 'CANCEL' | 'WAIT_FOR_STOCK';
  /** Every item of the order, with how many are damaged (0 when all are fine). */
  items: { productId: string; backToStock: number; writeOff: number }[];
  note: string;
};

async function writeOff(tx: TransactionClient, orderId: string, line: { productId: string; quantity: number }, note: string, admin: AdminContext) {
  const updated = await tx.$executeRaw`
    UPDATE "Product"
    SET "stockQuantity" = "stockQuantity" - ${line.quantity}::int, "updatedAt" = NOW()
    WHERE "id" = ${line.productId}
      AND "stockQuantity" >= ${line.quantity}::int
      AND ("allowBackorder" OR "stockQuantity" - ${line.quantity}::int >= "reservedQuantity")
  `;
  if (updated !== 1) {
    const product = await tx.product.findUnique({ where: { id: line.productId }, select: { name: true, stockQuantity: true, reservedQuantity: true } });
    const spare = product ? Math.max(0, product.stockQuantity - product.reservedQuantity) : 0;
    throw conflict('ADJUSTMENT_BELOW_RESERVED', `Only ${spare} other ${product?.name ?? 'units'} are free to replace the ${line.quantity} written off. Add stock first, or choose the other option.`, {
      productId: line.productId, spareQuantity: spare, writeOff: line.quantity,
    });
  }
  await tx.inventoryTransaction.create({
    data: { productId: line.productId, orderId, type: 'ADJUSTMENT', quantity: -line.quantity, note: `Written off after open-box refusal: ${note}`.slice(0, 500), adminUserId: admin.id },
  });
}

export async function recordGoodsCheck(orderId: string, input: GoodsCheckInput, admin: AdminContext, req?: Request): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockOrderForChange(tx, orderId);
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { orderNumber: true, goodsNeedChecking: true, replacementCaseId: true, items: { select: linesSelect } },
    });
    if (!order) throw notFound('ORDER_NOT_FOUND', 'This order does not exist.');
    if (!order.goodsNeedChecking) throw conflict('INVALID_ORDER_TRANSITION', 'The goods of this order do not need checking.');
    if (order.replacementCaseId ? input.decision === 'CANCEL' : input.decision === 'WAIT_FOR_STOCK') {
      throw conflict('INVALID_ORDER_TRANSITION', order.replacementCaseId
        ? 'A replacement cannot be cancelled here. Keep it, or write off the damaged goods and wait for stock.'
        : 'Only a replacement can wait for stock.');
    }

    const lines = physicalLines(order.items);
    const given = new Map(input.items.map((item) => [item.productId, item]));
    const complete = given.size === input.items.length && given.size === lines.length
      && lines.every((line) => {
        const item = given.get(line.productId);
        return item !== undefined && item.backToStock + item.writeOff === line.quantity;
      });
    if (!complete) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Say for every item how many go back to stock and how many are written off.', [{ field: 'items', message: 'The numbers must add up to the order' }]);
    }

    await tx.order.update({ where: { id: orderId }, data: { goodsNeedChecking: false } });
    // Releases the hold first, so the write-off below only has to leave enough for other orders. The customer sees
    // this note on their order; the staff note stays with the shop.
    if (input.decision === 'CANCEL') await changeOrderStatusInTx(tx, orderId, 'CANCELLED', 'Cancelled after the goods came back', admin);
    if (input.decision === 'WAIT_FOR_STOCK') await waitForStock(tx, order.replacementCaseId!, admin);
    // In the same product order as every other stock change, so two of them cannot deadlock.
    const damaged = lines.map((line) => ({ productId: line.productId, quantity: given.get(line.productId)!.writeOff })).filter((line) => line.quantity > 0);
    for (const line of damaged) await writeOff(tx, orderId, line, input.note, admin);

    await recordSecurityEvent(tx, {
      action: 'GOODS_CHECKED', actor: admin, target: { id: orderId, name: order.orderNumber },
      details: { decision: input.decision, writtenOffUnits: damaged.reduce((sum, line) => sum + line.quantity, 0), note: input.note.slice(0, 200) },
      ...(req ? { req } : {}),
    });
  });
}
