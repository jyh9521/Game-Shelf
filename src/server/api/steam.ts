import { z } from "zod";
import { sessionToken } from "@/lib/auth";
import { previewSteamLibrary } from "@/lib/steam-preview";
import { compareSteamLibraryForUser } from "@/lib/steam-library-service";
import {
  steamAccount,
  startSteamConnection,
  completeSteamConnection,
  disconnectSteam,
} from "@/lib/steam-account";
import { prepareSteamImport, importSteamGames, updateSteamPlaytime } from "@/lib/steam-import";
import { listSteamIgnores, removeSteamIgnore, steamHistory } from "@/lib/steam-activity";
import { body, requireAdmin, result, type UserContext } from "./http";

export async function handleSteam(ctx: UserContext) {
  const { req, path, key, method, user } = ctx;
  if (key === "steam/preview" && method === "POST") {
    requireAdmin(ctx, "仅实例管理员可以预览 Steam 游戏库");
    return result(
      await compareSteamLibraryForUser(user.id, await previewSteamLibrary(await body(req))),
    );
  }
  if (key.startsWith("steam/") && key !== "steam/preview") {
    requireAdmin(ctx, "仅实例管理员可以连接和导入 Steam 游戏库");
    if (key === "steam/account" && method === "GET")
      return result({ account: await steamAccount(user.id) });
    if (key === "steam/account/start" && method === "POST")
      return result(await startSteamConnection(user.id, sessionToken(req)!));
    if (key === "steam/account/complete" && method === "POST")
      return result(await completeSteamConnection(user.id, sessionToken(req)!, await body(req)));
    if (key === "steam/account" && method === "DELETE")
      return result(await disconnectSteam(user.id));
    if (key === "steam/import/preview" && method === "POST")
      return result(await prepareSteamImport(user.id, req.body ? await body(req) : {}));
    if (key === "steam/import" && method === "POST")
      return result(await importSteamGames(user.id, await body(req)));
    if (key === "steam/playtime" && method === "POST")
      return result(await updateSteamPlaytime(user.id, await body(req)));
    if ((key === "steam/history" || key === "steam/ignores") && method === "GET") {
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(1000000)
        .parse(req.nextUrl.searchParams.get("page") ?? 1);
      return result(
        await (key === "steam/history"
          ? steamHistory(user.id, page)
          : listSteamIgnores(user.id, page)),
      );
    }
    if (path.length === 3 && path[1] === "ignores" && method === "DELETE")
      return result(await removeSteamIgnore(user.id, path[2]));
  }
  return null;
}
