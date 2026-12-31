import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import type { Request } from 'express';

import type {
  DeliveryAssistReason, DeliveryCodeRule, DeliveryVerification, DeliveryVerificationMethod, OrderStatus,
} from '../../generated/prisma/client.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import { prisma, type TransactionClient } from '../../lib/prisma.js';
import { decryptSecret, derivedKey, encryptSecret } from '../../lib/secrets.js';
import type { AdminContext } from '../admin/auth/session.js';
import { emitDeliveryCodeSent } from '../notifications/emitters.js';
import { lockOrderForChange } from '../orders/order-lifecycle.js';
import { recordSecurityEvent } from '../security/audit.service.js';
import { sendMail } from '../settings/mailer.js';
import { deliveryCodeMode, readSettings } from '../settings/settings.service.js';
import { deliveryCodeEmail } from './delivery-code-email.js';

/**
 * The delivery code (Phase D): the customer reads a 6-digit code to whoever is at the door, which proves the goods
 * reached them. It is off, optional or required (Settings). The rule is copied onto the order when it goes out, so
 * switching to Required never affects orders already on the road; switching to Off works at once.
 *
 * - A code or verification belongs to one trip of the order (tripKey: rider, status changes, assignments). A new
 *   trip or another rider needs a new one. Payments are not part of it, so cash or UPI at the door changes nothing.
 * - A refund or a reversed payment after the check makes it void: the money no longer is what was agreed at the door.
 * - The code is never in a rider's, admin's or guest's answer, in a notification or in a log. It is kept as a keyed
 *   hash, plus an encrypted copy that only the customer's own code page reads and that goes when the code is over.
 * - Nothing here writes order status history or payments, so a rider's attempt key stays the same.
 * - Every change is made under the order lock, which status changes, payments and assignments also take.
 */

export const CODE_VALID_MS = 10 * 60_000;
/** How long a checked code can still be used for Delivered: a phone without signal may send it hours later. */
export const VERIFIED_VALID_MS = 12 * 60 * 60_000;
export const RESEND_AFTER_MS = 60_000;
export const MAX_WRONG_TRIES = 5;
export const MAX_CODES_PER_HOUR = 3;
export const MAX_CODES_PER_DAY = 6;
const HOUR_MS = 60 * 60_000;

const CODE_PURPOSE = 'delivery-otp-enc';
type Client = TransactionClient | typeof prisma;

const orderSelect = {
  id: true, orderNumber: true, orderStatus: true, riderId: true, accountId: true, deliveryCodeRule: true,
} as const;
export type VerifiableOrder = {
  id: string; orderNumber: string; orderStatus: OrderStatus; riderId: string | null; accountId: string | null; deliveryCodeRule: DeliveryCodeRule | null;
};

/** The rule in force for an order: none once the shop switched codes off, whatever the order went out with. */
export async function codeRuleInForce(client: Client, order: { deliveryCodeRule: DeliveryCodeRule | null }): Promise<DeliveryCodeRule | null> {
  if (order.deliveryCodeRule === null) return null;
  return deliveryCodeMode(await readSettings(client)) === 'OFF' ? null : order.deliveryCodeRule;
}

/** The rule an order takes with it when it goes out now. */
export async function codeRuleForNewTrip(client: Client): Promise<DeliveryCodeRule | null> {
  const mode = deliveryCodeMode(await readSettings(client));
  return mode === 'OFF' ? null : mode;
}

async function tripKeyOf(client: Client, order: { id: string; riderId: string | null }): Promise<string> {
  const statuses = await client.orderStatusHistory.count({ where: { orderId: order.id } });
  const assignments = await client.riderAssignment.count({ where: { orderId: order.id } });
  return `t1.${createHash('sha256').update(['trip', order.id, order.riderId ?? '-', statuses, assignments].join('|')).digest('hex').slice(0, 32)}`;
}

/** Money given back or undone on the order. Rows are never edited or deleted, so the count only grows. */
const correctionsOf = (client: Client, orderId: string) =>
  client.orderPayment.count({ where: { orderId, kind: { in: ['REFUNDED', 'REVERSED'] } } });

