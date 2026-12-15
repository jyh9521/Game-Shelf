import { db } from "./db";

type Spending = {
  total: number;
  count: number;
  years: Map<string, number>;
  platforms: Map<string, number>;
  stores: Map<string, number>;
};
const ranked = (map: Map<string, number>, byKey = false) =>
  [...map]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => (byKey ? b.name.localeCompare(a.name) : b.total - a.total));

export async function collectionOverview(userId: string) {
  const { items, states } = await db.$transaction(async (tx) => ({
    items: await tx.libraryItem.findMany({
      where: { userId },
      select: {
        acquisitionType: true,
        accessStatus: true,
        priceMinor: true,
        currency: true,
        acquiredAt: true,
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
      where: { userId, wishlist: false },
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
  const spending = new Map<string, Spending>();
  const add = (map: Map<string, number>, key: string, value: number) =>
    map.set(key, (map.get(key) ?? 0) + value);
  for (const item of items) {
    if (item.priceMinor !== null) {
      const entry = spending.get(item.currency) ?? {
        total: 0,
        count: 0,
        years: new Map(),
        platforms: new Map(),
        stores: new Map(),
      };
      entry.total += item.priceMinor;
      entry.count++;
      add(entry.years, item.acquiredAt.slice(0, 4), item.priceMinor);
      // A bundle is paid once; attribute it to its first platform.
      add(entry.platforms, item.contents[0]?.release.platform.name ?? "", item.priceMinor);
      add(entry.stores, item.store?.name ?? "", item.priceMinor);
      spending.set(item.currency, entry);
    }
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
    spending: [...spending]
      .map(([currency, e]) => ({
        currency,
        total: e.total,
        count: e.count,
        years: ranked(e.years, true),
        platforms: ranked(e.platforms),
        stores: ranked(e.stores),
      }))
      .sort((a, b) => b.count - a.count),
    statuses: Object.fromEntries(states.map((s) => [s.status, s._count._all])),
  };
}
export type CollectionOverview = Awaited<ReturnType<typeof collectionOverview>>;
