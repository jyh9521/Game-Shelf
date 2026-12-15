import { z } from "zod";
import { db } from "./db";
import { MetadataError } from "./metadata-http";
import { localToday } from "./domain";

const queueStates = ["BACKLOG", "UNPLAYED"];
const playableRelease = (userId: string, platformId?: string) => ({
  platformId,
  contents: { some: { item: { userId, accessStatus: "ACTIVE" } } },
});
export type QueueGame = {
  id: string;
  title: string;
  genre: string;
  coverUrl: string;
  status: string;
  favorite: boolean;
  platforms: { id: string; name: string }[];
  collections?: { id: string; name: string }[];
  rawgAttributed?: boolean;
};
export async function playQueue(userId: string): Promise<QueueGame[]> {
  const release = playableRelease(userId);
  const fields = { title: true, localizedTitle: true, genre: true, coverUrl: true } as const;
  const rows = await db.userGameProfile.findMany({
    where: { userId, status: { in: queueStates }, game: { releases: { some: release } } },
    select: {
      gameId: true,
      status: true,
      favorite: true,
      metadata: { select: { ...fields, rawgAttributed: true } },
      collectionMembers: { select: { collection: { select: { id: true, name: true } } } },
      game: {
        select: {
          ...fields,
          releases: { where: release, select: { platform: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  return rows.map((profile) => {
    const game = profile.metadata ?? profile.game;
    return {
      id: profile.gameId,
      title: game.localizedTitle || game.title,
      genre: game.genre,
      coverUrl: game.coverUrl,
      status: profile.status,
      favorite: profile.favorite,
      rawgAttributed: profile.metadata?.rawgAttributed ?? false,
      collections: profile.collectionMembers
        .map((m) => m.collection)
        .sort((a, b) => a.name.localeCompare(b.name)),
      platforms: [
        ...new Map(profile.game.releases.map((r) => [r.platform.id, r.platform])).values(),
      ],
    };
  });
}
const startInput = z
  .object({ gameId: z.string().min(1).max(100), platformId: z.string().min(1).max(80).optional() })
  .strict();
export async function startPlaying(userId: string, raw: unknown) {
  const { gameId, platformId } = startInput.parse(raw);
  const where = {
    userId,
    gameId,
    status: { in: queueStates },
    game: { releases: { some: playableRelease(userId, platformId) } },
  };
  const updated = await db.$transaction(async (tx) => {
    const done = await tx.userGameProfile.updateMany({ where, data: { status: "PLAYING" } });
    await tx.userGameProfile.updateMany({
      where: { userId, gameId, startedAt: "" },
      data: { startedAt: localToday() },
    });
    return done;
  });
  if (!updated.count) throw new MetadataError(409, "这款游戏的状态或可用版本已变化，请重新挑选。");
  return { ok: true };
}
