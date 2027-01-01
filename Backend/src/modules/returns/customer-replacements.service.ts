import type { Prisma } from '../../generated/prisma/client.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { prisma, type TransactionClient } from '../../lib/prisma.js';
import { shopDayKey } from '../../lib/time.js';
import { emitReturnEvents } from '../notifications/emitters.js';
import { EVENT_KEYS } from '../notifications/events.js';
import { readSettings, replacementPolicy, returnPolicy, type ReplacementPolicy, type ReturnPolicy } from '../settings/settings.service.js';
import type { AcceptRefundInput, CreateCustomerReplacementInput } from './customer-returns.schemas.js';
import {
  caseReference, customerCaseInclude, customerConflict, evaluate, findAccountOrder, REASON_LABELS, returnWindow, toCustomerCase, windowStartOf, withdrawCase,
} from './customer-returns.service.js';
import { assertReplaceable, convertToRefund, MAX_REPLACEMENTS, quoteInsteadOfReplacement, refundStillPossible } from './replacements.service.js';
import { caseInclude, checkReturnItems, fingerprint, insertReturnCase, lockOrder, lockOrderRow, recordReturnEvent, type CaseRow, type OrderRow } from './return-cases.js';

/**
 * Replacements of faulty items, as the signed-in customer sees and asks for them. Like a return request, asking only
 * opens a case: the shop decides, and staff steps do the rest (replacements.service.ts).
 *
 * They are kept apart from the return routes on purpose: apps and the website released before this refuse a kind of
 * case they do not know, and would then show none of the order's returns.
 *
 * The switch "Customers can request replacements" only stops new requests. Following a replacement the shop opened,
 * and accepting a refund the shop offered, always work.
 */

type BlockedReason = 'REPLACEMENTS_OFF' | 'REPLACEMENT_ORDER' | 'NOT_DELIVERED' | 'NOT_PAID' | 'CASE_OPEN' | 'WINDOW_CLOSED' | 'LIMIT_REACHED' | 'NOTHING_REPLACEABLE';

const BLOCKED_MESSAGES: Record<BlockedReason, string> = {
  REPLACEMENTS_OFF: 'Replacements cannot be requested in the app right now. Please call the shop if something is wrong.',
  REPLACEMENT_ORDER: 'This order is a replacement itself. Open the order you first bought to ask for another one.',
  NOT_DELIVERED: 'You can ask for a replacement once this order has been delivered.',
  NOT_PAID: 'You can ask for a replacement once this order is fully paid.',
  CASE_OPEN: 'A return or replacement for this order is already in progress.',
  WINDOW_CLOSED: 'The time to ask for a replacement for this order has passed. Please call the shop if something is wrong.',
  LIMIT_REACHED: `This item was already replaced ${MAX_REPLACEMENTS} times. Please call the shop, so they can put it right.`,
  NOTHING_REPLACEABLE: 'Nothing in this order can be replaced from the app. Please call the shop if something is wrong.',
};

type LineBlock = 'NOT_REPLACEABLE' | 'NONE_LEFT' | 'LIMIT_REACHED' | 'WINDOW_CLOSED';

