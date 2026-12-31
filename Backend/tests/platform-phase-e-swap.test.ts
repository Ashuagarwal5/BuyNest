import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newOperation, requestOf } from '../../App/DoorKartRider/src/features/operations/operation-model.js';
import { deliveredSteps } from '../../App/DoorKartRider/src/features/record/door-model.js';
import { collectedDraft, deliveredDraft, type Draft, swappedDraft } from '../../App/DoorKartRider/src/features/record/record-model.js';
import { parseActionAnswer, parseHistory, parseToday } from '../../App/DoorKartRider/src/services/api/rider-parse.js';
import { setMailTransport } from '../src/modules/settings/mailer.js';
import { type DoorWorld, doorWorld } from './delivery-door-world.js';
import { type AdminAgent, advance, getStock, prisma } from './helpers.js';
import { api, appGet, appPost, type Rider } from './rider-world.js';

/** Swapping a faulty item at the door (Phase E, step 2): both items in one visit, halfway visits, and the undo. */

let w: DoorWorld;
let notebook: string;
let pencil: string;
beforeEach(async () => {
  w = await doorWorld();
  notebook = w.fixtures.products.notebook.id;
  pencil = w.fixtures.products.pencil.id;
});
afterEach(async () => { await w.settled(); setMailTransport(null); });

type Body = { status: number; body: { data?: any; error?: { code: string; message: string } } }; // eslint-disable-line @typescript-eslint/no-explicit-any
const code = (res: Body) => res.body.error?.code;
const ok = (res: Body) => { expect(res.status, JSON.stringify(res.body)).toBeLessThan(300); return res.body.data; };

const act = (caseId: string, action: string, extra: object = {}, agent: AdminAgent = w.helper) =>
  agent.post(`${api}/returns/${caseId}/actions`).send({ requestId: randomUUID(), note: `Step ${action}`, action, ...extra });
const undo = (caseId: string, agent: AdminAgent = w.owner) => act(caseId, 'UNDO_SWAP', { note: 'Tapped by mistake' }, agent);
const getCase = async (caseId: string) => ok(await w.helper.get(`${api}/returns/${caseId}`));
const receive = async (caseId: string, extra: object = {}) => act(caseId, 'RECEIVE', {
  items: (await getCase(caseId)).items.map((item: { id: string; quantity: number }) => ({ itemId: item.id, receivedQuantity: item.quantity, sellableQuantity: 0, conditionNote: 'Broken', ...extra })),
});
const status = (orderId: string, to: string, extra: object = {}) => w.helper.patch(`${api}/orders/${orderId}/status`).send({ status: to, ...extra });

