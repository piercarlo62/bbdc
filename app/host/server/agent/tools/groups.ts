export type ToolArea = "computer" | "web" | "together";

export interface ToolGroup {
  id: string;
  area: ToolArea;
  name: string;
  about: string;
  /** In Manual mode the gate asks before anything that changes state. */
  asks: boolean;
  /** Built-in tool names this switch covers. */
  tools: string[];
  /** False when this build has no such capability: the row shows as unavailable. */
  available: boolean;
  missing?: string;
}

/**
 * The switches in Settings → Tools, in plain words. Names and wording follow Strata's
 * tool screen so a person moving between the two apps finds the same things.
 */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "shell",
    area: "computer",
    name: "Run commands",
    about: "Lets the assistant run commands, for example to open a folder or start a program.",
    asks: true,
    available: true,
    tools: ["shell"],
  },
  {
    id: "files",
    area: "computer",
    name: "Read and change files",
    about: "Lets the assistant read, create and edit files in your chat folder.",
    asks: true,
    available: true,
    tools: ["read_file", "write_file", "edit_file", "list_files"],
  },
  {
    id: "find",
    area: "computer",
    name: "Find files and text",
    about: "Lets the assistant look for files by name and search inside them. It only reads.",
    asks: false,
    available: true,
    tools: ["glob", "grep"],
  },
  {
    id: "jobs",
    area: "computer",
    name: "Long-running jobs",
    about: "Lets the assistant start a slow command in the background and check on it later.",
    asks: true,
    available: false,
    missing: "Background jobs are not part of this build yet.",
    tools: [],
  },
  {
    id: "fetch",
    area: "web",
    name: "Open web pages",
    about: "Lets the assistant read a web page you point it to.",
    asks: true,
    available: true,
    tools: ["fetch_page"],
  },
  {
    id: "search",
    area: "web",
    name: "Search the web",
    about: "Lets the assistant search the web when it needs fresh information.",
    asks: true,
    available: true,
    tools: ["web_search"],
  },
  {
    id: "helpers",
    area: "together",
    name: "Helper assistants",
    about: "Lets the assistant start helpers that work on parts of a task at the same time.",
    asks: false,
    available: false,
    missing: "Helpers are not part of this build yet.",
    tools: [],
  },
  {
    id: "goals",
    area: "together",
    name: "Goals",
    about: "Lets you give a goal with /goal. The assistant keeps working until it is done.",
    asks: false,
    available: false,
    missing: "Goals are not part of this build yet.",
    tools: [],
  },
  {
    id: "questions",
    area: "together",
    name: "Questions for you",
    about: "Lets the assistant stop and ask you a question, with answers to pick from, when it needs your decision.",
    asks: false,
    available: false,
    missing: "Asking you mid-task is not part of this build yet.",
    tools: [],
  },
  {
    id: "todo",
    area: "together",
    name: "To-do list",
    about: "Lets the assistant keep a checklist while it works on a big task.",
    asks: false,
    available: false,
    missing: "A built-in checklist is not part of this build yet.",
    tools: [],
  },
  {
    id: "skills",
    area: "together",
    name: "Skills",
    about: "Lets the assistant use your saved skills when they fit the task.",
    asks: false,
    available: true,
    tools: [],
  },
  {
    id: "present",
    area: "together",
    name: "Show results",
    about: "Lets the assistant show a page or file in the preview next to the chat.",
    asks: false,
    available: true,
    tools: [],
  },
];

export function groupById(id: string): ToolGroup | undefined {
  return TOOL_GROUPS.find((group) => group.id === id);
}

/** Tool names covered by the switched-off groups. */
export function toolsInGroups(off: string[]): Set<string> {
  const gone = new Set<string>();
  for (const group of TOOL_GROUPS) {
    if (!off.includes(group.id)) continue;
    for (const tool of group.tools) gone.add(tool);
  }
  return gone;
}
