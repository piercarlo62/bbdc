import { describe, expect, it } from "vitest";
import type { McpHub } from "../server/agent/mcp/hub.js";
import { createToolRegistry } from "../server/agent/tools/index.js";
import { defaultConfig } from "../server/config.js";

function hubWith(server: string, tool: string): McpHub {
  return {
    listTools: () => [
      {
        qualified: `mcp__${server}__${tool}`,
        server,
        tool,
        description: `${tool} on ${server}`,
        parameters: { type: "object", properties: {} },
      },
    ],
  } as unknown as McpHub;
}

describe("Settings → Tools switches", () => {
  it("switches off a whole group of built-in tools", () => {
    const registry = createToolRegistry({ ...defaultConfig(), toolGroupsOff: ["shell", "search"] });
    const names = registry.list().map((tool) => tool.name);
    expect(names).not.toContain("shell");
    expect(names).not.toContain("web_search");
    expect(names).toContain("read_file");
    expect(names).toContain("write_file");
    expect(names).toContain("glob");
    expect(names).toContain("grep");
    expect(names).toContain("fetch_page");
  });

  it("hides browser MCP servers when the browser switch is off", () => {
    const config = { ...defaultConfig(), browser: { enabled: false } };
    const registry = createToolRegistry(config, undefined, hubWith("Playwright", "browser_navigate"));
    expect(registry.list().map((tool) => tool.name)).not.toContain("mcp__Playwright__browser_navigate");
  });

  it("keeps browser MCP servers when the browser switch is on", () => {
    const config = { ...defaultConfig(), browser: { enabled: true } };
    const registry = createToolRegistry(config, undefined, hubWith("Playwright", "browser_navigate"));
    expect(registry.list().map((tool) => tool.name)).toContain("mcp__Playwright__browser_navigate");
  });
});
