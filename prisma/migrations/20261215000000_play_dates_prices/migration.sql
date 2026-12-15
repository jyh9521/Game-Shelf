-- AlterTable
ALTER TABLE "UserGameProfile" ADD COLUMN "startedAt" TEXT NOT NULL DEFAULT '';
ALTER TABLE "UserGameProfile" ADD COLUMN "finishedAt" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "LibraryItem" ADD COLUMN "priceMinor" INTEGER;
ALTER TABLE "LibraryItem" ADD COLUMN "currency" TEXT NOT NULL DEFAULT '';
ALTER TABLE "LibraryItem" ADD COLUMN "acquiredAt" TEXT NOT NULL DEFAULT '';
