import { db } from "@/lib/db";
import { backupSchema, validateReferences, exportBackup, restoreBackup } from "@/lib/backup";
import { exportCsv } from "@/lib/csv-export";
import { blogFilesInput, importBlog, previewBlog } from "@/lib/blog-import";
import { body, result, type UserContext } from "./http";

export async function handleBackup({ req, key, method, user }: UserContext) {
  if (key === "backup" && method === "GET")
    return result(await exportBackup(user.id), 200, {
      "Content-Disposition": `attachment; filename="gameshelf-${new Date().toISOString().slice(0, 10)}.json"`,
    });
  if (key === "backup/csv" && method === "GET")
    return new Response(await exportCsv(user.id), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="gameshelf-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  if (key === "backup/preview" && method === "POST") {
    const raw = await body(req);
    const b = backupSchema.parse(raw);
    validateReferences(b);
    return result({
      games: b.games.length,
      items: b.items.length,
      relations: b.relations.length,
      relationHistory: b.relationHistory.length,
      steamLinks: b.steamLinks.length,
      steamIgnores: b.steamIgnores.length,
      fieldHistory: b.fieldHistory.length,
      schemaVersion: b.schema_version,
      collections: b.collections.length,
      migratedFrom: raw.schema_version === b.schema_version ? null : raw.schema_version,
      empty:
        (await db.game.count()) === 0 &&
        (await db.steamIgnore.count()) === 0 &&
        (await db.gameCollection.count()) === 0,
    });
  }
  if (key === "import/blog/preview" && method === "POST")
    return result(await previewBlog(user.id, blogFilesInput.parse(await body(req))));
  if (key === "import/blog" && method === "POST")
    return result(await importBlog(user.id, blogFilesInput.parse(await body(req))));
  if (key === "backup/restore" && method === "POST")
    return result(await restoreBackup(backupSchema.parse(await body(req)), user.id));
  return null;
}
