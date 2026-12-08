import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { MetadataError } from "./metadata-http";
import type { BatchItem, BatchKind, BatchReport, RetryPlan } from "./steam-import-domain";

const pageSize = 10;
export async function steamHistory(userId: string, page: number) {
  const where = { userId };
  const [total, rows] = await db.$transaction([
    db.steamBatch.count({ where }),
    db.steamBatch.findMany({
      where,
      orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
      take: pageSize,
      skip: (page - 1) * pageSize,
    }),
  ]);
  const items: BatchReport[] = rows.map((row) => ({
    id: row.id,
    steamId: row.steamId,
    kind: row.kind as BatchKind,
    succeeded: row.succeeded,
    error: row.error,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt.toISOString(),
    items: JSON.parse(row.itemsJson),
  }));
  return { items, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function retryPlan(
  tx: Prisma.TransactionClient,
  userId: string,
  steamId: string,
  id: string,
): Promise<RetryPlan> {
  const batch = await tx.steamBatch.findFirst({ where: { id, userId, steamId, succeeded: false } });
  if (!batch) throw new MetadataError(409, "请用原批次的 Steam 账号重试失败记录。");
  const items = JSON.parse(batch.itemsJson) as BatchItem[];
  const targets = await tx.userGameProfile.findMany({
    where: { userId, gameId: { in: items.flatMap((i) => (i.gameId ? [i.gameId] : [])) } },
    select: {
      gameId: true,
      metadata: { select: { title: true } },
      game: { select: { title: true } },
    },
  });
  const titles = new Map(targets.map((p) => [p.gameId, (p.metadata ?? p.game).title]));
  return {
    kind: batch.kind as BatchKind,
    items: items.map((i) => ({
      appid: i.appid,
      gameId: i.gameId,
      targetTitle: i.gameId ? (titles.get(i.gameId) ?? null) : null,
    })),
  };
}

export async function listSteamIgnores(userId: string, page: number) {
  const where = { userId };
  const [total, rows] = await db.$transaction([
    db.steamIgnore.count({ where }),
    db.steamIgnore.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pageSize,
      skip: (page - 1) * pageSize,
    }),
  ]);
  return {
    items: rows.map(({ userId, ...row }) => ({ ...row, appid: Number(row.appid) })),
    pages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function removeSteamIgnore(userId: string, id: string) {
  return db.$transaction(async (tx) => {
    const rule = await tx.steamIgnore.findFirst({ where: { id, userId } });
    if (!rule) throw new MetadataError(404, "这条忽略规则已不存在。");
    await tx.steamIgnore.delete({ where: { id } });
    await tx.steamImportPreview.deleteMany({ where: { userId, steamId: rule.steamId } });
    return { ok: true };
  });
}

// Capture the stable identities before their item/profile foreign keys cascade.
export async function beforeSteamDeletion(
  tx: Prisma.TransactionClient,
  userId: string,
  scope: { gameId: string } | { libraryItemId: string },
  ignore: boolean,
) {
  const titles = { title: true, localizedTitle: true } as const;
  const links = await tx.steamImportLink.findMany({
    where: { userId, ...scope },
    select: {
      steamId: true,
      appid: true,
      profile: { select: { metadata: { select: titles }, game: { select: titles } } },
    },
  });
  if (!links.length) return;
  if (ignore) {
    await tx.steamIgnore.createMany({
      data: links.map((link) => {
        const game = link.profile.metadata ?? link.profile.game;
        return {
          id: randomUUID(),
          userId,
          steamId: link.steamId,
          appid: link.appid,
          title: game.localizedTitle || game.title,
        };
      }),
    });
  }
  await tx.steamImportPreview.deleteMany({
    where: { userId, steamId: { in: [...new Set(links.map((l) => l.steamId))] } },
  });
}
