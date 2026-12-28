import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';

import { deliveryCodeEmailsSettled } from '../src/modules/delivery/delivery-verification.service.js';
import { type MailMessage, setMailTransport } from '../src/modules/settings/mailer.js';
import { api, appGet, appPost, type Rider, riderWorld } from './rider-world.js';
import { advance, app, createTestBuyer, orderPayload, prisma, TEST_PASSWORD } from './helpers.js';

/** The rider world plus what the delivery code and the open-box check need: emails, settings and orders of a known buyer. */
export async function doorWorld() {
  const world = await riderWorld();
  const { owner, helper, fixtures, ravi } = world;
  const mails: MailMessage[] = [];
  setMailTransport(async (_config, message) => { mails.push(message); });
  const set = async (changes: Record<string, string | null>) => {
    const res = await owner.patch(`${api}/settings`).send({ changes });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  await set({ 'smtp.host': 'smtp.example.test', 'smtp.user': 'shop@example.test', 'smtp.password': 'not-a-real-password', 'smtp.fromEmail': 'shop@example.test' });
  const mode = (value: 'OFF' | 'OPTIONAL' | 'REQUIRED') => set({ 'delivery.verificationMode': value });
  const openBox = (on: boolean) => set({ 'delivery.openBoxEnabled': String(on) });

  type Placed = { id: string; orderNumber: string; grandTotalPaise: number; buyer: { id: string; token: string } };
  /** An order of its own new buyer, moved on by the shop. `rider` null: the owner delivers it. */
  async function order(rider: Rider | null = ravi, options: { items?: { productId: string; quantity: number }[]; statuses?: string[] } = {}): Promise<Placed> {
    const buyer = await createTestBuyer();
    const placed = await request(app).post('/api/v1/orders').auth(buyer.token, { type: 'bearer' }).send(orderPayload({
      deliveryAreaId: fixtures.areas.standard.id, items: options.items ?? [{ productId: fixtures.products.notebook.id, quantity: 1 }],
    }));
    expect(placed.status).toBe(201);
    const { id } = await prisma.order.findUniqueOrThrow({ where: { orderNumber: placed.body.data.orderNumber as string } });
    if (rider) expect((await helper.post(`${api}/orders/${id}/rider`).send({ requestId: randomUUID(), riderId: rider.id })).status).toBe(200);
    await advance(helper, id, options.statuses ?? ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY']);
    return { id, orderNumber: placed.body.data.orderNumber, grandTotalPaise: placed.body.data.grandTotalPaise, buyer };
  }

  const customerCode = (buyer: { token: string }, orderNumber: string) =>
    request(app).get(`/api/v1/account/orders/${orderNumber}/delivery-code`).auth(buyer.token, { type: 'bearer' });
  const codeOf = async (o: Placed) => {
    const res = await customerCode(o.buyer, o.orderNumber);
    expect(res.body.data.state).toBe('READY');
    return res.body.data.code as string;
  };
  const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

  const send = async (o: Placed, rider = ravi) => appPost(rider.auth, `/orders/${o.id}/code`, { attemptKey: await world.deliveryKey(rider, o.id) });
  const verify = async (o: Placed, code: string, rider = ravi) => appPost(rider.auth, `/orders/${o.id}/verify`, { attemptKey: await world.deliveryKey(rider, o.id), code });
  const delivered = async (o: Placed, extra: object = {}, rider = ravi) => appPost(rider.auth, `/orders/${o.id}/delivered`, {
    requestId: randomUUID(), attemptKey: await world.deliveryKey(rider, o.id), cashCollectedPaise: o.grandTotalPaise, ...extra,
  });
  const failed = async (o: Placed, extra: object = {}, rider = ravi) => appPost(rider.auth, `/orders/${o.id}/failed`, {
    requestId: randomUUID(), attemptKey: await world.deliveryKey(rider, o.id), reason: 'Customer said no', ...extra,
  });
  const state = async (o: Placed, rider = ravi) => (await appGet(rider.auth, `/orders/${o.id}/code`)).body.data.verification;
  /** Sent and checked with the right code. */
  const verified = async (o: Placed, rider = ravi) => {
    expect((await send(o, rider)).status).toBe(200);
    const res = await verify(o, await codeOf(o), rider);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  /** Makes everything recorded about the order's codes `ms` older. */
  const age = async (o: Placed, ms: number) => {
    const back = (at: Date | null) => (at ? new Date(at.getTime() - ms) : null);
    for (const row of await prisma.deliveryVerification.findMany({ where: { orderId: o.id } })) {
      await prisma.deliveryVerification.update({ where: { id: row.id }, data: { createdAt: back(row.createdAt)!, lastSentAt: back(row.lastSentAt), expiresAt: back(row.expiresAt)! } });
    }
  };
  const adminOrder = async (o: { id: string }) => (await owner.get(`${api}/orders/${o.id}`)).body.data;
  const assist = (agent: typeof owner, o: { id: string }, reason: string, extra: object = {}) =>
    agent.post(`${api}/orders/${o.id}/delivery-assist`).send({ spokeToCustomer: true, reason, note: 'Customer confirmed on the phone', ...extra });

  return {
    ...world, mails, settled: deliveryCodeEmailsSettled, set, mode, openBox, order, customerCode, codeOf, wrong, send, verify, delivered, failed, state,
    verified, age, adminOrder, assist, password: TEST_PASSWORD,
  };
}

export type DoorWorld = Awaited<ReturnType<typeof doorWorld>>;
