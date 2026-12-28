-- Delivery code and open-box check at the door (Phase D). Additions only: new types, one new table, and new columns
-- that are empty or false on every existing row, so orders already placed or on the road work exactly as before.
CREATE TYPE "DeliveryCodeRule" AS ENUM ('OPTIONAL', 'REQUIRED');
CREATE TYPE "DeliveryVerificationMethod" AS ENUM ('CODE', 'SHOP_ASSISTED');
CREATE TYPE "OpenBoxOutcome" AS ENUM ('ACCEPTED', 'REJECTED');
CREATE TYPE "OpenBoxReason" AS ENUM ('DAMAGED', 'WRONG_ITEM', 'MISSING_PARTS', 'WRONG_QUANTITY', 'REFUSED');
CREATE TYPE "DeliveryVerificationStatus" AS ENUM ('ACTIVE', 'VERIFIED', 'USED', 'EXPIRED', 'RETIRED');
CREATE TYPE "DeliveryCodeEmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');
CREATE TYPE "DeliveryAssistReason" AS ENUM ('CODE_NOT_USABLE', 'NO_INTERNET', 'NO_ACCOUNT');

ALTER TYPE "SecurityAuditAction" ADD VALUE 'DELIVERY_VERIFICATION_ASSISTED';
ALTER TYPE "SecurityAuditAction" ADD VALUE 'GOODS_CHECKED';

ALTER TABLE "AdminUser" ADD COLUMN "canVerifyDeliveries" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Order"
  ADD COLUMN "deliveryCodeRule" "DeliveryCodeRule",
  ADD COLUMN "deliveryVerifiedBy" "DeliveryVerificationMethod",
  ADD COLUMN "openBoxOutcome" "OpenBoxOutcome",
  ADD COLUMN "openBoxReason" "OpenBoxReason",
  ADD COLUMN "goodsNeedChecking" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "DeliveryVerification" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "accountId" TEXT,
    "riderId" TEXT,
    "tripKey" TEXT NOT NULL,
    "method" "DeliveryVerificationMethod" NOT NULL,
    "status" "DeliveryVerificationStatus" NOT NULL,
    "codeHash" TEXT,
    "codeEncrypted" TEXT,
    "wrongTries" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "emailStatus" "DeliveryCodeEmailStatus",
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verifiedByName" TEXT,
    "correctionsAtVerify" INTEGER,
    "usedAt" TIMESTAMP(3),
    "assistReason" "DeliveryAssistReason",
    "assistNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryVerification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeliveryVerification_orderId_createdAt_idx" ON "DeliveryVerification"("orderId", "createdAt");
CREATE INDEX "DeliveryVerification_status_expiresAt_idx" ON "DeliveryVerification"("status", "expiresAt");
CREATE INDEX "DeliveryVerification_method_verifiedAt_idx" ON "DeliveryVerification"("method", "verifiedAt");
CREATE INDEX "DeliveryVerification_accountId_idx" ON "DeliveryVerification"("accountId");

ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written, as in the earlier migrations: Prisma cannot express partial unique indexes or CHECK constraints.
-- One code or verification in play per order.
CREATE UNIQUE INDEX "DeliveryVerification_one_open_per_order" ON "DeliveryVerification"("orderId") WHERE "status" IN ('ACTIVE', 'VERIFIED');
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_tries_range" CHECK ("wrongTries" BETWEEN 0 AND 5);
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_sent_not_negative" CHECK ("sentCount" >= 0);
-- A code can be read back only while it can still be used.
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_code_only_while_active" CHECK ("codeEncrypted" IS NULL OR "status" = 'ACTIVE');
-- A code row has its hash and no phone-call details; a phone verification has who, why and a note, and never a code.
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_method_details" CHECK (
  ("method" = 'CODE' AND "codeHash" IS NOT NULL AND "assistReason" IS NULL AND "assistNote" IS NULL)
  OR ("method" = 'SHOP_ASSISTED' AND "status" <> 'ACTIVE' AND "codeHash" IS NULL AND "codeEncrypted" IS NULL
      AND "assistReason" IS NOT NULL AND "assistNote" IS NOT NULL AND "verifiedById" IS NOT NULL)
);
ALTER TABLE "DeliveryVerification" ADD CONSTRAINT "DeliveryVerification_status_details" CHECK (
  ("status" NOT IN ('VERIFIED', 'USED') OR ("verifiedAt" IS NOT NULL AND "correctionsAtVerify" IS NOT NULL))
  AND (("status" = 'USED') = ("usedAt" IS NOT NULL))
);
ALTER TABLE "Order" ADD CONSTRAINT "Order_openBox_reason" CHECK (("openBoxReason" IS NOT NULL) = ("openBoxOutcome" IS NOT DISTINCT FROM 'REJECTED'));
ALTER TABLE "Order" ADD CONSTRAINT "Order_goodsNeedChecking_failed_only" CHECK (NOT "goodsNeedChecking" OR "orderStatus" = 'DELIVERY_FAILED');

-- The message, ready to use and editable under Notifications. It never contains the code.
INSERT INTO "NotificationTemplate" ("id", "key", "name", "eventKey", "title", "body", "isEnabled", "updatedAt")
SELECT 'template-delivery-code-sent', 'delivery_code_sent', 'Rider at the door', 'DELIVERY_CODE_SENT',
       'Your order is at the door',
       'Open order {order_number} in DoorKart to see your delivery code.',
       true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "NotificationTemplate" WHERE "eventKey" = 'DELIVERY_CODE_SENT' OR "key" = 'delivery_code_sent');
