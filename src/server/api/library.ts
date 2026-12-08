import { db } from "@/lib/db";
import { ownershipInput, releaseInput } from "@/lib/domain";
import { editContent } from "@/lib/library";
import { relationEditInput } from "@/lib/relation-domain";
import { changeRelation } from "@/lib/relations";
import { body, HttpError, result, type UserContext } from "./http";

/** Routes addressed by record id: relations, release contents and owned items. */
export async function handleLibrary({ req, path, method, user }: UserContext) {
  if (path.length !== 2) return null;
  const [resource, id] = path;
  if (resource === "relations") {
    if (method === "PUT")
      return result(await changeRelation(user.id, id, relationEditInput.parse(await body(req))));
    if (method === "DELETE") return result(await changeRelation(user.id, id, null));
  }
  if (resource === "contents" && method === "PUT") {
    const input = releaseInput.parse(await body(req));
    const content = await db.$transaction((tx) => editContent(tx, user.id, id, input));
    if (!content) throw new HttpError(404, "内容记录不存在");
    return result(content);
  }
  if (resource === "items" && (method === "DELETE" || method === "PUT")) {
    const item = await db.libraryItem.findFirst({ where: { id, userId: user.id } });
    if (!item) throw new HttpError(404, "条目不存在");
    if (method === "DELETE") {
      await db.libraryItem.delete({ where: { id: item.id } });
      return result({ ok: true });
    }
    const input = ownershipInput
      .omit({ platformId: true, releaseDate: true, region: true, edition: true })
      .parse(await body(req));
    if (input.storeId && !(await db.store.findUnique({ where: { id: input.storeId } })))
      throw new HttpError(400, "商店不存在");
    return result(await db.libraryItem.update({ where: { id: item.id }, data: input }));
  }
  return null;
}
