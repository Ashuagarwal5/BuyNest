import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type AppliedTasks, withApplied } from '../../App/DoorKartRider/src/features/operations/applied-tasks.js';
import { canDismiss, newOperation, parseOperation, reportOf, requestOf, taskTypeOf } from '../../App/DoorKartRider/src/features/operations/operation-model.js';
import {
  codeDigits, deliveredSteps, doorNotes, isCodeDone, isSwap, latestVerification, resendWait,
} from '../../App/DoorKartRider/src/features/record/door-model.js';
import {
  COLLECTED_REASONS, collectedDraft, deliveredDraft, type Draft, OPEN_BOX_REASONS, reasonText, refusedDraft, startDraft, swappedDraft,
} from '../../App/DoorKartRider/src/features/record/record-model.js';
import { parseActionAnswer, parseCodeAnswer, parseToday } from '../../App/DoorKartRider/src/services/api/rider-parse.js';
import type { Delivery, TaskItem, Verification } from '../../App/DoorKartRider/src/types/rider.js';
import { OpenBoxReason } from '../src/generated/prisma/client.js';
import { setMailTransport } from '../src/modules/settings/mailer.js';
import { type DoorWorld, doorWorld } from './delivery-door-world.js';
import { prisma } from './helpers.js';
import { appGet, appPost } from './rider-world.js';

/** The rider app at the customer's door: its own rules for the code and the open-box check, then those against the real API. */

const T0 = Date.parse('2026-12-28T10:00:00.000Z');
const verification = (extra: Partial<Verification> = {}): Verification => ({
  rule: 'REQUIRED', state: 'NOT_SENT', canSend: true, verifiedBy: null, expiresAt: null, triesLeft: null, emailStatus: null, ...extra,
});
const item = (openBox: boolean): TaskItem => ({ productName: 'Notebook', packLabel: null, quantity: 1, openBox });

describe('the steps at the door', () => {
  it('asks only for what the order needs, and for the cash last', () => {
    const steps = (code: Verification | null, openBox: boolean, amountDuePaise: number) => deliveredSteps({ verification: code, items: [item(false), item(openBox)], amountDuePaise, replacement: null });
    expect(steps(null, false, 0)).toEqual(['confirm']);
    expect(steps(null, false, 100)).toEqual(['cash', 'confirm']);
    expect(steps(verification(), true, 100)).toEqual(['code', 'openBox', 'cash', 'confirm']);
    expect(steps(verification(), false, 0)).toEqual(['code', 'confirm']);
  });

  it('goes on without a code only when the shop made codes optional', () => {
    expect(isCodeDone(null, false)).toBe(true);
    expect(isCodeDone(verification({ state: 'VERIFIED' }), false)).toBe(true);
    for (const state of ['NOT_SENT', 'SENT', 'EXPIRED', 'LOCKED'] as const) {
      expect(isCodeDone(verification({ state }), true), state).toBe(false);
      expect(isCodeDone(verification({ state, rule: 'OPTIONAL' }), true), state).toBe(true);
      expect(isCodeDone(verification({ state, rule: 'OPTIONAL' }), false), state).toBe(false);
    }
  });

  it('believes the newer of the list and its own last answer', () => {
    const listed = verification();
    const right = verification({ state: 'VERIFIED' });
    expect(latestVerification(listed, T0, null)).toBe(listed);
    expect(latestVerification(listed, T0, { verification: right, at: T0 + 1 })).toBe(right);
    // A refund made the code void meanwhile, or the shop switched codes off.
    expect(latestVerification(listed, T0 + 2, { verification: right, at: T0 + 1 })).toBe(listed);
    expect(latestVerification(listed, T0, { verification: null, at: T0 + 1 })).toBeNull();
  });

  it('takes the digits from what was typed, and never blocks "Send again" for more than a minute', () => {
    expect(['123 456', '12-34-56', '1234567', 'abc', ''].map(codeDigits)).toEqual(['123456', '123456', '123456', '', '']);
    expect([resendWait(null, T0), resendWait(T0, T0), resendWait(T0, T0 + 59_100), resendWait(T0, T0 + 60_000)]).toEqual([0, 60, 1, 0]);
    // The phone's clock was set back by an hour after sending.
    expect(resendWait(T0, T0 - 3_600_000)).toBe(60);
  });

  it('tells the rider beforehand, only for a delivery on its way', () => {
    const notes = (extra: Partial<Delivery>) => doorNotes({ orderStatus: 'OUT_FOR_DELIVERY', items: [], verification: null, replacement: null, ...extra });
    expect(notes({})).toEqual([]);
    expect(notes({ verification: verification(), items: [item(true)] })).toEqual(['Ask for the customer’s delivery code.', expect.stringMatching(/look at the open-box items/)]);
    expect(notes({ verification: verification({ rule: 'OPTIONAL' }) })[0]).toMatch(/if you can/);
    expect(notes({ verification: verification({ canSend: false }) })[0]).toMatch(/Call the shop/);
    expect(notes({ verification: verification({ state: 'VERIFIED' }) })).toEqual(['The delivery is verified.']);
    expect(notes({ orderStatus: 'PACKED', items: [item(true)] })).toEqual([]);
  });

  it('for a swap also asks for the faulty item, after the look at the new one', () => {
    const swap = { originalOrderNumber: 'DK-0', collect: [item(false)] };
    const nothingLeft = { ...swap, collect: [] };
    const steps = (replacement: Delivery['replacement']) => deliveredSteps({ verification: verification(), items: [item(true)], amountDuePaise: 0, replacement });
    expect(steps(swap)).toEqual(['code', 'openBox', 'collect', 'confirm']);
    // Collected earlier, or a pickup-first replacement: an ordinary delivery.
    expect(steps(nothingLeft)).toEqual(['code', 'openBox', 'confirm']);
    expect([isSwap({ replacement: swap }), isSwap({ replacement: nothingLeft }), isSwap({ replacement: null })]).toEqual([true, false, false]);
    const notes = (replacement: Delivery['replacement']) => doorNotes({ orderStatus: 'OUT_FOR_DELIVERY', items: [item(true)], verification: null, replacement });
    expect(notes(swap)).toEqual([expect.stringMatching(/look at the new item/), expect.stringMatching(/Collect the faulty item/)]);
    expect(notes(nothingLeft)).toHaveLength(1);
  });
});

