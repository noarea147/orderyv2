-- Partial refunds: lines dropped from an already paid order.
ALTER TABLE "Order" ADD COLUMN "refundDueMillimes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "refundedMillimes" INTEGER NOT NULL DEFAULT 0;

-- Option group names in Arabic and English.
ALTER TABLE "ItemOption" ADD COLUMN "groupAr" TEXT;
ALTER TABLE "ItemOption" ADD COLUMN "groupEn" TEXT;
