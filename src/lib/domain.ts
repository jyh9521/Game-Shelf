import { z } from "zod";
export const statuses = [
  "UNPLAYED",
  "PLAYING",
  "CLEARED",
  "COMPLETED",
  "ON_HOLD",
  "DROPPED",
  "BACKLOG",
] as const;
export const statusLabels = {
  UNPLAYED: "未游玩",
  PLAYING: "游玩中",
  CLEARED: "已通关",
  COMPLETED: "已完成",
  ON_HOLD: "暂停",
  DROPPED: "放弃",
  BACKLOG: "待游玩",
};
export const valueLabels: Record<string, string> = {
  ...statusLabels,
  PHYSICAL: "实体",
  DIGITAL: "数字",
  OTHER: "其他",
  UNKNOWN: "未确认",
  PURCHASE: "购买",
  GIFT: "赠送",
  FREE: "免费永久授权",
  SUBSCRIPTION: "订阅",
  FAMILY_SHARED: "家庭共享",
  BORROWED: "借用",
  ACTIVE: "有效",
  EXPIRED: "过期",
  RETURNED: "已归还",
  REVOKED: "已撤销",
};
export const mediaTypes = ["PHYSICAL", "DIGITAL", "OTHER", "UNKNOWN"] as const;
export const acquisitions = [
  "PURCHASE",
  "GIFT",
  "FREE",
  "SUBSCRIPTION",
  "FAMILY_SHARED",
  "BORROWED",
  "OTHER",
  "UNKNOWN",
] as const;
export const accessStatuses = ["ACTIVE", "EXPIRED", "RETURNED", "REVOKED", "UNKNOWN"] as const;
export const finishedStatuses = ["CLEARED", "COMPLETED"] as const;
export const currencies = ["CNY", "JPY", "USD", "HKD", "TWD", "EUR", "GBP", "KRW"] as const;
const zeroDecimal = new Set(["JPY", "KRW", "TWD"]);
export const currencyDigits = (currency: string) => (zeroDecimal.has(currency) ? 0 : 2);
export function formatPrice(minor: number, currency: string) {
  const digits = currencyDigits(currency);
  return (currency ? currency + " " : "") + (minor / 10 ** digits).toFixed(digits);
}
export function parsePrice(text: string, currency: string): number | null {
  const value = text.trim();
  if (!value) return null;
  const digits = currencyDigits(currency);
  if (!new RegExp(`^\\d+(\\.\\d{0,${digits}})?$`).test(value))
    throw new Error(digits ? "价格最多保留两位小数" : "该币种价格须为整数");
  return Math.round(Number(value) * 10 ** digits);
}
export const localToday = () => new Date().toLocaleDateString("sv-SE");
export const playEventKinds = ["START", "FINISH", "COMPLETE", "PAUSE", "DROP", "NOTE"] as const;
export type PlayEventKind = (typeof playEventKinds)[number];
export const playEventLabels: Record<PlayEventKind, string> = {
  START: "开始游戏",
  FINISH: "通关游戏",
  COMPLETE: "全部完成",
  PAUSE: "暂时搁置",
  DROP: "AFK",
  NOTE: "游玩记录",
};
const statusEvents: Partial<Record<string, PlayEventKind>> = {
  PLAYING: "START",
  CLEARED: "FINISH",
  COMPLETED: "COMPLETE",
  ON_HOLD: "PAUSE",
  DROPPED: "DROP",
};
/** The timeline event implied by moving to a status, or null when nothing changes. */
export function statusEvent(before: string | null, status: string): PlayEventKind | null {
  return before === status ? null : (statusEvents[status] ?? null);
}
// Personal score on the 0-10 scale with at most two decimals; stored as hundredths.
export const score = z
  .number()
  .min(0)
  .max(10)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "评分最多保留两位小数");
export const toStoredScore = (v: number | null) => (v === null ? null : Math.round(v * 100));
export const fromStoredScore = (v: number | null) => (v === null ? null : v / 100);
export const formatScore = (v: number | null) => (v === null ? "未评分" : v.toFixed(2));
// Reference play times are edited in hours and stored as whole minutes.
const hours = z.number().min(0).max(100000).nullable().default(null);
export const toMinutes = (h: number | null) => (h === null ? null : Math.round(h * 60));
export const toHours = (m: number | null) => (m === null ? null : Math.round(m / 6) / 10);
export const hltbKeys = ["hltbMain", "hltbExtras", "hltbComplete"] as const;
export const hltbLabels = { hltbMain: "主线", hltbExtras: "主线 + 支线", hltbComplete: "完美通关" };
export const MAX_GAME_DESCRIPTION = 20000;
export const normalize = (text: string) =>
  text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
