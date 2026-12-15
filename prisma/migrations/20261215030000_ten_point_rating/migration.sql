-- Personal ratings move from 1-5 stars to a 0-10 score stored in hundredths (4 stars -> 8.00).
UPDATE "UserGameProfile" SET "rating" = "rating" * 200 WHERE "rating" IS NOT NULL;
