import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { environmentIsCurrent, venvPython } from "../server/basalt/environment.js";

function folder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mcv-env-"));
}

function makeEnvironment(root: string, venvOlderThanLock: boolean): void {
  const venv = path.join(root, ".venv");
  const python =
    process.platform === "win32" ? path.join(venv, "Scripts", "python.exe") : path.join(venv, "bin", "python");
  fs.mkdirSync(path.dirname(python), { recursive: true });
  fs.writeFileSync(python, "", "utf8");
  fs.writeFileSync(path.join(root, "uv.lock"), "version = 1\n", "utf8");
  fs.writeFileSync(path.join(venv, "pyvenv.cfg"), "home = .\n", "utf8");
  const lock = fs.statSync(path.join(root, "uv.lock")).mtime;
  const marker = path.join(venv, "pyvenv.cfg");
  const at = venvOlderThanLock ? new Date(lock.getTime() - 60_000) : new Date(lock.getTime() + 60_000);
  fs.utimesSync(marker, at, at);
}

describe("Basalt Python environment", () => {
  it("finds the managed interpreter", () => {
    const root = folder();
    expect(venvPython(root)).toBeNull();
    makeEnvironment(root, false);
    expect(venvPython(root)).not.toBeNull();
  });

  it("is current only when the venv was built from the lockfile the folder holds", () => {
    const fresh = folder();
    makeEnvironment(fresh, false);
    expect(environmentIsCurrent(fresh)).toBe(true);

    const stale = folder();
    makeEnvironment(stale, true);
    expect(environmentIsCurrent(stale)).toBe(false);

    expect(environmentIsCurrent(folder())).toBe(false);
  });
});
