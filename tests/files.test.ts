import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspectImage, resolveStored } from "@/lib/files";

const PNG_1PX = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

describe("photo checks", () => {
  it("detects real image types from their bytes, not the file name", () => {
    expect(inspectImage(PNG_1PX)).toMatchObject({ mime: "image/png", width: 1, height: 1 });
    expect(inspectImage(Buffer.from("<html>not an image</html>"))).toBeNull();
    expect(inspectImage(Buffer.from("%PDF-1.7 fake"))).toBeNull();
  });

  it("reads JPEG dimensions", () => {
    // Minimal JPEG header: SOI, APP0, SOF0 with height 480 and width 640.
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    ]);
    expect(inspectImage(jpeg)).toMatchObject({ mime: "image/jpeg", width: 640, height: 480 });
  });

  it("refuses paths outside the storage folder", () => {
    process.env.FILES_DIR = mkdtempSync(path.join(tmpdir(), "files-"));
    expect(() => resolveStored("../../etc/passwd")).toThrow(/Invalid/);
    expect(() => resolveStored("/etc/passwd")).toThrow(/Invalid/);
    expect(resolveStored("projects/x/photo.jpg")).toContain(process.env.FILES_DIR);
  });
});
