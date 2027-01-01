import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  asChoices, describeReplacement, FAULT_OPTIONS, parseOrderReplacements, parseReplacement, refundInstead, replaceableNote,
} from '../../App/BuyNest/src/features/returns/replacement-model.js';
import { checkDraft, chosenItems } from '../../App/BuyNest/src/features/returns/return-request-model.js';
import { shopDayKey, startOfShopDay } from '../src/lib/time.js';
import { FAULT_REASONS } from '../src/modules/returns/replacements.service.js';
import { CUSTOMER_RETURN_REASONS } from '../src/modules/returns/customer-returns.schemas.js';
import { advance, app, createTestBuyer, getStock, orderPayload, prisma } from './helpers.js';
import { api, type RiderWorld, riderWorld } from './rider-world.js';

/** Replacements from the customer's side (Phase E, step 3): asking, following, withdrawing and taking a refund instead. */

let w: RiderWorld;
let notebook: string;
let pencil: string;
const DAY_MS = 24 * 60 * 60 * 1000;
const allow = (on = true) => prisma.setting.upsert({
  where: { key: 'replacements.customerRequestsEnabled' }, create: { key: 'replacements.customerRequestsEnabled', value: String(on) }, update: { value: String(on) },
});
beforeEach(async () => {
  w = await riderWorld();
  notebook = w.fixtures.products.notebook.id;
  pencil = w.fixtures.products.pencil.id;
  await prisma.product.updateMany({ where: { id: { in: [notebook, pencil] } }, data: { isReplaceable: true } });
  await allow();
});

type Body = { status: number; headers: Record<string, string>; body: { data?: any; error?: { code: string; message: string; details?: unknown } } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const code = (res: Body) => res.body.error?.code;
const ok = (res: Body) => { expect(res.status, JSON.stringify(res.body)).toBeLessThan(300); return res.body.data; };

type Buyer = { id: string; token: string };
type Bought = { id: string; orderNumber: string; grandTotalPaise: number; buyer: Buyer; line: (productId: string) => string };
async function bought(items = [{ productId: notebook, quantity: 1 }], { paid = true, statuses = ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED'] } = {}): Promise<Bought> {
  const buyer = await createTestBuyer();
  const placed = ok(await request(app).post('/api/v1/orders').auth(buyer.token, { type: 'bearer' }).send(orderPayload({ deliveryAreaId: w.fixtures.areas.standard.id, items })));
  const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: placed.orderNumber }, include: { items: true } });
  await advance(w.helper, order.id, statuses);
  if (paid) ok(await w.helper.patch(`${api}/orders/${order.id}/payment`).send({ paymentStatus: 'COLLECTED' }));
  return { id: order.id, orderNumber: order.orderNumber, grandTotalPaise: order.grandTotalPaise, buyer, line: (productId) => order.items.find((item) => item.productId === productId)!.id };
}

const url = (order: { orderNumber: string }, path = 'replacements') => `/api/v1/account/orders/${order.orderNumber}/${path}`;
const get = (order: Bought, path?: string, buyer = order.buyer) => request(app).get(url(order, path)).auth(buyer.token, { type: 'bearer' });
const post = (order: Bought, path: string, body: object, buyer = order.buyer) => request(app).post(url(order, path)).auth(buyer.token, { type: 'bearer' }).send(body);
/** By default: one notebook that does not work. */
const ask = (order: Bought, body: object = {}, buyer = order.buyer) =>
  post(order, 'replacements', { clientRequestId: randomUUID(), items: [{ orderItemId: order.line(notebook), quantity: 1 }], reason: 'DEFECTIVE', ...body }, buyer);
const withdraw = (order: Bought, caseId: string, requestId = randomUUID(), buyer = order.buyer) => post(order, `replacements/${caseId}/withdraw`, { requestId }, buyer);
const accept = (order: Bought, caseId: string, amountPaise = order.grandTotalPaise, requestId = randomUUID(), buyer = order.buyer) =>
  post(order, `replacements/${caseId}/accept-refund`, { requestId, amountPaise }, buyer);
/** What the app makes of the answer, so the server and the app are tested together. */
const seen = async (order: Bought) => parseOrderReplacements(ok(await get(order)));

