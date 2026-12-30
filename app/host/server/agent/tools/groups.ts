/** A server's tools as the settings UI wants them: grouped, with the members spelled out. */
export interface ClientToolGroup {
  name: string;
  description: string | null;
  tools: string[];
}

/**
 * Group tools for the settings UI: an MCP server (or any tool group) becomes one entry holding all
 * of its tools, so Playwright shows up once instead of once per tool.
 */
export function groupToolsForClient(
  tools: Array<{ name: string; description: string; group?: string }>,
): ClientToolGroup[] {
  const groups = new Map<string, ClientToolGroup>();
  for (const tool of tools) {
    const name = tool.group?.trim() || "Other tools";
    const group = groups.get(name) ?? { name, description: null, tools: [] };
    group.tools.push(tool.name);
    if (!group.description && tool.description) group.description = tool.description;
    groups.set(name, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, tools: [...group.tools].sort() }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