function hashCode(orderId: string, tripKey: string, code: string): Buffer {
  return createHmac('sha256', derivedKey('delivery-otp-hmac')).update(`${orderId}\n${tripKey}\n${code}`).digest();
}

export type VerificationState = {
  rule: DeliveryCodeRule;
  /** NOT_SENT, SENT (can be entered), VERIFIED, EXPIRED (send a new one) or LOCKED (too many wrong codes). */
  state: 'NOT_SENT' | 'SENT' | 'VERIFIED' | 'EXPIRED' | 'LOCKED';
  /** False when the order has no DoorKart account: nobody could see a code, so the shop has to help. */
  canSend: boolean;
  verifiedBy: DeliveryVerificationMethod | null;
  /** Until when the code can be entered or, once verified, until when Delivered may use it. */
  expiresAt: string | null;
  resendAt: string | null;
  triesLeft: number | null;
  emailStatus: 'PENDING' | 'SENT' | 'FAILED' | null;
};

/** Why an open row can no longer be used now, or null when it still can. */
function staleAs(row: DeliveryVerification, tripKey: string, corrections: number, now: Date): 'RETIRED' | 'EXPIRED' | null {
  if (row.tripKey !== tripKey) return 'RETIRED';
  if (row.status === 'VERIFIED' && corrections > (row.correctionsAtVerify ?? 0)) return 'RETIRED';
  return row.expiresAt <= now ? 'EXPIRED' : null;
}