type Swap = Awaited<ReturnType<typeof w.order>> & { caseId: string; original: Awaited<ReturnType<typeof w.order>> };
/** A delivered, paid order whose faulty item is approved for a swap; the replacement stands at `statuses` with `rider`. */
async function swapFor(rider: Rider | null = w.ravi, { statuses = ['PACKED', 'OUT_FOR_DELIVERY'], items = [{ productId: notebook, quantity: 1 }], mode = 'SWAP' } = {}): Promise<Swap> {
  const original = await w.order(null, { items, statuses: ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY'] });
  // Delivered by the shop, whatever the shop's rule for codes is.
  await prisma.order.update({ where: { id: original.id }, data: { deliveryCodeRule: null } });
  ok(await status(original.id, 'DELIVERED', (await w.adminOrder(original)).openBox ? { openBoxAccepted: true } : {}));
  ok(await w.helper.patch(`${api}/orders/${original.id}/payment`).send({ paymentStatus: 'COLLECTED' }));
  const lines = await prisma.orderItem.findMany({ where: { orderId: original.id }, orderBy: { productName: 'asc' } });
  const opened = ok(await w.helper.post(`${api}/returns`).send({
    clientRequestId: randomUUID(), orderId: original.id, kind: 'REPLACEMENT', faultReason: 'DEFECTIVE', reason: 'It does not work', requestedAmountPaise: 0,
    items: lines.map((line) => ({ orderItemId: line.id, quantity: line.quantity })),
  }));
  const { id, orderNumber } = ok(await act(opened.id, 'APPROVE_REPLACEMENT', { mode })).replacement.order;
  if (rider) ok(await w.helper.post(`${api}/orders/${id}/rider`).send({ requestId: randomUUID(), riderId: rider.id }));
  await advance(w.helper, id, statuses);
  return { id, orderNumber, grandTotalPaise: 0, buyer: original.buyer, caseId: opened.id, original };
}
const keyed = async (o: { id: string }, rider: Rider, extra: object) => ({ requestId: randomUUID(), attemptKey: await w.deliveryKey(rider, o.id), ...extra });
const swapped = async (o: { id: string }, extra: object = {}, rider = w.ravi) => appPost(rider.auth, `/orders/${o.id}/swapped`, await keyed(o, rider, extra));
const collected = async (o: { id: string }, extra: object = {}, rider = w.ravi) => appPost(rider.auth, `/orders/${o.id}/collected`, await keyed(o, rider, { reason: 'The new one is broken too', ...extra }));
const task = async (o: { id: string }, rider = w.ravi) => (await appGet(rider.auth, '/today')).body.data.deliveries.find((row: { id: string }) => row.id === o.id);
const actions = async (caseId: string) => (await getCase(caseId)).events.map((event: { action: string }) => event.action);

describe('a swap at the door', () => {
  it('collects the faulty item and hands over the new one in one step, and closes once the shop checked it', async () => {
    const o = await swapFor(w.ravi, { statuses: [] });
    const before = await prisma.order.findUniqueOrThrow({ where: { id: o.original.id }, include: { items: true, payments: true, statusHistory: true } });
    expect(ok(await w.helper.get(`${api}/returns/summary`))).toMatchObject({ waitingPickup: 0, replacementsNotReady: 0 });
    expect(ok(await w.helper.get(`${api}/returns/pickups`)).unscheduled).toBe(0);
    // Nothing has to come back first.
    await advance(w.helper, o.id, ['PACKED', 'OUT_FOR_DELIVERY']);
    expect(await task(o)).toMatchObject({
      totalPaise: 0, amountDuePaise: 0, items: [{ quantity: 1 }],
      replacement: { originalOrderNumber: o.original.orderNumber, collect: [{ productName: before.items[0]!.productName, packLabel: null, quantity: 1 }] },
    });
    expect(await w.adminOrder(o)).toMatchObject({ allowedNextStatuses: ['DELIVERY_FAILED'], replacement: { mode: 'SWAP', swapPending: true, blockedBy: null, collect: [{ quantity: 1 }] } });
    // Plain Delivered would forget the faulty item: refused from the app, My day and the shop.
    expect(code(await w.delivered(o))).toBe('SWAP_REQUIRED');
    expect(code(await status(o.id, 'DELIVERED'))).toBe('SWAP_REQUIRED');
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 1 });

    const done = ok(await swapped(o));
    expect(done).toMatchObject({ result: 'APPLIED', order: { orderStatus: 'DELIVERED', amountDuePaise: 0 }, cashInHandPaise: 0 });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
    expect(await getCase(o.caseId)).toMatchObject({ status: 'APPROVED', goodsStage: 'PICKED_UP', pickedUpByName: 'Ravi', replacement: { order: { orderStatus: 'DELIVERED' } } });
    expect((await getCase(o.caseId)).replacement.replacedAt).not.toBeNull();

    ok(await receive(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ status: 'COMPLETED' });
    expect(await actions(o.caseId)).toEqual(['REQUEST', 'APPROVE', 'SWAP_COMPLETED', 'RECEIVE', 'COMPLETE']);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: o.original.id }, include: { items: true, payments: true, statusHistory: true } })).toEqual(before);
    const keys = (await prisma.notificationEvent.findMany({ select: { eventKey: true } })).map((row) => row.eventKey);
    expect(keys.filter((key) => key === 'REPLACEMENT_COMPLETED')).toHaveLength(1);
    expect(keys).not.toContain('RETURN_PICKED_UP');
  });

  it('is done once, however often the phone sends it, and is found by its request key', async () => {
    const o = await swapFor();
    const body = await keyed(o, w.ravi, {});
    const send = (path = 'swapped', extra: object = {}) => appPost(w.ravi.auth, `/orders/${o.id}/${path}`, { ...body, ...extra });
    const both = await Promise.all([send(), send()]);
    expect(both.map((res) => ok(res).result).sort()).toEqual(['APPLIED', 'REPLAYED']);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
    expect(code(await send('collected', { reason: 'Something else' }))).toBe('IDEMPOTENCY_CONFLICT');
    // Even after a super admin undid it: the same request never does it again.
    ok(await undo(o.caseId));
    expect(ok(await send()).result).toBe('REPLAYED');
    expect(await prisma.order.findUnique({ where: { id: o.id } })).toMatchObject({ orderStatus: 'OUT_FOR_DELIVERY' });
    const found = async (key: string) => ok(await appGet(w.ravi.auth, `/operations/${key}`)).applied;
    expect(await found(body.requestId)).toMatchObject({ action: 'SWAPPED', taskType: 'ORDER', taskId: o.id, reference: o.orderNumber });
    const half = await keyed(o, w.ravi, { reason: 'The new one is broken too' });
    ok(await appPost(w.ravi.auth, `/orders/${o.id}/collected`, half));
    expect(await found(half.requestId)).toMatchObject({ action: 'COLLECTED', taskId: o.id });
    const history = ok(await appGet(w.ravi.auth, '/history')).events.items;
    expect(history.map((event: { type: string; oldItemCollected: boolean }) => [event.type, event.oldItemCollected])).toEqual([['DELIVERY_FAILED', true], ['DELIVERED', true]]);
  });

  it('only by the rider who has it, once it is out, with the view they acted on', async () => {
    const waiting = await swapFor(w.ravi, { statuses: ['PACKED'] });
    expect(code(await swapped(waiting))).toBe('INVALID_ORDER_TRANSITION');
    const old = await keyed(waiting, w.ravi, {});
    expect((await appPost(w.sunil.auth, `/orders/${waiting.id}/swapped`, old)).status).toBe(404);
    ok(await status(waiting.id, 'OUT_FOR_DELIVERY'));
    expect(code(await appPost(w.ravi.auth, `/orders/${waiting.id}/swapped`, old))).toBe('TASK_CHANGED');
    // The case changing is enough: the customer brought the faulty item to the shop meanwhile.
    const seen = await keyed(waiting, w.ravi, {});
    ok(await receive(waiting.caseId));
    expect(code(await appPost(w.ravi.auth, `/orders/${waiting.id}/swapped`, seen))).toBe('TASK_CHANGED');
    expect((await task(waiting)).replacement.collect).toEqual([]);
    expect(code(await swapped(waiting))).toBe('RETURN_CONFLICT');
    ok(await w.delivered(waiting));
    expect(await getCase(waiting.caseId)).toMatchObject({ status: 'COMPLETED' });
    expect((await appPost(w.ravi.auth, `/orders/${waiting.id}/swapped`, { requestId: randomUUID() })).status).toBe(400);
  });

  it('needs the delivery code and the open-box check like any delivery', async () => {
    await prisma.product.update({ where: { id: notebook }, data: { openBoxDelivery: true } });
    await w.openBox(true);
    await w.mode('REQUIRED');
    const o = await swapFor();
    expect(code(await swapped(o, { openBoxAccepted: true }))).toBe('VERIFICATION_REQUIRED');
    await w.verified(o);
    expect(code(await swapped(o))).toBe('OPEN_BOX_CHECK_REQUIRED');
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'WAITING' });
    ok(await swapped(o, { openBoxAccepted: true }));
    expect((await w.adminOrder(o)).handover).toMatchObject({ verifiedBy: 'CODE', openBoxOutcome: 'ACCEPTED' });
  });

  it('can be recorded by the shop, for an order without a rider', async () => {
    const o = await swapFor(null);
    expect((await status(o.id, 'PACKED', { oldItemCollected: true })).status).toBe(400);
    const done = ok(await status(o.id, 'DELIVERED', { oldItemCollected: true }));
    expect(done).toMatchObject({ orderStatus: 'DELIVERED', replacement: { swapPending: false } });
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'PICKED_UP', pickedUpByName: 'Helper' });
    // Never on an ordinary order, nor on a pickup-first replacement.
    const plain = await w.order(null);
    expect(code(await status(plain.id, 'DELIVERED', { oldItemCollected: true }))).toBe('RETURN_CONFLICT');
    const first = await swapFor(null, { mode: 'PICKUP_FIRST', statuses: [] });
    expect((await w.adminOrder(first)).replacement).toMatchObject({ swapPending: false });
    ok(await receive(first.caseId));
    await advance(w.helper, first.id, ['PACKED', 'OUT_FOR_DELIVERY']);
    expect(code(await status(first.id, 'DELIVERED', { oldItemCollected: true }))).toBe('RETURN_CONFLICT');
    ok(await status(first.id, 'DELIVERED'));
  });

  it('has no pickup of its own, unless it becomes a refund', async () => {
    const o = await swapFor(null, { statuses: [] });
    const plan = { pickupDate: '2099-01-01', riderId: w.ravi.id };
    for (const [action, extra] of [['SCHEDULE_PICKUP', plan], ['PICK_UP', {}]] as const) expect(code(await act(o.caseId, action, extra))).toBe('RETURN_CONFLICT');
    expect(code(await w.helper.post(`${api}/returns/${o.caseId}/pickup-rider`).send({ requestId: randomUUID(), riderId: w.ravi.id }))).toBe('RETURN_CONFLICT');
    const offer = ok(await act(o.caseId, 'OFFER_REFUND')).replacement.refundOfferPaise;
    ok(await act(o.caseId, 'CONVERT_TO_REFUND', { amountPaise: offer }));
    expect(ok(await w.helper.get(`${api}/returns/summary`)).waitingPickup).toBe(1);
    ok(await act(o.caseId, 'SCHEDULE_PICKUP', plan));
    ok(await act(o.caseId, 'PICK_UP'));
  });
});

