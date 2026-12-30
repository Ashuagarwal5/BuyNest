import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { forgetRanking } from '../src/modules/catalog/most-bought.js';
import { api, appPost, type RiderWorld, riderWorld } from './rider-world.js';
import { type AdminAgent, advance, app, createTestBuyer, getStock, orderPayload, prisma } from './helpers.js';

/** Replacements for faulty items (Phase E, step 1): settings, staff-opened cases, stock, refunds instead, reports. */

let w: RiderWorld;
let notebook: string;
let pencil: string;
beforeEach(async () => {
  w = await riderWorld();
  notebook = w.fixtures.products.notebook.id;
  pencil = w.fixtures.products.pencil.id;
});

type Body = { status: number; body: { data?: any; error?: { code: string; message: string } } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const code = (res: Body) => res.body.error?.code;
const ok = (res: Body) => { expect(res.status, JSON.stringify(res.body)).toBeLessThan(300); return res.body.data; };

type Bought = { id: string; orderNumber: string; grandTotalPaise: number; buyer: { id: string; token: string }; line: (productId: string) => string };
/** Bought, delivered and (unless said) paid. */
async function bought(items = [{ productId: notebook, quantity: 1 }], paid = true): Promise<Bought> {
  const buyer = await createTestBuyer();
  const placed = ok(await request(app).post('/api/v1/orders').auth(buyer.token, { type: 'bearer' }).send(orderPayload({ deliveryAreaId: w.fixtures.areas.standard.id, items })));
  const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: placed.orderNumber }, include: { items: true } });
  await advance(w.helper, order.id, ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  if (paid) ok(await w.helper.patch(`${api}/orders/${order.id}/payment`).send({ paymentStatus: 'COLLECTED' }));
  return { id: order.id, orderNumber: order.orderNumber, grandTotalPaise: order.grandTotalPaise, buyer, line: (productId) => order.items.find((item) => item.productId === productId)!.id };
}
const open = (orderId: string, orderItemId: string, extra: object = {}, agent: AdminAgent = w.helper) => agent.post(`${api}/returns`).send({
  clientRequestId: randomUUID(), orderId, kind: 'REPLACEMENT', faultReason: 'DEFECTIVE', reason: 'It does not work', requestedAmountPaise: 0, items: [{ orderItemId, quantity: 1 }], ...extra,
});
const act = (caseId: string, action: string, extra: object = {}, agent: AdminAgent = w.helper) =>
  agent.post(`${api}/returns/${caseId}/actions`).send({ requestId: randomUUID(), note: `Step ${action}`, action, ...extra });
const approve = (caseId: string, agent?: AdminAgent) => act(caseId, 'APPROVE_REPLACEMENT', { mode: 'PICKUP_FIRST' }, agent);
const receive = async (caseId: string, extra: { receivedQuantity?: number; sellableQuantity?: number } = {}) => {
  const row = ok(await w.helper.get(`${api}/returns/${caseId}`));
  return act(caseId, 'RECEIVE', { items: row.items.map((item: { id: string; quantity: number }) => ({ itemId: item.id, receivedQuantity: item.quantity, sellableQuantity: 0, conditionNote: 'Broken', ...extra })) });
};
/** Opened and approved: the case with its replacement order. */
async function replacing(order: Bought, orderItemId = order.line(notebook), extra: object = {}, agent?: AdminAgent) {
  const opened = ok(await open(order.id, orderItemId, extra));
  const row = ok(await approve(opened.id, agent));
  return { caseId: row.id as string, orderId: row.replacement.order.id as string, row };
}
const status = (orderId: string, to: string, extra: object = {}) => w.helper.patch(`${api}/orders/${orderId}/status`).send({ status: to, ...extra });
const deliver = (orderId: string) => advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED']);
/** The whole pickup-first replacement of one unit. */
async function replaced(order: Bought, orderItemId?: string, agent?: AdminAgent) {
  const made = await replacing(order, orderItemId, {}, agent);
  ok(await receive(made.caseId));
  await deliver(made.orderId);
  const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId: made.orderId } });
  return { ...made, lineId: line.id };
}
const setStock = (productId: string, stockQuantity: number) => prisma.product.update({ where: { id: productId }, data: { stockQuantity } });
const events = async () => (await prisma.notificationEvent.findMany({ orderBy: { createdAt: 'asc' }, select: { eventKey: true } })).map((event) => event.eventKey);

