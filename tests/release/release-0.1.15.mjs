// Docker acceptance for 0.1.15: upgrade a real 0.1.14 volume to the candidate image,
// check data, sessions, the 0-10 rating migration, backup v6 and the new journal,
// wishlist, CSV and blog-import endpoints, then confirm rollback data is untouched by
// restoring the pre-upgrade volume snapshot into the old image.
// Requires Docker; uses its own labelled volumes and never touches personal data.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const version = "0.1.15";
const previous = "0.1.14";
const candidate = process.env.GAMESHELF_RELEASE_IMAGE ?? `jyh9521/gameshelf:${version}`;
const old = `jyh9521/gameshelf:${previous}`;
const run = randomBytes(4).toString("hex");
const label = `gameshelf.qa=release-${version}`;
const volume = `gameshelf-qa-${version}-${run}`;
const snapshot = `${volume}-snapshot`;
const token = randomBytes(24).toString("hex");
let checks = 0;

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function start(name, image, vol) {
  docker(
    "run",
    "-d",
    "--pull",
    "never",
    "--name",
    name,
    "--label",
    label,
    "-p",
    "127.0.0.1::3000",
    "-e",
    "PUID=99",
    "-e",
    "PGID=100",
    "-e",
    `SETUP_TOKEN=${token}`,
    "--mount",
    `type=volume,source=${vol},target=/data`,
    image,
  );
  const port = docker("port", name, "3000/tcp").split("\n")[0].split(":").pop();
  return `http://127.0.0.1:${port}`;
}

async function ready(base) {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {}
    await sleep(1000);
  }
  throw new Error(`container at ${base} did not become healthy`);
}