describe('a swap that stops halfway', () => {
  it('with nobody home: nothing is collected and it goes out again as a swap', async () => {
    const o = await swapFor();
    ok(await w.failed(o));
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'WAITING', status: 'APPROVED' });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 1 });
    ok(await status(o.id, 'OUT_FOR_DELIVERY'));
    expect((await task(o)).replacement.collect).toHaveLength(1);
    ok(await swapped(o));
  });

  it('with only the faulty item collected: it goes to the shop and the new one is delivered later', async () => {
    const o = await swapFor();
    const half = ok(await collected(o));
    expect(half).toMatchObject({ result: 'APPLIED', order: { orderStatus: 'DELIVERY_FAILED' } });
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'PICKED_UP', status: 'APPROVED', replacement: { replacedAt: null } });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 1 });
    expect((await prisma.notificationEvent.findMany({ select: { eventKey: true } })).map((row) => row.eventKey)).toContain('RETURN_PICKED_UP');
    ok(await receive(o.caseId));
    // Checked, but the customer has nothing yet.
    expect(await getCase(o.caseId)).toMatchObject({ status: 'APPROVED', goodsStage: 'RECEIVED' });
    ok(await status(o.id, 'OUT_FOR_DELIVERY'));
    expect((await task(o)).replacement).toMatchObject({ collect: [] });
    ok(await w.delivered(o));
    expect(await getCase(o.caseId)).toMatchObject({ status: 'COMPLETED' });
    expect(await actions(o.caseId)).toEqual(['REQUEST', 'APPROVE', 'OLD_ITEM_COLLECTED', 'RECEIVE', 'REPLACEMENT_DELIVERED', 'COMPLETE']);
  });

  it('can still become a refund, or be closed without a replacement', async () => {
    const refund = await swapFor();
    ok(await collected(refund));
    const offer = ok(await act(refund.caseId, 'OFFER_REFUND')).replacement.refundOfferPaise;
    ok(await act(refund.caseId, 'CONVERT_TO_REFUND', { amountPaise: offer }));
    expect(await getCase(refund.caseId)).toMatchObject({ kind: 'RETURN_REFUND', goodsStage: 'PICKED_UP' });
    const close = await swapFor();
    ok(await collected(close));
    ok(await act(close.caseId, 'CLOSE_WITHOUT_REPLACEMENT', { customerReason: 'We tested it and it works.' }));
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
  });

  it('with refused open-box goods: they are checked at the shop, whether the faulty item came along or not', async () => {
    await prisma.product.update({ where: { id: notebook }, data: { openBoxDelivery: true } });
    await w.openBox(true);
    const o = await swapFor();
    ok(await collected(o, { openBoxReason: 'DAMAGED' }));
    expect((await w.adminOrder(o)).handover).toMatchObject({ goodsNeedChecking: true, openBoxOutcome: 'REJECTED' });
    expect(code(await act(o.caseId, 'CLOSE_WITHOUT_REPLACEMENT', { customerReason: 'We tested it and it works.' }))).toBe('GOODS_NEED_CHECKING');
    ok(await w.helper.post(`${api}/orders/${o.id}/goods-check`).send({ decision: 'WAIT_FOR_STOCK', items: [{ productId: notebook, backToStock: 0, writeOff: 1 }], note: 'Cracked cover' }));
    expect(await w.adminOrder(o)).toMatchObject({ awaitingStock: true });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
  });
});

