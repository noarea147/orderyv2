-- Who uploaded each stored image (ownership check before an image is attached or its files deleted).
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL,
    "keyBase" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Upload_keyBase_key" ON "Upload"("keyBase");
CREATE INDEX "Upload_userId_idx" ON "Upload"("userId");

ALTER TABLE "Upload" ADD CONSTRAINT "Upload_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
