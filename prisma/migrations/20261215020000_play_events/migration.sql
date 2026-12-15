-- CreateTable
CREATE TABLE "PlayEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayEvent_userId_gameId_fkey" FOREIGN KEY ("userId", "gameId") REFERENCES "UserGameProfile" ("userId", "gameId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PlayEvent_userId_date_idx" ON "PlayEvent"("userId", "date");
CREATE INDEX "PlayEvent_userId_gameId_idx" ON "PlayEvent"("userId", "gameId");

-- Carry recorded start / finish dates over as events.
INSERT INTO "PlayEvent" ("id", "userId", "gameId", "date", "kind")
SELECT 'start-' || "id", "userId", "gameId", "startedAt", 'START' FROM "UserGameProfile" WHERE "startedAt" <> '';
INSERT INTO "PlayEvent" ("id", "userId", "gameId", "date", "kind")
SELECT 'finish-' || "id", "userId", "gameId", "finishedAt", CASE WHEN "status" = 'COMPLETED' THEN 'COMPLETE' ELSE 'FINISH' END FROM "UserGameProfile" WHERE "finishedAt" <> '';

-- AlterTable
ALTER TABLE "UserGameProfile" DROP COLUMN "startedAt";
ALTER TABLE "UserGameProfile" DROP COLUMN "finishedAt";
