
CREATE TABLE "LoyaltyProgram" (
  "venueId" TEXT PRIMARY KEY REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "visits" INTEGER NOT NULL CHECK ("visits" BETWEEN 2 AND 50),
  "reward" TEXT NOT NULL
);
CREATE TABLE "LoyaltyCard" (
  "venueId" TEXT NOT NULL REFERENCES "LoyaltyProgram"("venueId") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "balance" INTEGER NOT NULL DEFAULT 0 CHECK ("balance" >= 0),
  PRIMARY KEY ("venueId", "userId")
);
CREATE INDEX "LoyaltyCard_userId_idx" ON "LoyaltyCard"("userId");
CREATE TABLE "LoyaltyPass" (
  "userId" TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token" TEXT NOT NULL UNIQUE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "result" JSONB
);
