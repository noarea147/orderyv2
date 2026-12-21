ALTER TABLE "Business"
  ADD COLUMN "pendingOwnerEmail" TEXT,
  ADD COLUMN "ownerInviteHash" TEXT,
  ADD COLUMN "ownerInviteExpiresAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Business_ownerInviteHash_key" ON "Business"("ownerInviteHash");
ALTER TABLE "Subscription" ADD COLUMN "adminTrial" BOOLEAN NOT NULL DEFAULT false;