describe('product and shop settings', () => {
  it('are copied onto the order line, with the shop default for products without days', async () => {
    ok(await w.owner.patch(`${api}/products/${notebook}`).send({ isReplaceable: true }));
    ok(await w.owner.patch(`${api}/products/${pencil}`).send({ isReplaceable: true, replacementWindowDays: 3 }));
    ok(await w.owner.patch(`${api}/settings`).send({ changes: { 'replacements.windowDays': '12' } }));
    const order = await bought([{ productId: notebook, quantity: 1 }, { productId: pencil, quantity: 1 }]);
    ok(await w.owner.patch(`${api}/products/${notebook}`).send({ isReplaceable: false }));
    const terms = async (id: string) => prisma.orderItem.findUniqueOrThrow({ where: { id: order.line(id) }, select: { isReplaceable: true, replacementWindowDays: true } });
    expect(await terms(notebook)).toEqual({ isReplaceable: true, replacementWindowDays: 12 });
    expect(await terms(pencil)).toEqual({ isReplaceable: true, replacementWindowDays: 3 });
    expect((await w.owner.patch(`${api}/products/${notebook}`).send({ replacementWindowDays: 61 })).status).toBe(400);
  });

  it('can be set for a whole category and below, leaving other categories and old orders alone', async () => {
    const before = await bought();
    const { categoryId } = await prisma.product.findUniqueOrThrow({ where: { id: notebook } });
    const child = await prisma.category.create({ data: { name: 'Pads', slug: 'pads', parentId: categoryId } });
    await prisma.product.update({ where: { id: pencil }, data: { categoryId: child.id } });
    const outside = await prisma.product.findFirst({ where: { categoryId: { notIn: [categoryId, child.id] } } });
    const set = (body: object) => w.helper.post(`${api}/products/category-replacement`).send({ categoryId, isReplaceable: true, replacementWindowDays: 10, ...body });
    expect(ok(await set({})).products).toBe(await prisma.product.count({ where: { categoryId: { in: [categoryId, child.id] } } }));
    for (const id of [notebook, pencil]) expect(await prisma.product.findUnique({ where: { id } })).toMatchObject({ isReplaceable: true, replacementWindowDays: 10 });
    if (outside) expect(await prisma.product.findUnique({ where: { id: outside.id } })).toMatchObject({ isReplaceable: false });
    expect(await prisma.orderItem.findUnique({ where: { id: before.line(notebook) } })).toMatchObject({ isReplaceable: false });
    expect((await set({ isReplaceable: false })).status).toBe(400);
    ok(await set({ isReplaceable: false, replacementWindowDays: null }));
    expect(await prisma.product.findUnique({ where: { id: notebook } })).toMatchObject({ isReplaceable: false, replacementWindowDays: null });
    expect((await set({ categoryId: 'nope' })).status).toBe(404);
    expect((await request(app).post(`${api}/products/category-replacement`).send({})).status).toBe(401);
  });
});

