import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { avformatVersions, probeFfmpeg } from "../server/ffmpeg.js";

describe("FFmpeg libraries for Basalt video", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-ffmpeg-"));

  it("recognises the avformat versions Basalt probes", () => {
    for (const name of ["avformat-60.dll", "avformat-62.dll", "avformat-63.dll", "avutil-59.dll"]) {
      fs.writeFileSync(path.join(dir, name), "stub");
    }
    expect(avformatVersions(dir)).toEqual([60, 62, 63]);
  });

  it("ignores versions Basalt does not look for", () => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-ffmpeg-old-"));
    fs.writeFileSync(path.join(other, "avformat-59.dll"), "stub");
    expect(avformatVersions(other)).toEqual([]);
  });

  it("reports ready only when the libraries sit next to basalt.exe", () => {
    const withDlls = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-ffmpeg-bin-"));
    fs.writeFileSync(path.join(withDlls, "avformat-63.dll"), "stub");
    expect(probeFfmpeg(withDlls).ready).toBe(true);

    const without = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-ffmpeg-empty-"));
    expect(probeFfmpeg(without).ready).toBe(false);
  });
});
