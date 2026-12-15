// Legacy upgrade smokes seed an old schema with the current client, which also writes
// columns added later. Add them temporarily, then drop them before the real upgrade.
const columns = [
  ["UserGameProfile", "startedAt", "TEXT NOT NULL DEFAULT ''"],
  ["UserGameProfile", "finishedAt", "TEXT NOT NULL DEFAULT ''"],
  ["UserGameProfile", "wishlist", "BOOLEAN NOT NULL DEFAULT false"],
  ["UserGameProfile", "wishPriority", "INTEGER NOT NULL DEFAULT 0"],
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
export const legacyProfile = ({ startedAt, finishedAt, wishlist, wishPriority, ...profile }) =>
  profile;
export const legacyItem = ({ priceMinor, currency, acquiredAt, ...item }) => item;
