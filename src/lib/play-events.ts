import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { localToday, playEventInput, statusEvent } from "./domain";
import { MetadataError } from "./metadata-http";

type Tx = Prisma.TransactionClient;

/** Record the event implied by a status change, dated today. */
export async function recordStatusEvent(
  tx: Tx,
  userId: string,
  gameId: string,
  before: string | null,
  status: string,
) {
  const kind = statusEvent(before, status);
  if (kind)
    await tx.playEvent.create({
      data: { id: randomUUID(), userId, gameId, kind, date: localToday() },
    });
}

const order = [{ date: "desc" }, { createdAt: "desc" }] as const;
const fields = { id: true, gameId: true, date: true, kind: true, note: true } as const;

export async function listEvents(userId: string, gameId: string) {
  return db.playEvent.findMany({ where: { userId, gameId }, orderBy: [...order], select: fields });
}
export async function addEvent(userId: string, gameId: string, raw: unknown) {
  const input = playEventInput.parse(raw);
  return db.playEvent.create({
    data: { id: randomUUID(), userId, gameId, ...input },
    select: fields,
  });
}
export async function editEvent(userId: string, id: string, raw: unknown) {
  const input = playEventInput.parse(raw);
  const updated = await db.playEvent.updateMany({ where: { id, userId }, data: input });
  if (!updated.count) throw new MetadataError(404, "游玩记录不存在。");
  return { ok: true };
}
export async function deleteEvent(userId: string, id: string) {
  const deleted = await db.playEvent.deleteMany({ where: { id, userId } });
  if (!deleted.count) throw new MetadataError(404, "游玩记录不存在。");
  return { ok: true };
}
