import { describe, expect, it } from "vitest";
import { basaltConfigObject } from "../server/basalt/configWriter.js";
import { defaultConfig } from "../server/config.js";
import type { McvConfig } from "../server/types.js";

function configWith(model: Partial<McvConfig["models"][number]>): McvConfig {
  return {
    ...defaultConfig(),
    models: [
      {
        model: "E:/BasaltModels/Mistral-5-Nano-Preview-MXFP4.basalt",
        alias: "Mistral 5 Nano",
        gpu: "0",
        kv: "",
        maxContext: 131_072,
        vision: "",
        pleIo: "",
        mmapExperts: false,
        ...model,
      },
    ],
  };
}

describe("the config handed to Basalt", () => {
  it("leaves kv and ple-io out when they are not chosen", () => {
    const entry = basaltConfigObject(configWith({})).models[0];
    expect(entry).not.toHaveProperty("kv");
    expect(entry).not.toHaveProperty("ple-io");
  });

  it("keeps the n-gram table in RAM for the models that have one", () => {
    const entry = basaltConfigObject(
      configWith({ model: "E:/BasaltModels/Qwen4-35B-A3B-NVFP4.basalt" }),
    ).models[0];
    expect(entry["ple-io"]).toBe("ram");
  });

  it("writes them when a value is chosen", () => {
    const entry = basaltConfigObject(configWith({ kv: "int8", pleIo: "ram" })).models[0];
    expect(entry.kv).toBe("int8");
    expect(entry["ple-io"]).toBe("ram");
  });
});