/** The latest code or verification of the current trip, with what it is worth now. Reads only. */
async function look(client: Client, order: VerifiableOrder, now: Date) {
  const tripKey = await tripKeyOf(client, order);
  const row = await client.deliveryVerification.findFirst({ where: { orderId: order.id, tripKey }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  const corrections = await correctionsOf(client, order.id);
  const open = row !== null && (row.status === 'ACTIVE' || row.status === 'VERIFIED') && staleAs(row, tripKey, corrections, now) === null;
  return { tripKey, corrections, row, open };
}

type Looked = Awaited<ReturnType<typeof look>>;

function stateFrom(rule: DeliveryCodeRule, order: VerifiableOrder, { row, open }: Looked): VerificationState {
  const base = { rule, canSend: order.accountId !== null, verifiedBy: null, expiresAt: null, resendAt: null, triesLeft: null, emailStatus: null };
  // Voided (money was given back since): the door has to start again.
  if (!row || row.status === 'RETIRED' || (row.status === 'VERIFIED' && !open && row.method === 'SHOP_ASSISTED')) return { ...base, state: 'NOT_SENT' };
  if (row.status === 'VERIFIED' && open) return { ...base, state: 'VERIFIED', verifiedBy: row.method, expiresAt: row.expiresAt.toISOString() };
  if (row.status === 'ACTIVE' && open) {
    return {
      ...base, state: 'SENT', expiresAt: row.expiresAt.toISOString(),
      resendAt: new Date((row.lastSentAt ?? row.createdAt).getTime() + RESEND_AFTER_MS).toISOString(),
      triesLeft: MAX_WRONG_TRIES - row.wrongTries, emailStatus: row.emailStatus,
    };
  }
  return { ...base, state: row.wrongTries >= MAX_WRONG_TRIES ? 'LOCKED' : 'EXPIRED' };
}

/** Where an order's verification stands, or null when no code applies (codes off, or the order is not out). */
export async function verificationState(client: Client, order: VerifiableOrder, now = new Date()): Promise<VerificationState | null> {
  if (order.orderStatus !== 'OUT_FOR_DELIVERY') return null;
  const rule = await codeRuleInForce(client, order);
  return rule ? stateFrom(rule, order, await look(client, order, now)) : null;
}

/** Ends whatever is open for these orders: they changed trip or rider, or are over. */
export async function retireVerifications(tx: TransactionClient, orderIds: string[]): Promise<void> {
  await tx.deliveryVerification.updateMany({
    where: { orderId: { in: orderIds }, status: { in: ['ACTIVE', 'VERIFIED'] } },
    data: { status: 'RETIRED', codeEncrypted: null },
  });
}

/** Closes an open row that no longer counts, so a new one can take its place. */
async function closeStale(tx: TransactionClient, orderId: string, tripKey: string, corrections: number, now: Date) {
  const row = await tx.deliveryVerification.findFirst({ where: { orderId, status: { in: ['ACTIVE', 'VERIFIED'] } } });
  const stale = row && staleAs(row, tripKey, corrections, now);
  if (row && stale) await tx.deliveryVerification.update({ where: { id: row.id }, data: { status: stale, codeEncrypted: null } });
}

/** Who is asking, checked under the order lock: a rider for their own delivery, or the shop for one without a rider. */
export type VerificationGuard = (tx: TransactionClient, order: VerifiableOrder) => Promise<void> | void;

async function openForVerification(tx: TransactionClient, orderId: string, guard: VerificationGuard) {
  await lockOrderForChange(tx, orderId);
  const order = await tx.order.findUnique({ where: { id: orderId }, select: orderSelect });
  if (!order) throw notFound('ORDER_NOT_FOUND', 'This order does not exist.');
  await guard(tx, order);
  if (order.orderStatus !== 'OUT_FOR_DELIVERY') {
    throw conflict('INVALID_ORDER_TRANSITION', 'A delivery code is only for an order that is out for delivery.', { from: order.orderStatus });
  }
  const rule = await codeRuleInForce(tx, order);
  if (!rule) throw conflict('INVALID_ORDER_TRANSITION', 'This order does not need a delivery code.');
  return { order, rule };
}

const waitSeconds = (until: number, now: Date) => Math.max(1, Math.ceil((until - now.getTime()) / 1000));

/** Refuses another new code once the order had its share for the hour or the day. */
async function refuseTooManyCodes(tx: TransactionClient, orderId: string, now: Date) {
  const recent = await tx.deliveryVerification.findMany({
    where: { orderId, method: 'CODE', createdAt: { gt: new Date(now.getTime() - 24 * HOUR_MS) } },
    orderBy: { createdAt: 'asc' }, select: { createdAt: true },
  });
  const inHour = recent.filter((row) => row.createdAt.getTime() > now.getTime() - HOUR_MS);
  const until = recent.length >= MAX_CODES_PER_DAY
    ? recent[recent.length - MAX_CODES_PER_DAY]!.createdAt.getTime() + 24 * HOUR_MS
    : inHour.length >= MAX_CODES_PER_HOUR ? inHour[inHour.length - MAX_CODES_PER_HOUR]!.createdAt.getTime() + HOUR_MS : null;
  if (until !== null) {
    throw new AppError(429, 'VERIFICATION_LOCKED', 'Too many codes were sent for this order. Call the shop: they can confirm the delivery with the customer by phone.', {
      retryAfterSeconds: waitSeconds(until, now),
    });
  }
}

/**
 * Sends the customer their code: a new one, or the same one again after a minute (its time and wrong tries go on).
 * A delivery that is already verified just answers so. The email leaves after the change is saved and never holds up
 * the person at the door; its result is on the state a moment later.
 */
export async function sendDeliveryCode(orderId: string, guard: VerificationGuard, now = new Date()): Promise<VerificationState> {
  const done = await prisma.$transaction(async (tx) => {
    const { order, rule } = await openForVerification(tx, orderId, guard);
    const looked = await look(tx, order, now);
    const { tripKey, corrections, row, open } = looked;
    if (row && open && row.status === 'VERIFIED') return { state: stateFrom(rule, order, looked), mail: null };
    const account = order.accountId ? await tx.account.findUnique({ where: { id: order.accountId }, select: { email: true } }) : null;
    if (!account) {
      throw conflict('INVALID_ORDER_TRANSITION', 'This order was placed without a DoorKart account, so no code can be sent. Call the shop: they can confirm the delivery with the customer by phone.');
    }

    let code = row && open && row.codeEncrypted ? decryptSecret(row.codeEncrypted, CODE_PURPOSE) : null;
    let saved: DeliveryVerification;
    if (row && open && code) {
      const resendAt = (row.lastSentAt ?? row.createdAt).getTime() + RESEND_AFTER_MS;
      if (resendAt > now.getTime()) {
        const seconds = waitSeconds(resendAt, now);
        throw new AppError(429, 'VERIFICATION_RESEND_TOO_SOON', `The code was just sent. You can send it again in ${seconds} seconds.`, { retryAfterSeconds: seconds });
      }
      saved = await tx.deliveryVerification.update({ where: { id: row.id }, data: { sentCount: { increment: 1 }, lastSentAt: now, emailStatus: 'PENDING' } });
    } else {
      await refuseTooManyCodes(tx, order.id, now);
      await closeStale(tx, order.id, tripKey, corrections, now);
      // Still open but unreadable (the server's key changed): nobody could read it out, so it makes way for a new one.
      await retireVerifications(tx, [order.id]);
      code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      saved = await tx.deliveryVerification.create({
        data: {
          orderId: order.id, accountId: order.accountId, riderId: order.riderId, tripKey, method: 'CODE', status: 'ACTIVE',
          codeHash: hashCode(order.id, tripKey, code).toString('hex'), codeEncrypted: encryptSecret(code, CODE_PURPOSE),
          sentCount: 1, lastSentAt: now, emailStatus: 'PENDING', expiresAt: new Date(now.getTime() + CODE_VALID_MS), createdAt: now,
        },
      });
      await emitDeliveryCodeSent(tx, order.id, saved.id);
    }
    return {
      state: stateFrom(rule, order, { ...looked, row: saved, open: true }),
      mail: { id: saved.id, sentAt: now, to: account.email, code, orderNumber: order.orderNumber, minutes: Math.max(1, Math.round((saved.expiresAt.getTime() - now.getTime()) / 60_000)) },
    };
  });
  if (done.mail) emailInBackground(done.mail);
  return done.state;
}

type CodeMail = { id: string; sentAt: Date; to: string; code: string; orderNumber: string; minutes: number };
const mailsUnderway = new Set<Promise<void>>();

function emailInBackground(mail: CodeMail) {
  const work = (async () => {
    let result: 'SENT' | 'FAILED' = 'SENT';
    try {
      await sendMail({ to: mail.to, ...deliveryCodeEmail({ code: mail.code, orderNumber: mail.orderNumber, expiryMinutes: mail.minutes }) });
    } catch {
      result = 'FAILED';
    }
    try {
      // Only if it was not sent again since: that email reports for itself.
      await prisma.deliveryVerification.updateMany({ where: { id: mail.id, lastSentAt: mail.sentAt }, data: { emailStatus: result } });
    } catch {
      result = 'FAILED';
    }
    // The order number only: never the code or the address it went to.
    if (result === 'FAILED') console.error(`[delivery] the code email for ${mail.orderNumber} could not be sent or recorded`);
  })();
  mailsUnderway.add(work);
  void work.finally(() => mailsUnderway.delete(work));
}

/** Waits for code emails on their way (used by tests and before the server closes its database connection). */
export async function deliveryCodeEmailsSettled(): Promise<void> {
  await Promise.all(mailsUnderway);
}

/** Checks the code the customer read out. A repeat after success answers "verified" again. */
export async function verifyDeliveryCode(orderId: string, code: string, by: AdminContext, guard: VerificationGuard, now = new Date()): Promise<VerificationState> {
  const result = await prisma.$transaction(async (tx) => {
    const { order, rule } = await openForVerification(tx, orderId, guard);
    const looked = await look(tx, order, now);
    const { tripKey, corrections, row, open } = looked;
    if (row && open && row.status === 'VERIFIED') return stateFrom(rule, order, looked);
    if (!row || !open || row.status !== 'ACTIVE' || !row.codeHash) {
      if (row && row.wrongTries >= MAX_WRONG_TRIES) return locked();
      return new AppError(410, 'VERIFICATION_CODE_EXPIRED', row ? 'This code no longer works. Send a new one.' : 'Send the code to the customer first.');
    }
    const expected = Buffer.from(row.codeHash, 'hex');
    const given = hashCode(order.id, tripKey, code);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      const wrongTries = row.wrongTries + 1;
      const over = wrongTries >= MAX_WRONG_TRIES;
      // Returned, not thrown: throwing here would roll the count back.
      await tx.deliveryVerification.update({ where: { id: row.id }, data: { wrongTries, ...(over ? { status: 'EXPIRED' as const, codeEncrypted: null } : {}) } });
      if (over) return locked();
      const triesLeft = MAX_WRONG_TRIES - wrongTries;
      return new AppError(422, 'VERIFICATION_CODE_INVALID', `That code is not right. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`, { triesLeft });
    }
    const saved = await tx.deliveryVerification.update({
      where: { id: row.id },
      data: {
        status: 'VERIFIED', codeEncrypted: null, verifiedAt: now, verifiedById: by.id, verifiedByName: by.name,
        correctionsAtVerify: corrections, expiresAt: new Date(now.getTime() + VERIFIED_VALID_MS),
      },
    });
    return stateFrom(rule, order, { ...looked, row: saved, open: true });
  });
  if (result instanceof AppError) throw result;
  return result;
}

const locked = () => new AppError(429, 'VERIFICATION_LOCKED', 'Too many wrong codes. Send a new one, or call the shop.', { triesLeft: 0 });

/** The state for someone at the door (after the shop helped, or to see whether the email went). */
export async function readVerification(orderId: string, guard: (order: VerifiableOrder) => void): Promise<VerificationState | null> {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: orderSelect });
  if (!order) throw notFound('ORDER_NOT_FOUND', 'This order does not exist.');
  guard(order);
  return verificationState(prisma, order);
}

