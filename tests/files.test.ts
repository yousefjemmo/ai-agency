import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspectImage, resolveStored } from "@/lib/files";
import { planSlices } from "@/agents/render";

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

describe("PDF page slicing", () => {
  it("cuts where a section ends, and falls back to a hard cut when no section ends in range", () => {
    // Breaks at 1800 fits page 1; nothing ends between 2700 and 3800, so page 2 is cut at 3800.
    expect(planSlices(5000, 2000, [900, 1800, 2600, 3900, 4500])).toEqual([[0, 1800], [1800, 3800], [3800, 5000]]);
  });
  it("handles a short page and no breaks", () => {
    expect(planSlices(1200, 2000)).toEqual([[0, 1200]]);
    expect(planSlices(4100, 2000)).toEqual([[0, 2000], [2000, 4000], [4000, 4100]]);
  });
});
