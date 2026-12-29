import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  codeCardView, type DeliveryCode, groupedCode, isUnderway, itemTerms, parseDeliveryCode, spokenCode,
} from '../../App/BuyNest/src/features/orders/delivery-code.js';
import { setMailTransport } from '../src/modules/settings/mailer.js';
import { type DoorWorld, doorWorld } from './delivery-door-world.js';

/** The customer app's delivery code card: its own rules, then its reader against the real API. */

const READY: DeliveryCode = { state: 'READY', code: '048291', expiresAt: '2026-12-29T10:00:00.000Z' };
const view = (extra: Partial<Parameters<typeof codeCardView>[0]> = {}) =>
  codeCardView({ usesDeliveryCode: true, isSignedIn: true, answer: null, errorCode: undefined, ...extra });

describe('customer app: what the code card shows', () => {
  it('is not there when the order needs no code', () => {
    expect(view({ usesDeliveryCode: false, answer: READY })).toBe('hidden');
    expect(view({ answer: { state: 'NOT_NEEDED' } })).toBe('hidden');
  });
  it('follows the server from waiting to confirmed', () => {
    expect([view(), view({ answer: { state: 'WAITING' } }), view({ answer: READY }), view({ answer: { state: 'VERIFIED' } })])
      .toEqual(['loading', 'waiting', 'ready', 'verified']);
  });
  it('never shows a code to a signed-out phone or another account', () => {
    expect(view({ isSignedIn: false, answer: READY })).toBe('signIn');
    expect(view({ answer: READY, errorCode: 'ORDER_NOT_FOUND' })).toBe('otherAccount');
  });
  it('keeps the code on screen when the signal goes', () => {
    expect(view({ answer: READY, errorCode: 'NETWORK_ERROR' })).toBe('ready');
    expect(view({ errorCode: 'NETWORK_ERROR' })).toBe('failed');
  });
  it('is easy to read out, with its leading zero', () => {
    expect(groupedCode('048291')).toBe('048 291');
    expect(spokenCode('048291')).toBe('0 4 8 2 9 1');
  });
  it('refuses an answer it does not understand', () => {
    expect(parseDeliveryCode({ state: 'WAITING', code: null, expiresAt: null })).toEqual({ state: 'WAITING' });
    for (const bad of [null, {}, { state: 'SENT' }, { state: 'READY', code: null, expiresAt: null }, { ...READY, code: '12345' }, { ...READY, code: 48291 }]) {
      expect(() => parseDeliveryCode(bad)).toThrow();
    }
  });
});

describe('customer app: order wording', () => {
  it('says how each item was sold', () => {
    expect(itemTerms({})).toBeUndefined();
    expect(itemTerms({ isReturnable: true, returnWindowDays: 7, openBox: false })).toBe('7-day return');
    expect(itemTerms({ isReturnable: false, returnWindowDays: 7, openBox: true })).toBe('Non-returnable · Open-box delivery');
    expect(itemTerms({ openBox: true })).toBe('Open-box delivery');
  });
  it('checks again only orders that can still change', () => {
    expect((['PLACED', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'DELIVERED', 'CANCELLED'] as const).map(isUnderway)).toEqual([true, true, true, false, false]);
  });
});

describe('customer app: the code from the real API', () => {
  let w: DoorWorld;
  beforeEach(async () => { w = await doorWorld(); });
  afterEach(async () => { await w.settled(); setMailTransport(null); });

  it('reads every state of one delivery', async () => {
    await w.mode('REQUIRED');
    const order = await w.order();
    const read = async () => {
      const res = await w.customerCode(order.buyer, order.orderNumber);
      expect(res.headers['cache-control']).toBe('no-store');
      return parseDeliveryCode(res.body.data);
    };
    expect(await read()).toEqual({ state: 'WAITING' });
    await w.send(order);
    const ready = await read();
    expect(ready).toMatchObject({ state: 'READY', code: await w.codeOf(order) });
    expect((await w.verify(order, await w.codeOf(order))).status).toBe(200);
    expect(await read()).toEqual({ state: 'VERIFIED' });
    expect((await w.delivered(order)).status).toBe(200);
    expect(await read()).toEqual({ state: 'NOT_NEEDED' });
  });

  it('waits again when the code has run out', async () => {
    await w.mode('REQUIRED');
    const order = await w.order();
    await w.send(order);
    await w.age(order, 11 * 60_000);
    expect(parseDeliveryCode((await w.customerCode(order.buyer, order.orderNumber)).body.data)).toEqual({ state: 'WAITING' });
  });
});
