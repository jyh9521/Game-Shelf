import { NextRequest } from "next/server";
import { ready } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import {
  errorResponse,
  HttpError,
  type Handler,
  type RequestContext,
  type UserContext,
} from "@/server/api/http";
import { handlePublic, handleSession } from "@/server/api/auth";
import { handleCatalog } from "@/server/api/catalog";
import { handleSteam } from "@/server/api/steam";
import { handleCollections } from "@/server/api/collections";
import { handleMetadata } from "@/server/api/metadata";
import { handleGames } from "@/server/api/games";
import { handleLibrary } from "@/server/api/library";
import { handleBackup } from "@/server/api/backup";
import { handleMedia } from "@/server/api/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tried in order after authentication; the first non-null response wins.
const userHandlers: Handler<UserContext>[] = [
  handleSession,
  handleCatalog,
  handleSteam,
  handleCollections,
  handleMetadata,
  handleMedia,
  handleGames,
  handleLibrary,
  handleBackup,
];

function checkMutationOrigin(req: NextRequest) {
  if (req.headers.get("x-gameshelf-request") !== "1") throw new HttpError(403, "请求校验失败");
  const origin = req.headers.get("origin");
  const expected = process.env.APP_URL
    ? new URL(process.env.APP_URL).origin
    : `${new URL(req.url).protocol}//${req.headers.get("host")}`;
  if (origin && origin !== expected) throw new HttpError(403, "请求来源不匹配");
}

async function handle(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    await ready();
    const path = (await context.params).path;
    const ctx: RequestContext = { req, path, key: path.join("/"), method: req.method };
    if (ctx.method !== "GET") checkMutationOrigin(req);

    const pub = await handlePublic(ctx);
    if (pub) return pub;

    const user = await currentUser(req);
    if (!user) throw new HttpError(401, "请先登录");
    const userCtx: UserContext = { ...ctx, user, isAdmin: user.id === "admin" };
    for (const handler of userHandlers) {
      const response = await handler(userCtx);
      if (response) return response;
    }
    throw new HttpError(404, "接口不存在");
  } catch (error) {
    return errorResponse(error);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