const act = (caseId: string, action: string, extra: object = {}) => w.helper.post(`${api}/returns/${caseId}/actions`).send({ requestId: randomUUID(), note: `Step ${action}`, action, ...extra });
const receive = async (caseId: string) => {
  const row = ok(await w.helper.get(`${api}/returns/${caseId}`));
  return act(caseId, 'RECEIVE', { items: row.items.map((item: { id: string; quantity: number }) => ({ itemId: item.id, receivedQuantity: item.quantity, sellableQuantity: 0, conditionNote: 'Broken' })) });
};
const approve = async (caseId: string, mode = 'PICKUP_FIRST') => ok(await act(caseId, 'APPROVE_REPLACEMENT', { mode })).replacement.order as { id: string; orderNumber: string };
const status = (orderId: string, to: string, extra: object = {}) => w.helper.patch(`${api}/orders/${orderId}/status`).send({ status: to, ...extra });
const events = async () => (await prisma.notificationEvent.findMany({ orderBy: { createdAt: 'asc' }, select: { eventKey: true } })).map((event) => event.eventKey);

describe('asking for a replacement', () => {
  it('is off until the shop turns it on, which staff-opened replacements do not need', async () => {
    await prisma.setting.deleteMany({ where: { key: 'replacements.customerRequestsEnabled' } });
    const settings = JSON.stringify(ok(await w.owner.get(`${api}/settings`)));
    expect(settings).toContain('replacements.customerRequestsEnabled');
    const order = await bought();
    expect(await seen(order)).toMatchObject({ canRequest: false, blockedReason: 'REPLACEMENTS_OFF', cases: [] });
    expect((await ask(order)).body.error).toMatchObject({ code: 'REPLACEMENT_NOT_ELIGIBLE', details: { reason: 'REPLACEMENTS_OFF' } });
    const product = async () => ok(await request(app).get(`/api/v1/products/${notebook}`)).policy;
    expect(await product()).not.toHaveProperty('replaceDays');

    const opened = ok(await w.helper.post(`${api}/returns`).send({
      clientRequestId: randomUUID(), orderId: order.id, kind: 'REPLACEMENT', faultReason: 'MISSING_PARTS', reason: 'Private staff note', requestedAmountPaise: 0, items: [{ orderItemId: order.line(notebook), quantity: 1 }],
    }));
    const view = await get(order);
    expect(parseOrderReplacements(ok(view)).cases).toMatchObject([{ id: opened.id, stage: 'REQUESTED', requestedBy: 'SHOP', reason: 'MISSING_PARTS', canWithdraw: false }]);
    expect(JSON.stringify(view.body)).not.toContain('Private staff note');
    expect(code(await withdraw(order, opened.id))).toBe('RETURN_CANNOT_BE_WITHDRAWN');

    ok(await w.owner.patch(`${api}/settings`).send({ changes: { 'replacements.customerRequestsEnabled': 'true', 'replacements.windowDays': '12' } }));
    expect((await product()).replaceDays).toBe(12);
  });

  it('opens a case the shop decides on, with the customer\'s words, and moves no stock', async () => {
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    const view = await get(order);
    expect(view.headers['cache-control']).toBe('no-store');
    expect(parseOrderReplacements(view.body.data)).toMatchObject({
      canRequest: true, blockedReason: null, message: null,
      items: [{ orderItemId: order.line(notebook), purchasedQuantity: 2, replaceableQuantity: 2, blocked: null, isReplacement: false, refundBy: 'RETURN', lastDay: shopDayKey(new Date(startOfShopDay(new Date()).getTime() + 7 * DAY_MS)) }],
    });
    const stock = await getStock(notebook);
    const res = await ask(order, { details: 'The pages  fall out.' });
    expect(res.status).toBe(201);
    expect(parseReplacement(res.body.data)).toMatchObject({ stage: 'REQUESTED', requestedBy: 'CUSTOMER', reason: 'DEFECTIVE', orderNumber: null, refundOffer: null, canWithdraw: true, items: [{ quantity: 1 }] });
    expect(await getStock(notebook)).toEqual(stock);
    // Staff see who asked and why, and nothing is asked for in money.
    expect(ok(await w.helper.get(`${api}/returns/${res.body.data.id}`))).toMatchObject({
      kind: 'REPLACEMENT', status: 'REQUESTED', requestedBy: 'CUSTOMER', customerReason: 'DEFECTIVE', customerDetails: 'The pages fall out.', reason: 'Not working: The pages fall out.', requestedAmountPaise: 0,
      replacement: { faultReason: 'DEFECTIVE', number: 1 }, events: [{ action: 'REQUEST', actor: 'CUSTOMER' }],
    });
    expect((await events()).filter((key) => key === 'RETURN_REQUESTED')).toHaveLength(1);
    // Only one thing at a time, for returns and replacements together.
    expect(await seen(order)).toMatchObject({ canRequest: false, blockedReason: 'CASE_OPEN' });
    expect(code(await ask(order))).toBe('RETURN_ALREADY_OPEN');
    expect(code(await post(order, 'returns', { clientRequestId: randomUUID(), items: [{ orderItemId: order.line(notebook), quantity: 1 }], reason: 'DAMAGED' }))).toBe('RETURN_ALREADY_OPEN');
  });

  it('only for the account that bought it: not a stranger, a tracking link or a guest order', async () => {
    const order = await bought();
    const stranger = await createTestBuyer();
    expect((await request(app).get(url(order))).status).toBe(401);
    expect((await request(app).get(url(order)).set('X-Tracking-Token', 'x'.repeat(43))).status).toBe(401);
    expect((await get(order, undefined, stranger)).status).toBe(404);
    expect(code(await ask(order, {}, stranger))).toBe('ORDER_NOT_FOUND');
    const { id } = ok(await ask(order));
    expect((await withdraw(order, id, randomUUID(), stranger)).status).toBe(404);
    ok(await act(id, 'OFFER_REFUND'));
    expect((await accept(order, id, order.grandTotalPaise, randomUUID(), stranger)).status).toBe(404);
    // Another of the customer's own orders does not reach the case either.
    const other = await bought();
    await prisma.order.update({ where: { id: other.id }, data: { accountId: order.buyer.id } });
    expect(code(await withdraw({ ...other, buyer: order.buyer }, id))).toBe('RETURN_NOT_FOUND');
    expect(code(await accept({ ...other, buyer: order.buyer }, id))).toBe('RETURN_NOT_FOUND');
    await prisma.order.update({ where: { id: order.id }, data: { accountId: null } });
    expect((await get(order)).status).toBe(404);
    expect((await accept(order, id)).status).toBe(404);
  });

  it('needs a delivered and paid order, a fault, and units that are left', async () => {
    const onTheWay = await bought(undefined, { paid: false, statuses: ['CONFIRMED'] });
    expect((await seen(onTheWay)).blockedReason).toBe('NOT_DELIVERED');
    expect((await seen(await bought(undefined, { paid: false }))).blockedReason).toBe('NOT_PAID');
    const order = await bought([{ productId: notebook, quantity: 2 }]);
    expect((await ask(order, { reason: 'NO_LONGER_NEEDED' })).status).toBe(400);
    expect((await ask(order, { reason: 'OTHER' })).body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: [{ field: 'details' }] });
    expect((await ask(order, { details: 'See www.example.com' })).status).toBe(400);
    expect((await ask(order, { amountPaise: 1 })).status).toBe(400);
    expect(code(await ask(order, { items: [{ orderItemId: order.line(notebook), quantity: 3 }] }))).toBe('RETURN_NOT_ALLOWED');
    expect(code(await ask(order, { items: [{ orderItemId: (await bought()).line(notebook), quantity: 1 }] }))).toBe('RETURN_NOT_ALLOWED');
    expect(await prisma.returnCase.count()).toBe(0);
  });

  it('goes by what each item was bought with: replaceable or not, and for how long', async () => {
    await prisma.product.update({ where: { id: pencil }, data: { isReplaceable: false, isReturnable: false } });
    await prisma.product.update({ where: { id: notebook }, data: { replacementWindowDays: 3 } });
    const order = await bought([{ productId: notebook, quantity: 1 }, { productId: pencil, quantity: 1 }]);
    await prisma.product.update({ where: { id: notebook }, data: { isReplaceable: false } });
    const line = async (id: string) => (await seen(order)).items.find((item) => item.orderItemId === order.line(id))!;
    expect(await line(notebook)).toMatchObject({ replaceableQuantity: 1, refundBy: 'RETURN' });
    expect(await line(pencil)).toMatchObject({ replaceableQuantity: 0, blocked: 'NOT_REPLACEABLE', refundBy: 'CALL_SHOP', lastDay: null });
    const both = [notebook, pencil].map((id) => ({ orderItemId: order.line(id), quantity: 1 }));
    expect((await ask(order, { items: both })).body.error).toMatchObject({ code: 'REPLACEMENT_NOT_ELIGIBLE', details: { reason: 'NOT_REPLACEABLE' } });

    const deliveredDaysAgo = (days: number) => prisma.order.update({ where: { id: order.id }, data: { deliveredAt: new Date(startOfShopDay(new Date()).getTime() - days * DAY_MS + 60_000), returnWindowStartsAt: null } });
    await deliveredDaysAgo(3);
    expect(await line(notebook)).toMatchObject({ replaceableQuantity: 1, lastDay: shopDayKey(new Date()) });
    await deliveredDaysAgo(4);
    expect(await seen(order)).toMatchObject({ canRequest: false, blockedReason: 'WINDOW_CLOSED' });
    expect(await line(notebook)).toMatchObject({ replaceableQuantity: 0, blocked: 'WINDOW_CLOSED', refundBy: 'RETURN' });
    expect((await ask(order)).body.error?.details).toEqual({ reason: 'WINDOW_CLOSED' });

    // With nothing replaceable at all, and with the product's returns switched off by the shop.
    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { isReplaceable: false } });
    await prisma.setting.create({ data: { key: 'returns.customerRequestsEnabled', value: 'false' } });
    expect(await seen(order)).toMatchObject({ blockedReason: 'NOTHING_REPLACEABLE', items: [{ refundBy: 'CALL_SHOP' }, { refundBy: 'CALL_SHOP' }] });
  });

  it('is sent once, however often the phone sends it, and a key belongs to one request', async () => {
    const order = await bought();
    const body = { clientRequestId: randomUUID() };
    const [a, b] = await Promise.all([ask(order, body), ask(order, body)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.data.id).toBe(b.body.data.id);
    expect((await ask(order, body)).headers['idempotent-replayed']).toBe('true');
    expect(code(await ask(order, { ...body, reason: 'DAMAGED' }))).toBe('IDEMPOTENCY_CONFLICT');
    const asReturn = { ...body, items: [{ orderItemId: order.line(notebook), quantity: 1 }], reason: 'DAMAGED' };
    expect(code(await post(order, 'returns', asReturn))).toBe('IDEMPOTENCY_CONFLICT');
    expect(await prisma.returnCase.count()).toBe(1);
  });

  it('can be withdrawn until the shop decides, only as what it is', async () => {
    const order = await bought();
    const { id } = ok(await ask(order));
    // The return routes do not know it.
    expect(ok(await get(order, 'returns')).cases).toEqual([]);
    expect(code(await post(order, `returns/${id}/withdraw`, { requestId: randomUUID() }))).toBe('RETURN_NOT_FOUND');
    const requestId = randomUUID();
    expect(parseReplacement(ok(await withdraw(order, id, requestId)))).toMatchObject({ stage: 'WITHDRAWN', canWithdraw: false });
    expect(ok(await withdraw(order, id, requestId)).status).toBe('WITHDRAWN');
    expect(await seen(order)).toMatchObject({ canRequest: true });

    const again = ok(await ask(order));
    await approve(again.id);
    expect(code(await withdraw(order, again.id))).toBe('RETURN_CANNOT_BE_WITHDRAWN');
    // A return is not a replacement either.
    const second = await bought();
    const returned = ok(await post(second, 'returns', { clientRequestId: randomUUID(), items: [{ orderItemId: second.line(notebook), quantity: 1 }], reason: 'DAMAGED' }));
    expect(code(await withdraw(second, returned.id))).toBe('RETURN_NOT_FOUND');
  });

  it('is turned down with a reason the customer can read', async () => {
    const order = await bought();
    const { id } = ok(await ask(order));
    ok(await act(id, 'REJECT', { note: 'Private: third time this month', customerReason: 'This is normal for this paper.' }));
    const view = await get(order);
    const [row] = parseOrderReplacements(ok(view)).cases;
    expect(describeReplacement(row!)).toMatchObject({ label: 'Not accepted', tone: 'danger', detail: 'The shop could not replace this: This is normal for this paper.' });
    expect(JSON.stringify(view.body)).not.toContain('Private');
    expect(parseOrderReplacements(view.body.data).canRequest).toBe(true);
  });
});

