import { previewInput, searchInput } from "@/lib/metadata-domain";
import { metadataService } from "@/lib/metadata-service";
import { translateDescription } from "@/lib/gemini-translation";
import { body, requireAdmin, result, type UserContext } from "./http";

export async function handleMetadata(ctx: UserContext) {
  const { req, key, method, user } = ctx;
  if (key === "translations/description" && method === "POST") {
    requireAdmin(ctx, "仅实例管理员可以使用 Gemini 翻译");
    return result(await translateDescription(await body(req)));
  }
  if (key === "metadata/providers" && method === "GET")
    return result({ providers: metadataService().status() });
  if (key === "metadata/search" && method === "POST") {
    const { provider, query } = searchInput.parse(await body(req));
    return result({ items: await metadataService().search(user.id, provider, query) });
  }
  if (key === "metadata/preview" && method === "POST") {
    const { provider, id, page } = previewInput.parse(await body(req));
    return result(await metadataService().preview(user.id, provider, id, page));
  }
  return null;
}