describe('undoing what was recorded at the door', () => {
  it('puts a swap back to "out for delivery" with the faulty item at the customer, for a super admin with a reason', async () => {
    const o = await swapFor();
    expect(code(await undo(o.caseId))).toBe('RETURN_CONFLICT');
    ok(await swapped(o));
    expect(code(await undo(o.caseId, w.helper))).toBe('FORBIDDEN');
    expect((await act(o.caseId, 'UNDO_SWAP', { note: 'No' }, w.owner)).status).toBe(400);
    const body = { requestId: randomUUID(), note: 'Wrong customer', action: 'UNDO_SWAP' };
    const send = () => w.owner.post(`${api}/returns/${o.caseId}/actions`).send(body);
    expect((await Promise.all([send(), send()])).map((res) => res.status)).toEqual([200, 200]);
    expect(await getStock(notebook)).toEqual({ stockQuantity: 9, reservedQuantity: 1 });
    expect(await getCase(o.caseId)).toMatchObject({ status: 'APPROVED', goodsStage: 'WAITING', pickedUpAt: null, pickedUpByName: null, replacement: { replacedAt: null, order: { orderStatus: 'OUT_FOR_DELIVERY', deliveredAt: null } } });
    expect(await prisma.securityAuditEvent.findMany({ where: { action: 'REPLACEMENT_SWAP_UNDONE' } })).toMatchObject([{ actorName: 'Owner', targetName: o.orderNumber, details: { undone: 'SWAP_COMPLETED', reason: 'Wrong customer' } }]);
    expect(code(await undo(o.caseId))).toBe('RETURN_CONFLICT');
    // And then properly.
    ok(await swapped(o));
    ok(await receive(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ status: 'COMPLETED' });
    expect(await getStock(notebook)).toEqual({ stockQuantity: 8, reservedQuantity: 0 });
    // The faulty item was checked: too late now.
    expect(code(await undo(o.caseId))).toBe('RETURN_CONFLICT');
  });

  it('asks for a new delivery code after an undo', async () => {
    await w.mode('REQUIRED');
    const o = await swapFor();
    await w.verified(o);
    ok(await swapped(o));
    ok(await undo(o.caseId));
    expect(await w.state(o)).toMatchObject({ state: 'NOT_SENT' });
    expect(code(await swapped(o))).toBe('VERIFICATION_REQUIRED');
  });

  it('also undoes "only the faulty item collected", leaving the order where it is', async () => {
    const o = await swapFor();
    ok(await collected(o));
    ok(await undo(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'WAITING', replacement: { order: { orderStatus: 'DELIVERY_FAILED' } } });
    ok(await status(o.id, 'OUT_FOR_DELIVERY'));
    expect((await task(o)).replacement.collect).toHaveLength(1);
    // Collected, delivered plainly, then both undone, one after the other.
    ok(await collected(o));
    ok(await status(o.id, 'OUT_FOR_DELIVERY'));
    ok(await w.delivered(o));
    ok(await undo(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'PICKED_UP', replacement: { replacedAt: null, order: { orderStatus: 'OUT_FOR_DELIVERY' } } });
    ok(await undo(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ goodsStage: 'WAITING' });
    ok(await swapped(o));
  });

  it('reopens a pickup-first case that closed with a mistaken delivery, unless something rests on it', async () => {
    const o = await swapFor(null, { mode: 'PICKUP_FIRST', statuses: [] });
    ok(await receive(o.caseId, { sellableQuantity: 1 }));
    await advance(w.helper, o.id, ['PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED']);
    expect(await getCase(o.caseId)).toMatchObject({ status: 'COMPLETED' });
    ok(await undo(o.caseId));
    expect(await getCase(o.caseId)).toMatchObject({ status: 'APPROVED', completedAt: null, goodsStage: 'RECEIVED', replacement: { order: { orderStatus: 'OUT_FOR_DELIVERY' } } });
    ok(await status(o.id, 'DELIVERED'));
    expect(await getCase(o.caseId)).toMatchObject({ status: 'COMPLETED' });
    // The new item is faulty too: its own case rests on this delivery.
    const line = await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.id } });
    ok(await w.helper.post(`${api}/returns`).send({
      clientRequestId: randomUUID(), orderId: o.original.id, kind: 'REPLACEMENT', faultReason: 'DEFECTIVE', reason: 'Also broken', requestedAmountPaise: 0, items: [{ orderItemId: line.id, quantity: 1 }],
    }));
    expect(code(await undo(o.caseId))).toBe('RETURN_CONFLICT');
  });

  it('is the way out when the shop finds an item missing after a swap', async () => {
    const o = await swapFor(w.ravi, { items: [{ productId: notebook, quantity: 2 }, { productId: pencil, quantity: 1 }] });
    expect((await task(o)).replacement.collect).toHaveLength(2);
    ok(await swapped(o));
    const short = await receive(o.caseId, { receivedQuantity: 1 });
    expect([code(short), short.body.error!.message]).toEqual(['RETURN_CONFLICT', expect.stringContaining('undo the swap')]);
    ok(await undo(o.caseId));
  });
});