describe('a replacement, pickup first', () => {
  it('collects and checks the faulty item, sends a good one at Rs 0, and leaves the original order as it was', async () => {
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    const original = () => prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true, payments: true, statusHistory: true } });
    const before = await original();
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });

    const { caseId, orderId, row } = await replacing(order);
    expect(row).toMatchObject({ status: 'APPROVED', kind: 'REPLACEMENT', approvedAmountPaise: 0, replacement: { mode: 'PICKUP_FIRST', faultReason: 'DEFECTIVE', number: 1, order: { awaitingStock: false, orderStatus: 'CONFIRMED' } } });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 1 });
    const detail = ok(await w.helper.get(`${api}/orders/${orderId}`));
    expect(detail).toMatchObject({ kind: 'REPLACEMENT', grandTotalPaise: 0, amountDuePaise: 0, paymentStatus: 'COLLECTED', canCollectPayment: false, allowedNextStatuses: [], replacement: { caseId, originalOrder: { id: order.id, orderNumber: order.orderNumber } } });
    // The faulty one has to come back first.
    expect(code(await status(orderId, 'PACKED'))).toBe('RETURN_CONFLICT');

    ok(await act(caseId, 'SCHEDULE_PICKUP', { pickupDate: '2099-01-01', riderId: w.ravi.id }));
    ok(await act(caseId, 'PICK_UP'));
    const checked = ok(await receive(caseId));
    // Checked, no money owed, but the customer has nothing yet: the case stays open.
    expect(checked.status).toBe('APPROVED');
    expect(ok(await w.helper.get(`${api}/orders/${orderId}`)).allowedNextStatuses).toEqual(['PACKED']);

    await deliver(orderId);
    const done = ok(await w.helper.get(`${api}/returns/${caseId}`));
    expect(done).toMatchObject({ status: 'COMPLETED', replacement: { order: { orderStatus: 'DELIVERED' } } });
    expect(done.replacement.replacedAt).not.toBeNull();
    expect(done.events.map((event: { action: string }) => event.action)).toEqual(['REQUEST', 'APPROVE', 'SCHEDULE_PICKUP', 'PICK_UP', 'RECEIVE', 'REPLACEMENT_DELIVERED', 'COMPLETE']);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 7, reservedQuantity: 0 });
    expect(await original()).toEqual(before);
    // The replacement line knows what it replaces.
    expect(await prisma.orderItem.findFirst({ where: { orderId } })).toMatchObject({ unitPricePaise: 0, replacesOrderItemId: order.line(notebook), rootOrderItemId: order.line(notebook), replacementGeneration: 1 });

    const keys = await events();
    expect(keys).toEqual(expect.arrayContaining(['RETURN_REQUESTED', 'REPLACEMENT_APPROVED', 'REPLACEMENT_ON_THE_WAY', 'REPLACEMENT_COMPLETED']));
    // The ordinary order messages were only for the order bought.
    for (const key of ['ORDER_DELIVERED', 'ORDER_PACKED', 'ORDER_OUT_FOR_DELIVERY']) expect(keys.filter((one) => one === key)).toHaveLength(1);
    expect(keys).not.toContain('RETURN_COMPLETED');
  });

  it('can be delivered by a rider, with nothing to collect', async () => {
    const { caseId, orderId } = await replacing(await bought());
    ok(await receive(caseId));
    ok(await w.helper.post(`${api}/orders/${orderId}/rider`).send({ requestId: randomUUID(), riderId: w.ravi.id }));
    await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY']);
    const send = async (cashCollectedPaise: number) => appPost(w.ravi.auth, `/orders/${orderId}/delivered`, { requestId: randomUUID(), attemptKey: await w.deliveryKey(w.ravi, orderId), cashCollectedPaise });
    expect(code(await send(100))).toBe('PAYMENT_NOT_ALLOWED');
    ok(await send(0));
    expect(await prisma.returnCase.findUnique({ where: { id: caseId } })).toMatchObject({ status: 'COMPLETED' });
  });

  it('needs a fully paid order, a fault, free units and one open case', async () => {
    const unpaid = await bought(undefined, false);
    expect(code(await open(unpaid.id, unpaid.line(notebook)))).toBe('REPLACEMENT_NOT_ELIGIBLE');
    const order = await bought();
    expect((await open(order.id, order.line(notebook), { faultReason: undefined })).status).toBe(400);
    expect((await open(order.id, order.line(notebook), { faultReason: 'NO_LONGER_NEEDED' })).status).toBe(400);
    expect((await open(order.id, order.line(notebook), { requestedAmountPaise: 100 })).status).toBe(400);
    expect(code(await open(order.id, order.line(notebook), { items: [{ orderItemId: order.line(notebook), quantity: 2 }] }))).toBe('RETURN_NOT_ALLOWED');
    const [a, b] = await Promise.all([open(order.id, order.line(notebook)), open(order.id, order.line(notebook))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const caseId = (a.status === 201 ? a : b).body.data.id;
    // Approved with its own step, once, also when pressed twice at the same time.
    expect(code(await act(caseId, 'APPROVE', { approvedAmountPaise: 0 }))).toBe('RETURN_CONFLICT');
    const both = await Promise.all([approve(caseId), approve(caseId)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await prisma.order.count({ where: { kind: 'REPLACEMENT' } })).toBe(1);
  });

  it('answers a repeated step from the first one', async () => {
    const opened = ok(await open((await bought()).id, (await prisma.orderItem.findFirstOrThrow()).id));
    const body = { requestId: randomUUID(), note: 'Agreed', action: 'APPROVE_REPLACEMENT', mode: 'PICKUP_FIRST' };
    const send = () => w.helper.post(`${api}/returns/${opened.id}/actions`).send(body);
    expect(ok(await send()).replacement.order.id).toBe(ok(await send()).replacement.order.id);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 1 });
  });

  it('is turned down before pickup, or closed after the check found nothing wrong', async () => {
    const order = await bought();
    const first = await replacing(order);
    ok(await act(first.caseId, 'REJECT', { customerReason: 'It works as described.' }));
    expect(await prisma.order.findUnique({ where: { id: first.orderId } })).toMatchObject({ orderStatus: 'CANCELLED' });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 0 });

    const second = await replacing(order);
    const close = (extra: object = { customerReason: 'We tested it and it works.' }) => act(second.caseId, 'CLOSE_WITHOUT_REPLACEMENT', extra);
    expect(code(await close())).toBe('RETURN_CONFLICT');
    ok(await receive(second.caseId, { sellableQuantity: 1 }));
    expect(code(await act(second.caseId, 'REJECT'))).toBe('RETURN_CONFLICT');
    expect((await close({})).status).toBe(400);
    expect(ok(await close())).toMatchObject({ status: 'REJECTED', customerRejectionReason: 'We tested it and it works.' });
    // Released, and the customer's own item was not added to stock.
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 0 });
    expect((await events()).filter((key) => key === 'REPLACEMENT_REJECTED')).toHaveLength(2);
    // The customer has it again, so it can still be returned.
    expect(ok(await w.helper.get(`${api}/returns/order/${order.id}`)).order.items).toMatchObject([{ givenBack: 0 }]);
  });

  it('refuses a check with missing items, and closing once the item is back in stock', async () => {
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    const { caseId } = await replacing(order, undefined, { items: [{ orderItemId: order.line(notebook), quantity: 2 }] });
    expect(code(await receive(caseId, { receivedQuantity: 1 }))).toBe('RETURN_CONFLICT');
    const checked = ok(await receive(caseId, { sellableQuantity: 1 }));
    ok(await act(caseId, 'RESTOCK', { itemId: checked.items[0].id }));
    expect(code(await act(caseId, 'CLOSE_WITHOUT_REPLACEMENT', { customerReason: 'Nothing wrong with it.' }))).toBe('RETURN_CONFLICT');
  });
});

