import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { catalogWithStatus, readCatalog, scanDownloads } from "../server/models/catalog.js";
import { defaultConfig } from "../server/config.js";

describe("model catalog", () => {
  it("reads Basalt's models.json and marks downloaded packs", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-cat-"));
    fs.mkdirSync(path.join(root, "docs", "models"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "docs", "models", "models.json"),
      JSON.stringify({
        models: [
          { id: "Qwen4-35B-A3B", name: "Qwen4 35B A3B", type: "moe", maxContext: 1048576, input: ["text"], maxGpus: 1, expertsInRam: true, pack: "jesdga/Qwen4-35B-A3B-Basalt", guide: null },
          { id: "Gemma-4-31B", name: "Gemma 4 31B", type: "dense", maxContext: 262144, input: ["text"], maxGpus: 1, expertsInRam: false, pack: null, guide: null },
        ],
      }),
      "utf8",
    );
    const modelsFolder = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-models-"));
    fs.writeFileSync(path.join(modelsFolder, "Qwen4-35B-A3B.basalt"), "dummy");
    const config = { ...defaultConfig(), basaltRoot: root, modelsFolder };
    const catalog = catalogWithStatus(config);
    expect(catalog).toHaveLength(2);
    const qwen = catalog.find((entry) => entry.id === "Qwen4-35B-A3B");
    expect(qwen?.downloaded).toBe(true);
    expect(qwen?.file).toBe(path.join(modelsFolder, "Qwen4-35B-A3B.basalt"));
    expect(catalog.find((entry) => entry.id === "Gemma-4-31B")?.downloaded).toBe(false);
    expect(readCatalog(root)).toHaveLength(2);
    expect(scanDownloads(modelsFolder).get("Qwen4-35B-A3B")).toBe(path.join(modelsFolder, "Qwen4-35B-A3B.basalt"));
  });
});
