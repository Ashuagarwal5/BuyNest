import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sweepDeliveryCodes } from '../src/modules/delivery/delivery-verification.service.js';
import { setMailTransport } from '../src/modules/settings/mailer.js';
import { type DoorWorld, doorWorld } from './delivery-door-world.js';
import { app, createTestBuyer, prisma } from './helpers.js';
import { api, appGet, appPost } from './rider-world.js';

/** The delivery code (Phase D): sending, checking, trips, money, the shop's settings and shop help. */

let w: DoorWorld;
beforeEach(async () => { w = await doorWorld(); });
afterEach(async () => { await w.settled(); setMailTransport(null); vi.restoreAllMocks(); });

const MIN = 60_000;
const HOUR = 60 * MIN;
const code = (res: { body: { error?: { code: string } } }) => res.body.error?.code;

describe('with codes off (the default)', () => {
  it('delivers as before and never mentions a code', async () => {
    const o = await w.order();
    const task = (await appGet(w.ravi.auth, '/today')).body.data.deliveries[0];
    expect(task.verification).toBeNull();
    expect(code(await w.send(o))).toBe('INVALID_ORDER_TRANSITION');
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data).toEqual({ state: 'NOT_NEEDED', code: null, expiresAt: null });
    expect((await w.delivered(o)).status).toBe(200);
    expect((await w.adminOrder(o)).handover).toMatchObject({ codeRule: null, verifiedBy: null, deliveredWithoutCode: false });
    expect(await prisma.deliveryVerification.count()).toBe(0);
  });
});

