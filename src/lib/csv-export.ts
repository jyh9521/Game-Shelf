import { db } from "./db";
import { effectiveSeconds, formatPrice, valueLabels } from "./domain";

export function csvCell(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? "" : String(value);
  // Leading formula characters are neutralised so spreadsheets do not evaluate them.
  const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
export const csvLine = (cells: (string | number | null | undefined)[]) =>
  cells.map(csvCell).join(",");

const header = [
  "标题",
  "原名",
  "本地化标题",
  "游玩状态",
  "评分",
  "收藏",
  "开始日期",
  "完成日期",
  "类型",
  "开发商",
  "发行商",
  "合集",
  "平台",
  "商店",
  "载体",
  "获取方式",
  "访问状态",
  "发行日期",
  "地区",
  "Edition",
  "购入价格",
  "购入日期",
  "时长（小时）",
  "备注",
];

/** One row per owned copy and platform; works without ownership get one row of their own. */
export async function exportCsv(userId: string) {
  const profiles = await db.userGameProfile.findMany({
    where: { userId },
    include: {
      metadata: true,
      collectionMembers: { select: { collection: { select: { name: true } } } },
      game: {
        include: {
          releases: {
            include: {
              platform: true,
              contents: {
                where: { item: { userId } },
                include: { item: { include: { store: true } }, edition: true },
              },
            },
          },
        },
      },
    },
  });
  const rows = profiles.flatMap((p) => {
    const m = p.metadata ?? p.game;
    const work = [
      m.title,
      m.originalTitle,
      m.localizedTitle,
      valueLabels[p.status] ?? p.status,
      p.rating,
      p.favorite ? "是" : "",
      p.startedAt,
      p.finishedAt,
      m.genre,
      m.developer,
      m.publisher,
      p.collectionMembers.map((c) => c.collection.name).join(" / "),
    ];
    const copies = p.game.releases.flatMap((r) =>
      r.contents.map(({ item, edition }) => {
        const seconds = effectiveSeconds(item);
        return [
          r.platform.name,
          item.store?.name ?? "",
          valueLabels[item.mediaType],
          valueLabels[item.acquisitionType],
          valueLabels[item.accessStatus],
          r.releaseDate,
          r.region,
          edition?.name ?? "",
          item.priceMinor === null ? "" : formatPrice(item.priceMinor, item.currency),
          item.acquiredAt,
          seconds === null ? "" : (seconds / 3600).toFixed(1),
        ];
      }),
    );
    return (copies.length ? copies : [Array(11).fill("")]).map((copy) =>
      csvLine([...work, ...copy, p.memo]),
    );
  });
  rows.sort((a, b) => a.localeCompare(b, "zh"));
  return "﻿" + [csvLine(header), ...rows].join("\r\n") + "\r\n";
}