describe('following it', () => {
  it('pickup first: from the pickup to the good one, on the original order', async () => {
    const order = await bought();
    const { id } = ok(await ask(order));
    const at = async () => { const row = (await seen(order)).cases[0]!; return { ...describeReplacement(row), stage: row.stage, row }; };
    const { id: orderId, orderNumber } = await approve(id);
    expect(await at()).toMatchObject({ stage: 'COLLECTING', label: 'Approved', row: { orderNumber, swapsAtDoor: false } });
    ok(await act(id, 'SCHEDULE_PICKUP', { pickupDate: '2099-01-05', pickupSlot: '10 am to 12 pm', riderId: w.ravi.id }));
    expect(await at()).toMatchObject({ label: 'Pickup planned', detail: expect.stringContaining('on 5 Jan 2099, 10 am to 12 pm.') });
    ok(await act(id, 'PICK_UP'));
    expect((await at()).stage).toBe('CHECKING');
    ok(await receive(id));
    expect((await at()).stage).toBe('PREPARING');
    await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY']);
    expect((await at()).stage).toBe('ON_THE_WAY');
    ok(await status(orderId, 'DELIVERY_FAILED', { note: 'Nobody home' }));
    expect(await at()).toMatchObject({ stage: 'NOT_DELIVERED', tone: 'danger' });
    await advance(w.helper, orderId, ['OUT_FOR_DELIVERY', 'DELIVERED']);
    expect((await at()).stage).toBe('REPLACED');
    // Rider and staff names stay with the shop.
    expect(JSON.stringify((await get(order)).body)).not.toContain('Ravi');

    // The replacement order says what it is and points back; the order bought does not change.
    expect(ok(await get({ ...order, orderNumber }, ''))).toMatchObject({ replacementFor: order.orderNumber, grandTotalPaise: 0 });
    expect(ok(await get(order, ''))).toMatchObject({ replacementFor: null, grandTotalPaise: order.grandTotalPaise });
    expect(ok(await get({ ...order, orderNumber }, 'replacements')).eligibility).toMatchObject({ canRequest: false, blockedReason: 'REPLACEMENT_ORDER' });
    expect((await ask({ ...order, orderNumber })).body.error).toMatchObject({ details: { reason: 'REPLACEMENT_ORDER' } });
  });

  it('swap: the item stays with the customer, who has the good one before the shop is done checking', async () => {
    const order = await bought();
    const { id } = ok(await ask(order));
    const { id: orderId } = await approve(id, 'SWAP');
    const row = async () => (await seen(order)).cases[0]!;
    expect(await row()).toMatchObject({ stage: 'PREPARING', swapsAtDoor: true });
    expect(describeReplacement(await row()).detail).toContain('keep the faulty item ready');
    await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY']);
    ok(await status(orderId, 'DELIVERED', { oldItemCollected: true }));
    expect(await row()).toMatchObject({ stage: 'REPLACED', swapsAtDoor: false });
    expect(ok(await w.helper.get(`${api}/returns/${id}`)).status).toBe('APPROVED');
    expect((await seen(order)).blockedReason).toBe('CASE_OPEN');
  });

  it('says when it waits for stock', async () => {
    await prisma.product.update({ where: { id: notebook }, data: { stockQuantity: 1 } });
    const order = await bought();
    const { id } = ok(await ask(order));
    await approve(id, 'SWAP');
    expect((await seen(order)).cases[0]).toMatchObject({ stage: 'WAITING_FOR_STOCK' });
    expect(await events()).toContain('REPLACEMENT_WAITING_FOR_STOCK');
  });

  it('a replacement has its own days; after two, only the shop can go on', async () => {
    const order = await bought();
    const replaceOnce = async (orderItemId: string) => {
      const { id } = ok(await ask(order, { items: [{ orderItemId, quantity: 1 }] }));
      const { id: orderId } = await approve(id);
      ok(await receive(id));
      await advance(w.helper, orderId, ['PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED']);
      return prisma.orderItem.findFirstOrThrow({ where: { orderId } });
    };
    const first = await replaceOnce(order.line(notebook));
    // The first purchase is long past its days; the replacement is not.
    const longAgo = new Date(Date.now() - 30 * DAY_MS);
    await prisma.order.update({ where: { id: order.id }, data: { deliveredAt: longAgo, returnWindowStartsAt: longAgo } });
    const view = await seen(order);
    expect(view.canRequest).toBe(true);
    expect(view.items).toMatchObject([
      { orderItemId: order.line(notebook), blocked: 'NONE_LEFT' },
      { orderItemId: first.id, replaceableQuantity: 1, isReplacement: true, refundBy: 'CALL_SHOP' },
    ]);
    const second = await replaceOnce(first.id);
    expect(await seen(order)).toMatchObject({ canRequest: false, blockedReason: 'LIMIT_REACHED' });
    expect((await ask(order, { items: [{ orderItemId: second.id, quantity: 1 }] })).body.error?.details).toEqual({ reason: 'LIMIT_REACHED' });
  });
});