describe('stock', () => {
  it('waits when there is none, holds it when it arrives, and touches nobody else\'s', async () => {
    const order = await bought();
    await setStock(notebook, 1);
    const other = await createTestBuyer();
    ok(await request(app).post('/api/v1/orders').auth(other.token, { type: 'bearer' }).send(orderPayload({ deliveryAreaId: w.fixtures.areas.standard.id, items: [{ productId: notebook, quantity: 1 }] })));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 1, reservedQuantity: 1 });

    const { caseId, orderId, row } = await replacing(order);
    expect(row.replacement.order).toMatchObject({ awaitingStock: true, stockReady: false });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 1, reservedQuantity: 1 });
    ok(await receive(caseId));
    expect(code(await status(orderId, 'PACKED'))).toBe('AWAITING_STOCK');
    expect(code(await act(caseId, 'RESERVE_STOCK'))).toBe('AWAITING_STOCK');
    const counts = async () => { const { replacementsAwaitingStock, replacementsStockReady } = ok(await w.owner.get(`${api}/dashboard`)); return [replacementsAwaitingStock, replacementsStockReady]; };
    const notReady = async () => ok(await w.owner.get(`${api}/dashboard`)).replacementsNotReady;
    expect(await notReady()).toBe(1);
    expect(await counts()).toEqual([1, 0]);

    await setStock(notebook, 2);
    expect(await counts()).toEqual([1, 1]);
    expect(ok(await w.helper.get(`${api}/returns?awaitingStock=true`)).items).toMatchObject([{ id: caseId, replacement: { order: { stockReady: true } } }]);
    ok(await act(caseId, 'RESERVE_STOCK'));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 2, reservedQuantity: 2 });
    expect(code(await act(caseId, 'RESERVE_STOCK'))).toBe('RETURN_CONFLICT');
    // Given back on purpose, then stopped: a waiting replacement has nothing to release.
    ok(await act(caseId, 'WAIT_FOR_STOCK'));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 2, reservedQuantity: 1 });
    ok(await act(caseId, 'CLOSE_WITHOUT_REPLACEMENT', { customerReason: 'It works after all.' }));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 2, reservedQuantity: 1 });
    expect(await counts()).toEqual([0, 0]);
    expect(await events()).toContain('REPLACEMENT_WAITING_FOR_STOCK');
  });

  it('gives the last unit to one of two replacements', async () => {
    const [a, b] = [await bought(), await bought()];
    await setStock(notebook, 1);
    const cases = [ok(await open(a.id, a.line(notebook))).id, ok(await open(b.id, b.line(notebook))).id];
    const rows = (await Promise.all(cases.map((id) => approve(id)))).map(ok);
    expect(rows.map((row) => row.replacement.order.awaitingStock).sort()).toEqual([false, true]);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 1, reservedQuantity: 1 });
  });

  it('uses a product that is no longer sold, and never goes below zero on backorder', async () => {
    const order = await bought();
    await prisma.product.update({ where: { id: notebook }, data: { isActive: false, allowBackorder: true, stockQuantity: 0 } });
    const { caseId, row } = await replacing(order);
    expect(row.replacement.order.awaitingStock).toBe(true);
    await setStock(notebook, 1);
    expect(ok(await act(caseId, 'RESERVE_STOCK')).replacement.order.awaitingStock).toBe(false);
  });

  it('writes off a replacement refused at the door and waits for another', async () => {
    await prisma.product.update({ where: { id: notebook }, data: { openBoxDelivery: true } });
    ok(await w.owner.patch(`${api}/settings`).send({ changes: { 'delivery.openBoxEnabled': 'true' } }));
    const buyer = await createTestBuyer();
    const placed = ok(await request(app).post('/api/v1/orders').auth(buyer.token, { type: 'bearer' }).send(orderPayload({ deliveryAreaId: w.fixtures.areas.standard.id, items: [{ productId: notebook, quantity: 1 }] })));
    const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: placed.orderNumber }, include: { items: true } });
    await advance(w.helper, order.id, ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY']);
    ok(await status(order.id, 'DELIVERED', { openBoxAccepted: true }));
    ok(await w.helper.patch(`${api}/orders/${order.id}/payment`).send({ paymentStatus: 'COLLECTED' }));
    const opened = ok(await open(order.id, order.items[0]!.id));
    const orderId = ok(await approve(opened.id)).replacement.order.id;
    ok(await receive(opened.id));
    await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY']);
    ok(await status(orderId, 'DELIVERY_FAILED', { note: 'Also broken', openBoxReason: 'DAMAGED' }));
    expect(code(await act(opened.id, 'CONVERT_TO_REFUND', { amountPaise: 100 }))).toBe('GOODS_NEED_CHECKING');
    const check = (decision: string) => w.helper.post(`${api}/orders/${orderId}/goods-check`).send({ decision, note: 'Cracked too', items: [{ productId: notebook, backToStock: 0, writeOff: 1 }] });
    expect(code(await check('CANCEL'))).toBe('INVALID_ORDER_TRANSITION');
    ok(await check('WAIT_FOR_STOCK'));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
    expect(code(await status(orderId, 'OUT_FOR_DELIVERY'))).toBe('AWAITING_STOCK');
    ok(await act(opened.id, 'RESERVE_STOCK'));
    ok(await status(orderId, 'OUT_FOR_DELIVERY'));
    ok(await status(orderId, 'DELIVERED', { openBoxAccepted: true }));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 7, reservedQuantity: 0 });
    expect(await prisma.returnCase.findUnique({ where: { id: opened.id } })).toMatchObject({ status: 'COMPLETED' });
  });
});

