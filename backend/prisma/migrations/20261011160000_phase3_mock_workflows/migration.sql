ALTER TABLE "Resident" ADD COLUMN "telegramChatId" TEXT;

ALTER TABLE "AccessSession" ADD COLUMN "tokenHash" TEXT;
ALTER TABLE "AccessSession" ADD COLUMN "doorOpenedAt" DATETIME;
ALTER TABLE "AccessSession" ADD COLUMN "parcelDetectedAt" DATETIME;
ALTER TABLE "AccessSession" ADD COLUMN "parcelRemovedAt" DATETIME;
ALTER TABLE "AccessSession" ADD COLUMN "lockSucceededAt" DATETIME;
ALTER TABLE "AccessSession" ADD COLUMN "doorWarningAt" DATETIME;
ALTER TABLE "AccessSession" ADD COLUMN "awaitingConfirmation" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "AccessSession_tokenHash_key" ON "AccessSession"("tokenHash");

-- The single Guardian Box can have only one active physical-access session at a time.
CREATE UNIQUE INDEX "AccessSession_one_active_box" ON "AccessSession"("status") WHERE "status" = 'ACTIVE';