describe('a refund instead', () => {
  it('is accepted while the offer stands, once, and goes on as an ordinary return', async () => {
    const order = await bought();
    const { id } = ok(await ask(order, { details: 'It fell apart.' }));
    expect(code(await accept(order, id))).toBe('REFUND_OFFER_ENDED');
    const { id: orderId } = await approve(id);
    expect((await getStock(notebook)).reservedQuantity).toBe(1);
    ok(await act(id, 'OFFER_REFUND'));
    expect((await seen(order)).cases[0]).toMatchObject({ refundOffer: order.grandTotalPaise });
    expect(code(await accept(order, id, order.grandTotalPaise - 1))).toBe('REFUND_OFFER_ENDED');
    expect((await post(order, `replacements/${id}/accept-refund`, { requestId: randomUUID() })).status).toBe(400);

    const requestId = randomUUID();
    const both = await Promise.all([accept(order, id, undefined, requestId), accept(order, id, undefined, requestId)]);
    for (const res of both) expect(ok(res)).toMatchObject({ id, kind: 'RETURN_REFUND', status: 'APPROVED', approvedAmountPaise: order.grandTotalPaise, reason: null, details: 'It fell apart.' });
    expect(code(await accept(order, id))).toBe('REFUND_OFFER_ENDED');
    expect(code(await accept(order, id, order.grandTotalPaise - 1, requestId))).toBe('IDEMPOTENCY_CONFLICT');

    expect(await prisma.order.findUnique({ where: { id: orderId } })).toMatchObject({ orderStatus: 'CANCELLED' });
    expect((await getStock(notebook)).reservedQuantity).toBe(0);
    // It left the replacements and is now with the returns, in words older apps know.
    expect((await seen(order)).cases).toEqual([]);
    const [listed] = ok(await get(order, 'returns')).cases;
    expect(listed).toMatchObject({ id, kind: 'RETURN_REFUND', reason: null });
    const shop = ok(await w.helper.get(`${api}/returns/${id}`));
    expect(shop).toMatchObject({ replacement: { refundAgreedBy: 'APP' } });
    expect(shop.events.filter((event: { action: string }) => event.action === 'CONVERT_TO_REFUND')).toMatchObject([{ actor: 'CUSTOMER', adminId: null }]);
    expect((await events()).filter((key) => key === 'RETURN_APPROVED')).toHaveLength(1);
    ok(await receive(id));
    expect(ok(await act(id, 'PAY_REFUND', { payoutReference: 'CASH-9' })).status).toBe('COMPLETED');
  });

  it('works before the shop approved, and with customer requests switched off', async () => {
    const order = await bought();
    const { id } = ok(await ask(order));
    ok(await act(id, 'OFFER_REFUND'));
    await allow(false);
    expect((await seen(order)).cases[0]).toMatchObject({ stage: 'REQUESTED', refundOffer: order.grandTotalPaise });
    expect(ok(await accept(order, id)).status).toBe('APPROVED');
  });

  it('is too late once the replacement left the shop, also when both happen at once', async () => {
    const start = async () => {
      const order = await bought();
      const { id } = ok(await ask(order));
      const made = await approve(id);
      ok(await receive(id));
      ok(await act(id, 'OFFER_REFUND'));
      await advance(w.helper, made.id, ['PACKED']);
      return { order, id, orderId: made.id };
    };
    const late = await start();
    await advance(w.helper, late.orderId, ['OUT_FOR_DELIVERY']);
    expect((await seen(late.order)).cases[0]).toMatchObject({ refundOffer: null, stage: 'ON_THE_WAY' });
    const refused = await accept(late.order, late.id);
    expect(refused.body.error).toMatchObject({ code: 'REFUND_OFFER_ENDED', message: expect.stringContaining('already on its way') });
    await advance(w.helper, late.orderId, ['DELIVERED']);
    expect(code(await accept(late.order, late.id))).toBe('REFUND_OFFER_ENDED');

    const race = await start();
    const [out, refund] = await Promise.all([status(race.orderId, 'OUT_FOR_DELIVERY'), accept(race.order, race.id)]);
    expect([out.status, refund.status].sort()).toEqual([200, 409]);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: race.orderId } })).orderStatus).toBe(out.status === 200 ? 'OUT_FOR_DELIVERY' : 'CANCELLED');
  });
});