/** What the order allows right now, line by line. Reads only. */
async function evaluateReplacement(tx: TransactionClient, order: OrderRow, policies: { replacement: ReplacementPolicy; returns: ReturnPolicy }, now: Date) {
  const returns = await evaluate(tx, order, policies.returns, now);
  const items = returns.lines.map((line, index) => {
    // A replacement has its own days, from its own delivery.
    const start = line.order.kind === 'REPLACEMENT' ? windowStartOf(line.order) : windowStartOf(order);
    const window = line.isReplaceable && start ? returnWindow(start, line.replacementWindowDays ?? policies.replacement.windowDays) : null;
    const left = Math.max(0, line.quantity - line.alreadyReturned);
    const blocked: LineBlock | null = !line.isReplaceable ? 'NOT_REPLACEABLE'
      : left === 0 ? 'NONE_LEFT'
      : line.replacementGeneration >= MAX_REPLACEMENTS ? 'LIMIT_REACHED'
      : !window || now >= window.closesAt ? 'WINDOW_CLOSED' : null;
    return {
      orderItemId: line.id,
      productName: line.productName,
      packLabel: line.packLabel,
      productImage: line.productImage,
      purchasedQuantity: line.quantity,
      replaceableQuantity: blocked ? 0 : left,
      blockedReason: blocked,
      lastDay: window?.lastDay ?? null,
      // This line is itself a replacement the customer received.
      isReplacement: line.order.kind === 'REPLACEMENT',
      // How the customer gets money back instead, which the shop always allows for faulty goods.
      refundBy: returns.blocked === null && returns.items[index]!.returnableQuantity > 0 ? ('RETURN' as const) : ('CALL_SHOP' as const),
    };
  });
  const some = (reason: LineBlock) => items.some((item) => item.blockedReason === reason);
  let blocked: BlockedReason | null = null;
  if (!policies.replacement.customerRequestsEnabled) blocked = 'REPLACEMENTS_OFF';
  else if (order.kind === 'REPLACEMENT') blocked = 'REPLACEMENT_ORDER';
  else if (order.orderStatus !== 'DELIVERED' || !order.deliveredAt || order.paymentMethod !== 'COD') blocked = 'NOT_DELIVERED';
  else if (order.paymentStatus !== 'COLLECTED' || order.amountPaidPaise < order.grandTotalPaise) blocked = 'NOT_PAID';
  else if (returns.open) blocked = 'CASE_OPEN';
  else if (!items.some((item) => item.replaceableQuantity > 0)) blocked = some('LIMIT_REACHED') ? 'LIMIT_REACHED' : some('WINDOW_CLOSED') ? 'WINDOW_CLOSED' : 'NOTHING_REPLACEABLE';
  return { lines: returns.lines, items, blocked };
}

function blockedError(reason: BlockedReason) {
  if (reason === 'CASE_OPEN') return conflict('RETURN_ALREADY_OPEN', BLOCKED_MESSAGES.CASE_OPEN);
  return unprocessable('REPLACEMENT_NOT_ELIGIBLE', BLOCKED_MESSAGES[reason], { reason });
}

/** Where a replacement stands for the customer. One word for what the case and its order say together. */
export type ReplacementStage =
  | 'REQUESTED' | 'WITHDRAWN' | 'REJECTED' | 'WAITING_FOR_STOCK' | 'COLLECTING' | 'CHECKING' | 'PREPARING' | 'ON_THE_WAY' | 'NOT_DELIVERED' | 'REPLACED';

const currentOrder = (row: CaseRow) => row.replacementOrders.find((order) => order.orderStatus !== 'CANCELLED') ?? null;

function stageOf(row: CaseRow): ReplacementStage {
  if (row.status === 'REQUESTED' || row.status === 'WITHDRAWN' || row.status === 'REJECTED') return row.status;
  // The customer has the good one. The shop may still be checking the faulty one, which is not theirs to wait for.
  if (row.replacedAt || row.status === 'COMPLETED') return 'REPLACED';
  const order = currentOrder(row);
  if (order?.orderStatus === 'OUT_FOR_DELIVERY') return 'ON_THE_WAY';
  if (order?.awaitingStock) return 'WAITING_FOR_STOCK';
  if (row.replacementMode === 'PICKUP_FIRST' && !row.receivedAt) return row.goodsStage === 'PICKED_UP' ? 'CHECKING' : 'COLLECTING';
  return order?.orderStatus === 'DELIVERY_FAILED' ? 'NOT_DELIVERED' : 'PREPARING';
}

