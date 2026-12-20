import test from "node:test";
import assert from "node:assert/strict";
import { parseBlogGame } from "../../src/lib/blog-import";

const dossier = `---
title: 示例作品
status:
  - AFK
  - 已通关
  - 已制作补丁
gameMetadata:
  selectedPlatforms:
    - PlayStation 5
    - Ninitendo Switch
  developers: [Studio A, Studio B]
  genres: [Action, Adventure]
  releaseDate: 2026-05-27
  cover: https://example.com/cover.png
  originalName: Sample Game
summary:
  text: 一段简介
  model: x
playTime:
  hours: 22
  minutes: 30
personalRating: 9.125
hltb:
  url: https://howlongtobeat.com/game/85276
  snapshot:
    main: 16.14
    extras: 19.23
    completionist: 25.22
events:
  - date: 2026-05-31
    title: 开始游戏
  - date: 2026-06-05T10:00:00.000+08:00
    title: 通关游戏
    note: 很好玩
  - title: 已发布汉化补丁
screenshotGallery:
  enabled: true
  images:
    - /uploads/cms/a/shot%201.png
    - https://cdn.example.com/b.jpg
    - javascript:alert(1)
manual:
  availabilityStatus: physical-only
  officialStores:
    - name: Steam
      region: ''
      url: https://store.steampowered.com/app/1/
    - name: Bad
      url: ftp://x
---
`;

test("blog dossier maps to a game with timeline", () => {
  const g = parseBlogGame("a.md", dossier);
  assert.equal(g.title, "示例作品");
  assert.equal(g.originalTitle, "Sample Game");
  assert.equal(g.status, "CLEARED");
  assert.equal(g.memo, "博客状态：已制作补丁");
  assert.equal(g.description, "一段简介");
  assert.equal(g.developer, "Studio A / Studio B");
  assert.equal(g.genre, "Action / Adventure");
  assert.equal(g.releaseDate, "2026-05-27");
  assert.equal(g.rating, 9.13);
  assert.equal(g.playSeconds, 22 * 3600 + 30 * 60);
  assert.deepEqual(g.platforms, ["PlayStation 5", "Nintendo Switch"]);
  assert.equal(g.hltbUrl, "https://howlongtobeat.com/game/85276");
  assert.deepEqual([g.hltbMain, g.hltbExtras, g.hltbComplete], [16.14, 19.23, 25.22]);
  assert.equal(g.wishlist, false);
  assert.deepEqual(
    g.screenshots.map((x) => x.url),
    ["https://blog.blfy.cc/uploads/cms/a/shot%201.png", "https://cdn.example.com/b.jpg"],
  );
  assert.deepEqual(g.storeLinks, [
    { name: "Steam", region: "", url: "https://store.steampowered.com/app/1/", note: "" },
  ]);
  assert.equal(g.availability, "physical-only");
  assert.deepEqual(g.events, [
    { kind: "START", date: "2026-05-31", note: "" },
    { kind: "FINISH", date: "2026-06-05", note: "很好玩" },
    { kind: "NOTE", date: "", note: "【已发布汉化补丁】" },
  ]);
});

test("want-to-play dossier without platforms becomes a wishlist entry", () => {
  const g = parseBlogGame("b.md", "---\ntitle: 想玩的\nstatus: [想玩]\nsummary: 文本\n---\n");
  assert.equal(g.status, "BACKLOG");
  assert.equal(g.wishlist, true);
  assert.equal(g.description, "文本");
  assert.equal(g.rating, null);
  assert.equal(g.playSeconds, null);
  assert.equal(g.hltbMain, null);
});

test("files without front matter or title are rejected", () => {
  assert.throws(() => parseBlogGame("c.md", "# no yaml"), /YAML/);
  assert.throws(() => parseBlogGame("d.md", "---\nstatus: [AFK]\n---\n"), /标题/);
});