describe('a refund instead', () => {
  it('is offered, agreed by phone, and then continues as an ordinary return', async () => {
    const order = await bought();
    const { caseId, orderId } = await replacing(order);
    const quote = ok(await w.helper.get(`${api}/returns/${caseId}/refund-quote`));
    // Everything goes back, so the delivery charge does too.
    expect(quote.refundPaise).toBe(order.grandTotalPaise);
    expect(ok(await act(caseId, 'OFFER_REFUND')).replacement).toMatchObject({ refundOfferPaise: order.grandTotalPaise, refundOfferedByName: expect.any(String) });
    expect(code(await act(caseId, 'CONVERT_TO_REFUND', { amountPaise: quote.refundPaise - 1 }))).toBe('RETURN_CONFLICT');
    expect(ok(await act(caseId, 'CONVERT_TO_REFUND', { amountPaise: quote.refundPaise }))).toMatchObject({ kind: 'RETURN_REFUND', status: 'APPROVED', approvedAmountPaise: quote.refundPaise, replacement: { refundAgreedBy: 'PHONE', order: { orderStatus: 'CANCELLED' } } });
    expect(await prisma.order.findUnique({ where: { id: orderId } })).toMatchObject({ orderStatus: 'CANCELLED' });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 0 });
    expect(ok(await receive(caseId)).status).toBe('APPROVED');
    expect(ok(await act(caseId, 'PAY_REFUND', { payoutReference: 'CASH-1' })).status).toBe('COMPLETED');
    expect(code(await open(order.id, order.line(notebook)))).toBe('RETURN_NOT_ALLOWED');
    expect(await events()).toEqual(expect.arrayContaining(['REPLACEMENT_REFUND_OFFERED', 'RETURN_APPROVED', 'REFUND_COMPLETED']));
  });

  it('is too late once the replacement is on the road or delivered', async () => {
    const { caseId, orderId } = await replacing(await bought());
    ok(await receive(caseId));
    await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY']);
    for (const action of ['OFFER_REFUND', 'WAIT_FOR_STOCK']) expect(code(await act(caseId, action))).toBe('RETURN_CONFLICT');
    expect(code(await act(caseId, 'CONVERT_TO_REFUND', { amountPaise: 1 }))).toBe('RETURN_CONFLICT');
    expect(code(await act(caseId, 'CLOSE_WITHOUT_REPLACEMENT', { customerReason: 'Too late now.' }))).toBe('RETURN_CONFLICT');
    await advance(w.helper, orderId, ['DELIVERED']);
    expect(code(await act(caseId, 'OFFER_REFUND'))).toBe('RETURN_CONFLICT');
  });

  it('works before approval too, with one delivery and one conversion racing for the same goods', async () => {
    const order = await bought();
    const opened = ok(await open(order.id, order.line(notebook)));
    expect(ok(await act(opened.id, 'CONVERT_TO_REFUND', { amountPaise: order.grandTotalPaise }))).toMatchObject({ kind: 'RETURN_REFUND', status: 'APPROVED' });

    const second = await bought();
    const { caseId, orderId } = await replacing(second);
    ok(await receive(caseId));
    await advance(w.helper, orderId, ['PACKED']);
    const [out, refund] = await Promise.all([status(orderId, 'OUT_FOR_DELIVERY'), act(caseId, 'CONVERT_TO_REFUND', { amountPaise: second.grandTotalPaise })]);
    expect([out.status, refund.status].sort()).toEqual([200, 409]);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(after.orderStatus).toBe(out.status === 200 ? 'OUT_FOR_DELIVERY' : 'CANCELLED');
    expect((await getStock(notebook)).reservedQuantity).toBe(out.status === 200 ? 1 : 0);
  });
});

