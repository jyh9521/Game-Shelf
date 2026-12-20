-- Screenshot gallery, official store links and availability per user profile.
ALTER TABLE "UserGameProfile" ADD COLUMN "screenshotsJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "UserGameProfile" ADD COLUMN "storeLinksJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "UserGameProfile" ADD COLUMN "availability" TEXT NOT NULL DEFAULT '';
