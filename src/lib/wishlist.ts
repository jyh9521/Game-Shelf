import { z } from "zod";
import { db } from "./db";
import { MetadataError } from "./metadata-http";
import { wishPriority } from "./metadata-domain";

export { wishPriorityLabels } from "./wishlist-labels";

export async function listWishlist(userId: string) {
  const rows = await db.userGameProfile.findMany({
    where: { userId, wishlist: true },
    orderBy: [{ wishPriority: "asc" }, { game: { createdAt: "desc" } }],
    select: {
      gameId: true,
      wishPriority: true,
      memo: true,
      metadata: { select: { title: true, localizedTitle: true, coverUrl: true, genre: true } },
      game: {
        select: { title: true, localizedTitle: true, coverUrl: true, genre: true, createdAt: true },
      },
    },
  });
  return rows.map(({ metadata, game, ...p }) => {
    const m = metadata ?? game;
    return {
      ...p,
      title: m.localizedTitle || m.title,
      coverUrl: m.coverUrl,
      genre: m.genre,
      addedAt: game.createdAt.toISOString().slice(0, 10),
    };
  });
}
export type WishlistEntry = Awaited<ReturnType<typeof listWishlist>>[number];

const priorityInput = z.object({ priority: wishPriority }).strict();
export async function setWishPriority(userId: string, gameId: string, raw: unknown) {
  const { priority } = priorityInput.parse(raw);
  const updated = await db.userGameProfile.updateMany({
    where: { userId, gameId, wishlist: true },
    data: { wishPriority: priority },
  });
  if (!updated.count) throw new MetadataError(404, "愿望单里没有这款作品。");
  return { ok: true };
}
