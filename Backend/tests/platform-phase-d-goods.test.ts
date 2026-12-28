import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { setMailTransport } from '../src/modules/settings/mailer.js';
import { type DoorWorld, doorWorld } from './delivery-door-world.js';
import { app, getStock, prisma } from './helpers.js';
import { api, appGet, appPost } from './rider-world.js';

/** Open-box delivery (Phase D): the check at the door, refused goods, and what happens to them at the shop. */

let w: DoorWorld;
let notebook: string;
beforeEach(async () => {
  w = await doorWorld();
  notebook = w.fixtures.products.notebook.id;
  await prisma.product.update({ where: { id: notebook }, data: { openBoxDelivery: true } });
  await w.openBox(true);
});
afterEach(async () => { await w.settled(); setMailTransport(null); });

const code = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const goods = (o: { id: string }, body: object) => w.helper.post(`${api}/orders/${o.id}/goods-check`).send({ note: 'Looked at every item', ...body });
/** An order of two notebooks (10 in stock) the customer refused at the door. */
async function refused(items = [{ productId: notebook, quantity: 2 }]) {
  const o = await w.order(w.ravi, { items });
  const res = await w.failed(o, { openBoxReason: 'DAMAGED' });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return o;
}

describe('the check at the door', () => {
  it('is promised on the product and the order, and must be confirmed', async () => {
    const product = async () => (await request(app).get(`/api/v1/products/${notebook}`)).body.data.policy.openBox;
    expect(await product()).toBe(true);
    const o = await w.order(w.ravi, { items: [{ productId: notebook, quantity: 1 }, { productId: w.fixtures.products.pencil.id, quantity: 1 }] });
    const own = await request(app).get(`/api/v1/account/orders/${o.orderNumber}`).auth(o.buyer.token, { type: 'bearer' });
    expect(own.body.data.items.map((item: { openBox: boolean }) => item.openBox)).toEqual([true, false]);
    // Switching it off later does not take the promise back.
    await w.openBox(false);
    expect(await product()).toBe(false);
    expect((await appGet(w.ravi.auth, '/today')).body.data.deliveries[0].items.map((item: { openBox: boolean }) => item.openBox)).toEqual([true, false]);

    expect(code(await w.delivered(o))).toBe('OPEN_BOX_CHECK_REQUIRED');
    expect(await prisma.orderPayment.count({ where: { orderId: o.id } })).toBe(0);
    expect((await w.delivered(o, { openBoxAccepted: true })).status).toBe(200);
    expect((await w.adminOrder(o)).handover).toMatchObject({ openBoxPromised: true, openBoxOutcome: 'ACCEPTED' });
  });

  it('goes together with a required code, and a refused delivery does not spend it', async () => {
    await w.mode('REQUIRED');
    const o = await w.order();
    await w.verified(o);
    expect(code(await w.delivered(o))).toBe('OPEN_BOX_CHECK_REQUIRED');
    expect((await w.state(o)).state).toBe('VERIFIED');
    expect((await w.delivered(o, { openBoxAccepted: true })).status).toBe(200);
  });

  it('is part of what a request key stands for', async () => {
    const o = await w.order();
    const body = { requestId: randomUUID(), attemptKey: await w.deliveryKey(w.ravi, o.id), cashCollectedPaise: 0, openBoxAccepted: true };
    expect((await appPost(w.ravi.auth, `/orders/${o.id}/delivered`, body)).body.data.result).toBe('APPLIED');
    expect((await appPost(w.ravi.auth, `/orders/${o.id}/delivered`, body)).body.data.result).toBe('REPLAYED');
    const { requestId, attemptKey, cashCollectedPaise } = body;
    expect(code(await appPost(w.ravi.auth, `/orders/${o.id}/delivered`, { requestId, attemptKey, cashCollectedPaise }))).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('works for the shop too, and refuses the fields where they make no sense', async () => {
    const patch = (o: { id: string }, body: object) => w.helper.patch(`${api}/orders/${o.id}/status`).send(body);
    const o = await w.order(null);
    expect(code(await patch(o, { status: 'DELIVERED' }))).toBe('OPEN_BOX_CHECK_REQUIRED');
    expect((await patch(o, { status: 'DELIVERY_FAILED', note: 'Box crushed', openBoxAccepted: true })).status).toBe(400);
    expect((await patch(o, { status: 'DELIVERED', openBoxAccepted: true })).status).toBe(200);
    const plain = await w.order(w.ravi, { items: [{ productId: w.fixtures.products.pencil.id, quantity: 1 }] });
    expect((await w.failed(plain, { openBoxReason: 'DAMAGED' })).status).toBe(400);
    // Nobody home: nothing to check afterwards.
    expect((await w.failed(plain)).status).toBe(200);
    await w.advance(plain.id, ['OUT_FOR_DELIVERY']);
  });

  it('is not asked again when a correction says the goods stayed with the customer', async () => {
    const o = await w.order();
    expect((await w.delivered(o, { openBoxAccepted: true, cashCollectedPaise: 0 })).status).toBe(200);
    const reopen = (goodsReturned: boolean) => w.owner.post(`${api}/orders/${o.id}/reopen-delivery`).send({ reason: 'Marked by mistake', goodsReturned });
    expect((await reopen(false)).status).toBe(200);
    expect((await w.delivered(o, { cashCollectedPaise: 0 })).status).toBe(200);
    expect((await reopen(true)).status).toBe(200);
    expect(code(await w.delivered(o))).toBe('OPEN_BOX_CHECK_REQUIRED');
  });
});

describe('refused goods', () => {
  it('wait to be checked: no cash, stock still held, no way out or back on sale', async () => {
    const o = await refused();
    expect(await getStock(notebook)).toEqual({ stockQuantity: 10, reservedQuantity: 2 });
    const detail = await w.adminOrder(o);
    expect(detail.allowedNextStatuses).toEqual([]);
    expect(detail.handover).toMatchObject({ openBoxOutcome: 'REJECTED', openBoxReason: 'DAMAGED', goodsNeedChecking: true, goodsToCheck: [{ productId: notebook, quantity: 2, spareQuantity: 8 }] });
    for (const status of ['OUT_FOR_DELIVERY', 'CANCELLED']) {
      expect(code(await w.helper.patch(`${api}/orders/${o.id}/status`).send({ status }))).toBe('GOODS_NEED_CHECKING');
    }
    expect((await w.owner.get(`${api}/dashboard`)).body.data.goodsNeedChecking).toBe(1);
    expect((await w.owner.get(`${api}/orders?goodsNeedChecking=true`)).body.data.items).toMatchObject([{ openBox: true, goodsNeedChecking: true }]);
  });

  it('keep: writes off the damaged ones now, and the order goes out again', async () => {
    const o = await refused();
    expect((await goods(o, { decision: 'KEEP', items: [{ productId: notebook, backToStock: 1, writeOff: 0 }] })).status).toBe(400);
    expect((await goods(o, { decision: 'KEEP', items: [] })).status).toBe(400);
    const done = await goods(o, { decision: 'KEEP', items: [{ productId: notebook, backToStock: 1, writeOff: 1 }] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data).toMatchObject({ orderStatus: 'DELIVERY_FAILED', allowedNextStatuses: ['OUT_FOR_DELIVERY', 'CANCELLED'] });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 2 });
    expect(code(await goods(o, { decision: 'KEEP', items: [{ productId: notebook, backToStock: 2, writeOff: 0 }] }))).toBe('INVALID_ORDER_TRANSITION');
    const audit = await prisma.securityAuditEvent.findFirstOrThrow({ where: { action: 'GOODS_CHECKED' } });
    expect(audit.details).toMatchObject({ decision: 'KEEP', writtenOffUnits: 1 });
    await w.advance(o.id, ['OUT_FOR_DELIVERY']);
    expect((await w.adminOrder(o)).handover).toMatchObject({ openBoxOutcome: null, openBoxReason: null });
    expect((await w.delivered(o, { openBoxAccepted: true })).status).toBe(200);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 7, reservedQuantity: 0 });
  });

  it('keep is refused without enough other stock, unless the product takes backorders', async () => {
    const o = await refused([{ productId: notebook, quantity: 9 }]);
    const items = [{ productId: notebook, backToStock: 7, writeOff: 2 }];
    expect(code(await goods(o, { decision: 'KEEP', items }))).toBe('ADJUSTMENT_BELOW_RESERVED');
    expect(await getStock(notebook)).toEqual({ stockQuantity: 10, reservedQuantity: 9 });
    expect((await w.adminOrder(o)).handover.goodsNeedChecking).toBe(true);
    await prisma.product.update({ where: { id: notebook }, data: { allowBackorder: true } });
    expect((await goods(o, { decision: 'KEEP', items })).status).toBe(200);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 9 });
  });

  it('cancel: releases the hold and writes off in one step, and keeps the staff note private', async () => {
    const o = await refused([{ productId: notebook, quantity: 10 }]);
    const done = await goods(o, { decision: 'CANCEL', items: [{ productId: notebook, backToStock: 8, writeOff: 2 }], note: 'Two covers torn by the rider' });
    expect(done.body.data.orderStatus).toBe('CANCELLED');
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
    const moves = await prisma.inventoryTransaction.findMany({ where: { orderId: o.id, type: { in: ['RELEASE', 'ADJUSTMENT'] } }, select: { type: true, quantity: true } });
    expect(moves).toEqual(expect.arrayContaining([{ type: 'RELEASE', quantity: 10 }, { type: 'ADJUSTMENT', quantity: -2 }]));
    const own = await request(app).get(`/api/v1/account/orders/${o.orderNumber}`).auth(o.buyer.token, { type: 'bearer' });
    expect(JSON.stringify(own.body)).not.toContain('torn');
  });

  it('cancel of a paid order waits for the refund', async () => {
    const o = await w.order(w.ravi, { items: [{ productId: notebook, quantity: 2 }], statuses: ['CONFIRMED', 'PACKED'] });
    expect((await w.helper.post(`${api}/orders/${o.id}/payments`).send({ requestId: randomUUID(), amountPaise: o.grandTotalPaise, method: 'UPI', reference: 'UPI-PREPAID-1' })).status).toBeLessThan(300);
    await w.advance(o.id, ['OUT_FOR_DELIVERY']);
    expect((await w.failed(o, { openBoxReason: 'REFUSED' })).status).toBe(200);
    const items = [{ productId: notebook, backToStock: 2, writeOff: 0 }];
    expect(code(await goods(o, { decision: 'CANCEL', items }))).toBe('INVALID_ORDER_TRANSITION');
    expect((await w.adminOrder(o)).handover.goodsNeedChecking).toBe(true);
    const refund = await w.helper.post(`${api}/orders/${o.id}/payments/refund-advance`).send({ requestId: randomUUID(), amountPaise: o.grandTotalPaise, method: 'UPI', reference: 'UPI-BACK-1', reason: 'Customer refused the goods' });
    expect(refund.status, JSON.stringify(refund.body)).toBeLessThan(300);
    expect((await goods(o, { decision: 'CANCEL', items })).body.data.orderStatus).toBe('CANCELLED');
    expect(await getStock(notebook)).toEqual({ stockQuantity: 10, reservedQuantity: 0 });
  });

  it('counts a combo by its contents', async () => {
    const pencil = w.fixtures.products.pencil.id;
    const combo = await prisma.product.create({
      data: {
        sku: 'T-COMBO', name: 'School Set', slug: 'school-set', description: 'Set', categoryId: w.fixtures.categories.stationery.id, kind: 'COMBO',
        mrpPaise: 60000, sellingPricePaise: 50000, stockQuantity: 0, openBoxDelivery: true,
        comboComponents: { create: [{ productId: notebook, quantity: 1 }, { productId: pencil, quantity: 3 }] },
      },
    });
    const o = await refused([{ productId: combo.id, quantity: 2 }]);
    const toCheck = (await w.adminOrder(o)).handover.goodsToCheck as { productId: string; quantity: number }[];
    expect(toCheck.map(({ productId, quantity }) => ({ productId, quantity }))).toEqual(expect.arrayContaining([{ productId: notebook, quantity: 2 }, { productId: pencil, quantity: 6 }]));
    const done = await goods(o, { decision: 'KEEP', items: [{ productId: notebook, backToStock: 2, writeOff: 0 }, { productId: pencil, backToStock: 5, writeOff: 1 }] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await getStock(pencil)).toEqual({ stockQuantity: 99, reservedQuantity: 6 });
  });
});
