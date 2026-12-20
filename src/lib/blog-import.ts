import { randomUUID } from "node:crypto";
import { parse } from "yaml";
import { z } from "zod";
import { db } from "./db";
import {
  availabilityValues,
  date,
  MAX_GAME_DESCRIPTION,
  normalize,
  screenshotInput,
  storeLinkInput,
  type PlayEventKind,
  type Screenshot,
  type StoreLink,
} from "./domain";
import { createGame } from "./game-metadata";
import { addOwnership } from "./library";
import { ensurePlatform } from "./platform-catalog";

// Imports game dossiers written as Markdown with YAML front matter
// (content/games/*.md of the blog). Only the front matter is read.

export const blogFilesInput = z
  .object({
    files: z
      .array(z.object({ name: z.string().max(300), text: z.string().max(512 * 1024) }).strict())
      .min(1)
      .max(2000),
  })
  .strict();

type Status = "PLAYING" | "CLEARED" | "ON_HOLD" | "DROPPED" | "BACKLOG" | "UNPLAYED";
// Highest-priority blog status wins when a dossier lists several.
const statusMap: [string, Status][] = [
  ["正在玩", "PLAYING"],
  ["已通关", "CLEARED"],
  ["暂时搁置", "ON_HOLD"],
  ["AFK", "DROPPED"],
  ["想玩", "BACKLOG"],
];
const eventMap: Record<string, PlayEventKind> = {
  开始游戏: "START",
  通关游戏: "FINISH",
  全部完成: "COMPLETE",
  暂时搁置: "PAUSE",
  AFK: "DROP",
};
// Gallery images in the dossiers are paths on the blog site.
export const BLOG_ORIGIN = "https://blog.blfy.cc";
const platformAliases: Record<string, string> = {
  "ninitendo switch": "Nintendo Switch",
  "meta qusest": "Meta Quest",
};

export interface BlogGame {
  file: string;
  title: string;
  originalTitle: string;
  localizedTitle: string;
  description: string;
  developer: string;
  publisher: string;
  genre: string;
  coverUrl: string;
  releaseDate: string;
  status: Status;
  memo: string;
  rating: number | null;
  playSeconds: number | null;
  platforms: string[];
  wishlist: boolean;
  events: { kind: PlayEventKind; date: string; note: string }[];
  hltbUrl: string;
  hltbMain: number | null;
  hltbExtras: number | null;
  hltbComplete: number | null;
  screenshots: Screenshot[];
  storeLinks: StoreLink[];
  availability: string;
  aliases: string[];
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => [...new Set(Array.isArray(v) ? v.map(str).filter(Boolean) : [])];
const cut = (v: string, max: number) => (v.length > max ? v.slice(0, max) : v);
const day = (v: unknown) => {
  const s = str(v).slice(0, 10);
  return date.safeParse(s).success ? s : "";
};

export function parseBlogGame(file: string, text: string): BlogGame {
  const match = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) throw new Error("缺少 YAML 头");
  const data = parse(match[1]) as Record<string, unknown> | null;
  if (!data || typeof data !== "object") throw new Error("YAML 头为空");
  const meta = (data.gameMetadata ?? {}) as Record<string, unknown>;
  const title = cut(str(data.title) || str(meta.localizedName) || str(meta.title), 500);
  if (!title) throw new Error("缺少标题");

  const statuses = list(data.status);
  const status = statusMap.find(([label]) => statuses.includes(label))?.[1] ?? "UNPLAYED";
  const unmapped = statuses.filter((s) => !statusMap.some(([label]) => label === s));

  const summary = data.summary as unknown;
  const description =
    str(summary && typeof summary === "object" ? (summary as { text?: unknown }).text : summary) ||
    str(meta.description);

  const rawRating = Number(data.personalRating);
  const rating =
    data.personalRating === undefined || data.personalRating === null || !isFinite(rawRating)
      ? null
      : Math.min(10, Math.max(0, Math.round(rawRating * 100) / 100));

