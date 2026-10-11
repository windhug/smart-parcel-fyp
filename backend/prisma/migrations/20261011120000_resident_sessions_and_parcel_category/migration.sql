-- Add optional category data collected by the Resident parcel form.
ALTER TABLE "Parcel" ADD COLUMN "category" TEXT;

-- Browser sessions are independent from temporary box access sessions.
CREATE TABLE "ResidentSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tokenHash" TEXT NOT NULL,
    "residentId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "ResidentSession_residentId_fkey" FOREIGN KEY ("residentId") REFERENCES "Resident" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ResidentSession_tokenHash_key" ON "ResidentSession"("tokenHash");
CREATE INDEX "ResidentSession_residentId_expiresAt_idx" ON "ResidentSession"("residentId", "expiresAt");
CREATE INDEX "ResidentSession_expiresAt_idx" ON "ResidentSession"("expiresAt");