/** The shop sends and checks codes only for deliveries without a rider: otherwise that is the rider's to do. */
export const shopGuard = (order: { riderId: string | null }) => {
  if (order.riderId !== null) throw conflict('INVALID_ORDER_TRANSITION', 'A rider has this order, so the rider sends and enters the code.');
};

/**
 * What the signed-in customer sees for their own order. The only place the code is ever shown: a separate request, so
 * it never becomes part of the order data that apps keep.
 */
export async function customerDeliveryCode(accountId: string, orderNumber: string, now = new Date()) {
  const order = await prisma.order.findFirst({ where: { accountId, orderNumber }, select: orderSelect });
  if (!order) throw notFound('ORDER_NOT_FOUND', 'This order could not be found.');
  const none = { state: 'NOT_NEEDED' as const, code: null, expiresAt: null };
  if (order.orderStatus !== 'OUT_FOR_DELIVERY' || !(await codeRuleInForce(prisma, order))) return none;
  const { row, open } = await look(prisma, order, now);
  if (row && open && row.status === 'VERIFIED') return { ...none, state: 'VERIFIED' as const };
  const code = row && open && row.accountId === accountId && row.codeEncrypted ? decryptSecret(row.codeEncrypted, CODE_PURPOSE) : null;
  // WAITING: the person at the door has not sent one yet, or has to send a new one.
  return row && code ? { state: 'READY' as const, code, expiresAt: row.expiresAt.toISOString() } : { ...none, state: 'WAITING' as const };
}