  const time = (data.playTime ?? {}) as { hours?: unknown; minutes?: unknown };
  const playSeconds =
    Math.round((Number(time.hours) || 0) * 3600 + (Number(time.minutes) || 0) * 60) || null;

  const platforms = [
    ...new Set(list(meta.selectedPlatforms).map((p) => platformAliases[p.toLowerCase()] ?? p)),
  ];
  const events = (Array.isArray(data.events) ? data.events : []).flatMap((raw) => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const label = str(e.title),
      note = str(e.note);
    if (!label && !note) return [];
    const kind = eventMap[label] ?? "NOTE";
    const body = kind === "NOTE" && label ? `【${label}】${note ? "\n" + note : ""}` : note;
    return [{ kind, date: day(e.date), note: cut(body, 20000) }];
  });

  const hltb = (data.hltb ?? {}) as { url?: unknown; snapshot?: Record<string, unknown> };
  const snap = hltb.snapshot ?? {};
  const hrs = (v: unknown) => {
    const n = Number(v);
    return v === null || v === undefined || !isFinite(n) || n <= 0 ? null : Math.min(n, 100000);
  };
  const hltbUrl = /^https:\/\/(www\.)?howlongtobeat\.com\//.test(str(hltb.url))
    ? cut(str(hltb.url), 2000)
    : "";

  const gallery = (data.screenshotGallery ?? {}) as { enabled?: unknown; images?: unknown };
  const screenshots =
    gallery.enabled === false
      ? []
      : list(gallery.images)
          .map((u) => (u.startsWith("/") ? BLOG_ORIGIN + u : u))
          .flatMap((url) => {
            const ok = screenshotInput.safeParse({ url });
            return ok.success ? [ok.data] : [];
          })
          .slice(0, 300);
  const manual = (data.manual ?? {}) as { officialStores?: unknown; availabilityStatus?: unknown };
  const storeLinks = (Array.isArray(manual.officialStores) ? manual.officialStores : [])
    .flatMap((raw) => {
      const s = (raw ?? {}) as Record<string, unknown>;
      const ok = storeLinkInput.safeParse({
        name: cut(str(s.name) || "商店", 100),
        region: cut(str(s.region), 20),
        url: str(s.url),
        note: cut(str(s.note), 500),
      });
      return ok.success ? [ok.data] : [];
    })
    .slice(0, 50);
  const availability = (availabilityValues as readonly string[]).includes(
    str(manual.availabilityStatus),
  )
    ? str(manual.availabilityStatus)
    : "";

  const original = str(meta.originalName) || str(meta.title);
  return {
    file,
    title,
    originalTitle: cut(original === title ? "" : original, 500),
    localizedTitle: cut(str(meta.localizedName), 500),
    description: cut(description, MAX_GAME_DESCRIPTION),
    developer: cut(list(meta.developers).join(" / "), 500),
    publisher: cut(list(meta.publishers).join(" / "), 500),
    genre: cut(list(meta.genres).join(" / "), 500),
    coverUrl: /^https?:\/\//.test(str(meta.cover)) ? cut(str(meta.cover), 2000) : "",
    releaseDate: day(meta.releaseDate),
    status,
    memo: unmapped.length ? `博客状态：${unmapped.join("、")}` : "",
    rating,
    playSeconds,
    platforms,
    wishlist: !platforms.length && statuses.includes("想玩"),
    events,
    hltbUrl,
    hltbMain: hrs(snap.main),
    hltbExtras: hrs(snap.extras),
    hltbComplete: hrs(snap.completionist),
    screenshots,
    storeLinks,
    availability,
    aliases: [title, original, str(meta.localizedName), str(meta.title)].filter(Boolean),
  };
}

/**
 * Library games match on any known title. Within one upload only the dossier
 * title counts, since sibling entries can share an original name (series
 * entries, editions).
 */
