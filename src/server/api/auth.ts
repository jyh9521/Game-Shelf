import { z } from "zod";
import { db } from "@/lib/db";
import {
  currentUser,
  newSession,
  cookie,
  hashPassword,
  verifyPassword,
  secureCompare,
  hashToken,
  sessionToken,
} from "@/lib/auth";
import { defaultPlatforms, defaultStores } from "@/lib/domain";
import { getSetupToken, withBootstrapLock } from "@/lib/bootstrap";
import { body, HttpError, result, type RequestContext, type UserContext } from "./http";

const credentials = z
  .object({ username: z.string().trim().min(1).max(64), password: z.string().min(1).max(128) })
  .strict();

/** Routes reachable without a session: health check, setup and login. */
export async function handlePublic({ req, key, method }: RequestContext) {
  if (key === "health" && method === "GET") {
    await db.$queryRaw`SELECT 1`;
    return result({ status: "ok" });
  }
  if (key === "auth/status" && method === "GET") {
    const u = await currentUser(req);
    return result({
      initialized: !!(await db.user.count()),
      user: u ? { username: u.username } : null,
    });
  }
  if (key === "auth/setup" && method === "POST")
    return await withBootstrapLock(async () => {
      if (await db.user.count()) throw new HttpError(409, "已经初始化");
      const data = credentials
        .extend({ setupToken: z.string().max(256), passwordConfirm: z.string().min(1).max(128) })
        .refine((d) => d.password === d.passwordConfirm, {
          path: ["passwordConfirm"],
          message: "两次密码输入不一致",
        })
        .parse(await body(req));
      const token = await getSetupToken();
      if (!token || token.length < 24 || !secureCompare(data.setupToken, token))
        throw new HttpError(403, "初始化凭据不正确");
      const passwordHash = await hashPassword(data.password);
      const user = await db.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { id: "admin", username: data.username, passwordHash },
        });
        await tx.platform.createMany({
          data: defaultPlatforms.map(([id, name]) => ({ id, name })),
        });
        await tx.store.createMany({ data: defaultStores.map(([id, name]) => ({ id, name })) });
        return u;
      });
      return result({ username: user.username }, 201, {
        "Set-Cookie": cookie(await newSession(user.id)),
      });
    });
  if (key === "auth/login" && method === "POST") {
    const data = credentials.parse(await body(req));
    const attemptKey = "login";
    const now = new Date();
    // 在验证密码前原子预留次数，避免并发请求绕过限流。
    await db.$transaction(async (tx) => {
      const old = await tx.loginAttempt.findUnique({ where: { key: attemptKey } });
      if (old && now.getTime() - old.windowStart.getTime() < 900000) {
        if (old.failures >= 10) throw new HttpError(429, "尝试过多，请 15 分钟后再试");
        return tx.loginAttempt.update({
          where: { key: attemptKey },
          data: { failures: { increment: 1 } },
        });
      }
      return tx.loginAttempt.upsert({
        where: { key: attemptKey },
        create: { key: attemptKey, failures: 1, windowStart: now },
        update: { failures: 1, windowStart: now },
      });
    });
    const user = await db.user.findUnique({ where: { username: data.username } });
    if (!user || !(await verifyPassword(data.password, user.passwordHash)))
      throw new HttpError(401, "用户名或密码错误");
    await db.loginAttempt.deleteMany({ where: { key: attemptKey } });
    return result({ username: user.username }, 200, {
      "Set-Cookie": cookie(await newSession(user.id)),
    });
  }
  return null;
}

export async function handleSession({ req, key, method }: UserContext) {
  if (key === "auth/logout" && method === "POST") {
    const token = sessionToken(req);
    if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    return result({ ok: true }, 200, { "Set-Cookie": cookie("", true) });
  }
  return null;
}
