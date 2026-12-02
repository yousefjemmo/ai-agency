// Private file storage (photos, PDFs, previews). Files live under FILES_DIR and
// are only served to the logged-in owner through /api/files.
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTOS_PER_PROJECT = 15;

export function filesDir() {
  return path.resolve(process.env.FILES_DIR || "./data/files");
}

/** Resolves a stored relative path, refusing anything outside FILES_DIR. */
export function resolveStored(rel: string): string {
  const root = filesDir();
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error("Invalid file path");
  return full;
}

export async function writeStored(rel: string, data: Buffer | string) {
  const full = resolveStored(rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
  return rel;
}

export async function readStored(rel: string) {
  return readFile(resolveStored(rel));
}

export async function deleteStored(rel: string) {
  await unlink(resolveStored(rel)).catch(() => {});
}

export type ImageInfo = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: string; width: number | null; height: number | null };

/** Detects the real image type from the file's first bytes (not from its name) and reads its size. */
export function inspectImage(buf: Buffer): ImageInfo | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { mime: "image/png", ext: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { mime: "image/jpeg", ext: "jpg", height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
    return { mime: "image/jpeg", ext: "jpg", width: null, height: null };
  }
  if (buf.length > 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    let width: number | null = null, height: number | null = null;
    if (chunk === "VP8X") { width = 1 + buf.readUIntLE(24, 3); height = 1 + buf.readUIntLE(27, 3); }
    else if (chunk === "VP8 ") { width = buf.readUInt16LE(26) & 0x3fff; height = buf.readUInt16LE(28) & 0x3fff; }
    else if (chunk === "VP8L") { const b = buf.readUInt32LE(21); width = (b & 0x3fff) + 1; height = ((b >> 14) & 0x3fff) + 1; }
    return { mime: "image/webp", ext: "webp", width, height };
  }
  return null;
}

export function newPhotoPath(projectId: string, ext: string) {
  return `projects/${projectId}/photos/${randomUUID()}.${ext}`;
}

export const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", html: "text/plain; charset=utf-8",
};
