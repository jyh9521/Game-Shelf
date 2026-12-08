import { sessionToken } from "@/lib/auth";
import { previewSteamLibrary } from "@/lib/steam-preview";
import { compareSteamLibraryForUser } from "@/lib/steam-library-service";
import {
  steamAccount,
  startSteamConnection,
  completeSteamConnection,
  disconnectSteam,
} from "@/lib/steam-account";
import { prepareSteamImport, importSteamGames } from "@/lib/steam-import";
import { body, requireAdmin, result, type UserContext } from "./http";

export async function handleSteam(ctx: UserContext) {
  const { req, key, method, user } = ctx;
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
      return result(await prepareSteamImport(user.id));
    if (key === "steam/import" && method === "POST")
      return result(await importSteamGames(user.id, await body(req)));
  }
  return null;
}
