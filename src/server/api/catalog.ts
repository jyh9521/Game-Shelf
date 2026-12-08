import { db } from "@/lib/db";
import {
  createPlatform,
  platformInput,
  removePlatform,
  updatePlatform,
} from "@/lib/platform-catalog";
import { steamPreviewConfigured } from "@/lib/steam-preview";
import { geminiTranslationConfigured } from "@/lib/gemini-translation";
import { body, requireAdmin, result, type UserContext } from "./http";

export async function handleCatalog(ctx: UserContext) {
  const { req, path, key, method, isAdmin } = ctx;
  if (key === "catalog" && method === "GET")
    return result({
      platforms: await db.platform.findMany(),
      stores: await db.store.findMany(),
      canManagePlatforms: isAdmin,
      steamPreview: isAdmin ? { configured: steamPreviewConfigured() } : null,
      descriptionTranslation: isAdmin ? { configured: geminiTranslationConfigured() } : null,
    });
  if (key === "platforms" && method === "POST") {
    requireAdmin(ctx, "仅实例管理员可以管理平台");
    return result(await createPlatform(platformInput.parse(await body(req))), 201);
  }
  if (path[0] === "platforms" && path.length === 2 && (method === "PUT" || method === "DELETE")) {
    requireAdmin(ctx, "仅实例管理员可以管理平台");
    return result(
      method === "PUT"
        ? await updatePlatform(path[1], platformInput.parse(await body(req)))
        : await removePlatform(path[1]),
    );
  }
  return null;
}
