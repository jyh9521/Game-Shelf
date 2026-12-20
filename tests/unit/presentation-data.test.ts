import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { backupSchema, validateReferences } from "../../src/lib/backup";
import { formatApiError } from "../../src/lib/client-api";
import { batchInput } from "../../src/lib/batch";
import { createGameInput } from "../../src/lib/metadata-domain";
import { demoBackup, demoGames } from "../../src/lib/demo-collection";
import { upstreamError } from "../../src/lib/metadata-http";

const sample = () => backupSchema.parse(demoBackup("http://127.0.0.1:3001"));
const steamId = "76561198000000001";

test("the presentation shelf has four works, six releases and seven independent copies", () => {
  const b = sample();
  validateReferences(b);
  assert.deepEqual(
    [b.games.length, b.releases.length, b.items.length, b.collections.length],
    [4, 6, 7, 2],
  );
  assert.ok(b.games.every((g) => g.coverUrl.startsWith("http://127.0.0.1:3001/demo-covers/")));
});

const legacyShape = () => {
  const { playEvents, ...b } = sample();
  return {
    ...b,
    profiles: b.profiles.map(
      ({
        wishlist,
        wishPriority,
        hltbUrl,
        hltbMain,
        hltbExtras,
        hltbComplete,
        screenshots,
        storeLinks,
        availability,
        ...p
      }) => p,
    ),
    items: b.items.map(({ priceMinor, currency, acquiredAt, ...i }) => i),
  };
};

test("v4 keeps its Steam links when upgraded to v6", () => {
  const { steamIgnores, collections, ...old } = legacyShape();
  const link = {
    id: "link",
    steamId,
    appid: 42,
    gameId: "tide",
    libraryItemId: "copy-0",
    createdAt: old.exportedAt,
  };
  const b = backupSchema.parse({ ...old, schema_version: 4, steamLinks: [link] });
  validateReferences(b);
  assert.deepEqual(b.steamLinks, [link]);
  assert.deepEqual(b.steamIgnores, []);
  assert.deepEqual(b.collections, []);
  const rule = { id: "rule", steamId, appid: 42, title: "旧规则", createdAt: b.exportedAt };
  assert.throws(() => validateReferences({ ...b, steamIgnores: [rule] }), /重复/);
  assert.equal(backupSchema.safeParse({ ...b, steamBatches: [] }).success, false);
});

test("v6 keeps play events and prices; v5 gains empty values and rejects them", () => {
  const b = sample();
  validateReferences(b);
  assert.equal(b.schema_version, 7);
  assert.deepEqual(
    b.profiles.filter((p) => p.hltbMain !== null).map((p) => [p.gameId, p.hltbMain]),
    [["lantern", 360]],
  );
  assert.ok(b.items.some((i) => i.priceMinor === 6800 && i.currency === "CNY"));
  assert.deepEqual(
    b.playEvents.map((e) => e.kind),
    ["NOTE", "START", "PAUSE"],
  );
  const [first] = b.playEvents;
  for (const bad of [{ date: "12/1" }, { kind: "LAUNCH" }, { gameId: "missing" }]) {
    const parsed = backupSchema.safeParse({ ...b, playEvents: [{ ...first, ...bad }] });
    assert.ok(
      !parsed.success ||
        (() => {
          try {
            validateReferences(parsed.data);
            return false;
          } catch {
            return true;
          }
        })(),
    );
  }
  const v5 = backupSchema.parse({ ...legacyShape(), schema_version: 5 });
  assert.equal(v5.schema_version, 7);
  assert.deepEqual(
    [v5.items[0].priceMinor, v5.items[0].currency, v5.profiles[0].wishlist, v5.playEvents],
    [null, "", false, []],
  );
  assert.equal(backupSchema.safeParse({ ...b, schema_version: 5 }).success, false);
  const starred = { ...legacyShape(), schema_version: 5 };
  starred.profiles = starred.profiles.map((p) => ({ ...p, rating: 4 }));
  assert.equal(backupSchema.parse(starred).profiles[0].rating, 8);
  const scored = { ...b, profiles: b.profiles.map((p) => ({ ...p, rating: 8.12 })) };
  assert.equal(backupSchema.parse(scored).profiles[0].rating, 8.12);
});

test("v5 rejects duplicate collection members, missing profiles and duplicate collection names", () => {
  const b = sample(),
    [first] = b.collections;
  for (const collections of [
    [{ ...first, gameIds: ["rail", "rail"] }],
    [{ ...first, gameIds: ["absent"] }],
    [first, { ...first, id: "another" }],
  ]) {
    assert.throws(() => validateReferences({ ...b, collections }));
  }
});

