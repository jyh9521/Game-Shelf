import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import { connect, stable } from "./steam-import-checks.mjs";

const batch = (token, choices) => ({ token, confirmed: true, choices });
function historicalReceipt(v4) {
  function canonical(value) {
    if (Array.isArray(value))
      return [...value].sort((a, b) => a.id.localeCompare(b.id)).map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.keys(value)
          .sort((a, b) => a.localeCompare(b))
          .map((k) => [k, canonical(value[k])]),
      );
    return value;
  }
  return createHash("sha256")
    .update("admin" + JSON.stringify(canonical(stable(v4))))
    .digest("hex");
}

async function checkDemo(page, base, file) {
  const requests = [];
  const watch = (r) => requests.push(r.url());
  page.on("request", watch);
  await page.goto(base + "/demo");
  const picker = page.getByRole("region", { name: "下一款玩什么" });
  await expect(picker).toContainText("4 款符合条件");
  await picker.getByLabel("所属合集").selectOption("weekend");
  await expect(picker).toContainText("2 款符合条件");
  await picker.getByLabel("所属合集").selectOption("");
  await expect(picker).toContainText("4 款符合条件");
  await expect
    .poll(() =>
      page
        .locator(".pick-poster img")
        .evaluateAll((imgs) => imgs.length === 3 && imgs.every((img) => img.naturalWidth > 0)),
    )
    .toBe(true);
  await page.screenshot({ path: file("picker-desktop.png") });
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    await picker.getByRole("button", { name: i ? "换一款" : "挑一款游戏", exact: true }).click();
    const title = await picker.getByRole("heading", { level: 2 }).innerText();
    assert.ok(!seen.has(title));
    seen.add(title);
  }
  await expect(picker.getByRole("button", { name: "重新抽一轮" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await picker.getByLabel("游玩平台").selectOption("NS1");
  await picker.getByLabel("候选状态").selectOption("BACKLOG");
  await picker.getByRole("button", { name: "只挑已收藏" }).click();
  await expect(picker).toContainText("2 款符合条件");
  await picker.getByRole("button", { name: "挑一款游戏" }).click();
  await expect
    .poll(() =>
      page
        .locator(".pick-poster img")
        .evaluateAll((imgs) => imgs.length === 1 && imgs[0].naturalWidth > 0),
    )
    .toBe(true);
  await page.screenshot({ path: file("picker-mobile.png") });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await picker.getByRole("button", { name: "标记为游玩中" }).click();
  await expect(picker).toContainText("1 款符合条件");
  await picker.getByRole("button", { name: "重置演示" }).click();
  await expect(picker).toContainText("4 款符合条件");
  assert.ok(requests.every((url) => url.startsWith(base + "/") && !url.includes("/api/")));
  page.off("request", watch);
  await page.setViewportSize({ width: 1365, height: 920 });
}

export async function checkPresentation({ api, db, base, cookie, file }) {
  const foreignToken = randomBytes(32).toString("hex"),
    foreignCookie = "gameshelf_session=" + foreignToken;
  await db.user.create({ data: { id: "other", username: "other", passwordHash: "unused" } });
  await db.session.create({
    data: {
      userId: "other",
      tokenHash: createHash("sha256").update(foreignToken).digest("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const other = (p, m = "GET", v, s = 200) => api(p, m, v, s, foreignCookie);
  const target = await api(
    "games",
    "POST",
    {
      title: "周末轨道",
      status: "BACKLOG",
      favorite: true,
      rating: 5,
      memo: "现场演示备注",
      ownership: {
        platformId: "PC",
        storeId: "GOG",
        manualTotalOverride: 7200,
        manualExtraSeconds: 600,
      },
    },
    201,
  );
  const expired = await api(
    "games",
    "POST",
    {
      title: "到期的订阅",
      ownership: { platformId: "NS1", acquisitionType: "SUBSCRIPTION", accessStatus: "EXPIRED" },
    },
    201,
  );
  await api(
    "games/" + target.id + "/items",
    "POST",
    { platformId: "NS1", acquisitionType: "SUBSCRIPTION" },
    201,
  );
  const foreign = await other(
    "games",
    "POST",
    { title: "其他账号的游戏", ownership: { platformId: "PS5" } },
    201,
  );
  const counts = await api("overview");
  assert.deepEqual(
    [counts.works, counts.releases, counts.items, counts.permanent, counts.subscribed],
    [2, 3, 3, 1, 1],
  );
  assert.deepEqual(
    counts.platforms.map((p) => [p.id, p.count]),
    [
      ["NS1", 2],
      ["PC", 1],
    ],
  );
  assert.deepEqual(
    (await api("play-queue")).map((g) => g.id),
    [target.id],
  );
  await api("play-queue/start", "POST", { gameId: expired.id }, 409);
  await api("play-queue/start", "POST", { gameId: target.id, platformId: "PS5" }, 409);
  await other("play-queue/start", "POST", { gameId: target.id }, 409);
  const group = await api("collections", "POST", { name: "周末清单" }, 201);
  await api("collections", "POST", { name: " 周末清单 " }, 409);
  const second = await api("collections", "POST", { name: "备选" }, 201);
  for (const g of [group, second, group])
    await api("collections/" + g.id + "/games/" + target.id, "PUT");
  await api("collections/" + group.id + "/games/" + foreign.id, "PUT", undefined, 404);
  await other("collections/" + group.id + "/games/" + foreign.id, "PUT", undefined, 404);
  await other("collections/" + group.id, "DELETE", undefined, 404);
  assert.equal((await other("collections")).length, 0);
  assert.equal((await other("games?collection=" + group.id)).total, 0);
  await api("collections/" + second.id, "PUT", { name: "临时清单" });
  await api("collections/" + second.id, "DELETE");
  assert.deepEqual(
    (await api("games?collection=" + group.id)).items.map((g) => g.id),
    [target.id],
  );
  const browser = await chromium.launch({
    headless: true,
    channel:
      process.platform === "win32" &&
      existsSync("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
        ? "msedge"
        : undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1365, height: 920 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await checkDemo(page, base, file);
    await page
      .context()
      .addCookies([{ name: "gameshelf_session", value: cookie.split("=")[1], url: base }]);
    await page.goto(base);
    await page.getByRole("button", { name: "收藏总览", exact: true }).click();
    await expect(page.getByRole("button", { name: /周末清单.*1 款作品/ })).toBeVisible();
    await page.getByLabel("合集名称", { exact: true }).fill("现场精选");
    await page.getByRole("button", { name: "创建合集" }).click();
    await expect(page.getByRole("button", { name: /现场精选.*0 款作品/ })).toBeVisible();
    await page.screenshot({ path: file("overview.png") });
    await page.getByRole("button", { name: /周末清单.*1 款作品/ }).click();
    await page.locator(".game-card").filter({ hasText: "周末轨道" }).click();
    await page.getByRole("button", { name: "现场精选", exact: true }).click();
    await expect(page.getByRole("button", { name: "现场精选", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "游戏详情" })).toHaveCount(0);
    await page.getByRole("button", { name: "收藏总览", exact: true }).click();
    await page.locator(".distribution").filter({ hasText: "PC" }).click();
    await expect(page.locator(".library-intro")).toContainText("PC");
    await expect(page.getByRole("button", { name: "显示全部作品", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "收藏总览", exact: true }).click();
    await page.getByRole("button", { name: "从合集「现场精选」挑一款", exact: true }).click();
    await expect(page.getByRole("region", { name: "下一款玩什么" })).toContainText("1 款符合条件");
    await page.getByRole("button", { name: "挑一款游戏" }).click();
    await page.getByRole("button", { name: "标记为游玩中" }).click();
    await expect(page.getByRole("status")).toContainText("周末轨道");
    const current = await api("games/" + target.id);
    assert.equal(current.profiles[0].status, "PLAYING");
    assert.equal(current.profiles[0].rating, 5);
    assert.equal(current.profiles[0].memo, "现场演示备注");
    assert.deepEqual(await api("play-queue"), []);

    await connect(api);
    const initial = await api("steam/import/preview", "POST", {});
    const before = stable(await api("backup"));
    await api(
      "steam/import",
      "POST",
      batch(initial.token, [
        { appid: 90001, gameId: target.id },
        { appid: 90002, gameId: "removed-target" },
      ]),
      404,
    );
    assert.deepEqual(stable(await api("backup")), before);
    const failure = (await api("steam/history")).items[0];
    assert.deepEqual(
      failure.items.map((i) => i.outcome),
      ["rolledBack", "failed"],
    );
    await connect(api, "76561198000000002");
    await api("steam/import/preview", "POST", { retryId: failure.id }, 409);
    await connect(api);
    await page.getByRole("button", { name: "Steam 预览", exact: true }).click();
    const activity = page.getByRole("region", { name: "Steam 操作记录" }),
      panel = page.getByRole("region", { name: "Steam 确认导入" });
    await activity.locator("summary").filter({ hasText: "确认导入 · 失败" }).first().click();
    await activity.getByRole("button", { name: "重新预览此批次" }).click();
    const mode = (appid) =>
      panel.getByRole("combobox", { name: "导入方式 · " + appid, exact: true });
    await expect(mode(90001)).toHaveValue(target.id);
    await expect(mode(90002)).toHaveValue("");
    await mode(90002).selectOption("new");
    await mode(90003).selectOption("new");
    page.once("dialog", (d) => d.accept());
    await panel.getByRole("button", { name: "确认导入所选项目（3）" }).click();
    await expect(panel.getByRole("status")).toContainText("新增 3 份");
    const saved = await api("backup");
    const links = new Map(saved.steamLinks.map((l) => [l.appid, l]));
    const itemId = links.get(90001).libraryItemId;
    // Isolated pre-existing snapshots: Steam fixture now returns zero, unknown, and 130 minutes respectively.
    await db.libraryItem.update({
      where: { id: itemId },
      data: { sourceTotalSeconds: 3600, manualTotalOverride: 7200, manualExtraSeconds: 600 },
    });
    await db.libraryItem.update({
      where: { id: links.get(90002).libraryItemId },
      data: { sourceTotalSeconds: 42 },
    });
    await db.libraryItem.update({
      where: { id: links.get(90003).libraryItemId },
      data: { sourceTotalSeconds: null },
    });
    const time = await api("steam/import/preview", "POST", {}),
      update = (choices, status = 200) =>
        api("steam/playtime", "POST", batch(time.token, choices), status);
    await update([{ appid: 90003 }, { appid: 90001 }], 409);
    assert.equal(
      (await db.libraryItem.findUnique({ where: { id: links.get(90003).libraryItemId } }))
        .sourceTotalSeconds,
      null,
    );
    await update([{ appid: 90002 }], 400);
    await db.libraryItem.update({ where: { id: itemId }, data: { manualExtraSeconds: 601 } });
    await update([{ appid: 90001, acceptDecrease: true }], 409);
    await db.libraryItem.update({ where: { id: itemId }, data: { manualExtraSeconds: 600 } });
    await db.libraryItem.update({ where: { id: itemId }, data: { sourceTotalSeconds: 1800 } });
    await update([{ appid: 90001, acceptDecrease: true }], 409);
    await panel.getByRole("button", { name: "预览已验证账号的导入清单" }).click();
    await panel.getByLabel("只看来源时长变化").check();
    await panel.getByLabel("确认接受来源时长下降 · 90001").check();
    await panel.getByLabel("选择此时长更新 · 90003").check();
    await expect(panel).toContainText("130 分钟");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "退出登录", exact: true })).toBeVisible();
    await panel.screenshot({ path: file("playtime-mobile.png") });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    page.once("dialog", (d) => d.accept());
    await panel.getByRole("button", { name: "确认更新来源时长（2）" }).click();
    await expect(panel.getByRole("status")).toContainText("已更新 2 项");
    const item = await db.libraryItem.findUnique({ where: { id: itemId } });
    assert.deepEqual(
      [item.sourceTotalSeconds, item.manualTotalOverride, item.manualExtraSeconds],
      [0, 7200, 600],
    );
    assert.equal(
      (await db.libraryItem.findUnique({ where: { id: links.get(90002).libraryItemId } }))
        .sourceTotalSeconds,
      42,
    );
    const refreshed = await api("steam/import/preview", "POST", {});
    assert.equal(
      (await api("steam/playtime", "POST", batch(refreshed.token, [{ appid: 90003 }]))).duplicate,
      1,
    );
    await panel.getByRole("button", { name: "预览已验证账号的导入清单" }).click();
    await panel.getByLabel("搜索导入清单").fill("90001");
    await panel.getByRole("button", { name: "已关联 · 查看作品" }).click();
    await page
      .locator(".owned-row")
      .filter({ hasText: "Steam" })
      .getByRole("button", { name: "删除条目" })
      .click();
    await page
      .getByRole("dialog", { name: "删除 Steam 关联记录" })
      .getByRole("button", { name: "删除并忽略" })
      .click();
    await page
      .getByRole("dialog", { name: "游戏详情" })
      .getByRole("button", { name: "关闭", exact: true })
      .click();
    await expect(activity).toContainText("AppID 90001");
    const ignored = await api("steam/import/preview", "POST", {});
    assert.ok(ignored.ignored.includes(90001));
    await api("steam/import", "POST", batch(ignored.token, [{ appid: 90001, gameId: null }]), 409);
    await api("games/" + links.get(90002).gameId, "DELETE");
    await api("steam/import", "POST", batch(ignored.token, [{ appid: 90002, gameId: null }]), 409);
    await api("games/" + links.get(90003).gameId + "?ignoreSteam=true", "DELETE");
    const portable = await api("backup");
    assert.equal(portable.steamLinks.length, 0);
    assert.deepEqual(portable.steamIgnores.map((r) => r.appid).sort(), [90001, 90003]);
    assert.ok(portable.collections.every((c) => c.gameIds.includes(target.id)));
    const beforeRestore = await api("backup/preview", "POST", portable);
    assert.equal(beforeRestore.collections, 2);
    assert.equal(beforeRestore.steamIgnores, 2);
    const malformed = structuredClone(portable);
    malformed.collections[0].gameIds.push("missing");
    await api("backup/restore", "POST", malformed, 400);
    await api(
      "backup/preview",
      "POST",
      { ...portable, steamIgnores: [...portable.steamIgnores, portable.steamIgnores[0]] },
      400,
    );
    await other("steam/history", "GET", undefined, 403);
    await other("steam/ignores", "GET", undefined, 403);
    assert.deepEqual((await other("backup")).steamIgnores, []);
    // All content and auth here belong to this smoke test's newly-created SQLite file.
    await db.libraryItem.deleteMany();
    await db.game.deleteMany();
    await db.gameCollection.deleteMany();
    await db.steamIgnore.deleteMany();
    const { collections, steamIgnores, ...v4 } = saved;
    v4.schema_version = 4;
    delete v4.playEvents;
    v4.profiles = v4.profiles.map(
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
    );
    v4.items = v4.items.map(({ priceMinor, currency, acquiredAt, ...i }) => i);
    assert.equal((await api("backup/preview", "POST", v4)).migratedFrom, 4);
    await api("backup/restore", "POST", v4);
    const migrated = await api("backup");
    assert.deepEqual(migrated.steamLinks, v4.steamLinks);
    assert.deepEqual(migrated.collections, []);
    assert.deepEqual(migrated.steamIgnores, []);
    const receipt = await db.backupImport.findFirstOrThrow({ where: { userId: "admin" } });
    await db.backupImport.update({
      where: { id: receipt.id },
      data: { id: historicalReceipt(v4) },
    });
    assert.equal((await api("backup/restore", "POST", v4)).duplicate, true);
    await db.libraryItem.deleteMany();
    await db.game.deleteMany();
    await api("backup/restore", "POST", portable);
    assert.deepEqual(stable(await api("backup")), stable(portable));
    assert.equal((await api("backup/restore", "POST", portable)).duplicate, true);
    assert.equal((await api("steam/account")).account, null);
    await connect(api);
    await page.reload();
    await page.getByRole("button", { name: "Steam 预览", exact: true }).click();
    await activity
      .locator(".ignore-row")
      .filter({ hasText: "AppID 90001" })
      .getByRole("button", { name: "解除忽略" })
      .click();
    await expect(activity.locator(".ignore-row").filter({ hasText: "AppID 90001" })).toHaveCount(0);
    const active = await api("steam/import/preview", "POST", {});
    assert.deepEqual(active.ignored, [90003]);
    assert.equal(
      (
        await api(
          "steam/import",
          "POST",
          batch(active.token, [{ appid: 90001, gameId: target.id }]),
        )
      ).created,
      1,
    );
    await page.goto(base + "/steam/callback?openid.mode=cancel");
    await expect(page.getByRole("status")).toContainText("已取消 Steam 登录");
    await expect(page.getByRole("button", { name: "完成验证", exact: true })).toHaveCount(0);
    await connect(api, "76561198000000004");
    await page.goto(base);
    await page.getByRole("button", { name: "Steam 预览", exact: true }).click();
    await page
      .getByRole("region", { name: "Steam 确认导入" })
      .getByRole("button", { name: "预览已验证账号的导入清单" })
      .click();
    await expect(
      page.getByRole("region", { name: "Steam 确认导入" }).getByRole("alert"),
    ).toContainText("30 秒");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  console.log(
    "PRESENTATION PASS overview, collections, scoped picker, offline demo, atomic retry, time changes, ignores and v6 restore; desktop 1365 / mobile 390",
  );
}