describe('sending and checking a code', () => {
  beforeEach(() => w.mode('REQUIRED'));

  it('goes to the customer by app and email, is checked, and is spent by the delivery with its cash', async () => {
    const o = await w.order();
    expect(code(await w.delivered(o))).toBe('VERIFICATION_REQUIRED');
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data.state).toBe('WAITING');
    const own = await request(app).get(`/api/v1/account/orders/${o.orderNumber}`).auth(o.buyer.token, { type: 'bearer' });
    expect(own.body.data.usesDeliveryCode).toBe(true);

    const sent = await w.send(o);
    expect(sent.body.data.verification).toMatchObject({ rule: 'REQUIRED', state: 'SENT', triesLeft: 5, emailStatus: 'PENDING' });
    const shown = await w.customerCode(o.buyer, o.orderNumber);
    expect(shown.headers['cache-control']).toBe('no-store');
    const digits = shown.body.data.code as string;
    expect(digits).toMatch(/^\d{6}$/);
    await w.settled();
    expect(w.mails).toHaveLength(1);
    expect(w.mails[0]!.text).toContain(digits);
    expect(w.mails[0]!.subject).not.toContain(digits);
    expect((await w.state(o)).emailStatus).toBe('SENT');

    const wrong = await w.verify(o, w.wrong(digits));
    expect([wrong.status, code(wrong), wrong.body.error.details]).toEqual([422, 'VERIFICATION_CODE_INVALID', { triesLeft: 4 }]);
    expect((await w.verify(o, digits)).body.data.verification).toMatchObject({ state: 'VERIFIED', verifiedBy: 'CODE' });
    // A repeat after success, and sending again, both just say so.
    expect((await w.verify(o, digits)).body.data.verification.state).toBe('VERIFIED');
    expect((await w.send(o)).body.data.verification.state).toBe('VERIFIED');
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data).toEqual({ state: 'VERIFIED', code: null, expiresAt: null });

    expect((await w.delivered(o)).status).toBe(200);
    const row = await prisma.deliveryVerification.findFirstOrThrow({ where: { orderId: o.id } });
    expect(row).toMatchObject({ status: 'USED', codeEncrypted: null, wrongTries: 1 });
    const detail = await w.adminOrder(o);
    expect(detail.paymentStatus).toBe('COLLECTED');
    expect(detail.handover).toMatchObject({ verifiedBy: 'CODE', deliveredWithoutCode: false, verification: null });
    expect(await prisma.notificationEvent.count({ where: { eventKey: 'DELIVERY_CODE_SENT' } })).toBe(1);
  });

  it('ends a code after five wrong tries, and a new one works', async () => {
    const o = await w.order();
    await w.send(o);
    const digits = await w.codeOf(o);
    for (let i = 0; i < 4; i += 1) expect((await w.verify(o, w.wrong(digits))).status).toBe(422);
    const fifth = await w.verify(o, w.wrong(digits));
    expect([fifth.status, code(fifth)]).toEqual([429, 'VERIFICATION_LOCKED']);
    // Even the right code is too late now.
    expect(code(await w.verify(o, digits))).toBe('VERIFICATION_LOCKED');
    expect((await w.state(o)).state).toBe('LOCKED');
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data.state).toBe('WAITING');
    await w.verified(o);
    expect((await w.delivered(o)).status).toBe(200);
  });

  it('counts two wrong tries at the same moment as two', async () => {
    const o = await w.order();
    await w.send(o);
    const bad = w.wrong(await w.codeOf(o));
    const answers = await Promise.all([w.verify(o, bad), w.verify(o, bad)]);
    expect(answers.map((res) => res.body.error.details.triesLeft).sort()).toEqual([3, 4]);
  });

  it('sends the same code again after a minute, keeping its time and tries', async () => {
    const o = await w.order();
    await w.send(o);
    const digits = await w.codeOf(o);
    await w.verify(o, w.wrong(digits));
    const soon = await w.send(o);
    expect([soon.status, code(soon)]).toEqual([429, 'VERIFICATION_RESEND_TOO_SOON']);
    expect(soon.body.error.details.retryAfterSeconds).toBeGreaterThan(50);
    await w.age(o, 2 * MIN);
    const before = await w.state(o);
    const again = await w.send(o);
    expect(again.body.data.verification).toMatchObject({ state: 'SENT', triesLeft: 4, expiresAt: before.expiresAt });
    expect(await w.codeOf(o)).toBe(digits);
    await w.settled();
    expect(w.mails).toHaveLength(2);
    expect(await prisma.notificationEvent.count({ where: { eventKey: 'DELIVERY_CODE_SENT' } })).toBe(1);
  });

  it('makes one code when two requests arrive together', async () => {
    const o = await w.order();
    const answers = await Promise.all([w.send(o), w.send(o)]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 429]);
    expect(await prisma.deliveryVerification.count({ where: { orderId: o.id } })).toBe(1);
  });

  it('refuses an expired code, and the sweep removes its readable copy', async () => {
    const o = await w.order();
    await w.send(o);
    const digits = await w.codeOf(o);
    await w.age(o, 11 * MIN);
    const late = await w.verify(o, digits);
    expect([late.status, code(late)]).toEqual([410, 'VERIFICATION_CODE_EXPIRED']);
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data.code).toBeNull();
    expect(await sweepDeliveryCodes()).toBe(1);
    expect(await prisma.deliveryVerification.findFirstOrThrow({ where: { orderId: o.id } })).toMatchObject({ status: 'EXPIRED', codeEncrypted: null });
    expect((await w.state(o)).state).toBe('EXPIRED');
  });

  it('allows three codes an hour and six a day', async () => {
    const o = await w.order();
    const useOne = async () => { const res = await w.send(o); expect(res.status, JSON.stringify(res.body)).toBe(200); await w.age(o, 11 * MIN); };
    for (let i = 0; i < 3; i += 1) await useOne();
    const fourth = await w.send(o);
    expect([fourth.status, code(fourth)]).toEqual([429, 'VERIFICATION_LOCKED']);
    await w.age(o, HOUR);
    for (let i = 0; i < 3; i += 1) await useOne();
    await w.age(o, HOUR);
    expect(code(await w.send(o))).toBe('VERIFICATION_LOCKED');
    await w.age(o, 24 * HOUR);
    expect((await w.send(o)).status).toBe(200);
  });

  it('says when the email could not be sent; the app still shows the code', async () => {
    setMailTransport(async () => { throw new Error('mailbox down'); });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const o = await w.order();
    expect((await w.send(o)).status).toBe(200);
    await w.settled();
    expect((await w.state(o)).emailStatus).toBe('FAILED');
    expect((await w.verify(o, await w.codeOf(o))).status).toBe(200);
  });

  it('is only for the rider of the order and only for the customer of the order', async () => {
    const o = await w.order();
    await w.send(o);
    const key = await w.deliveryKey(w.ravi, o.id);
    for (const res of [
      await appPost(w.sunil.auth, `/orders/${o.id}/code`, { attemptKey: key }),
      await appPost(w.sunil.auth, `/orders/${o.id}/verify`, { attemptKey: key, code: '123456' }),
      await appGet(w.sunil.auth, `/orders/${o.id}/code`),
      await appPost(w.ravi.auth, '/orders/nothing-here/code', { attemptKey: key }),
      await w.customerCode(await createTestBuyer(), o.orderNumber),
    ]) expect([res.status, code(res)]).toEqual([404, 'ORDER_NOT_FOUND']);
    expect((await request(app).get(`/api/v1/account/orders/${o.orderNumber}/delivery-code`)).status).toBe(401);
    // A stale screen, and a malformed code.
    expect(code(await appPost(w.ravi.auth, `/orders/${o.id}/code`, { attemptKey: 'a1.old' }))).toBe('TASK_CHANGED');
    expect((await w.verify(o, '12345')).status).toBe(400);
  });

  it('never lets the code out except to its customer', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation((...args) => { lines.push(args.map(String).join(' ')); });
    const o = await w.order();
    const seen: unknown[] = [(await w.send(o)).body];
    const digits = await w.codeOf(o);
    const pattern = new RegExp(`(?<!\\d)${digits}(?!\\d)`);
    seen.push((await w.verify(o, w.wrong(digits))).body, await w.state(o), (await appGet(w.ravi.auth, '/today')).body, await w.adminOrder(o));
    seen.push((await w.owner.get(`${api}/orders?limit=20`)).body);
    seen.push((await request(app).get(`/api/v1/account/orders/${o.orderNumber}`).auth(o.buyer.token, { type: 'bearer' })).body);
    seen.push((await w.verify(o, digits)).body, (await w.delivered(o)).body, await w.adminOrder(o));
    seen.push(await prisma.notificationEvent.findMany(), await prisma.securityAuditEvent.findMany(), await prisma.deliveryVerification.findMany(), await prisma.orderStatusHistory.findMany());
    await w.settled();
    for (const [index, answer] of seen.entries()) expect(JSON.stringify(answer), `answer ${index}`).not.toMatch(pattern);
    expect(lines.join('\n')).not.toMatch(pattern);
    expect(JSON.stringify(await w.adminOrder(o))).not.toMatch(/codeHash|codeEncrypted|tripKey/);
  });

  it('keeps a verified delivery finishable when the account is deleted, and ends an unused code', async () => {
    const verified = await w.order();
    await w.verified(verified);
    const waiting = await w.order();
    await w.send(waiting);
    for (const o of [verified, waiting]) expect((await request(app).delete('/api/v1/account/me').auth(o.buyer.token, { type: 'bearer' })).status).toBe(200);
    expect(await prisma.deliveryVerification.findFirstOrThrow({ where: { orderId: waiting.id } })).toMatchObject({ status: 'RETIRED', codeEncrypted: null, accountId: null });
    expect((await w.delivered(verified)).status).toBe(200);
    expect((await w.state(waiting)).canSend).toBe(false);
    expect(code(await w.send(waiting))).toBe('INVALID_ORDER_TRANSITION');
    expect((await w.assist(w.owner, waiting, 'NO_ACCOUNT')).status).toBe(200);
    expect((await w.delivered(waiting)).status).toBe(200);
  });
});

