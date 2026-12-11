-- When the item was marked sold out ("reset all at midnight" compares it with local midnight).
ALTER TABLE "MenuItem" ADD COLUMN "soldOutAt" TIMESTAMP(3);
UPDATE "MenuItem" SET "soldOutAt" = "updatedAt" WHERE "available" = false;
