import { randomBytes } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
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
  const option = (name: string) => {
    const arg = args.find((a) => a === "--" + name || a.startsWith("--" + name + "="));
    return arg === undefined ? undefined : arg.slice(name.length + 3);
  };
  const snapshot = option("snapshot");
  const restore = option("restore");
  const listSnapshots = args.includes("--list-snapshots");
  for (const name of [snapshot, restore])
    if (name && !/^[\w.-]{1,64}$/.test(name))
      throw new Error("快照名只能使用字母、数字、点、下划线和连字符。");
  if (restore === "") throw new Error("请指定要恢复的快照，例如 --restore=1215。");
  const portArg = args.find((a) => !a.startsWith("-"));
  const port = Number(portArg ?? 3001);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error("请使用 1024 至 65535 之间的演示端口。");
  const base = "http://127.0.0.1:" + port;
  const root = process.env.GAMESHELF_DEMO_ROOT || ".data";
  const directory = resolve(root, "demo-" + port);
  const snapshots = resolve(directory, "snapshots");
  if (listSnapshots) {
    const names = existsSync(snapshots) ? readdirSync(snapshots).sort() : [];
    if (!names.length)
      console.log("还没有快照。可运行 npm run demo -- --snapshot=名称 记录当前演示库。");
    for (const name of names) {
      const infoFile = resolve(snapshots, name, "snapshot.json");
      const info = existsSync(infoFile) ? JSON.parse(readFileSync(infoFile, "utf8")) : {};
      console.log(
        [name, info.createdAt ?? "", info.version ?? "", (info.commit ?? "").slice(0, 7)]
          .filter(Boolean)
          .join("　"),
      );
    }
    return;
  }
  if (restore && !existsSync(resolve(snapshots, restore, "presentation.db")))
    throw new Error("找不到快照 " + restore + "。可运行 npm run demo -- --list-snapshots 查看。");
  if (!prepareOnly && snapshot === undefined) {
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
  mkdirSync(directory, { recursive: true });
  const database = resolve(directory, "presentation.db");
  if (restore) {
    if (existsSync(database) && statSync(database).size > 0)
      copyFileSync(database, resolve(directory, "presentation.before-restore.db"));
    for (const file of [database, database + "-wal", database + "-shm"])
      rmSync(file, { force: true });
    copyFileSync(resolve(snapshots, restore, "presentation.db"), database);
  } else if (reset) {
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
  if (snapshot !== undefined) {
    const name =
      snapshot || new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const target = resolve(snapshots, name);
    if (existsSync(target)) throw new Error("快照 " + name + " 已存在，请换一个名称。");
    mkdirSync(target, { recursive: true });
    try {
      const file = resolve(target, "presentation.db").replaceAll("\\", "/");
      await db.$executeRawUnsafe("VACUUM INTO '" + file.replaceAll("'", "''") + "'");
    } finally {
      await db.$disconnect();
    }
    const git = (...gitArgs: string[]) => {
      try {
        return execFileSync("git", gitArgs, {
          encoding: "utf8",
          windowsHide: true,
          stdio: "pipe",
        }).trim();
      } catch {
        return null;
      }
    };
    const status = git("status", "--porcelain");
    writeFileSync(
      resolve(target, "snapshot.json"),
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          version: JSON.parse(readFileSync("package.json", "utf8")).version,
          commit: git("rev-parse", "HEAD"),
          uncommittedChanges: status === null ? null : status.length > 0,
        },
        null,
        2,
      ),
    );
    console.log(
      "已记录演示快照　" + target + "\n恢复时运行　npm run demo -- " + port + " --restore=" + name,
    );
    return;
  }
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
    // Seed once per database; later sample changes must not block an existing rehearsal library.
    if (!restore && !(await db.backupImport.count()))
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
      (reset ? "\n已重置为初始演示数据（旧库已备份至 presentation.before-reset.db）" : "") +
      (restore
        ? "\n已恢复快照 " + restore + "（恢复前的库已备份至 presentation.before-restore.db）"
        : ""),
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
