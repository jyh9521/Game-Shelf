import { defaultPlatforms, defaultStores } from "./domain";
import type { QueueGame } from "./play-queue";

const pc = { id: "PC", name: "PC" },
  ns = { id: "NS1", name: "Nintendo Switch" };
const weekend = { id: "weekend", name: "周末想玩" },
  explore = { id: "explore", name: "探索与解谜" };
export const demoGames: QueueGame[] = [
  {
    id: "tide",
    title: "潮汐邮局",
    genre: "海岛冒险",
    status: "BACKLOG",
    favorite: true,
    platforms: [pc, ns],
    collections: [weekend],
    coverUrl: "/demo-covers/tide.webp",
  },
  {
    id: "orbit",
    title: "环星观测站",
    genre: "天文解谜",
    status: "UNPLAYED",
    favorite: false,
    platforms: [pc],
    collections: [explore],
    coverUrl: "/demo-covers/orbit.webp",
  },
  {
    id: "rail",
    title: "山间末班车",
    genre: "铁路策略",
    status: "BACKLOG",
    favorite: true,
    platforms: [ns],
    collections: [weekend],
    coverUrl: "/demo-covers/rail.webp",
  },
  {
    id: "lantern",
    title: "提灯的旅人",
    genre: "森林探索",
    status: "UNPLAYED",
    favorite: false,
    platforms: [pc, ns],
    collections: [explore],
    coverUrl: "/demo-covers/lantern.webp",
  },
];

export function demoBackup(origin: string) {
  const date = "2026-12-01T00:00:00.000Z";
  const releases = demoGames.flatMap((g) =>
    g.platforms.map((p) => ({
      id: g.id + "-" + p.id,
      gameId: g.id,
      platformId: p.id,
      region: "",
      releaseDate: "",
    })),
  );
  const copies = [...releases, releases.find((r) => r.gameId === "rail")!];
  return {
    format: "gameshelf",
    schema_version: 6,
    exportedAt: date,
    platforms: defaultPlatforms.map(([id, name]) => ({ id, name })),
    stores: defaultStores.map(([id, name]) => ({ id, name })),
    games: demoGames.map((g) => ({
      id: g.id,
      title: g.title,
      genre: g.genre,
      coverUrl: new URL(g.coverUrl, origin).href,
      createdAt: date,
      updatedAt: date,
    })),
    releases,
    editions: [],
    items: copies.map((r, i) => {
      const acquisitionType =
        r.gameId === "orbit" || r.id === "tide-NS1"
          ? "SUBSCRIPTION"
          : r.id === "lantern-PC"
            ? "UNKNOWN"
            : "PURCHASE";
      const paid = acquisitionType === "PURCHASE";
      return {
        id: "copy-" + i,
        storeId: r.platformId === "PC" ? "GOG" : r.gameId === "rail" ? "PHYSICAL" : "NINTENDO",
        mediaType: r.gameId === "rail" ? "PHYSICAL" : "DIGITAL",
        accessStatus: "ACTIVE",
        acquisitionType,
        sourceTotalSeconds: null,
        priceMinor: paid ? [6800, 19800, 4800][i % 3] : null,
        currency: paid ? "CNY" : "",
        acquiredAt: paid ? `2026-${String(3 + i).padStart(2, "0")}` : "",
        createdAt: date,
      };
    }),
    contents: copies.map((r, i) => ({
      id: "content-" + i,
      libraryItemId: "copy-" + i,
      releaseId: r.id,
      editionId: null,
    })),
    profiles: demoGames.map((g) => ({
      id: "profile-" + g.id,
      gameId: g.id,
      status: g.status,
      favorite: g.favorite,
      rating: null,
      memo: "",
      wishlist: false,
      wishPriority: 0,
      // Reference times in minutes, shown beside the user's own play time.
      hltbUrl: "",
      hltbMain: g.id === "lantern" ? 360 : null,
      hltbExtras: g.id === "lantern" ? 540 : null,
      hltbComplete: g.id === "lantern" ? 840 : null,
      overridesJson: "{}",
    })),
    collections: [
      { id: "weekend", name: "周末想玩", gameIds: ["tide", "rail"] },
      { id: "explore", name: "探索与解谜", gameIds: ["orbit", "lantern"] },
    ],
    playEvents: [
      {
        id: "event-lantern-note",
        gameId: "lantern",
        kind: "NOTE",
        date: "2026-11-20",
        note: "在朋友家试玩了第一章，灯笼解谜的节奏很舒服，之后想买下来慢慢玩。",
        createdAt: date,
      },
      {
        id: "event-rail-start",
        gameId: "rail",
        kind: "START",
        date: "2026-10-03",
        note: "实体版到手，先跑了两条支线。",
        createdAt: date,
      },
      {
        id: "event-rail-pause",
        gameId: "rail",
        kind: "PAUSE",
        date: "2026-10-18",
        note: "",
        createdAt: date,
      },
    ],
    relations: [],
    relationHistory: [],
    fieldHistory: [],
    steamLinks: [],
    steamIgnores: [],
  };
}
