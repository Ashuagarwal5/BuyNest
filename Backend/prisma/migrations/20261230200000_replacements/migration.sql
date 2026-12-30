-- Replacements for faulty items (Phase E). Additions only: every existing order stays a STANDARD order, every existing
-- case keeps its kind, and no product or bought line becomes replaceable.
CREATE TYPE "OrderKind" AS ENUM ('STANDARD', 'REPLACEMENT');
CREATE TYPE "ReplacementMode" AS ENUM ('SWAP', 'PICKUP_FIRST');
CREATE TYPE "RefundAgreement" AS ENUM ('APP', 'PHONE');

ALTER TYPE "ReturnCaseKind" ADD VALUE 'REPLACEMENT';
ALTER TYPE "ReturnCustomerReason" ADD VALUE 'DEFECTIVE';
ALTER TYPE "ReturnCustomerReason" ADD VALUE 'MISSING_PARTS';
ALTER TYPE "SecurityAuditAction" ADD VALUE 'REPLACEMENT_SWAP_UNDONE';
ALTER TYPE "SecurityAuditAction" ADD VALUE 'REPLACEMENT_LIMIT_OVERRIDDEN';

ALTER TABLE "Product"
  ADD COLUMN "isReplaceable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "replacementWindowDays" INTEGER;

ALTER TABLE "OrderItem"
  ADD COLUMN "isReplaceable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "replacementWindowDays" INTEGER,
  ADD COLUMN "replacesOrderItemId" TEXT,
  ADD COLUMN "rootOrderItemId" TEXT,
  ADD COLUMN "replacementGeneration" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "unitCostPaise" INTEGER;

ALTER TABLE "Order"
  ADD COLUMN "kind" "OrderKind" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "replacementCaseId" TEXT,
  ADD COLUMN "awaitingStock" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ReturnCase"
  ADD COLUMN "replacementMode" "ReplacementMode",
  ADD COLUMN "faultReason" "ReturnCustomerReason",
  ADD COLUMN "replacedAt" TIMESTAMP(3),
  ADD COLUMN "refundOfferPaise" INTEGER,
  ADD COLUMN "refundOfferedAt" TIMESTAMP(3),
  ADD COLUMN "refundOfferedByName" TEXT,
  ADD COLUMN "refundAgreedBy" "RefundAgreement",
  ADD COLUMN "refundAgreedByName" TEXT,
  ADD COLUMN "convertedAt" TIMESTAMP(3);

CREATE INDEX "OrderItem_replacesOrderItemId_idx" ON "OrderItem"("replacesOrderItemId");
CREATE INDEX "OrderItem_rootOrderItemId_idx" ON "OrderItem"("rootOrderItemId");
CREATE INDEX "Order_replacementCaseId_idx" ON "Order"("replacementCaseId");
CREATE INDEX "Order_kind_orderStatus_idx" ON "Order"("kind", "orderStatus");

ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_replacesOrderItemId_fkey" FOREIGN KEY ("replacesOrderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_rootOrderItemId_fkey" FOREIGN KEY ("rootOrderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_replacementCaseId_fkey" FOREIGN KEY ("replacementCaseId") REFERENCES "ReturnCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written, as in the earlier migrations: Prisma cannot express partial unique indexes or CHECK constraints.
-- Values added to an existing type above cannot be used in the same migration, so they are compared as text.
ALTER TABLE "Product" ADD CONSTRAINT "Product_replacementWindowDays_range" CHECK ("replacementWindowDays" IS NULL OR "replacementWindowDays" BETWEEN 1 AND 60);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_replacementWindowDays_range" CHECK ("replacementWindowDays" IS NULL OR "replacementWindowDays" BETWEEN 1 AND 60);
-- A replacement line names the line it replaces and the line first bought, and costs the customer nothing.
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_replacement_details" CHECK (
  ("replacesOrderItemId" IS NOT NULL) = ("rootOrderItemId" IS NOT NULL)
  AND ("replacesOrderItemId" IS NOT NULL) = ("replacementGeneration" > 0)
  AND "replacementGeneration" >= 0
  AND ("replacesOrderItemId" IS NULL OR ("unitPricePaise" = 0 AND "lineTotalPaise" = 0))
  AND ("unitCostPaise" IS NULL OR ("unitCostPaise" >= 0 AND "replacesOrderItemId" IS NOT NULL))
);

-- A replacement order belongs to a case, is ₹0 in every part and counts as paid. An order a customer placed has no case.
ALTER TABLE "Order" ADD CONSTRAINT "Order_replacement_details" CHECK (
  ("kind" = 'REPLACEMENT') = ("replacementCaseId" IS NOT NULL)
  AND ("kind" = 'STANDARD' OR ("subtotalPaise" = 0 AND "deliveryChargePaise" = 0 AND "discountPaise" = 0 AND "grandTotalPaise" = 0
    AND "couponId" IS NULL AND "paymentStatus" = 'COLLECTED'))
);
-- Waiting for stock: only a replacement, and never one that is packed, on the road or delivered.
ALTER TABLE "Order" ADD CONSTRAINT "Order_awaitingStock_status" CHECK (
  NOT "awaitingStock" OR ("kind" = 'REPLACEMENT' AND "orderStatus" IN ('CONFIRMED', 'DELIVERY_FAILED', 'CANCELLED'))
);
-- One replacement in play per case.
CREATE UNIQUE INDEX "Order_one_replacement_per_case" ON "Order"("replacementCaseId") WHERE "orderStatus" <> 'CANCELLED';