describe('what the phone saves', () => {
  const delivery = { id: 'o1', orderNumber: 'DK-1', attemptKey: 'a1.k', items: [item(true)] } as Delivery;
  const saved = (draft: Draft) => newOperation({ ...draft, riderId: 'ravi' }, randomUUID(), T0, true)!;

  it('says that open-box items were accepted, and only then', () => {
    expect(deliveredDraft(delivery, 500).body).toEqual({ cashCollectedPaise: 500, openBoxAccepted: true });
    expect(deliveredDraft({ ...delivery, items: [item(false)] }, 500).body).toEqual({ cashCollectedPaise: 500 });
  });

  it('has a reason the server knows for every refusal, in words that fit', () => {
    expect(OPEN_BOX_REASONS.map((reason) => reason.code).sort()).toEqual(Object.values(OpenBoxReason).sort());
    for (const { code } of OPEN_BOX_REASONS) {
      const text = reasonText(OPEN_BOX_REASONS, code, 'x'.repeat(120));
      const draft = refusedDraft(delivery, text.ok ? text.value : '', code);
      expect(draft).toMatchObject({ action: 'FAILED', amountPaise: 0, body: { openBoxReason: code } });
      expect(draft.body.reason!.length).toBeLessThanOrEqual(300);
    }
  });

  it('reads both back after the app was closed, and refuses what it does not understand', () => {
    for (const draft of [deliveredDraft(delivery, 500), refusedDraft(delivery, 'Damaged', 'DAMAGED'), swappedDraft(delivery), collectedDraft(delivery, 'Faulty too', 'NEW_ITEM_FAULTY')]) {
      const operation = saved(draft);
      expect(parseOperation(JSON.parse(JSON.stringify(operation)))).toEqual(operation);
    }
    const operation = saved(deliveredDraft(delivery, 500));
    expect(parseOperation({ ...operation, body: { ...operation.body, openBoxAccepted: 'yes' } })).toBeNull();
    expect(parseOperation({ ...operation, body: { ...operation.body, openBoxReason: 1 } })).toBeNull();
  });

  it('keeps both ends of a swap without cash, so there is nothing to send to the shop', () => {
    const swap = saved(swappedDraft(delivery));
    expect(requestOf(swap)).toEqual({ path: '/rider/orders/o1/swapped', body: { requestId: swap.id, attemptKey: 'a1.k', openBoxAccepted: true } });
    expect(swappedDraft({ ...delivery, items: [item(false)] }).body).toEqual({});
    const half = saved(collectedDraft(delivery, 'Faulty too', 'NEW_ITEM_FAULTY'));
    expect(requestOf(half)).toMatchObject({ path: '/rider/orders/o1/collected', body: { reason: 'Faulty too', openBoxReason: 'DAMAGED' } });
    // The new item was never at the door, or is not an open-box one: nothing for the shop to check.
    expect(collectedDraft(delivery, 'Left at the shop', 'NEW_ITEM_NOT_WITH_ME').body).toEqual({ reason: 'Left at the shop' });
    expect(collectedDraft({ ...delivery, items: [item(false)] }, 'Faulty too', 'NEW_ITEM_FAULTY').body).toEqual({ reason: 'Faulty too' });
    for (const operation of [swap, half]) {
      expect([taskTypeOf(operation.action), reportOf(operation), canDismiss({ ...operation, state: 'REFUSED' })]).toEqual(['ORDER', null, true]);
    }
    expect(COLLECTED_REASONS.flatMap((reason) => reason.openBox ?? []).every((code) => code in OpenBoxReason)).toBe(true);
  });
});