describe('the rider app against this API', () => {
  const taskOf = async (o: { id: string }) => parseToday((await appGet(w.ravi.auth, '/today')).body.data).deliveries.find((row) => row.id === o.id)!;
  /** Sends exactly what the phone would save and send. */
  const record = async (draft: Draft) => {
    const { path, body } = requestOf(newOperation({ ...draft, riderId: w.ravi.id }, randomUUID(), Date.now(), true)!);
    return appPost(w.ravi.auth, path.replace(/^\/rider/, ''), body);
  };

  it('shows a swap, records both ways it can end, and names them in the history', async () => {
    const o = await swapFor();
    const listed = await taskOf(o);
    expect(listed.replacement).toMatchObject({ originalOrderNumber: o.original.orderNumber, collect: [{ quantity: 1, openBox: false }] });
    expect(deliveredSteps(listed)).toEqual(['collect', 'confirm']);
    expect(code(await record(deliveredDraft(listed, 0)))).toBe('SWAP_REQUIRED');
    const half = await record(collectedDraft(listed, 'The new item is faulty too', 'NEW_ITEM_FAULTY'));
    expect(parseActionAnswer(ok(half))).toMatchObject({ orderStatus: 'DELIVERY_FAILED', cashInHandPaise: 0 });
    // Out again: the faulty item is at the shop, so it is an ordinary delivery without cash.
    ok(await status(o.id, 'OUT_FOR_DELIVERY'));
    const again = await taskOf(o);
    expect([again.replacement!.collect, deliveredSteps(again)]).toEqual([[], ['confirm']]);
    ok(await record(deliveredDraft(again, 0)));
    const other = await swapFor();
    ok(await record(swappedDraft(await taskOf(other))));
    const events = parseHistory(ok(await appGet(w.ravi.auth, '/history'))).events.items;
    expect(events.map((event) => [event.type, event.oldItemCollected])).toEqual([['DELIVERED', true], ['DELIVERED', false], ['DELIVERY_FAILED', true]]);
  });
});

describe('two things at once', () => {
  it('a swap and a case step never block each other, and only one of two endings happens', async () => {
    const o = await swapFor();
    const [body, other] = [await keyed(o, w.ravi, {}), await keyed(o, w.ravi, { reason: 'The new one is broken too' })];
    const [swap, half, reject, refund] = await Promise.all([
      appPost(w.ravi.auth, `/orders/${o.id}/swapped`, body), appPost(w.ravi.auth, `/orders/${o.id}/collected`, other),
      act(o.caseId, 'REJECT'), act(o.caseId, 'OFFER_REFUND'),
    ]);
    expect([swap.status, half.status].sort()).toEqual([200, 409]);
    for (const res of [swap, half, reject, refund]) expect(res.status, JSON.stringify(res.body)).toBeLessThan(500);
    const row = await getCase(o.caseId);
    expect(row).toMatchObject({ goodsStage: 'PICKED_UP', status: 'APPROVED' });
  });
});
