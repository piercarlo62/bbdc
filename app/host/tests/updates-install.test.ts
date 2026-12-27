import { describe, expect, it } from "vitest";
import { installerAsset, isNewerVersion } from "../server/updates.js";

const asset = (name: string) => ({ name, url: `https://example.invalid/${name}` });

describe("BBDC release installer", () => {
  it("prefers the NSIS setup over the other assets", () => {
    const chosen = installerAsset([
      asset("BBDC_0.1.2_x64_en-US.msi"),
      asset("BBDC-0.1.2-setup.ps1"),
      asset("BBDC_0.1.2_x64-setup.exe"),
    ]);
    expect(chosen?.kind).toBe("nsis");
    expect(chosen?.asset.name).toBe("BBDC_0.1.2_x64-setup.exe");
  });

  it("falls back to the MSI, then the single-file script", () => {
    expect(installerAsset([asset("BBDC_0.1.2_x64_en-US.msi")])?.kind).toBe("msi");
    expect(installerAsset([asset("BBDC-0.1.2-setup.ps1")])?.kind).toBe("ps1");
  });

  it("finds nothing when the release has no Windows installer", () => {
    expect(installerAsset([asset("source.zip"), asset("notes.md")])).toBeNull();
  });
});

describe("BBDC version comparison", () => {
  it("offers an update only for a strictly newer release", () => {
    expect(isNewerVersion("0.1.2", "0.1.1")).toBe(true);
    expect(isNewerVersion("0.1.1", "0.1.2")).toBe(false);
    expect(isNewerVersion("0.1.2", "0.1.2")).toBe(false);
    expect(isNewerVersion("v0.2.0", "0.1.9")).toBe(true);
  });
});