describe('the app\'s own rules', () => {
  const line = (extra: object = {}) => ({
    orderItemId: 'a', productName: 'Lamp', packLabel: null, purchasedQuantity: 2, replaceableQuantity: 2, blocked: null, lastDay: '2027-01-05', isReplacement: false, refundBy: 'RETURN' as const, ...extra,
  });

  it('offers the reasons the server takes, and none that is a change of mind', () => {
    expect(FAULT_OPTIONS.map((option) => option.value)).toEqual([...FAULT_REASONS]);
    expect(CUSTOMER_RETURN_REASONS.filter((reason) => !(FAULT_REASONS as readonly string[]).includes(reason))).toEqual(['NOT_AS_DESCRIBED', 'NO_LONGER_NEEDED']);
  });

  it('checks the form before sending it', () => {
    const items = asChoices([line(), line({ orderItemId: 'b', replaceableQuantity: 0, blocked: 'NONE_LEFT' as const })]);
    const words = { noItem: 'item?', noReason: 'reason?' };
    expect(chosenItems({ a: 5, b: 1 }, items)).toEqual([{ orderItemId: 'a', quantity: 2 }]);
    expect(checkDraft({ selection: {}, items, reason: 'DAMAGED', details: '' }, words)).toEqual({ ok: false, message: 'item?' });
    expect(checkDraft({ selection: { a: 1 }, items, reason: null, details: '' }, words)).toEqual({ ok: false, message: 'reason?' });
    expect(checkDraft({ selection: { a: 1 }, items, reason: 'OTHER', details: '' }, words).ok).toBe(false);
    expect(checkDraft({ selection: { a: 1 }, items, reason: 'DEFECTIVE', details: ' ' }, words)).toEqual({ ok: true, body: { items: [{ orderItemId: 'a', quantity: 1 }], reason: 'DEFECTIVE' } });
  });

  it('always says how to get the money back instead', () => {
    const items = [line(), line({ orderItemId: 'b', refundBy: 'CALL_SHOP' as const })];
    expect(refundInstead(items, [])).toBe('RETURN');
    expect(refundInstead(items, ['a'])).toBe('RETURN');
    expect(refundInstead(items, ['a', 'b'])).toBe('CALL_SHOP');
    expect(refundInstead([items[1]!], [])).toBe('CALL_SHOP');
  });

  it('explains each item, and survives words from a newer server', () => {
    expect(replaceableNote(line())).toBe('You bought 2 · ask by 5 Jan 2027');
    expect(replaceableNote(line({ replaceableQuantity: 1 }))).toBe('You bought 2, 1 left to replace · ask by 5 Jan 2027');
    expect(replaceableNote(line({ isReplacement: true, purchasedQuantity: 1, replaceableQuantity: 1 }))).toBe('A replacement you received (1) · ask by 5 Jan 2027');
    expect(replaceableNote(line({ blocked: 'WINDOW_CLOSED' as const }))).toContain('ended on 5 Jan 2027');
    const row = parseReplacement({
      id: '1', reference: 'RT-1', stage: 'SENT_BY_DRONE', requestedBy: 'SHOP', reason: 'MELTED', mode: null, goodsStage: 'WAITING', order: null, refundOffer: null, createdAt: '2027-01-01T00:00:00.000Z', items: [], canWithdraw: false,
    });
    expect(row).toMatchObject({ stage: 'UNKNOWN', reason: null });
    expect(describeReplacement(row).label).toBe('In progress');
  });
});
