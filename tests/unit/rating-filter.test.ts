import test from "node:test";
import assert from "node:assert/strict";
import { buildLibraryQuery } from "../../src/lib/library-query";

test("评分筛选区分全部、未评分和 10 分制分段", () => {
  for (const query of ["", "rating="]) {
    assert.deepEqual(buildLibraryQuery(new URLSearchParams(query), "owner").where, {
      userId: "owner",
      wishlist: false,
    });
  }
  assert.deepEqual(buildLibraryQuery(new URLSearchParams("rating=unrated"), "owner").where, {
    userId: "owner",
    wishlist: false,
    rating: null,
  });
  const band = (rating: string) =>
    buildLibraryQuery(new URLSearchParams({ rating }), "owner").where.rating;
  assert.deepEqual(band("8"), { gte: 800, lt: 900 });
  assert.deepEqual(band("9"), { gte: 900 });
  assert.deepEqual(band("0"), { gte: 0, lt: 100 });
  assert.deepEqual(band("low"), { lt: 500 });
});

test("评分、状态与收藏绑定同一用户档案，不影响拥有筛选与分页", () => {
  const query = buildLibraryQuery(
    new URLSearchParams(
      "rating=5&status=CLEARED&favorite=true&platform=PC&mediaType=DIGITAL&page=2&sort=title_asc",
    ),
    "owner",
  );
  const { game, ...profile } = query.where;
  assert.deepEqual(profile, {
    userId: "owner",
    wishlist: false,
    status: "CLEARED",
    favorite: true,
    rating: { gte: 500, lt: 600 },
  });
  assert.deepEqual(game, {
    releases: {
      some: {
        platformId: "PC",
        contents: { some: { item: { userId: "owner", mediaType: "DIGITAL" } } },
      },
    },
  });
  assert.equal(query.page, 2);
  assert.deepEqual(query.orderBy, [{ metadata: { title: "asc" } }, { gameId: "asc" }]);
});

test("评分筛选拒绝范围外、非整数及非约定值", () => {
  for (const rating of ["10", "-1", "1.5", "NaN", "null", "05", " 5 ", "UNRATED", "LOW"]) {
    assert.throws(() => buildLibraryQuery(new URLSearchParams({ rating }), "owner"));
  }
});