describe('a verification belongs to one trip', () => {
  beforeEach(() => w.mode('REQUIRED'));

  it('ends when the order moves to another rider', async () => {
    const o = await w.order();
    await w.verified(o);
    expect((await w.helper.post(`${api}/orders/${o.id}/rider`).send({ requestId: randomUUID(), riderId: w.sunil.id, reason: 'Ravi is off sick' })).status).toBe(200);
    expect((await w.state(o, w.sunil)).state).toBe('NOT_SENT');
    expect(code(await w.delivered(o, {}, w.sunil))).toBe('VERIFICATION_REQUIRED');
    await w.verified(o, w.sunil);
    expect((await w.delivered(o, {}, w.sunil)).status).toBe(200);
  });

  it('ends when the delivery fails and goes out again', async () => {
    const o = await w.order();
    await w.verified(o);
    expect((await w.failed(o)).status).toBe(200);
    expect(await prisma.deliveryVerification.count({ where: { orderId: o.id, status: 'RETIRED' } })).toBe(1);
    await w.advance(o.id, ['OUT_FOR_DELIVERY']);
    expect(code(await w.delivered(o))).toBe('VERIFICATION_REQUIRED');
  });

  it('needs a new code after a correction only when the goods came back', async () => {
    const reopen = async (goodsReturned: boolean) => {
      const o = await w.order();
      await w.verified(o);
      expect((await w.delivered(o, { cashCollectedPaise: 0 })).status).toBe(200);
      const res = await w.owner.post(`${api}/orders/${o.id}/reopen-delivery`).send({ reason: 'Marked by mistake', goodsReturned });
      expect(res.status).toBe(200);
      return o;
    };
    const back = await reopen(true);
    expect(code(await w.delivered(back))).toBe('VERIFICATION_REQUIRED');
    const stayed = await reopen(false);
    expect((await w.state(stayed))).toBeNull();
    expect((await w.delivered(stayed)).status).toBe(200);
    expect((await w.adminOrder(stayed)).handover).toMatchObject({ verifiedBy: 'CODE', deliveredWithoutCode: false });
  });
});