/** The customer's view of one replacement: no staff names, notes or rider details. */
function toCustomerReplacement(row: CaseRow, accountId: string) {
  const order = currentOrder(row);
  const own = row.requestedBy === 'CUSTOMER';
  return {
    id: row.id,
    reference: caseReference(row.id),
    status: row.status,
    stage: stageOf(row),
    requestedBy: row.requestedBy,
    reason: row.faultReason,
    details: own ? row.customerDetails : null,
    // SWAP: the faulty one is collected when the good one is handed over. PICKUP_FIRST: it is collected and checked first.
    mode: row.replacementMode,
    goodsStage: row.goodsStage,
    pickupDate: row.pickupScheduledFor ? shopDayKey(row.pickupScheduledFor) : null,
    pickupSlot: row.pickupScheduledFor ? row.pickupSlot : null,
    // The Rs 0 order that brings the good one: its page has the progress and any delivery code.
    order: order ? { orderNumber: order.orderNumber, orderStatus: order.orderStatus } : null,
    // Only while it can still be accepted.
    refundOffer: row.refundOfferPaise !== null && refundStillPossible(row) ? { amountPaise: row.refundOfferPaise, offeredAt: row.refundOfferedAt } : null,
    rejectionReason: row.status === 'REJECTED' ? row.customerRejectionReason : null,
    createdAt: row.createdAt,
    approvedAt: row.approvedAt,
    rejectedAt: row.rejectedAt,
    withdrawnAt: row.withdrawnAt,
    replacedAt: row.replacedAt,
    items: row.items.map((item) => ({
      orderItemId: item.orderItemId,
      productName: item.orderItem.productName,
      packLabel: item.orderItem.packLabel,
      productImage: item.orderItem.productImage,
      quantity: item.quantity,
    })),
    canWithdraw: row.status === 'REQUESTED' && own && row.requestedByAccountId === accountId,
  };
}
export type CustomerReplacement = ReturnType<typeof toCustomerReplacement>;

const isReplacement = { kind: 'REPLACEMENT' } satisfies Prisma.ReturnCaseWhereInput;
const policiesOf = async () => {
  const settings = await readSettings();
  return { replacement: replacementPolicy(settings), returns: returnPolicy(settings) };
};

/** The order's replacement options and every replacement on it. One that became a refund is listed with the returns. */
export async function getCustomerReplacements(accountId: string, orderNumber: string, now = new Date()) {
  const policies = await policiesOf();
  return prisma.$transaction(async (tx) => {
    const order = await findAccountOrder(tx, accountId, orderNumber);
    const { items, blocked } = await evaluateReplacement(tx, order, policies, now);
    const cases = await tx.returnCase.findMany({ where: { orderId: order.id, ...isReplacement }, include: caseInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
    return {
      orderNumber: order.orderNumber,
      eligibility: { canRequest: blocked === null, blockedReason: blocked, message: blocked ? BLOCKED_MESSAGES[blocked] : null, items },
      cases: cases.map((row) => toCustomerReplacement(row, accountId)),
    };
  }, { isolationLevel: 'RepeatableRead' });
}

const LINE_MESSAGES: Record<LineBlock, (name: string) => string> = {
  NOT_REPLACEABLE: (name) => `${name} cannot be replaced from the app. Please call the shop.`,
  NONE_LEFT: (name) => `${name} was already returned or replaced.`,
  LIMIT_REACHED: (name) => `${name} was already replaced ${MAX_REPLACEMENTS} times. Please call the shop, so they can put it right.`,
  WINDOW_CLOSED: (name) => `The time to replace ${name} has passed. Please call the shop if something is wrong.`,
};

/** Opens a replacement request. `created` is false when this retry key already opened it, as for a return request. */
export async function createCustomerReplacement(account: { id: string }, orderNumber: string, input: CreateCustomerReplacementInput, now = new Date()) {
  const policies = await policiesOf();
  const items = [...input.items].sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));
  const details = input.details ?? null;
  try {
    return await prisma.$transaction(async (tx) => {
      const found = await findAccountOrder(tx, account.id, orderNumber);
      const order = await lockOrderRow(tx, found.id);
      const hash = fingerprint({ kind: 'REPLACEMENT', accountId: account.id, orderId: order.id, items, reason: input.reason, details });
      const prior = await tx.returnCase.findUnique({ where: { clientRequestId: input.clientRequestId }, include: caseInclude });
      if (prior) {
        if (prior.requestFingerprint !== hash) throw conflict('IDEMPOTENCY_CONFLICT', 'This request id was already used for something else. Start again to send a new request.');
        return { replacement: toCustomerReplacement(prior, account.id), created: false };
      }
      const evaluation = await evaluateReplacement(tx, order, policies, now);
      if (evaluation.blocked) throw blockedError(evaluation.blocked);
      for (const item of items) {
        const line = evaluation.items.find((candidate) => candidate.orderItemId === item.orderItemId);
        if (line?.blockedReason) throw unprocessable('REPLACEMENT_NOT_ELIGIBLE', LINE_MESSAGES[line.blockedReason](line.productName), { reason: line.blockedReason, orderItemId: line.orderItemId });
      }
      checkReturnItems(evaluation.lines, items);
      assertReplaceable(order, evaluation.lines, items);
      const label = REASON_LABELS[input.reason];
      const caseId = await insertReturnCase(tx, order, evaluation.lines, {
        clientRequestId: input.clientRequestId, hash, kind: 'REPLACEMENT', reason: (details ? `${label}: ${details}` : label).slice(0, 1000), requestedAmountPaise: 0,
        items, actor: { kind: 'CUSTOMER', name: order.customerName }, faultReason: input.reason,
        customer: { accountId: account.id, reason: input.reason, details },
      });
      return { replacement: toCustomerReplacement(await tx.returnCase.findUniqueOrThrow({ where: { id: caseId }, include: caseInclude }), account.id), created: true };
    });
  } catch (error) {
    return customerConflict(error);
  }
}

