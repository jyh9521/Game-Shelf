-- HowLongToBeat reference times (minutes) per user profile.
ALTER TABLE "UserGameProfile" ADD COLUMN "hltbUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "UserGameProfile" ADD COLUMN "hltbMain" INTEGER;
ALTER TABLE "UserGameProfile" ADD COLUMN "hltbExtras" INTEGER;
ALTER TABLE "UserGameProfile" ADD COLUMN "hltbComplete" INTEGER;