describe('against the real API', () => {
  let w: DoorWorld;
  beforeEach(async () => {
    w = await doorWorld();
    await prisma.product.update({ where: { id: w.fixtures.products.notebook.id }, data: { openBoxDelivery: true } });
    await w.openBox(true);
    await w.mode('REQUIRED');
  });
  afterEach(async () => { await w.settled(); setMailTransport(null); });

  const list = async () => parseToday((await appGet(w.ravi.auth, '/today')).body.data);
  const taskOf = async (id: string) => (await list()).deliveries.find((delivery) => delivery.id === id)!;
  /** Sends exactly what the phone would save and send. */
  const record = async (draft: Draft) => {
    const { path, body } = requestOf(newOperation({ ...draft, riderId: w.ravi.id }, randomUUID(), Date.now(), true)!);
    return appPost(w.ravi.auth, path.replace(/^\/rider/, ''), body);
  };

  it('knows about the code right after Start, without loading the list again, and delivers with it', async () => {
    const o = await w.order(w.ravi, { statuses: ['CONFIRMED', 'PACKED'] });
    const before = await list();
    expect(before.deliveries[0]).toMatchObject({ orderStatus: 'PACKED', verification: null, items: [{ openBox: true }] });
    const started = await record(startDraft(before.deliveries[0]!));
    expect(started.status).toBe(200);
    expect(Object.keys(started.body.data.order)).not.toContain('accountId');
    const applied: AppliedTasks = new Map([[o.id, { action: 'START', answer: parseActionAnswer(started.body.data), at: T0 + 1 }]]);
    const task = withApplied(before, T0, applied).deliveries[0]!;
    expect(task).toMatchObject({ orderStatus: 'OUT_FOR_DELIVERY', verification: { rule: 'REQUIRED', state: 'NOT_SENT', canSend: true } });
    expect(deliveredSteps(task)).toEqual(['code', 'openBox', 'cash', 'confirm']);

    const sent = await appPost(w.ravi.auth, `/orders/${o.id}/code`, { attemptKey: task.attemptKey });
    expect(parseCodeAnswer(sent.body.data)).toMatchObject({ state: 'SENT', triesLeft: 5 });
    const code = await w.codeOf(o);
    expect((await appPost(w.ravi.auth, `/orders/${o.id}/verify`, { attemptKey: task.attemptKey, code: w.wrong(code) })).status).toBe(422);
    expect(parseCodeAnswer((await appGet(w.ravi.auth, `/orders/${o.id}/code`)).body.data)).toMatchObject({ state: 'SENT', triesLeft: 4 });
    const right = await appPost(w.ravi.auth, `/orders/${o.id}/verify`, { attemptKey: task.attemptKey, code });
    expect(parseCodeAnswer(right.body.data)).toMatchObject({ state: 'VERIFIED', verifiedBy: 'CODE' });
    // The code moved no key: what the phone knows from Start is still good.
    const done = await record(deliveredDraft(task, task.amountDuePaise));
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(parseActionAnswer(done.body.data)).toMatchObject({ orderStatus: 'DELIVERED', verification: null, cashInHandPaise: o.grandTotalPaise });
  });

  it('is refused without the code, and sees the shop\'s help', async () => {
    const o = await w.order();
    expect((await record(deliveredDraft(await taskOf(o.id), 0))).body.error.code).toBe('VERIFICATION_REQUIRED');
    expect((await w.assist(w.owner, o, 'NO_INTERNET')).status).toBeLessThan(300);
    expect(await taskOf(o.id)).toMatchObject({ verification: { state: 'VERIFIED', verifiedBy: 'SHOP_ASSISTED' } });
  });

  it('records refused items so that the shop checks them, with no cash', async () => {
    const o = await w.order();
    const text = reasonText(OPEN_BOX_REASONS, 'DAMAGED', 'Corner crushed');
    const res = await record(refusedDraft(await taskOf(o.id), text.ok ? text.value : '', 'DAMAGED'));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ order: { orderStatus: 'DELIVERY_FAILED' }, cashInHandPaise: 0 });
    const history = await prisma.orderStatusHistory.findFirstOrThrow({ where: { orderId: o.id, status: 'DELIVERY_FAILED' } });
    expect(history.note).toBe('Open-box items refused at the door. Damaged: Corner crushed');
    expect((await list()).deliveries).toEqual([]);
  });
});
