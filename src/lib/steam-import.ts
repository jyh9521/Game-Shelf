import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { hashToken } from "./auth";
import { MetadataError } from "./metadata-http";
import { previewSteamLibrary, type SteamGame } from "./steam-preview";
import { compareSteamLibraryForUser } from "./steam-library-service";
import type { SteamComparison } from "./steam-library-match";
import {
  sourceSeconds,
  steamImportInput,
  steamRetryInput,
  steamTimeInput,
  type BatchItem,
  type BatchKind,
  type ImportChoice,
  type TimeChoice,
  type SteamSnapshot,
} from "./steam-import-domain";
import { retryPlan } from "./steam-activity";
import { addOwnership } from "./library";
import { gameInput, ownershipInput } from "./domain";
import { metadataOf, searchTextOf } from "./metadata-domain";

type StoredPreview = Extract<SteamComparison, { state: "listed" }> & { links?: SteamSnapshot[] };

export async function prepareSteamImport(userId: string, raw: unknown = {}) {
  const { retryId } = steamRetryInput.parse(raw);
  const account = await db.steamAccount.findUnique({ where: { userId } });
  if (!account) throw new MetadataError(409, "请先通过 Steam 登录验证账号。");
  const comparison = await compareSteamLibraryForUser(
    userId,
    await previewSteamLibrary({ steamId: account.steamId }),
  );
  const token = randomBytes(32).toString("hex"),
    expiresAt = new Date(Date.now() + 600000);
  return db.$transaction(async (tx) => {
    const current = await tx.steamAccount.findUnique({ where: { userId } });
    if (
      !current ||
      current.steamId !== account.steamId ||
      current.verifiedAt.getTime() !== account.verifiedAt.getTime()
    )
      throw new MetadataError(409, "账号连接已改变，请重新预览。");
    const retry = retryId ? await retryPlan(tx, userId, account.steamId, retryId) : null;
    await tx.steamImportPreview.deleteMany({
      where: { OR: [{ userId }, { expiresAt: { lt: new Date() } }] },
    });
    if (comparison.state !== "listed") return comparison;
    const where = { userId, steamId: account.steamId };
    const linked = await tx.steamImportLink.findMany({
      where,
      select: {
        id: true,
        appid: true,
        gameId: true,
        libraryItemId: true,
        item: {
          select: { sourceTotalSeconds: true, manualTotalOverride: true, manualExtraSeconds: true },
        },
      },
    });
    const links = linked.map(({ item, ...link }) => ({
      ...link,
      appid: Number(link.appid),
      ...item,
    }));
    const ignored = await tx.steamIgnore.findMany({ where, select: { appid: true } });
    const snapshot = { ...comparison, links };
    await tx.steamImportPreview.create({
      data: {
        tokenHash: hashToken(token),
        ...where,
        payloadJson: JSON.stringify(snapshot),
        expiresAt,
      },
    });
    return {
      ...snapshot,
      token,
      steamId: account.steamId,
      expiresAt: expiresAt.toISOString(),
      ignored: ignored.map((i) => Number(i.appid)),
      retry,
    };
  });
}

type SteamKey = { userId: string; steamId: string; appid: bigint };

async function importOne(
  tx: Prisma.TransactionClient,
  key: SteamKey,
  row: SteamGame,
  choice: ImportChoice,
) {
  const { userId } = key;
  if (await tx.steamIgnore.findUnique({ where: { userId_steamId_appid: key } }))
    throw new MetadataError(409, "此 AppID 已忽略。请先解除忽略，再重新预览。");
  const existing = await tx.steamImportLink.findUnique({ where: { userId_steamId_appid: key } });
  if (existing) {
    if (choice.gameId && choice.gameId !== existing.gameId)
      throw new MetadataError(409, "AppID 已关联其他作品，请核对选择。");
    return {
      outcome: "skipped" as const,
      gameId: existing.gameId,
      libraryItemId: existing.libraryItemId,
    };
  }
  let gameId = choice.gameId;
  if (gameId) {
    if (!(await tx.userGameProfile.findUnique({ where: { userId_gameId: { userId, gameId } } })))
      throw new MetadataError(404, "选择的本人作品已不存在，请重新选择目标。");
  } else {
    if (!row.titleAvailable) throw new MetadataError(400, "缺少 Steam 标题，请选择本人已有作品。");
    gameId = randomUUID();
    const values = metadataOf(gameInput.parse({ title: row.title })),
      searchText = searchTextOf(values);
    await tx.game.create({ data: { id: gameId, ...values, searchText } });
    await tx.userGameProfile.create({
      data: {
        id: randomUUID(),
        userId,
        gameId,
        metadata: { create: { ...values, searchText, updatedAt: new Date() } },
      },
    });
  }
  const platform = await tx.platform.findUnique({ where: { name: "PC" } });
  const store = await tx.store.findUnique({ where: { name: "Steam" } });
  if (!platform || !store)
    throw new MetadataError(409, "请先在目录中保留名为 PC 的平台和 Steam 商店，再导入。");
  const item = await addOwnership(
    tx,
    userId,
    gameId,
    ownershipInput.parse({
      platformId: platform.id,
      storeId: store.id,
      mediaType: "DIGITAL",
      acquisitionType: "UNKNOWN",
      accessStatus: "ACTIVE",
    }),
  );
  await tx.libraryItem.update({
    where: { id: item.id },
    data: { sourceTotalSeconds: sourceSeconds(row.playtimeMinutes) },
  });
  await tx.steamImportLink.create({
    data: { id: randomUUID(), ...key, gameId, libraryItemId: item.id },
  });
  return { outcome: "created" as const, gameId, libraryItemId: item.id };
}