/** Takes back the customer's own request while the shop has not decided. */
export function withdrawCustomerReplacement(account: { id: string }, orderNumber: string, caseId: string, requestId: string) {
  return withdrawCase(account, orderNumber, caseId, requestId, isReplacement, async (tx) =>
    toCustomerReplacement(await tx.returnCase.findUniqueOrThrow({ where: { id: caseId }, include: caseInclude }), account.id));
}

const offerEnded = (message: string) => conflict('REFUND_OFFER_ENDED', message);

/**
 * The customer takes the refund the shop offered instead of the replacement. The amount they saw is only compared:
 * what is refunded is worked out here again. The case goes on as an ordinary approved return.
 */
export async function acceptReplacementRefund(account: { id: string }, orderNumber: string, caseId: string, input: AcceptRefundInput) {
  const hash = fingerprint({ action: 'ACCEPT_REFUND', caseId, amountPaise: input.amountPaise });
  try {
    return await prisma.$transaction(async (tx) => {
      const found = await findAccountOrder(tx, account.id, orderNumber);
      const order = await lockOrder(tx, found.id);
      const row = await tx.returnCase.findFirst({ where: { id: caseId, orderId: order.id }, include: caseInclude });
      if (!row) throw notFound('RETURN_NOT_FOUND', 'This replacement could not be found.');
      const answer = async () => toCustomerCase(await tx.returnCase.findUniqueOrThrow({ where: { id: caseId }, include: customerCaseInclude }), account.id);
      const prior = await tx.returnCaseEvent.findUnique({ where: { caseId_requestId: { caseId, requestId: input.requestId } } });
      if (prior) {
        if (prior.requestFingerprint !== hash) throw conflict('IDEMPOTENCY_CONFLICT', 'This request id was already used for something else.');
        return answer();
      }
      if (row.convertedAt) throw offerEnded('This replacement was already changed to a refund. Pull down to refresh.');
      if (row.refundOfferPaise === null) throw offerEnded('The shop has not offered a refund for this replacement. Please call the shop if you want your money back.');
      if (!refundStillPossible(row)) {
        throw offerEnded(currentOrder(row)?.orderStatus === 'OUT_FOR_DELIVERY'
          ? 'The replacement is already on its way, so it can no longer be changed to a refund here. Please call the shop if you want your money back.'
          : 'This can no longer be changed to a refund here. Please call the shop if you want your money back.');
      }
      const quote = await quoteInsteadOfReplacement(tx, row, order);
      if (quote.refundPaise !== row.refundOfferPaise || quote.refundPaise !== input.amountPaise) {
        throw offerEnded('The refund amount has changed. Pull down to refresh, or call the shop.');
      }
      await convertToRefund(tx, row, order, { by: 'APP', name: order.customerName, amountPaise: quote.refundPaise }, null);
      const eventId = await recordReturnEvent(tx, {
        caseId, requestId: input.requestId, hash, action: 'CONVERT_TO_REFUND', note: 'The customer accepted the refund in the app.',
        actor: { kind: 'CUSTOMER', name: order.customerName }, details: { approvedAmountPaise: quote.refundPaise, deliveryRefundPaise: quote.deliveryPaise, agreedBy: 'APP' },
      });
      await emitReturnEvents(tx, order.id, eventId, [EVENT_KEYS.RETURN_APPROVED], { caseId, status: 'APPROVED', amountPaise: quote.refundPaise, reference: null, kind: 'RETURN_REFUND' });
      return answer();
    });
  } catch (error) {
    return customerConflict(error);
  }
}