function client(base) {
  let session = "";
  const call = async function (path, method = "GET", data, expected = 200) {
    const r = await fetch(`${base}/api/${path}`, {
      method,
      headers: {
        ...(session ? { cookie: session } : {}),
        "x-gameshelf-request": "1",
        ...(data === undefined ? {} : { "content-type": "application/json" }),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const value = await r.json();
    assert.equal(r.status, expected, `${method} ${path}: ${JSON.stringify(value)}`);
    checks++;
    const c = r.headers.get("set-cookie");
    if (c) session = c.split(";")[0];
    return value;
  };
  call.session = () => session;
  return call;
}

function stop(name) {
  try {
    docker("rm", "-f", name);
  } catch {}
}

const credentials = { username: "qa", password: "release-password-12345" };
const game = {
  title: "QA 星海回声",
  originalTitle: "QA Starfield Echo",
  localizedTitle: "",
  developer: "QA Studio",
  publisher: "QA Publisher",
  genre: "Adventure",
  description: "发布验收样本",
  coverUrl: "",
  status: "PLAYING",
  rating: 5,
  favorite: true,
  memo: "升级前备注",
  ownership: {
    platformId: "PC",
    storeId: "STEAM",
    mediaType: "DIGITAL",
    acquisitionType: "PURCHASE",
    accessStatus: "ACTIVE",
    manualTotalOverride: 7200,
    manualExtraSeconds: 0,
    releaseDate: "2024",
    region: "",
    edition: "Standard",
  },
};

try {
  docker("image", "inspect", candidate);
  docker("pull", old);
  docker("volume", "create", "--label", label, volume);
  docker("volume", "create", "--label", label, snapshot);

  // Baseline on the published image.
  const baseName = `gameshelf-qa-base-${run}`;
  let base = start(baseName, old, volume);
  await ready(base);
  let call = client(base);
  await call(
    "auth/setup",
    "POST",
    { ...credentials, passwordConfirm: credentials.password, setupToken: token },
    201,
  );
  const created = await call("games", "POST", game, 201);
  const before = await call("backup");
  assert.equal(before.schema_version, 5);
  docker("stop", baseName);
  stop(baseName);

  // Stopped-database snapshot for rollback.
  docker(
    "run",
    "--rm",
    "--mount",
    `type=volume,source=${volume},target=/from`,
    "--mount",
    `type=volume,source=${snapshot},target=/to`,
    "--entrypoint",
    "sh",
    old,
    "-c",
    "cp -a /from/. /to/",
  );

  // Upgrade to the candidate on the same volume.
  const nextName = `gameshelf-qa-next-${run}`;
  base = start(nextName, candidate, volume);
  await ready(base);
  call = client(base);
  await call("auth/login", "POST", credentials);
  const list = await call("games");
  assert.equal(list.total, 1);
  const detail = await call(`games/${created.id}`);
  assert.equal(detail.title, game.title);
  assert.equal(detail.profiles[0].memo, game.memo);
  // 1-5 stars become the 0-10 score; old data gains no timeline events.
  assert.equal(detail.profiles[0].rating, 10);
  assert.equal(detail.profiles[0].wishlist, false);
  assert.equal(detail.profiles[0].hltbMain, null);
  const after = await call("backup");
  assert.equal(after.schema_version, 6);
  assert.equal(after.games.length, before.games.length);
  assert.deepEqual(after.playEvents, []);
  assert.equal(after.items[0].priceMinor, null);
  await call("overview");
  await call("play-queue");
  await call("collections");
  await call("journal");
  assert.deepEqual(await call("wishlist"), []);
  const dossier = [
    "---",
    "title: QA 博客档案",
    "status: [已通关]",
    "gameMetadata:",
    "  selectedPlatforms: [PlayStation 5]",
    "personalRating: 8.5",
    "hltb:",
    "  url: https://howlongtobeat.com/game/1",
    "  snapshot: { main: 10.5 }",
    "events:",
    "  - { date: 2026-01-02, title: 开始游戏 }",
    "  - { date: 2026-02-03, title: 通关游戏, note: 验收心得 }",
    "---",
    "",
  ].join("\n");
  const files = { files: [{ name: "qa.md", text: dossier }] };
  const preview = await call("import/blog/preview", "POST", files);
  assert.equal(preview[0].duplicate, null);
  assert.deepEqual(await call("import/blog", "POST", files), {
    created: 1,
    skipped: 0,
    failed: [],
  });
  assert.equal((await call("import/blog", "POST", files)).skipped, 1);
  const journal = await call("journal");
  assert.ok(journal.events.some((e) => e.kind === "FINISH" && e.date === "2026-02-03"));
  const imported = (await call("games?q=" + encodeURIComponent("QA 博客档案"))).items[0];
  assert.equal(imported.profiles[0].rating, 8.5);
  assert.equal(imported.profiles[0].hltbMain, 10.5);
  const csv = await fetch(`${base}/api/backup/csv`, { headers: { cookie: call.session() } });
  assert.equal(csv.status, 200);
  assert.ok((await csv.text()).includes("QA 博客档案"));
  checks++;
  const demo = await fetch(`${base}/demo`);
  assert.equal(demo.status, 200);
  checks++;
  docker("stop", nextName);
  stop(nextName);

  // Rollback: old image on the untouched snapshot still serves the original data.
  const rollName = `gameshelf-qa-rollback-${run}`;
  base = start(rollName, old, snapshot);
  await ready(base);
  call = client(base);
  await call("auth/login", "POST", credentials);
  const restored = await call("backup");
  assert.equal(restored.schema_version, 5);
  assert.deepEqual(
    restored.games.map((g) => g.title),
    before.games.map((g) => g.title),
  );
  stop(rollName);

  console.log(
    `RELEASE PASS ${previous} -> ${version} image=${candidate} upgrade=data,session rating=0-10 v6=events,prices,hltb features=journal,wishlist,blog-import,csv,demo rollback=snapshot-v5 checks=${checks}`,
  );
} finally {
  for (const name of docker("ps", "-aq", "--filter", `label=${label}`).split("\n").filter(Boolean))
    stop(name);
  for (const v of [volume, snapshot]) {
    try {
      docker("volume", "rm", v);
    } catch {}
  }
}