async function updateTime(
  tx: Prisma.TransactionClient,
  key: SteamKey,
  row: SteamGame,
  choice: TimeChoice,
  snapshot?: SteamSnapshot,
) {
  const next = sourceSeconds(row.playtimeMinutes);
  if (next === null) throw new MetadataError(400, "本次来源时长未知，请保留原值。");
  const link = await tx.steamImportLink.findUnique({
    where: { userId_steamId_appid: key },
    include: { item: true },
  });
  if (
    !snapshot ||
    !link ||
    link.id !== snapshot.id ||
    link.libraryItemId !== snapshot.libraryItemId
  )
    throw new MetadataError(409, "拥有记录已变化，请重新预览。");
  const previous = link.item.sourceTotalSeconds;
  if (previous === next) return { outcome: "skipped" as const, before: previous, after: next };
  if (previous !== snapshot.sourceTotalSeconds)
    throw new MetadataError(409, "来源时长已变化，请重新预览。");
  if (
    link.item.manualTotalOverride !== snapshot.manualTotalOverride ||
    link.item.manualExtraSeconds !== snapshot.manualExtraSeconds
  )
    throw new MetadataError(409, "手动时长或补记已变化，请重新预览个人显示时长。");
  if (previous !== null && next < previous && !choice.acceptDecrease)
    throw new MetadataError(409, "Steam 累计时长下降，需要单独确认修正。");
  await tx.libraryItem.update({
    where: { id: link.libraryItemId },
    data: { sourceTotalSeconds: next },
  });
  return { outcome: "updated" as const, before: previous, after: next };
}

async function confirmBatch(
  userId: string,
  token: string,
  kind: BatchKind,
  choices: (ImportChoice | TimeChoice)[],
) {
  const startedAt = new Date();
  let steamId: string | undefined;
  let activeAppid: number | undefined;
  let report: BatchItem[] = [];
  const id = randomUUID();
  try {
    return await db.$transaction(
      async (tx) => {
        const preview = await tx.steamImportPreview.findUnique({
          where: { tokenHash: hashToken(token) },
        });
        const account = await tx.steamAccount.findUnique({ where: { userId } });
        if (
          !preview ||
          preview.userId !== userId ||
          !account ||
          account.steamId !== preview.steamId
        )
          throw new MetadataError(409, "导入预览已失效，请重新预览已验证账号。");
        steamId = account.steamId;
        const snapshot = JSON.parse(preview.payloadJson) as StoredPreview;
        const rows = new Map(snapshot.items.map((row) => [row.appid, row]));
        const links = new Map(snapshot.links?.map((link) => [link.appid, link]));
        report = choices.map((c) => ({
          appid: c.appid,
          title: rows.get(c.appid)?.title ?? "AppID " + c.appid,
          gameId: "gameId" in c ? c.gameId : null,
          outcome: "rolledBack",
        }));
        if (preview.expiresAt.getTime() <= Date.now())
          throw new MetadataError(409, "清单已过期，可从历史重新预览此批次。");
        const items: { appid: number; gameId: string; libraryItemId: string }[] = [];
        for (const [index, choice] of choices.entries()) {
          activeAppid = choice.appid;
          const row = rows.get(choice.appid);
          if (!row) throw new MetadataError(400, "所选 AppID 不在本次可见清单中。");
          const key = { userId, steamId, appid: BigInt(choice.appid) };
          if ("gameId" in choice) {
            const result = await importOne(tx, key, row, choice);
            report[index].outcome = result.outcome;
            items.push({
              appid: choice.appid,
              gameId: result.gameId,
              libraryItemId: result.libraryItemId,
            });
          } else {
            Object.assign(
              report[index],
              await updateTime(tx, key, row, choice, links.get(choice.appid)),
            );
          }
        }
        activeAppid = undefined;
        await tx.steamBatch.create({
          data: {
            id,
            userId,
            steamId,
            kind,
            startedAt,
            finishedAt: new Date(),
            succeeded: true,
            error: "",
            itemsJson: JSON.stringify(report),
          },
        });
        return {
          id,
          created: report.filter((i) => i.outcome === "created").length,
          updated: report.filter((i) => i.outcome === "updated").length,
          duplicate: report.filter((i) => i.outcome === "skipped").length,
          items,
        };
      },
      { maxWait: 30000, timeout: 30000 },
    );
  } catch (error) {
    // A rolled-back transaction cannot contain its own failure report.
    if (steamId && report.length) {
      const failed = report.map((i) => ({
        ...i,
        outcome: !activeAppid || i.appid === activeAppid ? "failed" : "rolledBack",
      }));
      await db.steamBatch.create({
        data: {
          id,
          userId,
          steamId,
          kind,
          startedAt,
          finishedAt: new Date(),
          succeeded: false,
          error: error instanceof MetadataError ? error.message : "操作中断，请重新预览后重试。",
          itemsJson: JSON.stringify(failed),
        },
      });
    }
    throw error;
  }
}

export function importSteamGames(userId: string, raw: unknown) {
  const input = steamImportInput.parse(raw);
  return confirmBatch(userId, input.token, "import", input.choices);
}
export function updateSteamPlaytime(userId: string, raw: unknown) {
  const input = steamTimeInput.parse(raw);
  return confirmBatch(userId, input.token, "playtime", input.choices);
}