ALTER TABLE "ReturnCase" DROP CONSTRAINT "ReturnCase_amount_check";
ALTER TABLE "ReturnCase" ADD CONSTRAINT "ReturnCase_amount_check" CHECK (
  "requestedAmountPaise" >= 0 AND ("approvedAmountPaise" IS NULL OR "approvedAmountPaise" BETWEEN 0 AND "requestedAmountPaise") AND
  (("kind"::text IN ('RETURN_ONLY', 'REPLACEMENT') AND "requestedAmountPaise" = 0 AND ("approvedAmountPaise" IS NULL OR "approvedAmountPaise" = 0)) OR
   ("kind"::text = 'REFUND_ONLY' AND "requestedAmountPaise" > 0 AND ("approvedAmountPaise" IS NULL OR "approvedAmountPaise" > 0)) OR
   ("kind"::text = 'RETURN_REFUND' AND "requestedAmountPaise" > 0))
);
ALTER TABLE "ReturnCase" ADD CONSTRAINT "ReturnCase_replacement_details" CHECK (
  -- A replacement always has a fault as its reason; only a replacement, or a refund that began as one, has these details.
  ("faultReason" IS NOT NULL) = ("kind"::text = 'REPLACEMENT' OR "convertedAt" IS NOT NULL) AND
  ("faultReason" IS NULL OR "faultReason"::text IN ('DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'MISSING_PARTS', 'OTHER')) AND
  ("replacementMode" IS NULL OR "faultReason" IS NOT NULL) AND
  ("kind"::text <> 'REPLACEMENT' OR "status" NOT IN ('APPROVED', 'COMPLETED') OR "replacementMode" IS NOT NULL) AND
  -- Closed only when the good item is with the customer (and, by ReturnCase_state_check, the faulty one was checked).
  ("replacedAt" IS NULL OR "kind"::text = 'REPLACEMENT') AND
  ("kind"::text <> 'REPLACEMENT' OR "status" <> 'COMPLETED' OR "replacedAt" IS NOT NULL) AND
  -- Changed into a refund only with the customer's recorded agreement.
  ("convertedAt" IS NULL OR "kind"::text = 'RETURN_REFUND') AND
  ("convertedAt" IS NOT NULL) = ("refundAgreedBy" IS NOT NULL) AND
  ("refundAgreedBy" IS NOT NULL) = ("refundAgreedByName" IS NOT NULL) AND
  ("refundOfferPaise" IS NULL OR ("refundOfferPaise" > 0 AND "faultReason" IS NOT NULL)) AND
  ("refundOfferPaise" IS NOT NULL) = ("refundOfferedAt" IS NOT NULL) AND
  ("refundOfferPaise" IS NOT NULL) = ("refundOfferedByName" IS NOT NULL)
);
ALTER TABLE "ReturnCaseEvent" DROP CONSTRAINT "ReturnCaseEvent_action_check";
ALTER TABLE "ReturnCaseEvent" ADD CONSTRAINT "ReturnCaseEvent_action_check" CHECK ("action" IN (
  'REQUEST','APPROVE','REJECT','WITHDRAW','SCHEDULE_PICKUP','PICKUP_FAILED','PICK_UP','RECEIVE','RESTOCK','PAY_REFUND','COMPLETE',
  'RESERVE_STOCK','WAIT_FOR_STOCK','OFFER_REFUND','CONVERT_TO_REFUND','CLOSE_WITHOUT_REPLACEMENT',
  'REPLACEMENT_DELIVERED','SWAP_COMPLETED','OLD_ITEM_COLLECTED','SWAP_UNDONE'
));

-- The messages, ready to use and editable under Notifications.
INSERT INTO "NotificationTemplate" ("id", "key", "name", "eventKey", "title", "body", "isEnabled", "updatedAt")
SELECT v."id", v."key", v."name", v."eventKey", v."title", v."body", true, CURRENT_TIMESTAMP
FROM (VALUES
  ('template-replacement-approved', 'replacement_approved', 'Replacement approved', 'REPLACEMENT_APPROVED',
   'Replacement {return_id} approved', 'We will replace {return_items} from order {order_number}. We will let you know when it is on the way.'),
  ('template-replacement-waiting', 'replacement_waiting_for_stock', 'Replacement waiting for stock', 'REPLACEMENT_WAITING_FOR_STOCK',
   'Your replacement is waiting for stock', 'We will replace {return_items} from order {order_number} as soon as it is back in stock.'),
  ('template-replacement-on-the-way', 'replacement_on_the_way', 'Replacement on the way', 'REPLACEMENT_ON_THE_WAY',
   'Your replacement is on the way', 'The replacement for {return_items} from order {order_number} is on its way. There is nothing to pay.'),
  ('template-replacement-refund-offered', 'replacement_refund_offered', 'Refund offered instead', 'REPLACEMENT_REFUND_OFFERED',
   'We can refund you {refund_amount} instead', 'Open order {order_number} in DoorKart to accept a refund of {refund_amount}, or keep waiting for the replacement.'),
  ('template-replacement-completed', 'replacement_completed', 'Replacement delivered', 'REPLACEMENT_COMPLETED',
   'Your replacement is delivered', 'We have replaced {return_items} from order {order_number}. Sorry for the trouble, and thank you for your patience.'),
  ('template-replacement-rejected', 'replacement_rejected', 'Replacement not accepted', 'REPLACEMENT_REJECTED',
   'Update on replacement {return_id}', 'Sorry {username}, we could not replace your item. {return_rejection_reason} Questions? WhatsApp us on {store_whatsapp}.')
) AS v("id", "key", "name", "eventKey", "title", "body")
WHERE NOT EXISTS (SELECT 1 FROM "NotificationTemplate" t WHERE t."eventKey" = v."eventKey" OR t."key" = v."key");