const text = (max = 500) => z.string().max(max);
export const date = text(10).refine((v) => {
  if (!v) return true;
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  if (y < 1 || y > 9999 || (m !== undefined && (m < 1 || m > 12))) return false;
  const days =
    m === 2
      ? y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
        ? 29
        : 28
      : [4, 6, 9, 11].includes(m)
        ? 30
        : 31;
  return d === undefined || (d > 0 && d <= days);
}, "发行日期须为有效的年、年月或年月日");
export const ownershipInput = z
  .object({
    platformId: text(80).min(1),
    storeId: text(80).nullable().default(null),
    releaseDate: date.default(""),
    region: text(80).default(""),
    edition: text(120).default(""),
    mediaType: z.enum(mediaTypes).default("DIGITAL"),
    acquisitionType: z.enum(acquisitions).default("PURCHASE"),
    accessStatus: z.enum(accessStatuses).default("ACTIVE"),
    manualTotalOverride: z.number().int().min(0).max(2147483647).nullable().default(null),
    manualExtraSeconds: z.number().int().min(0).max(2147483647).default(0),
    priceMinor: z.number().int().min(0).max(2147483647).nullable().default(null),
    currency: z
      .string()
      .regex(/^([A-Z]{3})?$/, "币种须为三位大写字母代码")
      .default(""),
    acquiredAt: date.default(""),
  })
  .strict();
/** Images uploaded to this instance are served from /api/media/<file>. */
export const localMedia = /^\/api\/media\/[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/;
export const imageUrl = (v: string) => /^https?:\/\/\S+$/.test(v) || localMedia.test(v);

export const availabilityValues = ["available", "delisted", "physical-only", "free"] as const;
export const availabilityLabels: Record<string, string> = {
  "": "状态未知",
  available: "可数字购买",
  delisted: "已下架",
  "physical-only": "仅有实体版",
  free: "官方免费",
};
export const screenshotInput = z
  .object({
    url: text(2000).refine(imageUrl, "截图须为 http(s) 地址或本地上传的图片"),
    caption: text(200).default(""),
  })
  .strict();
export const storeLinkInput = z
  .object({
    name: text(100).trim().min(1, "商店名称不能为空"),
    region: text(20).trim().default(""),
    url: text(2000).regex(/^https?:\/\/\S+$/, "商店链接须为 http(s) 地址"),
    note: text(500).default(""),
  })
  .strict();
export const showcaseInput = z
  .object({
    screenshots: z.array(screenshotInput).max(300),
    storeLinks: z.array(storeLinkInput).max(50),
    availability: z.enum(["", ...availabilityValues]),
  })
  .strict();
export type Screenshot = z.infer<typeof screenshotInput>;
export type StoreLink = z.infer<typeof storeLinkInput>;
/** Reads a stored JSON list column; bad data yields an empty list. */
export function parseList<T>(json: string | undefined): T[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export const gameInput = z
  .object({
    title: text().trim().min(1),
    originalTitle: text().default(""),
    localizedTitle: text().default(""),
    description: text(MAX_GAME_DESCRIPTION).default(""),
    developer: text().default(""),
    publisher: text().default(""),
    genre: text().default(""),
    coverUrl: text(2000)
      .refine((v) => !v || imageUrl(v), "封面须为 http(s) 地址或本地上传的图片")
      .default(""),
    status: z.enum(statuses).default("UNPLAYED"),
    rating: score.nullable().default(null),
    favorite: z.boolean().default(false),
    memo: text(20000).default(""),
    hltbUrl: text(2000)
      .refine(
        (v) => !v || /^https:\/\/(www\.)?howlongtobeat\.com\//.test(v),
        "HLTB 链接须为 howlongtobeat.com 地址",
      )
      .default(""),
    hltbMain: hours,
    hltbExtras: hours,
    hltbComplete: hours,
  })
  .strict();
export const releaseInput = ownershipInput.pick({
  platformId: true,
  releaseDate: true,
  region: true,
  edition: true,
});
export const createInput = gameInput.extend({ ownership: ownershipInput });
export function effectiveSeconds(item: {
  sourceTotalSeconds: number | null;
  manualTotalOverride: number | null;
  manualExtraSeconds: number;
}) {
  const base = item.manualTotalOverride ?? item.sourceTotalSeconds;
  return base === null ? null : base + item.manualExtraSeconds;
}
export const defaultPlatforms = [
  ["PC", "PC"],
  ["NS1", "Nintendo Switch"],
  ["NS2", "Nintendo Switch 2"],
  ["PS1", "PlayStation"],
  ["PS2", "PlayStation 2"],
  ["PS3", "PlayStation 3"],
  ["PS4", "PlayStation 4"],
  ["PS5", "PlayStation 5"],
  ["XBOX", "Xbox"],
  ["XBOX360", "Xbox 360"],
  ["XBOXONE", "Xbox One"],
  ["XBOXSERIES", "Xbox Series X|S"],
  ["GC", "GameCube"],
  ["GBA", "Game Boy Advance"],
  ["NDS", "Nintendo DS"],
  ["OTHER", "其他 / 未确认"],
];
export const defaultStores = [
  ["STEAM", "Steam"],
  ["GOG", "GOG"],
  ["EPIC", "Epic Games Store"],
  ["NINTENDO", "Nintendo eShop"],
  ["PSN", "PlayStation Store"],
  ["XBOX", "Xbox Store"],
  ["PHYSICAL", "实体渠道"],
];
export const playEventInput = z
  .object({ kind: z.enum(playEventKinds), date, note: text(20000).default("") })
  .strict();
