import { db } from "./db";

export async function collectionOverview(userId: string) {
  const { items, states } = await db.$transaction(async (tx) => ({
    items: await tx.libraryItem.findMany({
      where: { userId },
      select: {
        acquisitionType: true,
        accessStatus: true,
        store: { select: { name: true } },
        contents: {
          select: {
            release: {
              select: {
                id: true,
                gameId: true,
                platform: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    }),
    states: await tx.userGameProfile.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    }),
  }));
  const works = new Set<string>(),
    releases = new Set<string>(),
    permanent = new Set<string>();
  const subscribed = new Set<string>(),
    unknown = new Set<string>();
  const platforms = new Map<string, { id: string; name: string; games: Set<string> }>();
  const stores = new Map<string | null, number>();
  for (const item of items) {
    const store = item.store?.name ?? null;
    stores.set(store, (stores.get(store) ?? 0) + 1);
    for (const { release } of item.contents) {
      const { gameId, platform } = release;
      works.add(gameId);
      releases.add(release.id);
      const entry = platforms.get(platform.id) ?? { ...platform, games: new Set<string>() };
      entry.games.add(gameId);
      platforms.set(platform.id, entry);
      if (
        item.accessStatus === "ACTIVE" &&
        ["PURCHASE", "GIFT", "FREE"].includes(item.acquisitionType)
      )
        permanent.add(gameId);
      if (item.accessStatus === "ACTIVE" && item.acquisitionType === "SUBSCRIPTION")
        subscribed.add(gameId);
      if (item.accessStatus === "UNKNOWN" || item.acquisitionType === "UNKNOWN")
        unknown.add(gameId);
    }
  }
  return {
    works: works.size,
    releases: releases.size,
    items: items.length,
    permanent: permanent.size,
    subscribed: subscribed.size,
    unknown: unknown.size,
    platforms: [...platforms.values()]
      .map((p) => ({ id: p.id, name: p.name, count: p.games.size }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    stores: [...stores].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    statuses: Object.fromEntries(states.map((s) => [s.status, s._count._all])),
  };
}
export type CollectionOverview = Awaited<ReturnType<typeof collectionOverview>>;
