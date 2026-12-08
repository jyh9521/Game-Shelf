import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import { MetadataError } from "./metadata-http";

export const collectionName = z.string().trim().min(1).max(80);
const input = z.object({ name: collectionName }).strict();
export type CollectionSummary = { id: string; name: string; count: number; contains: boolean };

export async function listCollections(
  userId: string,
  gameId?: string,
): Promise<CollectionSummary[]> {
  const rows = await db.gameCollection.findMany({
    where: { userId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      _count: { select: { members: true } },
      members: gameId ? { where: { gameId }, select: { gameId: true } } : false,
    },
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    count: c._count.members,
    contains: Boolean(c.members?.length),
  }));
}

export async function saveCollection(userId: string, id: string | null, raw: unknown) {
  const { name } = input.parse(raw);
  try {
    if (!id)
      return await db.gameCollection.create({
        data: { id: randomUUID(), userId, name },
        select: { id: true, name: true },
      });
    const result = await db.gameCollection.updateMany({ where: { id, userId }, data: { name } });
    if (!result.count) throw new MetadataError(404, "合集不存在。");
    return { id, name };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      throw new MetadataError(409, "已有同名合集。");
    throw error;
  }
}
export async function deleteCollection(userId: string, id: string) {
  const result = await db.gameCollection.deleteMany({ where: { id, userId } });
  if (!result.count) throw new MetadataError(404, "合集不存在。");
  return { ok: true };
}
export async function setMembership(
  userId: string,
  collectionId: string,
  gameId: string,
  add: boolean,
) {
  return db.$transaction(async (tx) => {
    if (
      !(await tx.gameCollection.findFirst({ where: { id: collectionId, userId } })) ||
      !(await tx.userGameProfile.findUnique({ where: { userId_gameId: { userId, gameId } } }))
    )
      throw new MetadataError(404, "找不到本人合集或作品。");
    const key = { userId, collectionId, gameId };
    if (add)
      await tx.collectionMember.upsert({
        where: { userId_collectionId_gameId: key },
        create: key,
        update: {},
      });
    else await tx.collectionMember.deleteMany({ where: key });
    return { ok: true };
  });
}
