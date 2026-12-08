CREATE TABLE "GameCollection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "GameCollection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GameCollection_userId_id_key" ON "GameCollection"("userId", "id");
CREATE UNIQUE INDEX "GameCollection_userId_name_key" ON "GameCollection"("userId", "name");

CREATE TABLE "CollectionMember" (
    "userId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    PRIMARY KEY ("userId", "collectionId", "gameId"),
    CONSTRAINT "CollectionMember_collection_fkey" FOREIGN KEY ("userId", "collectionId") REFERENCES "GameCollection" ("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CollectionMember_profile_fkey" FOREIGN KEY ("userId", "gameId") REFERENCES "UserGameProfile" ("userId", "gameId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CollectionMember_userId_gameId_idx" ON "CollectionMember"("userId", "gameId");
