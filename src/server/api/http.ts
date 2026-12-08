import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { User } from "@prisma/client";
import { RelationError } from "@/lib/relation-domain";
import { MetadataError } from "@/lib/metadata-http";
import { PlatformError } from "@/lib/platform-catalog";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface RequestContext {
  req: NextRequest;
  path: string[];
  key: string;
  method: string;
}

export interface UserContext extends RequestContext {
  user: User;
  isAdmin: boolean;
}

/** A handler returns a response when it owns the route, or null to let the next one try. */
export type Handler<C> = (ctx: C) => Promise<Response | null>;

export const result = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

export async function body(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, "请求体为空");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 10 * 1024 * 1024) {
      await reader.cancel();
      throw new HttpError(413, "请求超过 10 MiB");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "JSON 格式错误");
  }
}

export function requireAdmin(ctx: UserContext, message: string) {
  if (!ctx.isAdmin) throw new HttpError(403, message);
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError) return result({ error: error.message }, error.status);
  if (error instanceof RelationError || error instanceof PlatformError)
    return result({ error: error.message }, error.status);
  if (error instanceof MetadataError)
    return result(
      { error: error.message },
      error.status,
      error.retryAt
        ? { "Retry-After": String(Math.max(1, Math.ceil((error.retryAt - Date.now()) / 1000))) }
        : {},
    );
  if (error instanceof z.ZodError)
    return result(
      {
        error: "数据校验失败",
        details: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      },
      400,
    );
  if (
    error instanceof Error &&
    /平台不存在|商店不存在|恢复要求空库|悬空引用|重复|Edition 不属于|缺少|字段历史/.test(
      error.message,
    )
  )
    return result({ error: error.message }, 400);
  console.error("API failure", error instanceof Error ? error.name : "unknown");
  return result({ error: "操作失败，请检查输入或服务器状态" }, 500);
}
