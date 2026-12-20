import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { db } from "./db";
import { localMedia } from "./domain";

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

/** Uploaded images live next to the SQLite file (/data/uploads in Docker). */
export function mediaRoot() {
  if (process.env.UPLOAD_DIR) return resolve(process.env.UPLOAD_DIR);
  const url = process.env.DATABASE_URL ?? "";
  return url.startsWith("file:/")
    ? join(dirname(url.slice(5)), "uploads")
    : resolve(".data/uploads");
}

const types = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
type Ext = keyof typeof types;

/** Detects the image type from the file header; the declared type is not trusted. */
export function sniffImage(b: Uint8Array): Ext | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((v, k) => b[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

const userDir = (userId: string) => join(mediaRoot(), userId.replace(/[^\w-]/g, "_"));

export async function saveMedia(userId: string, bytes: Uint8Array) {
  const ext = sniffImage(bytes);
  if (!ext) return null;
  const name = `${randomUUID()}.${ext}`;
  await mkdir(userDir(userId), { recursive: true });
  await writeFile(join(userDir(userId), name), bytes, { flag: "wx" });
  return `/api/media/${name}`;
}

export async function readMedia(userId: string, name: string) {
  if (!localMedia.test(`/api/media/${name}`)) return null;
  try {
    const data = await readFile(join(userDir(userId), name));
    return { data, type: types[name.split(".").pop() as Ext] };
  } catch {
    return null;
  }
}

/** Deletes uploaded files that no cover or screenshot of the user still points to. */
export async function removeUnused(userId: string, urls: string[]) {
  for (const url of new Set(urls.filter((u) => localMedia.test(u)))) {
    const used = await db.userGameProfile.count({
      where: {
        userId,
        OR: [{ screenshotsJson: { contains: url } }, { metadata: { coverUrl: url } }],
      },
    });
    if (!used) await unlink(join(userDir(userId), url.split("/").pop()!)).catch(() => {});
  }
}