test("formatApiError surfaces Retry-After guidance on 429 and Steam 403 gives privacy guidance", () => {
  assert.match(
    formatApiError(429, { error: "Steam 已达到调用额度，请稍后再试。" }, "30"),
    /30 秒.*本地游戏库/,
  );
  assert.match(
    formatApiError(429, { error: "Steam 已达到调用额度，请稍后再试。" }, "120"),
    /约 2 分钟/,
  );
  assert.equal(
    formatApiError(429, { error: "Steam 已达到调用额度，请稍后再试。" }, null),
    "Steam 已达到调用额度，请稍后再试。",
  );
  assert.equal(
    formatApiError(400, { error: "输入无效", details: ["title: 必填"] }, "30"),
    "title: 必填",
  );
  const steamDenied = upstreamError("steam", 403);
  assert.equal(steamDenied.status, 502);
  assert.match(steamDenied.message, /STEAM_WEB_API_KEY.*游戏详情/);
  const rawgDenied = upstreamError("rawg", 403);
  assert.equal(rawgDenied.status, 502);
  assert.doesNotMatch(rawgDenied.message, /STEAM_WEB_API_KEY/);
});

test("demoGames collections stay aligned with demoBackup and demo-local reset / snapshot / restore keep the login", async () => {
  const b = sample();
  for (const c of b.collections) {
    const matched = demoGames
      .filter((g) => g.collections?.some((entry) => entry.id === c.id && entry.name === c.name))
      .map((g) => g.id)
      .sort();
    assert.deepEqual(matched, [...c.gameIds].sort());
  }
  const root = mkdtempSync(resolve(tmpdir(), "gameshelf-demo-test-"));
  const port = "39451";
  const demoDir = resolve(root, "demo-" + port);
  const tsxCli = resolve("node_modules/tsx/dist/cli.mjs");
  const runDemo = (...args: string[]) =>
    execFileSync(process.execPath, [tsxCli, "scripts/demo-local.ts", port, ...args], {
      env: { ...process.env, GAMESHELF_DEMO_ROOT: root },
      encoding: "utf8",
      windowsHide: true,
    });
  try {
    runDemo("--prepare-only");
    const loginBefore = readFileSync(resolve(demoDir, "login.json"), "utf8");
    const dbUrl = "file:" + resolve(demoDir, "presentation.db").replaceAll("\\", "/");
    let client = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      assert.equal(await client.game.count(), 4);
      assert.equal(await client.gameCollection.count(), 2);
      await client.gameCollection.create({
        data: { id: "rehearsal-extra", userId: "admin", name: "排练新增" },
      });
    } finally {
      await client.$disconnect();
    }

    runDemo("--prepare-only");
    client = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      assert.equal(await client.gameCollection.count(), 3);
    } finally {
      await client.$disconnect();
    }

    runDemo("--reset", "--prepare-only");
    assert.equal(readFileSync(resolve(demoDir, "login.json"), "utf8"), loginBefore);
    assert.equal(existsSync(resolve(demoDir, "presentation.before-reset.db")), true);
    client = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      assert.equal(await client.game.count(), 4);
      assert.equal(await client.gameCollection.count(), 2);
    } finally {
      await client.$disconnect();
    }

    assert.match(runDemo("--snapshot=rehearsal"), /--restore=rehearsal/);
    const info = JSON.parse(
      readFileSync(resolve(demoDir, "snapshots/rehearsal/snapshot.json"), "utf8"),
    );
    assert.equal(info.version, JSON.parse(readFileSync("package.json", "utf8")).version);
    assert.throws(() => runDemo("--snapshot=rehearsal"), /已存在/);
    assert.match(runDemo("--list-snapshots"), /rehearsal/);
    client = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      await client.gameCollection.create({
        data: { id: "after-snapshot", userId: "admin", name: "快照后新增" },
      });
    } finally {
      await client.$disconnect();
    }
    runDemo("--restore=rehearsal", "--prepare-only");
    assert.equal(existsSync(resolve(demoDir, "presentation.before-restore.db")), true);
    client = new PrismaClient({ datasourceUrl: dbUrl });
    try {
      assert.equal(await client.game.count(), 4);
      assert.equal(await client.gameCollection.count(), 2);
    } finally {
      await client.$disconnect();
    }
    assert.throws(() => runDemo("--restore=missing", "--prepare-only"), /找不到快照/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("batch input needs one action and a complete collection change", () => {
  const gameIds = ["tide"];
  assert.equal(batchInput.safeParse({ gameIds }).success, false);
  assert.equal(batchInput.safeParse({ gameIds, collectionId: "weekend" }).success, false);
  assert.equal(batchInput.safeParse({ gameIds: [], favorite: true }).success, false);
  assert.ok(batchInput.safeParse({ gameIds, status: "CLEARED" }).success);
  assert.ok(
    batchInput.safeParse({ gameIds, collectionId: "weekend", inCollection: false }).success,
  );
});

test("a wishlist entry needs no ownership; other new works still do", () => {
  assert.ok(createGameInput.safeParse({ title: "想玩", wishlist: true }).success);
  assert.equal(createGameInput.safeParse({ title: "缺少拥有版本" }).success, false);
  const b = sample();
  const wish = { ...b, profiles: [{ ...b.profiles[0], wishlist: true, wishPriority: 1 }] };
  assert.equal(backupSchema.parse(wish).profiles[0].wishlist, true);
  assert.equal(
    backupSchema.safeParse({ ...wish, profiles: [{ ...wish.profiles[0], wishPriority: 9 }] })
      .success,
    false,
  );
});
