import { z } from "zod";
import { db } from "./db";
import { statuses } from "./domain";
import { recordStatusEvent } from "./play-events";
import { MetadataError } from "./metadata-http";

const id = z.string().min(1).max(100);
export const batchInput = z
  .object({
    gameIds: z.array(id).min(1).max(500),
    status: z.enum(statuses).optional(),
    favorite: z.boolean().optional(),
    collectionId: id.optional(),
    inCollection: z.boolean().optional(),
  })
  .strict()
  .refine((b) => (b.collectionId === undefined) === (b.inCollection === undefined), {
    message: "合集操作需要同时指定合集和加入 / 移出。",
  })
  .refine(
    (b) => b.status !== undefined || b.favorite !== undefined || b.collectionId !== undefined,
    { message: "请选择要执行的批量操作。" },
  );

/** Apply one change to several of the user's own works in a single transaction. */
export async function batchUpdate(userId: string, raw: unknown) {
  const input = batchInput.parse(raw);
  const gameIds = [...new Set(input.gameIds)];
  return db.$transaction(async (tx) => {
    const profiles = await tx.userGameProfile.findMany({
      where: { userId, gameId: { in: gameIds } },
      select: { id: true, gameId: true, status: true },
    });
    if (profiles.length !== gameIds.length)
      throw new MetadataError(404, "部分作品不存在或已删除。");
    if (input.status)
      for (const p of profiles) {
        await tx.userGameProfile.update({ where: { id: p.id }, data: { status: input.status } });
        await recordStatusEvent(tx, userId, p.gameId, p.status, input.status);
      }
    if (input.favorite !== undefined)
      await tx.userGameProfile.updateMany({
        where: { userId, gameId: { in: gameIds } },
        data: { favorite: input.favorite },
      });
    if (input.collectionId) {
      const collectionId = input.collectionId;
      if (!(await tx.gameCollection.findFirst({ where: { id: collectionId, userId } })))
        throw new MetadataError(404, "合集不存在。");
      const where = { userId, collectionId, gameId: { in: gameIds } };
      if (input.inCollection) {
        const existing = new Set(
          (await tx.collectionMember.findMany({ where, select: { gameId: true } })).map(
            (m) => m.gameId,
          ),
        );
        await tx.collectionMember.createMany({
          data: gameIds
            .filter((gameId) => !existing.has(gameId))
            .map((gameId) => ({ userId, collectionId, gameId })),
        });
      } else await tx.collectionMember.deleteMany({ where });
    }
    return { updated: gameIds.length };
  });
}
