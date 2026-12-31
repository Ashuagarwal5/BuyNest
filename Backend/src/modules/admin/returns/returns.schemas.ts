import { z } from 'zod';
import { paginationQuery, searchText, shopDay } from '../../../lib/pagination.js';
import { customerFacingText } from '../../returns/customer-text.js';
import { FAULT_REASONS } from '../../returns/replacements.service.js';

const id = z.string().trim().min(1).max(100);
const money = z.number().int().min(0).max(2147483647);
const note = z.string().trim().min(3).max(1000);
export const createReturnBody = z.strictObject({
  clientRequestId: z.uuid(), orderId: id, kind: z.enum(['RETURN_ONLY', 'REFUND_ONLY', 'RETURN_REFUND', 'REPLACEMENT']),
  reason: note, requestedAmountPaise: money,
  /** Only for a replacement: what is wrong with the goods. */
  faultReason: z.enum(FAULT_REASONS).optional(),
  items: z.array(z.strictObject({ orderItemId: id, quantity: z.number().int().min(1).max(10000) })).max(100),
}).superRefine((value, ctx) => {
  if (['RETURN_ONLY', 'REPLACEMENT'].includes(value.kind) !== (value.requestedAmountPaise === 0)) ctx.addIssue({ code: 'custom', path: ['requestedAmountPaise'], message: 'Return-only and replacements require zero; refunds require a positive amount.' });
  if ((value.kind === 'REPLACEMENT') !== (value.faultReason !== undefined)) ctx.addIssue({ code: 'custom', path: ['faultReason'], message: value.kind === 'REPLACEMENT' ? 'Say what is wrong with the item.' : 'Only a replacement has a fault reason.' });
  if ((value.kind === 'REFUND_ONLY') !== (value.items.length === 0)) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Returns require items; refund-only must not contain return items.' });
  if (new Set(value.items.map(i => i.orderItemId)).size !== value.items.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Each purchased item may appear once.' });
});
const common = { requestId: z.uuid(), note };
const receipt = z.string().trim().min(3).max(100).transform(s => s.toUpperCase());
// Who physically did a doorstep step and when it happened. Both default to the recording admin and now.
const doneBy = {
  performedByName: z.string().trim().min(2).max(80).optional(),
  performedAt: z.iso.datetime({ offset: true }).transform(s => new Date(s)).optional(),
};
export const returnActionBody = z.discriminatedUnion('action', [
  z.strictObject({ ...common, action: z.literal('APPROVE'), approvedAmountPaise: money, refundTiming: z.enum(['AT_PICKUP', 'AFTER_INSPECTION']).default('AFTER_INSPECTION') }),
  // `note` stays private to staff; `customerReason` is what the customer is told (app and notification).
  z.strictObject({ ...common, action: z.literal('REJECT'), customerReason: customerFacingText(5, 300).optional() }),
  z.strictObject({ ...common, action: z.literal('SCHEDULE_PICKUP'), pickupDate: shopDay, pickupSlot: z.string().trim().min(2).max(40).optional(), assigneeName: z.string().trim().min(2).max(80).optional(), riderId: id.nullable().optional() }),
  z.strictObject({ ...common, ...doneBy, action: z.literal('PICKUP_FAILED') }),
  z.strictObject({ ...common, ...doneBy, action: z.literal('PICK_UP'), payoutReference: receipt.optional() }),
  z.strictObject({ ...common, action: z.literal('RECEIVE'), approvedAmountPaise: money.optional(), items: z.array(z.strictObject({ itemId: id, receivedQuantity: z.number().int().min(0).max(10000), sellableQuantity: z.number().int().min(0).max(10000), conditionNote: note, components: z.array(z.strictObject({ componentId: id, sellableQuantity: z.number().int().min(0).max(2147483647), conditionNote: note })).min(1).max(30).optional() })).min(1).max(100) }),
  z.strictObject({ ...common, action: z.literal('RESTOCK'), itemId: id }),
  // Replacements. SWAP: both items change hands in one visit. PICKUP_FIRST: the faulty one is collected and checked first.
  z.strictObject({ ...common, action: z.literal('APPROVE_REPLACEMENT'), mode: z.enum(['SWAP', 'PICKUP_FIRST']) }),
  // Corrects a swap, delivery or collection recorded by mistake. Super admin only; the note is the reason.
  z.strictObject({ ...common, action: z.literal('UNDO_SWAP'), note: z.string().trim().min(5, 'Give a reason of at least 5 characters.').max(300) }),
  z.strictObject({ ...common, action: z.literal('RESERVE_STOCK') }),
  z.strictObject({ ...common, action: z.literal('WAIT_FOR_STOCK') }),
  z.strictObject({ ...common, action: z.literal('OFFER_REFUND') }),
  // The customer agreed by phone. `amountPaise` is the amount they were told; the server works it out again.
  z.strictObject({ ...common, action: z.literal('CONVERT_TO_REFUND'), amountPaise: money }),
  z.strictObject({ ...common, action: z.literal('CLOSE_WITHOUT_REPLACEMENT'), customerReason: customerFacingText(5, 300) }),
  // How the refund went back; a cash refund is the default and the only one counted in cash reports.
  z.strictObject({ ...common, ...doneBy, action: z.literal('PAY_REFUND'), payoutReference: receipt, method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']).default('CASH'), paidByRiderId: id.optional() }),
]);
export const returnListQuery = z.strictObject({ ...paginationQuery, search: searchText, status: z.enum(['REQUESTED','APPROVED','REJECTED','COMPLETED','WITHDRAWN']).optional(), requestedBy: z.enum(['SHOP','CUSTOMER']).optional(), kind: z.enum(['RETURN_ONLY','REFUND_ONLY','RETURN_REFUND','REPLACEMENT']).optional(), awaitingStock: z.literal('true').optional(), goodsStage: z.enum(['NOT_NEEDED','WAITING','PICKUP_SCHEDULED','PICKED_UP','RECEIVED','WITH_CUSTOMER']).optional() });
export const pickupsQuery = z.strictObject({ date: shopDay.optional() });
export const reconciliationQuery = z.strictObject({ from: shopDay.optional(), to: shopDay.optional() }).refine(q => !q.from || !q.to || q.from <= q.to, { message: 'Invalid date range' });
export type CreateReturnInput = z.infer<typeof createReturnBody>;
export type ReturnActionInput = z.infer<typeof returnActionBody>;
export type ReturnListQuery = z.infer<typeof returnListQuery>;
export type PickupsQuery = z.infer<typeof pickupsQuery>;
