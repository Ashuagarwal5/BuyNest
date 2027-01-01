import { z } from 'zod';
import { orderNumberParamsSchema } from '../orders/orders.schemas.js';
import { customerFacingText } from './customer-text.js';
import { FAULT_REASONS } from './replacements.service.js';

export const CUSTOMER_RETURN_REASONS = ['DAMAGED', 'WRONG_ITEM', 'NOT_AS_DESCRIBED', 'NO_LONGER_NEEDED', 'OTHER'] as const;

const id = z.string().trim().min(1).max(100);

/** What to return: order lines and units. Never an amount: the server works that out. */
const returnItems = z
  .array(z.strictObject({ orderItemId: id, quantity: z.number().int().min(1).max(10000) }))
  .min(1, 'Choose at least one item')
  .max(100)
  .refine((items) => new Set(items.map((item) => item.orderItemId)).size === items.length, 'Each item may appear once');

/** An empty box counts as no details. */
const optionalDetails = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  customerFacingText(5, 500).optional()
);

const requestBody = <Reason extends string>(reasons: readonly [Reason, ...Reason[]]) => z
  .strictObject({
    // Retry key: sending the same request again returns the first result instead of opening a second case.
    clientRequestId: z.uuid(),
    items: returnItems,
    reason: z.enum(reasons),
    details: optionalDetails,
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'OTHER' && !value.details) {
      ctx.addIssue({ code: 'custom', path: ['details'], message: 'Tell the shop what is wrong' });
    }
  });
export const createCustomerReturnBody = requestBody(CUSTOMER_RETURN_REASONS);
/** Only faults: a change of mind is a return. */
export const createCustomerReplacementBody = requestBody(FAULT_REASONS);
/** `amountPaise`: the offered amount the customer saw. It is compared, never used. */
export const acceptRefundBody = z.strictObject({ requestId: z.uuid(), amountPaise: z.number().int().min(1).max(2_147_483_647) });

export const quoteCustomerReturnBody = z.strictObject({ items: returnItems });
export const withdrawCustomerReturnBody = z.strictObject({ requestId: z.uuid() });
export const customerReturnParams = orderNumberParamsSchema.extend({ caseId: id });

export type CreateCustomerReturnInput = z.infer<typeof createCustomerReturnBody>;
export type CreateCustomerReplacementInput = z.infer<typeof createCustomerReplacementBody>;
export type AcceptRefundInput = z.infer<typeof acceptRefundBody>;
export type ReturnItemsInput = z.infer<typeof returnItems>;
