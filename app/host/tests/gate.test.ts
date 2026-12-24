import { describe, expect, it } from "vitest";
import path from "node:path";
import { classifyCommand } from "../server/agent/tools/shell.js";
import { decide, classifyName, blockedMention } from "../server/agent/gate.js";
import { resolveWorkspacePath, type ToolContext } from "../server/agent/tools/registry.js";
import { defaultConfig } from "../server/config.js";
import type { Logger } from "../server/logger.js";
import type { McvConfig } from "../server/types.js";

const logger = { info() {}, warn() {}, error() {}, raw() {}, tail() { return []; }, subscribe() { return () => {}; } } as unknown as Logger;

function ctx(workspace: string, blocked: string[] = []): ToolContext {
  const config: McvConfig = { ...defaultConfig(), workspaceRoot: workspace, blockedFolders: blocked };
  return { workspace, config, logger };
}

describe("shell classification", () => {
  it("treats read-only cmdlets as read-only", () => {
    expect(classifyCommand("Get-ChildItem -Recurse").readOnly).toBe(true);
    expect(classifyCommand("Get-Content package.json").readOnly).toBe(true);
    expect(classifyCommand("Select-String -Path a.ts -Pattern foo").readOnly).toBe(true);
    expect(classifyCommand("pwd").readOnly).toBe(true);
  });

  it("treats write cmdlets as writes", () => {
    expect(classifyCommand("Set-Content a.txt 'x'").readOnly).toBe(false);
    expect(classifyCommand("Remove-Item a.txt").readOnly).toBe(false);
    expect(classifyCommand("New-Item -ItemType Directory x").readOnly).toBe(false);
  });

  it("classifies git subcommands", () => {
    expect(classifyCommand("git status").readOnly).toBe(true);
    expect(classifyCommand("git log --oneline -5").readOnly).toBe(true);
    expect(classifyCommand("git commit -m 'x'").readOnly).toBe(false);
    expect(classifyCommand("git push").readOnly).toBe(false);
  });

  it("asks for unknown commands", () => {
    expect(classifyCommand("format-disk").readOnly).toBe(false);
    expect(classifyCommand("vim file.txt").readOnly).toBe(false);
  });

  it("catches file redirects", () => {
    expect(classifyCommand("Get-Content a.txt > b.txt").readOnly).toBe(false);
  });

  it("requires every pipeline segment to be read-only", () => {
    expect(classifyCommand("Get-Content a.txt | Set-Content b.txt").readOnly).toBe(false);
    expect(classifyCommand("Get-ChildItem | Select-Object -First 5").readOnly).toBe(true);
  });
});

describe("gate", () => {
  it("allows read-only in manual and plan", () => {
    expect(decide("manual", { readOnly: true, reason: "" }).action).toBe("allow");
    expect(decide("plan", { readOnly: true, reason: "" }).action).toBe("allow");
  });

  it("asks in manual and refuses in plan for writes", () => {
    expect(decide("manual", { readOnly: false, reason: "write" }).action).toBe("ask");
    expect(decide("plan", { readOnly: false, reason: "write" }).action).toBe("deny");
  });

  it("never asks in bypass", () => {
    expect(decide("bypass", { readOnly: false, reason: "write" }).action).toBe("allow");
  });

  it("classifies tool names", () => {
    expect(classifyName("read_file").readOnly).toBe(true);
    expect(classifyName("mcp__srv__tool").readOnly).toBe(false);
    expect(classifyName("mcp__srv__tool", true).readOnly).toBe(true);
  });
});

describe("workspace confinement", () => {
  it("resolves paths inside the workspace", () => {
    const result = resolveWorkspacePath("src/a.ts", ctx("C:/ws"));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.path).toBe(path.resolve("C:/ws/src/a.ts"));
  });

  it("refuses escapes", () => {
    expect(resolveWorkspacePath("../secret.txt", ctx("C:/ws")).ok).toBe(false);
    expect(resolveWorkspacePath("C:/other/file.txt", ctx("C:/ws")).ok).toBe(false);
  });

  it("refuses blocked folders in every mode", () => {
    const context = ctx("C:/ws", ["C:/ws/.ssh"]);
    const result = resolveWorkspacePath(".ssh/id_rsa", context);
    expect(result.ok).toBe(false);
  });

  it("detects blocked folder mentions in shell commands", () => {
    const context = ctx("C:/ws", ["C:/ws/.ssh"]);
    expect(blockedMention("cat C:/ws/.ssh/id_rsa", context)).toBe(path.resolve("C:/ws/.ssh"));
    expect(blockedMention("cat C:/ws/src/a.ts", context)).toBeNull();
  });
});
