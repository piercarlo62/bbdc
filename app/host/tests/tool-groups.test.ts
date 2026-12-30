import { describe, expect, it } from "vitest";
import { groupToolsForClient } from "../server/agent/tools/groups.js";

describe("tool groups", () => {
  it("puts one entry per server instead of one per tool", () => {
    const groups = groupToolsForClient([
      { name: "mcp__pw_click", description: "click", group: "playwright" },
      { name: "mcp__pw_type", description: "type", group: "playwright" },
      { name: "mcp__pw_fill", description: "fill", group: "playwright" },
      { name: "read_file", description: "read", group: "local" },
    ]);
    expect(groups).toHaveLength(2);
    const playwright = groups.find((group) => group.name === "playwright");
    expect(playwright?.tools).toEqual(["mcp__pw_click", "mcp__pw_fill", "mcp__pw_type"]);
    expect(playwright?.description).toBe("click");
  });

  it("keeps ungrouped tools together", () => {
    const groups = groupToolsForClient([
      { name: "grep", description: "search" },
      { name: "glob", description: "find" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe("Other tools");
    expect(groups[0].tools).toEqual(["glob", "grep"]);
  });
});