async function duplicateFinder(userId: string) {
  const library = await libraryTitles(userId);
  const seen = new Set<string>();
  return (g: BlogGame) => {
    const hit = g.aliases.map((a) => library.get(normalize(a))).find(Boolean);
    if (hit) return hit;
    const key = normalize(g.title);
    if (seen.has(key)) return g.title;
    seen.add(key);
    return null;
  };
}
async function libraryTitles(userId: string) {
  const profiles = await db.userGameProfile.findMany({
    where: { userId },
    include: { game: true, metadata: true },
  });
  const titles = new Map<string, string>();
  for (const p of profiles) {
    const m = p.metadata ?? p.game;
    for (const t of [m.title, m.originalTitle, m.localizedTitle])
      if (t) titles.set(normalize(t), m.title);
  }
  return titles;
}

export async function previewBlog(userId: string, input: z.infer<typeof blogFilesInput>) {
  const find = await duplicateFinder(userId);
  return input.files.map(({ name, text }) => {
    try {
      const g = parseBlogGame(name, text);
      const duplicate = find(g);
      return {
        file: name,
        title: g.title,
        status: g.status,
        rating: g.rating,
        platforms: g.platforms,
        events: g.events.length,
        playSeconds: g.playSeconds,
        wishlist: g.wishlist,
        duplicate,
        error: null,
      };
    } catch (e) {
      return { file: name, error: e instanceof Error ? e.message : String(e) };
    }
  });
}

export async function importBlog(userId: string, input: z.infer<typeof blogFilesInput>) {
  const find = await duplicateFinder(userId);
  let created = 0,
    skipped = 0;
  const failed: { file: string; error: string }[] = [];
  for (const { name, text } of input.files) {
    try {
      const g = parseBlogGame(name, text);
      if (find(g)) {
        skipped++;
        continue;
      }
      await importOne(userId, g);
      created++;
    } catch (e) {
      failed.push({ file: name, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { created, skipped, failed };
}

async function importOne(userId: string, g: BlogGame) {
  const platformIds = await db.$transaction(async (tx) =>
    Promise.all(
      (g.platforms.length || g.wishlist ? g.platforms : ["其他 / 未确认"]).map(
        async (name) => (await ensurePlatform(tx, name)).id,
      ),
    ),
  );
  const ownership = (platformId: string, first: boolean) => ({
    platformId,
    storeId: null,
    releaseDate: g.releaseDate,
    region: "",
    edition: "",
    mediaType: "UNKNOWN" as const,
    acquisitionType: "UNKNOWN" as const,
    accessStatus: "ACTIVE" as const,
    manualTotalOverride: first ? g.playSeconds : null,
    manualExtraSeconds: 0,
    priceMinor: null,
    currency: "",
    acquiredAt: "",
  });
  // Created as UNPLAYED so no "today" status event is recorded; the blog
  // timeline is copied over afterwards with its own dates.
  const game = await createGame(userId, {
    title: g.title,
    originalTitle: g.originalTitle,
    localizedTitle: g.localizedTitle,
    description: g.description,
    developer: g.developer,
    publisher: g.publisher,
    genre: g.genre,
    coverUrl: g.coverUrl,
    status: "UNPLAYED",
    rating: g.rating,
    favorite: false,
    memo: g.memo,
    hltbUrl: g.hltbUrl,
    hltbMain: g.hltbMain,
    hltbExtras: g.hltbExtras,
    hltbComplete: g.hltbComplete,
    candidates: [],
    manualFields: [],
    wishlist: g.wishlist,
    wishPriority: 2,
    ownership: platformIds.length ? ownership(platformIds[0], true) : undefined,
  });
  await db.$transaction(async (tx) => {
    await tx.userGameProfile.update({
      where: { userId_gameId: { userId, gameId: game.id } },
      data: {
        status: g.status,
        screenshotsJson: JSON.stringify(g.screenshots),
        storeLinksJson: JSON.stringify(g.storeLinks),
        availability: g.availability,
      },
    });
    for (const id of platformIds.slice(1))
      await addOwnership(tx, userId, game.id, ownership(id, false));
    await tx.playEvent.createMany({
      data: g.events.map((e) => ({ id: randomUUID(), userId, gameId: game.id, ...e })),
    });
  });
}