describe('several times over', () => {
  it('returns a replaced item for what was first paid, never more, and never twice', async () => {
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    const { lineId } = await replaced(order);
    const account = (path: string) => `/api/v1/account/orders/${path}/returns`;
    const own = ok(await request(app).get(account(order.orderNumber)).auth(order.buyer.token, { type: 'bearer' }));
    const [first, second] = own.eligibility.items;
    // One bought unit is still there; the other is now the replacement, worth the same.
    expect(first).toMatchObject({ orderItemId: order.line(notebook), returnableQuantity: 1 });
    expect(second).toMatchObject({ orderItemId: lineId, returnableQuantity: 1, unitPricePaise: first.unitPricePaise });
    const items = [{ orderItemId: order.line(notebook), quantity: 1 }, { orderItemId: lineId, quantity: 1 }];
    const quote = async (chosen: object[]) => ok(await request(app).post(`${account(order.orderNumber)}/quote`).auth(order.buyer.token, { type: 'bearer' }).send({ items: chosen })).refundPaise;
    const one = await quote([items[1]!]);
    expect(one).toBe(first.unitPricePaise);
    expect(await quote(items)).toBe(order.grandTotalPaise);

    const returned = ok(await w.helper.post(`${api}/returns`).send({ clientRequestId: randomUUID(), orderId: order.id, kind: 'RETURN_REFUND', reason: 'Also bad', requestedAmountPaise: one, items: [items[1]] }));
    ok(await act(returned.id, 'APPROVE', { approvedAmountPaise: one }));
    ok(await receive(returned.id));
    ok(await act(returned.id, 'PAY_REFUND', { payoutReference: 'CASH-2' }));
    expect(code(await open(order.id, lineId))).toBe('RETURN_NOT_ALLOWED');
    expect(await quote([items[0]!])).toBe(order.grandTotalPaise - one);
    // The replacement order itself has no returns of its own.
    const replacement = await prisma.order.findFirstOrThrow({ where: { kind: 'REPLACEMENT' } });
    expect(code(await open(replacement.id, lineId))).toBe('RETURN_NOT_ALLOWED');
    expect(ok(await request(app).get(account(replacement.orderNumber)).auth(order.buyer.token, { type: 'bearer' })).eligibility.canRequest).toBe(false);
  });

  it('lets only a super admin allow a third replacement, and records it', async () => {
    const order = await bought();
    const second = await replaced(order, (await replaced(order)).lineId);
    const third = ok(await open(order.id, second.lineId));
    expect(third.replacement).toMatchObject({ number: 3, maxReplacements: 2 });
    expect((await approve(third.id)).status).toBe(403);
    expect(ok(await approve(third.id, w.owner)).status).toBe('APPROVED');
    expect(await prisma.securityAuditEvent.count({ where: { action: 'REPLACEMENT_LIMIT_OVERRIDDEN' } })).toBe(1);
    expect(await prisma.orderItem.findFirst({ where: { replacementGeneration: 3 } })).toMatchObject({ rootOrderItemId: order.line(notebook), replacesOrderItemId: second.lineId });
  });

  it('needs separate cases for a bought and a replaced unit of the same product', async () => {
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    const { lineId } = await replaced(order);
    const both = { items: [{ orderItemId: order.line(notebook), quantity: 1 }, { orderItemId: lineId, quantity: 1 }] };
    expect(code(await open(order.id, lineId, both))).toBe('REPLACEMENT_NOT_ELIGIBLE');
    ok(await open(order.id, lineId));
  });
});

