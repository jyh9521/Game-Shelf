import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { statuses, mediaTypes, acquisitions, accessStatuses, normalize } from "./domain";

export const librarySorts = [
  "added_desc",
  "added_asc",
  "title_asc",
  "title_desc",
  "updated_desc",
] as const;
export const librarySortLabels: Record<(typeof librarySorts)[number], string> = {
  added_desc: "添加时间：最新优先",
  added_asc: "添加时间：最早优先",
  title_asc: "标题：升序",
  title_desc: "标题：降序",
  updated_desc: "资料更新时间：最新优先",
};
// Score bands on the 0-10 scale: "8" means 8.00-8.99, "9" includes 10, "low" is below 5.
export const libraryRatings = [
  "unrated",
  "9",
  "8",
  "7",
  "6",
  "5",
  "low",
  "4",
  "3",
  "2",
  "1",
  "0",
] as const;
export const ratingLabels: Record<string, string> = {
  unrated: "未评分",
  "9": "9 分以上",
  "8": "8 分段",
  "7": "7 分段",
  "6": "6 分段",
  "5": "5 分段",
  low: "5 分以下",
};
function ratingWhere(band: (typeof libraryRatings)[number]) {
  if (band === "unrated") return null;
  if (band === "low") return { lt: 500 };
  const n = Number(band) * 100;
  return band === "9" ? { gte: n } : { gte: n, lt: n + 100 };
}
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), z.enum(values).optional());
const optionalYear = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z
    .string()
    .regex(/^(unknown|\d{4})$/)
    .refine((v) => v !== "0000")
    .optional(),
);
const query = z
  .object({
    q: z.string().default(""),
    platform: z.string().max(80).optional(),
    store: z.string().max(80).optional(),
    status: optionalEnum(statuses),
    mediaType: optionalEnum(mediaTypes),
    acquisitionType: optionalEnum(acquisitions),
    accessStatus: optionalEnum(accessStatuses),
    favorite: z.enum(["true", "false"]).default("false"),
    sort: z.enum(librarySorts).default("added_desc"),
    rating: optionalEnum(libraryRatings),
    collection: z.string().max(100).optional(),
    genre: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(500).optional()),
    unclassified: z.enum(["true", "false"]).default("false"),
    year: optionalYear,
    page: z.coerce.number().int().min(1).max(100000).catch(1),
  })
  .refine((v) => !(v.genre && v.unclassified === "true"), {
    path: ["genre"],
    message: "类型和未分类条件不能同时指定",
  });

export const GENRE_SEPARATOR = " / ";
/** Matches a genre value that is exactly the type, or lists it among " / " separated types. */
export function genreWhere(genre: string): Prisma.UserGameMetadataWhereInput {
  if (!genre) return { genre: "" };
  const sep = GENRE_SEPARATOR;
  return {
    OR: [
      { genre },
      { genre: { startsWith: genre + sep } },
      { genre: { endsWith: sep + genre } },
      { genre: { contains: sep + genre + sep } },
    ],
  };
}
export type LibraryFilterOptions = { genres: string[]; years: string[] };
export function buildLibraryFilterOptions(
  genres: { genre: string }[],
  dates: { releaseDate: string }[],
): LibraryFilterOptions {
  return {
    // 多个类型以 " / " 连接，候选按单个类型列出。
    genres: [
      ...new Set(genres.flatMap((g) => g.genre.split(GENRE_SEPARATOR)).filter((g) => g.trim())),
    ].sort((a, b) => a.localeCompare(b, "zh-CN")),
    years: [
      ...new Set(
        dates
          .map((r) => r.releaseDate.slice(0, 4))
          .filter((y) => /^\d{4}$/.test(y) && y !== "0000"),
      ),
    ]
      .sort()
      .reverse(),
  };
}
export function buildLibraryQuery(params: URLSearchParams, userId: string) {
  const data = query.parse(Object.fromEntries(params));
  const search = normalize(data.q).slice(0, 500);
  const item: Prisma.LibraryItemWhereInput = {
    userId,
    ...(data.store ? { storeId: data.store } : {}),
    ...(data.mediaType ? { mediaType: data.mediaType } : {}),
    ...(data.acquisitionType ? { acquisitionType: data.acquisitionType } : {}),
    ...(data.accessStatus ? { accessStatus: data.accessStatus } : {}),
  };
  const genre = data.unclassified === "true" ? "" : data.genre;
  const where: Prisma.UserGameProfileWhereInput = {
    userId,
    wishlist: false,
    ...(data.status ? { status: data.status } : {}),
    ...(data.favorite === "true" ? { favorite: true } : {}),
    ...(data.rating ? { rating: ratingWhere(data.rating) } : {}),
    ...(data.collection
      ? { collectionMembers: { some: { collectionId: data.collection, userId } } }
      : {}),
    ...(search || genre !== undefined
      ? {
          metadata: {
            ...(search ? { searchText: { contains: search } } : {}),
            ...(genre !== undefined ? genreWhere(genre) : {}),
          },
        }
      : {}),
    ...(data.platform ||
    data.store ||
    data.mediaType ||
    data.acquisitionType ||
    data.accessStatus ||
    data.year
      ? {
          game: {
            releases: {
              some: {
                ...(data.platform ? { platformId: data.platform } : {}),
                ...(data.year
                  ? { releaseDate: data.year === "unknown" ? "" : { startsWith: data.year } }
                  : {}),
                contents: { some: { item } },
              },
            },
          },
        }
      : {}),
  };
  const orders: Record<
    (typeof librarySorts)[number],
    Prisma.UserGameProfileOrderByWithRelationInput
  > = {
    added_desc: { game: { createdAt: "desc" } },
    added_asc: { game: { createdAt: "asc" } },
    title_asc: { metadata: { title: "asc" } },
    title_desc: { metadata: { title: "desc" } },
    updated_desc: { metadata: { updatedAt: "desc" } },
  };
  // 所有排序均以稳定 ID 收尾；组合拥有筛选必须命中同一个条目。
  return {
    where,
    orderBy: [
      orders[data.sort],
      { gameId: "asc" },
    ] as Prisma.UserGameProfileOrderByWithRelationInput[],
    page: data.page,
  };
}
