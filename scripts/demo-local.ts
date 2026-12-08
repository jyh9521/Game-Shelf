import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { demoBackup } from "../src/lib/demo-collection";

async function main() {
  const args = process.argv.slice(2);
  const reset = args.includes("--reset");
  const prepareOnly = args.includes("--prepare-only");
  const portArg = args.find((a) => !a.startsWith("-"));
  const port = Number(portArg ?? 3001);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("请使用 1024 至 65535 之间的演示端口。");
  const base = "http://127.0.0.1:" + port;
  if (!prepareOnly) {
    await new Promise<void>((resolvePort, reject) => {
      const probe = createServer();
      probe.once("error", (error: NodeJS.ErrnoException) =>
        reject(
          error.code === "EADDRINUSE"
            ? new Error(
                "端口 " +
                  port +
                  " 已占用。演示库已启动时请打开 " +
                  base +
                  "；另建演示库可运行 npm run demo -- 3002。",
              )
            : error,
        ),
      );
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolvePort()));
    });
  }
  const root = process.env.GAMESHELF_DEMO_ROOT || ".data";
  const directory = resolve(root, "demo-" + port);
  mkdirSync(directory, { recursive: true });
  const database = resolve(directory, "presentation.db");
  if (reset) {
    if (existsSync(database) && statSync(database).size > 0) {
      copyFileSync(database, resolve(directory, "presentation.before-reset.db"));
    }
    for (const file of [database, database + "-wal", database + "-shm"])
      rmSync(file, { force: true });
  }
  closeSync(openSync(database, "a"));
  Object.assign(process.env, {
    DATABASE_URL: "file:" + database.replaceAll("\\", "/"),
    APP_URL: base,
    SECURE_COOKIE: "false",
    SETUP_TOKEN_FILE: resolve(directory, "setup-token"),
    NEXT_TELEMETRY_DISABLED: "1",
    STEAM_WEB_API_KEY: "",
    GEMINI_API_KEY: "",
    RAWG_API_KEY: "",
    STEAMGRIDDB_API_KEY: "",
    IGDB_CLIENT_ID: "",
    IGDB_CLIENT_SECRET: "",
    THEGAMESDB_API_KEY: "",
    SCREENSCRAPER_DEV_ID: "",
    SCREENSCRAPER_DEV_PASSWORD: "",
  });
  execFileSync(
    process.execPath,
    [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
    { stdio: "inherit", windowsHide: true },
  );
  const { db } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/auth");
  const { backupSchema, restoreBackup } = await import("../src/lib/backup");
  const loginFile = resolve(directory, "login.json");
  try {
    if (!existsSync(loginFile)) {
      if (await db.user.count())
        throw new Error("演示账号资料缺失。请选择另一个端口建立独立的演示库。");
      writeFileSync(
        loginFile,
        JSON.stringify(
          { username: "presenter", password: randomBytes(15).toString("base64url") },
          null,
          2,
        ),
        { flag: "wx", mode: 0o600 },
      );
    }
    const login = JSON.parse(readFileSync(loginFile, "utf8")) as {
      username: string;
      password: string;
    };
    if (!(await db.user.count()))
      await db.user.create({
        data: {
          id: "admin",
          username: login.username,
          passwordHash: await hashPassword(login.password),
        },
      });
    await restoreBackup(backupSchema.parse(demoBackup(base)), "admin");
  } finally {
    await db.$disconnect();
  }
  console.log(
    "发表演示库　" +
      base +
      "\n本机登录资料　" +
      loginFile +
      "\n免登录挑选演示　" +
      base +
      "/demo" +
      (reset ? "\n已重置为初始演示数据（旧库已备份至 presentation.before-reset.db）" : ""),
  );
  if (prepareOnly) return;
  const command = existsSync(".next/BUILD_ID") ? "start" : "dev";
  const server = spawn(
    process.execPath,
    [
      resolve("node_modules/next/dist/bin/next"),
      command,
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { stdio: "inherit", windowsHide: true },
  );
  process.once("SIGTERM", () => server.kill());
  process.once("SIGINT", () => server.kill());
  server.once("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  server.once("exit", (code) => {
    process.exitCode = code ?? 0;
  });
}
void main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
