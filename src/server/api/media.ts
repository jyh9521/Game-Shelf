import { db } from "@/lib/db";
import { parseList, showcaseInput, type Screenshot } from "@/lib/domain";
import { MAX_MEDIA_BYTES, readMedia, removeUnused, saveMedia } from "@/lib/media";
import { body, HttpError, result, type UserContext } from "./http";

async function rawBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, "请求体为空");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_MEDIA_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "图片不能超过 10 MiB");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Image uploads and the per-work screenshot gallery, store links and availability. */
export async function handleMedia({ req, path, method, user }: UserContext) {
  if (path[0] === "media") {
    if (path.length === 1 && method === "POST") {
      const url = await saveMedia(user.id, await rawBody(req));
      if (!url) throw new HttpError(400, "只支持 PNG、JPEG、WebP 或 GIF 图片");
      return result({ url }, 201);
    }
    if (path.length === 2 && method === "GET") {
      const file = await readMedia(user.id, path[1]);
      if (!file) throw new HttpError(404, "图片不存在");
      return new Response(new Uint8Array(file.data), {
        headers: {
          "Content-Type": file.type,
          "Cache-Control": "private, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'",
        },
      });
    }
    return null;
  }
  if (path[0] === "games" && path.length === 3 && path[2] === "showcase" && method === "PUT") {
    const input = showcaseInput.parse(await body(req));
    const where = { userId_gameId: { userId: user.id, gameId: path[1] } };
    const before = await db.userGameProfile.findUnique({ where });
    if (!before) throw new HttpError(404, "游戏不存在");
    await db.userGameProfile.update({
      where,
      data: {
        screenshotsJson: JSON.stringify(input.screenshots),
        storeLinksJson: JSON.stringify(input.storeLinks),
        availability: input.availability,
      },
    });
    const kept = new Set(input.screenshots.map((s) => s.url));
    await removeUnused(
      user.id,
      parseList<Screenshot>(before.screenshotsJson)
        .map((s) => s.url)
        .filter((u) => !kept.has(u)),
    );
    return result(input);
  }
  return null;
}
