import test from "node:test";
import assert from "node:assert/strict";
import { gameInput, parseList, showcaseInput } from "../../src/lib/domain";
import { sniffImage } from "../../src/lib/media";

const local = "/api/media/0b9f3c1e-2f7a-4c1d-9a51-5b8c2d7e4f60.png";

test("showcase accepts remote and uploaded images, rejects other schemes", () => {
  const ok = showcaseInput.parse({
    screenshots: [{ url: "https://example.com/a.jpg" }, { url: local, caption: "Boss" }],
    storeLinks: [{ name: "Steam", url: "https://store.steampowered.com/app/1/" }],
    availability: "delisted",
  });
  assert.deepEqual(ok.screenshots[0], { url: "https://example.com/a.jpg", caption: "" });
  assert.equal(ok.storeLinks[0].region, "");
  for (const bad of [
    { screenshots: [{ url: "javascript:alert(1)" }], storeLinks: [], availability: "" },
    { screenshots: [{ url: "/api/media/../x.png" }], storeLinks: [], availability: "" },
    { screenshots: [], storeLinks: [{ name: "x", url: "data:text/html,1" }], availability: "" },
    { screenshots: [], storeLinks: [], availability: "sold-out" },
  ])
    assert.equal(showcaseInput.safeParse(bad).success, false);
  assert.equal(gameInput.parse({ title: "x", coverUrl: local }).coverUrl, local);
  assert.equal(gameInput.safeParse({ title: "x", coverUrl: "/etc/passwd" }).success, false);
  assert.deepEqual(parseList("not json"), []);
});

test("uploads are typed by their header, not by name", () => {
  assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), "png");
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(sniffImage(Buffer.from("RIFF0000WEBPVP8 ")), "webp");
  assert.equal(sniffImage(Buffer.from("GIF89a")), "gif");
  assert.equal(sniffImage(Buffer.from("<svg onload=alert(1)>")), null);
});
