// Legacy upgrade smokes seed an old schema with the current client, which also writes
// columns added later. Add them temporarily, then drop them before the real upgrade.
const columns = [
  ["UserGameProfile", "wishlist", "BOOLEAN NOT NULL DEFAULT false"],
  ["UserGameProfile", "wishPriority", "INTEGER NOT NULL DEFAULT 0"],
  ["UserGameProfile", "hltbUrl", "TEXT NOT NULL DEFAULT ''"],
  ["UserGameProfile", "hltbMain", "INTEGER"],
  ["UserGameProfile", "hltbExtras", "INTEGER"],
  ["UserGameProfile", "hltbComplete", "INTEGER"],
  ["UserGameProfile", "screenshotsJson", "TEXT NOT NULL DEFAULT '[]'"],
  ["UserGameProfile", "storeLinksJson", "TEXT NOT NULL DEFAULT '[]'"],
  ["UserGameProfile", "availability", "TEXT NOT NULL DEFAULT ''"],
  ["LibraryItem", "priceMinor", "INTEGER"],
  ["LibraryItem", "currency", "TEXT NOT NULL DEFAULT ''"],
  ["LibraryItem", "acquiredAt", "TEXT NOT NULL DEFAULT ''"],
];
export async function addFutureColumns(db) {
  for (const [table, column, type] of columns)
    await db.$executeRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${type}`);
}
export async function dropFutureColumns(db) {
  for (const [table, column] of columns)
    await db.$executeRawUnsafe(`ALTER TABLE "${table}" DROP COLUMN "${column}"`);
}
export const legacyProfile = ({
  startedAt,
  finishedAt,
  wishlist,
  wishPriority,
  hltbUrl,
  hltbMain,
  hltbExtras,
  hltbComplete,
  screenshotsJson,
  storeLinksJson,
  availability,
  ...profile
}) => profile;
export const legacyItem = ({ priceMinor, currency, acquiredAt, ...item }) => item;
// 0.1.15 stores the personal score in hundredths of 10 (4 stars -> 800).
export function scaleLegacyRatings(snapshot) {
  const data = JSON.parse(snapshot);
  data.userGameProfile = data.userGameProfile.map((p) => ({
    ...p,
    rating: p.rating === null ? null : p.rating * 200,
  }));
  return JSON.stringify(data);
}
