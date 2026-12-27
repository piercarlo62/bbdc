import { describe, expect, it } from "vitest";
import { PROCESS_KILL_REFUSAL, refusesProcessKill } from "../server/agent/tools/shell.js";
import { runProcess } from "../server/agent/tools/process.js";

describe("process-kill guard", () => {
  it("refuses stopping python by name (the exact crash that killed Basalt)", () => {
    const command =
      "Get-Process python -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq '' } | Stop-Process -Force";
    expect(refusesProcessKill(command)).toBe(true);
  });

  it("refuses taskkill /IM and bare pkill", () => {
    expect(refusesProcessKill("taskkill /F /IM python.exe")).toBe(true);
    expect(refusesProcessKill("pkill -f node")).toBe(true);
    expect(refusesProcessKill("killall basalt")).toBe(true);
  });

  it("refuses a kill with no target at all", () => {
    expect(refusesProcessKill("Get-Process | Stop-Process")).toBe(true);
  });

  it("allows killing an exact PID", () => {
    expect(refusesProcessKill("Stop-Process -Id 8765")).toBe(false);
    expect(refusesProcessKill("taskkill /PID 8765")).toBe(false);
    expect(refusesProcessKill("kill 8765")).toBe(false);
  });

  it("leaves ordinary commands alone", () => {
    expect(refusesProcessKill("Get-Process python")).toBe(false);
    expect(refusesProcessKill("python -m http.server 8791")).toBe(false);
    expect(refusesProcessKill("netstat -ano | Select-String ':8791'")).toBe(false);
  });

  it("explains itself", () => {
    expect(PROCESS_KILL_REFUSAL).toContain("exact PID");
  });
});

describe("live command output", () => {
  it("streams chunks while the command runs, not only at the end", async () => {
    const chunks: string[] = [];
    const result = await runProcess(
      process.execPath,
      ["-e", "process.stdout.write('a'); setTimeout(function(){ process.stdout.write('b'); }, 60);"],
      { onOutput: (chunk) => chunks.push(chunk), timeoutMs: 10_000 },
    );
    expect(chunks.join("")).toContain("a");
    expect(chunks.join("")).toContain("b");
    expect(result.stdout).toBe("ab");
  }, 20_000);
});