describe('money around the check', () => {
  beforeEach(() => w.mode('REQUIRED'));
  const pay = (o: { id: string }, amountPaise: number) => w.helper.post(`${api}/orders/${o.id}/payments`).send({ requestId: randomUUID(), amountPaise, method: 'UPI', reference: `UPI-${randomUUID().slice(0, 8)}` });

  it('stays good after a UPI payment, but not after a refund or a reversal, even one entered again', async () => {
    const upi = await w.order();
    await w.verified(upi);
    expect((await pay(upi, 1000)).status).toBeLessThan(300);
    expect((await w.state(upi)).state).toBe('VERIFIED');
    expect((await w.delivered(upi, { cashCollectedPaise: upi.grandTotalPaise - 1000 })).status).toBe(200);

    const reversed = await w.order();
    expect((await pay(reversed, 1000)).status).toBeLessThan(300);
    await w.verified(reversed);
    const payment = await prisma.orderPayment.findFirstOrThrow({ where: { orderId: reversed.id } });
    expect((await w.owner.post(`${api}/orders/${reversed.id}/payments/${payment.id}/reverse`).send({ requestId: randomUUID(), reason: 'Wrong order' })).status).toBeLessThan(300);
    expect((await pay(reversed, 1000)).status).toBeLessThan(300);
    expect((await w.state(reversed)).state).toBe('EXPIRED');
    expect(code(await w.delivered(reversed, { cashCollectedPaise: 0 }))).toBe('VERIFICATION_REQUIRED');
    await w.verified(reversed);
    expect((await w.delivered(reversed, { cashCollectedPaise: 0 })).status).toBe(200);
  });

  it('accepts Delivered hours later, answers a repeat without counting cash twice, and stops after 12 hours', async () => {
    const o = await w.order();
    await w.verified(o);
    await w.age(o, 11 * HOUR);
    const body = { requestId: randomUUID(), attemptKey: await w.deliveryKey(w.ravi, o.id), cashCollectedPaise: o.grandTotalPaise };
    expect((await appPost(w.ravi.auth, `/orders/${o.id}/delivered`, body)).body.data.result).toBe('APPLIED');
    const again = await appPost(w.ravi.auth, `/orders/${o.id}/delivered`, body);
    expect(again.body.data).toMatchObject({ result: 'REPLAYED', cashInHandPaise: o.grandTotalPaise });
    expect(await prisma.orderPayment.count({ where: { orderId: o.id } })).toBe(1);

    const late = await w.order();
    await w.verified(late);
    await w.age(late, 12 * HOUR + MIN);
    expect(code(await w.delivered(late))).toBe('VERIFICATION_REQUIRED');
  });
});