/**
 * Spends the trip's verification on the delivery it belongs to; answers how it was verified, or null. With the rule
 * Required and in force, a delivery without one is refused. Call it under the order lock, before the status changes
 * (the trip key counts status changes); `row` is marked used in the same transaction as the sale and the cash.
 */
export async function useVerificationInTx(tx: TransactionClient, order: VerifiableOrder, now: Date): Promise<DeliveryVerificationMethod | null> {
  const { row, open } = await look(tx, order, now);
  if (row && open && row.status === 'VERIFIED') {
    await tx.deliveryVerification.update({ where: { id: row.id }, data: { status: 'USED', usedAt: now } });
    return row.method;
  }
  if ((await codeRuleInForce(tx, order)) === 'REQUIRED') {
    throw conflict('VERIFICATION_REQUIRED', 'Enter the customer\'s delivery code first. If that is not possible, the shop can confirm the delivery with the customer by phone.');
  }
  await retireVerifications(tx, [order.id]);
  return null;
}

/** Super admins always may; other staff only with the "Can verify deliveries" switch. */
export async function canVerifyDeliveries(admin: AdminContext): Promise<boolean> {
  if (admin.role === 'SUPER_ADMIN') return true;
  if (admin.role !== 'ADMIN') return false;
  const user = await prisma.adminUser.findUnique({ where: { id: admin.id }, select: { canVerifyDeliveries: true, isActive: true } });
  return Boolean(user?.isActive && user.canVerifyDeliveries);
}

