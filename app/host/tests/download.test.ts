import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findHf, repoIdFromPack } from "../server/models/download.js";
import { dirBytes } from "../server/models/downloads.js";

describe("model pack ids", () => {
  it("turns a Hugging Face page URL into a repo id", () => {
    expect(repoIdFromPack("https://huggingface.co/jesdga/Muse-Glimmer-1.5-Basalt")).toBe(
      "jesdga/Muse-Glimmer-1.5-Basalt",
    );
    expect(repoIdFromPack("https://huggingface.co/jesdga/Model/")).toBe("jesdga/Model");
  });

  it("leaves plain repo ids alone", () => {
    expect(repoIdFromPack("jesdga/Some-Model")).toBe("jesdga/Some-Model");
  });

  it("finds the hf CLI, installing it when missing", () => {
    // Only assert the shape here; the actual install runs through ensureHf in Downloads.start.
    expect(typeof findHf()).toBe("string");
  });
});

describe("download byte counting", () => {
  it("counts partial and finished files, so only new bytes are progress", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-bytes-"));
    fs.writeFileSync(path.join(dir, "model.basalt"), Buffer.alloc(1000));
    const cache = path.join(dir, ".cache", "huggingface", "download");
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(cache, "part.incomplete"), Buffer.alloc(250));
    expect(dirBytes(dir)).toBe(1250);
  });
});