describe('the shop\'s setting', () => {
  it('is copied when the order goes out; only Off reaches orders on the road', async () => {
    const wasOff = await w.order();
    await w.mode('REQUIRED');
    expect((await w.state(wasOff))).toBeNull();
    expect((await w.delivered(wasOff)).status).toBe(200);

    const required = await w.order();
    await w.mode('OPTIONAL');
    expect((await w.state(required)).rule).toBe('REQUIRED');
    expect(code(await w.delivered(required))).toBe('VERIFICATION_REQUIRED');
    await w.mode('OFF');
    expect((await w.state(required))).toBeNull();
    expect((await w.customerCode(required.buyer, required.orderNumber)).body.data.state).toBe('NOT_NEEDED');
    expect((await w.delivered(required)).status).toBe(200);
  });

  it('Optional delivers without a code and shows it', async () => {
    await w.mode('OPTIONAL');
    const o = await w.order();
    expect((await w.delivered(o)).status).toBe(200);
    expect((await w.adminOrder(o)).handover).toMatchObject({ deliveredWithoutCode: true, verifiedBy: null });
    const checked = await w.order();
    await w.verified(checked);
    expect((await w.delivered(checked)).status).toBe(200);
    expect((await w.owner.get(`${api}/dashboard`)).body.data).toMatchObject({ deliveredWithoutCodeToday: 1, deliveriesAssistedToday: 0, goodsNeedChecking: 0 });
  });

  it('is a choice of three, audited with its values', async () => {
    const view = (await w.owner.get(`${api}/settings`)).body.data.groups.find((group: { id: string }) => group.id === 'delivery').settings;
    expect(view[0]).toMatchObject({ key: 'delivery.verificationMode', type: 'choice', value: 'OFF', options: [{ value: 'OFF' }, { value: 'OPTIONAL' }, { value: 'REQUIRED' }] });
    expect(view[1]).toMatchObject({ key: 'delivery.openBoxEnabled', value: 'false', options: null });
    expect((await w.owner.patch(`${api}/settings`).send({ changes: { 'delivery.verificationMode': 'SOMETIMES' } })).status).toBe(400);
    await w.mode('REQUIRED');
    const audit = await prisma.securityAuditEvent.findFirstOrThrow({ where: { action: 'SETTINGS_CHANGED' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(audit.details)).toMatch(/OFF.*REQUIRED/);
  });
});

describe('without a rider, the shop sends and enters the code', () => {
  beforeEach(() => w.mode('REQUIRED'));
  it('on the order page, and only there', async () => {
    const o = await w.order(null);
    const sent = await w.helper.post(`${api}/orders/${o.id}/delivery-code`);
    expect(sent.body.data.handover.verification.state).toBe('SENT');
    expect(code(await w.helper.patch(`${api}/orders/${o.id}/status`).send({ status: 'DELIVERED' }))).toBe('VERIFICATION_REQUIRED');
    const done = await w.helper.post(`${api}/orders/${o.id}/delivery-code/verify`).send({ code: await w.codeOf(o) });
    expect(done.body.data.handover.verification.state).toBe('VERIFIED');
    expect((await w.helper.patch(`${api}/orders/${o.id}/status`).send({ status: 'DELIVERED' })).status).toBe(200);

    const withRider = await w.order();
    expect(code(await w.helper.post(`${api}/orders/${withRider.id}/delivery-code`))).toBe('INVALID_ORDER_TRANSITION');
    // The rider's phone died after the check: the shop may finish it.
    await w.verified(withRider);
    expect((await w.helper.patch(`${api}/orders/${withRider.id}/status`).send({ status: 'DELIVERED' })).status).toBe(200);
  });
});

describe('shop help by phone', () => {
  beforeEach(() => w.mode('REQUIRED'));

  it('needs the permission, a call, a note and a fitting reason; works once; is audited', async () => {
    const o = await w.order();
    expect((await w.adminOrder(o)).handover.canAssist).toBe(true);
    expect((await w.assist(w.helper, o, 'NO_INTERNET')).status).toBe(403);
    const helperId = (await prisma.adminUser.findUniqueOrThrow({ where: { email: 'helper@example.test' } })).id;
    const allowed = await w.owner.patch(`${api}/staff/${helperId}`).send({ canVerifyDeliveries: true, currentPassword: w.password });
    expect(allowed.body.data.canVerifyDeliveries).toBe(true);
    expect(await prisma.securityAuditEvent.count({ where: { action: 'STAFF_PERMISSION_CHANGED' } })).toBe(1);

    expect((await w.assist(w.helper, o, 'NO_INTERNET', { spokeToCustomer: false })).status).toBe(400);
    expect((await w.assist(w.helper, o, 'NO_INTERNET', { note: 'ok' })).status).toBe(400);
    expect(code(await w.assist(w.helper, o, 'CODE_NOT_USABLE'))).toBe('INVALID_ORDER_TRANSITION');
    expect(code(await w.assist(w.helper, o, 'NO_ACCOUNT'))).toBe('INVALID_ORDER_TRANSITION');
    await w.send(o);
    const done = await w.assist(w.helper, o, 'CODE_NOT_USABLE');
    expect(done.status).toBe(200);
    expect(done.body.data.handover.verification).toMatchObject({ state: 'VERIFIED', verifiedBy: 'SHOP_ASSISTED' });
    expect(code(await w.assist(w.helper, o, 'CODE_NOT_USABLE'))).toBe('INVALID_ORDER_TRANSITION');
    expect((await w.customerCode(o.buyer, o.orderNumber)).body.data.state).toBe('VERIFIED');
    const audit = await prisma.securityAuditEvent.findFirstOrThrow({ where: { action: 'DELIVERY_VERIFICATION_ASSISTED' } });
    expect(audit).toMatchObject({ actorName: 'Helper', targetName: o.orderNumber, details: { reason: 'CODE_NOT_USABLE' } });

    expect((await w.delivered(o)).status).toBe(200);
    const after = await w.adminOrder(o);
    expect(after.handover).toMatchObject({ verifiedBy: 'SHOP_ASSISTED' });
    expect(after.handover.history.map((row: { method: string; status: string }) => [row.method, row.status])).toEqual([['CODE', 'RETIRED'], ['SHOP_ASSISTED', 'USED']]);
    expect((await w.owner.get(`${api}/dashboard`)).body.data.deliveriesAssistedToday).toBe(1);
    expect((await w.assist(w.owner, o, 'NO_INTERNET')).status).toBe(409);
  });

  it('covers a rider without internet, for this trip only', async () => {
    const o = await w.order();
    expect((await w.assist(w.owner, o, 'NO_INTERNET')).status).toBe(200);
    expect((await w.failed(o)).status).toBe(200);
    await w.advance(o.id, ['OUT_FOR_DELIVERY']);
    expect(code(await w.delivered(o))).toBe('VERIFICATION_REQUIRED');
  });
});