/**
 * Shop help: staff spoke to the customer on the order's saved number, and that stands in for the code (and only for
 * the code: cash and the open-box check stay as they are). One use, for this trip, written to the audit log.
 */
export async function assistDelivery(orderId: string, input: { reason: DeliveryAssistReason; note: string }, admin: AdminContext, req?: Request): Promise<void> {
  if (!(await canVerifyDeliveries(admin))) {
    throw forbidden('Only staff allowed to verify deliveries can do this. A super admin can allow it on the Staff page.');
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const { order } = await openForVerification(tx, orderId, () => undefined);
    const { tripKey, corrections, row, open } = await look(tx, order, now);
    if (row && open && row.status === 'VERIFIED') throw conflict('INVALID_ORDER_TRANSITION', 'This delivery is already verified. Mark it delivered.');
    if (input.reason === 'NO_ACCOUNT' && order.accountId !== null) {
      throw conflict('INVALID_ORDER_TRANSITION', 'This customer has a DoorKart account, so a code can be sent. Choose another reason.');
    }
    if (input.reason === 'CODE_NOT_USABLE' && (await tx.deliveryVerification.count({ where: { orderId, tripKey, method: 'CODE', sentCount: { gt: 0 } } })) === 0) {
      throw conflict('INVALID_ORDER_TRANSITION', 'No code was sent on this delivery yet. Send one first, or choose "No internet at the door".');
    }
    await retireVerifications(tx, [orderId]);
    await tx.deliveryVerification.create({
      data: {
        orderId, accountId: order.accountId, riderId: order.riderId, tripKey, method: 'SHOP_ASSISTED', status: 'VERIFIED',
        expiresAt: new Date(now.getTime() + VERIFIED_VALID_MS), verifiedAt: now, verifiedById: admin.id, verifiedByName: admin.name,
        correctionsAtVerify: corrections, assistReason: input.reason, assistNote: input.note, createdAt: now,
      },
    });
    await recordSecurityEvent(tx, {
      action: 'DELIVERY_VERIFICATION_ASSISTED', actor: admin, target: { id: orderId, name: order.orderNumber },
      details: { reason: input.reason, note: input.note.slice(0, 200) }, ...(req ? { req } : {}),
    });
  });
}

/** For the order page: how each code or phone verification went. Never a code or its hash. */
export function verificationHistory(orderId: string) {
  return prisma.deliveryVerification.findMany({
    where: { orderId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true, method: true, status: true, sentCount: true, wrongTries: true, emailStatus: true, createdAt: true,
      verifiedAt: true, verifiedByName: true, assistReason: true, assistNote: true, rider: { select: { id: true, name: true } },
    },
  });
}

/** Removes the readable copy of codes that ran out. Run every few minutes; answers how many. */
export async function sweepDeliveryCodes(now = new Date()): Promise<number> {
  const { count } = await prisma.deliveryVerification.updateMany({
    where: { status: 'ACTIVE', expiresAt: { lte: now } }, data: { status: 'EXPIRED', codeEncrypted: null },
  });
  return count;
}
