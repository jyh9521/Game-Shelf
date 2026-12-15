import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  gameInput,
  date,
  effectiveSeconds,
  playDates,
  parsePrice,
  formatPrice,
} from "../../src/lib/domain";
import { hashPassword, verifyPassword } from "../../src/lib/auth";
import { csvCell, csvLine } from "../../src/lib/csv-export";
import { backupSchema, validateReferences } from "../../src/lib/backup";
test("中文、日文、全角英文检索规范化", () => {
  assert.equal(normalize("  ＳＴＥＡＭ  Game  "), "steam game");
  assert.equal(normalize("西风狂诗曲"), "西风狂诗曲");
  assert.equal(normalize("ゼルダ"), "ゼルダ");
});
test("时长覆盖不是叠加，未知不变成零", () => {
  assert.equal(
    effectiveSeconds({
      sourceTotalSeconds: 85 * 3600,
      manualTotalOverride: 100 * 3600,
      manualExtraSeconds: 0,
    }),
    100 * 3600,
  );
  assert.equal(
    effectiveSeconds({
      sourceTotalSeconds: null,
      manualTotalOverride: null,
      manualExtraSeconds: 3600,
    }),
    null,
  );
  assert.equal(
    effectiveSeconds({ sourceTotalSeconds: 0, manualTotalOverride: null, manualExtraSeconds: 0 }),
    0,
  );
});
test("评分、标题及日期校验", () => {
  assert.equal(gameInput.safeParse({ title: "" }).success, false);
  assert.equal(gameInput.safeParse({ title: "Test", rating: 0 }).success, false);
  for (const v of ["2024", "2024-02", "2024-02-29", ""])
    assert.equal(date.safeParse(v).success, true, v);
  for (const v of ["2023-02-29", "2024-13", "2024-04-31", "tomorrow"])
    assert.equal(date.safeParse(v).success, false, v);
});
test("密码散列带随机盐并验证错误密码", async () => {
  const a = await hashPassword("long test password"),
    b = await hashPassword("long test password");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("long test password", a), true);
  assert.equal(await verifyPassword("wrong password", a), false);
});
test("版本化备份拒绝未知字段、未知版本和悬空引用", () => {
  const base = {
    format: "gameshelf",
    schema_version: 1,
    exportedAt: new Date().toISOString(),
    platforms: [],
    stores: [],
    games: [],
    releases: [],
    editions: [],
    items: [],
    contents: [],
    profiles: [],
  };
  assert.equal(backupSchema.safeParse(base).success, true);
  assert.equal(backupSchema.safeParse({ ...base, schema_version: 4 }).success, false);
  assert.equal(backupSchema.safeParse({ ...base, passwordHash: "secret" }).success, false);
  const b = backupSchema.parse({
    ...base,
    releases: [{ id: "r", gameId: "missing", platformId: "PC", releaseDate: "", region: "" }],
  });
  assert.throws(() => validateReferences(b), /悬空引用/);
});

test("play dates fill only on a status change and prices use currency minor units", () => {
  const empty = { startedAt: "", finishedAt: "" };
  assert.deepEqual(playDates("UNPLAYED", "PLAYING", empty, "2026-12-15"), {
    startedAt: "2026-12-15",
    finishedAt: "",
  });
  assert.deepEqual(
    playDates("PLAYING", "CLEARED", { startedAt: "2026-11", finishedAt: "" }, "2026-12-15"),
    { startedAt: "2026-11", finishedAt: "2026-12-15" },
  );
  const input = { ...empty, title: "x" };
  assert.deepEqual(playDates("CLEARED", "CLEARED", input, "2026-12-15"), empty);
  assert.deepEqual(playDates(null, "BACKLOG", empty, "2026-12-15"), empty);
  assert.equal(parsePrice("59.9", "CNY"), 5990);
  assert.equal(parsePrice("7980", "JPY"), 7980);
  assert.equal(parsePrice("", "USD"), null);
  assert.throws(() => parsePrice("1.5", "JPY"));
  assert.throws(() => parsePrice("1.999", "USD"));
  assert.equal(formatPrice(5990, "CNY"), "CNY 59.90");
  assert.equal(formatPrice(7980, "JPY"), "JPY 7980");
});

test("CSV cells quote separators and neutralise spreadsheet formulas", () => {
  assert.equal(csvLine(["a,b", 'say "hi"', null, 3]), '"a,b","say ""hi""",,3');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("-1"), "'-1");
  assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
});