describe('what a replacement order refuses', () => {
  it('every payment action, cancelling, and reopening its delivery', async () => {
    const { caseId, orderId } = await replacing(await bought());
    expect(code(await status(orderId, 'CANCELLED'))).toBe('INVALID_ORDER_TRANSITION');
    expect(code(await w.helper.post(`${api}/orders/${orderId}/payments`).send({ requestId: randomUUID(), amountPaise: 100, method: 'CASH' }))).toBe('PAYMENT_NOT_ALLOWED');
    expect(code(await w.owner.post(`${api}/orders/${orderId}/undo-collection`).send({ reason: 'Marked by mistake' }))).toBe('PAYMENT_NOT_ALLOWED');
    ok(await receive(caseId));
    await deliver(orderId);
    expect(code(await w.owner.post(`${api}/orders/${orderId}/reopen-delivery`).send({ reason: 'Marked by mistake' }))).toBe('ORDER_CORRECTION_NOT_ALLOWED');
    expect(await prisma.order.findUnique({ where: { id: orderId } })).toMatchObject({ paymentStatus: 'COLLECTED', amountPaidPaise: 0, orderStatus: 'DELIVERED' });
  });

  it('what customers\' apps can read: a replacement is not listed, one changed to a refund is', async () => {
    const order = await bought();
    const { caseId } = await replacing(order);
    const seen = async () => ok(await request(app).get(`/api/v1/account/orders/${order.orderNumber}/returns`).auth(order.buyer.token, { type: 'bearer' }));
    expect(await seen()).toMatchObject({ cases: [], eligibility: { canRequest: false, blockedReason: 'RETURN_OPEN' } });
    const quote = ok(await w.helper.get(`${api}/returns/${caseId}/refund-quote`));
    ok(await act(caseId, 'CONVERT_TO_REFUND', { amountPaise: quote.refundPaise }));
    expect((await seen()).cases).toMatchObject([{ id: caseId, kind: 'RETURN_REFUND', approvedAmountPaise: quote.refundPaise }]);
  });

  it('cancelling by the customer', async () => {
    const order = await bought();
    const { orderId } = await replacing(order);
    const { orderNumber } = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const res = await request(app).post(`/api/v1/account/orders/${orderNumber}/cancel`).auth(order.buyer.token, { type: 'bearer' }).send({});
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.order.findUnique({ where: { id: orderId } })).toMatchObject({ orderStatus: 'CONFIRMED' });
  });
});

