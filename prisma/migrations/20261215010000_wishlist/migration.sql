-- AlterTable
ALTER TABLE "UserGameProfile" ADD COLUMN "wishlist" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "UserGameProfile" ADD COLUMN "wishPriority" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "UserGameProfile_userId_wishlist_idx" ON "UserGameProfile"("userId", "wishlist");
