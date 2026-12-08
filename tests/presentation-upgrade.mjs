import assert from "node:assert/strict";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

export async function checkPresentationUpgrade(file) {
  const legacy = file("schema-0.1.12");
  mkdirSync(resolve(legacy, "migrations"), { recursive: true });
  cpSync("prisma/schema.prisma", resolve(legacy, "schema.prisma"));
  for (const name of [
    "migration_lock.toml",
    "20261006021417_initial",
    "20261006033000_release_identity",
    "20261102000000_game_relations",
    "20261109000000_metadata_history",
    "20261124010000_steam_import",
  ]) {
    cpSync(resolve("prisma/migrations", name), resolve(legacy, "migrations", name), {
      recursive: true,
    });
  }
  const path = file("upgrade.db"),
    url = "file:" + path.replaceAll("\\", "/");
  const migrate = (schema) =>
    execFileSync(
      process.execPath,
      [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy", "--schema", schema],
      { env: { ...process.env, DATABASE_URL: url }, windowsHide: true, stdio: "pipe" },
    );
  writeFileSync(path, "");
  migrate(resolve(legacy, "schema.prisma"));
  const old = new PrismaClient({ datasourceUrl: url });
  const snapshot = (client) =>
    Promise.all([
      client.session.findMany(),
      client.steamAccount.findMany(),
      client.steamImportLink.findMany(),
      client.libraryItem.findMany(),
      client.userGameProfile.findMany(),
      client.libraryItemContent.findMany(),
    ]);
  const userId = "alpha",
    gameId = "saved-game",
    steamId = "76561198000000001",
    now = new Date();
  let original;
  try {
    await old.user.create({ data: { id: userId, username: "fixture", passwordHash: "synthetic" } });
    await old.session.create({ data: { tokenHash: "test-session", userId, expiresAt: now } });
    await old.platform.create({ data: { id: "PC", name: "PC" } });
    await old.store.create({ data: { id: "STEAM", name: "Steam" } });
    await old.game.create({ data: { id: gameId, title: "旧收藏", searchText: "旧收藏" } });
    await old.userGameProfile.create({
      data: { id: "profile", userId, gameId, rating: 4, memo: "旧版备注" },
    });
    await old.release.create({ data: { id: "release", gameId, platformId: "PC" } });
    await old.libraryItem.create({
      data: {
        id: "owned",
        userId,
        storeId: "STEAM",
        mediaType: "DIGITAL",
        acquisitionType: "UNKNOWN",
        accessStatus: "ACTIVE",
        sourceTotalSeconds: 60,
        manualTotalOverride: 0,
        manualExtraSeconds: 45,
        contents: { create: { id: "content", releaseId: "release" } },
      },
    });
    await old.steamAccount.create({ data: { userId, steamId, verifiedAt: now } });
    await old.steamImportLink.create({
      data: { id: "link", userId, steamId, appid: 4294967295n, gameId, libraryItemId: "owned" },
    });
    original = await snapshot(old);
  } finally {
    await old.$disconnect();
  }
  const rollback = file("before-0.1.12.db");
  cpSync(path, rollback);
  migrate(resolve("prisma/schema.prisma"));
  const upgraded = new PrismaClient({ datasourceUrl: url });
  try {
    assert.deepEqual(await snapshot(upgraded), original);
    assert.deepEqual(
      await Promise.all([
        upgraded.gameCollection.count(),
        upgraded.steamBatch.count(),
        upgraded.steamIgnore.count(),
      ]),
      [0, 0, 0],
    );
    await upgraded.gameCollection.create({ data: { id: "after", name: "升级后", userId } });
  } finally {
    await upgraded.$disconnect();
  }
  const prior = new PrismaClient({ datasourceUrl: "file:" + rollback.replaceAll("\\", "/") });
  try {
    assert.deepEqual(await snapshot(prior), original);
    assert.deepEqual(
      await prior.$queryRaw`SELECT name FROM sqlite_master WHERE name='GameCollection'`,
      [],
    );
  } finally {
    await prior.$disconnect();
  }
  console.log(
    "UPGRADE PASS 0.1.12 SQL data, Steam association, session and manual playtime preserved; stopped-database snapshot readable",
  );
}