describe('reports', () => {
  it('stay exactly the same before and after a replacement', async () => {
    for (let i = 0; i < 2; i += 1) await bought();
    const order = await bought();
    const { customerId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    const figures = async () => {
      forgetRanking();
      const dashboard = ok(await w.owner.get(`${api}/dashboard`));
      const insights = ok(await w.owner.get(`${api}/insights`));
      const customer = ok(await w.owner.get(`${api}/customers/${customerId}`));
      const totals = Object.fromEntries(Object.entries(customer).filter(([key]) => key !== 'recentOrders' && key !== 'returns'));
      return {
        dashboard: { todayOrders: dashboard.todayOrders, deliveredToday: dashboard.deliveredToday, revenue: dashboard.todayRevenuePaise, daily: dashboard.dailySales, top: dashboard.topProducts, insights: { ...dashboard.insights, outOfStockCount: 0 } },
        insights: { products: insights.products, areas: insights.areas, pincodes: insights.pincodes, customers: insights.customers },
        customer: totals, onOrder: ok(await w.owner.get(`${api}/orders/${order.id}`)).customer,
        mostBought: ok(await request(app).get('/api/v1/most-bought')),
      };
    };
    const before = await figures();
    const { orderId } = await replaced(order);
    expect(await figures()).toEqual(before);

    // Still work for the shop, and findable.
    expect(ok(await w.owner.get(`${api}/orders?kind=REPLACEMENT`)).items).toMatchObject([{ id: orderId, kind: 'REPLACEMENT', replacementFor: { orderNumber: order.orderNumber } }]);
    expect(ok(await w.owner.get(`${api}/orders?kind=STANDARD`)).pagination.total).toBe(3);
    expect(ok(await w.owner.get(`${api}/returns?kind=REPLACEMENT`)).pagination.total).toBe(1);
  });

  it('count replacements with their reasons and cost, and say when a cost is not known', async () => {
    await prisma.product.update({ where: { id: notebook }, data: { procurementCostPaise: 4000 } });
    const order = await bought([{ productId: notebook, quantity: 1 }, { productId: pencil, quantity: 1 }]);
    await replaced(order);
    // A later price change does not rewrite what it cost.
    await prisma.product.update({ where: { id: notebook }, data: { procurementCostPaise: 9000 } });
    await replaced(order, order.line(pencil));
    await replacing(await bought());
    const report = ok(await w.owner.get(`${api}/returns/replacements-report`));
    expect(report).toMatchObject({ replacements: 2, units: 2, costPaise: 4000, unitsWithoutCost: 1, reasons: [{ reason: 'DEFECTIVE', count: 2 }] });
    expect(report.products.find((row: { id: string }) => row.id === notebook)).toMatchObject({ units: 1, costPaise: 4000, unitsWithoutCost: 0, reasons: { DEFECTIVE: 1 } });
    expect(ok(await w.owner.get(`${api}/returns/replacements-report?from=2020-01-01&to=2020-01-02`)).replacements).toBe(0);
  });

  it('keep the returns page in step', async () => {
    const { caseId } = await replacing(await bought());
    expect(ok(await w.owner.get(`${api}/returns/summary`))).toMatchObject({ approved: 1, waitingPickup: 1, replacementsRequested: 0, replacementsAwaitingStock: 0, replacementsNotReady: 1 });
    expect(ok(await w.owner.get(`${api}/returns/pickups`)).unscheduled).toBe(1);
    ok(await receive(caseId));
    expect(ok(await w.owner.get(`${api}/returns/summary`))).toMatchObject({ waitingPickup: 0, replacementsNotReady: 0 });
  });
});
