export type ToolArea = "computer" | "web" | "together";

export interface ToolGroup {
  id: string;
  area: ToolArea;
  name: string;
  about: string;
  asks: boolean;
  available: boolean;
  missing?: string;
}

/** Mirror of server/agent/tools/groups.ts — keep the two in step. */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "shell",
    area: "computer",
    name: "Run commands",
    about: "Lets the assistant run commands, for example to open a folder or start a program.",
    asks: true,
    available: true,
  },
  {
    id: "files",
    area: "computer",
    name: "Read and change files",
    about: "Lets the assistant read, create and edit files in your chat folder.",
    asks: true,
    available: true,
  },
  {
    id: "find",
    area: "computer",
    name: "Find files and text",
    about: "Lets the assistant look for files by name and search inside them. It only reads.",
    asks: false,
    available: true,
  },
  {
    id: "jobs",
    area: "computer",
    name: "Long-running jobs",
    about: "Lets the assistant start a slow command in the background and check on it later.",
    asks: true,
    available: false,
    missing: "Background jobs are not part of this build yet.",
  },
  {
    id: "fetch",
    area: "web",
    name: "Open web pages",
    about: "Lets the assistant read a web page you point it to.",
    asks: true,
    available: true,
  },
  {
    id: "search",
    area: "web",
    name: "Search the web",
    about: "Lets the assistant search the web when it needs fresh information.",
    asks: true,
    available: true,
  },
  {
    id: "helpers",
    area: "together",
    name: "Helper assistants",
    about: "Lets the assistant start helpers that work on parts of a task at the same time.",
    asks: false,
    available: false,
    missing: "Helpers are not part of this build yet.",
  },
  {
    id: "goals",
    area: "together",
    name: "Goals",
    about: "Lets you give a goal with /goal. The assistant keeps working until it is done.",
    asks: false,
    available: false,
    missing: "Goals are not part of this build yet.",
  },
  {
    id: "questions",
    area: "together",
    name: "Questions for you",
    about: "Lets the assistant stop and ask you a question, with answers to pick from, when it needs your decision.",
    asks: false,
    available: false,
    missing: "Asking you mid-task is not part of this build yet.",
  },
  {
    id: "todo",
    area: "together",
    name: "To-do list",
    about: "Lets the assistant keep a checklist while it works on a big task.",
    asks: false,
    available: false,
    missing: "A built-in checklist is not part of this build yet.",
  },
  {
    id: "skills",
    area: "together",
    name: "Skills",
    about: "Lets the assistant use your saved skills when they fit the task.",
    asks: false,
    available: true,
  },
  {
    id: "present",
    area: "together",
    name: "Show results",
    about: "Lets the assistant show a page or file in the preview next to the chat.",
    asks: false,
    available: true,
  },
];

export const AREAS: { id: ToolArea; title: string }[] = [
  { id: "computer", title: "On this computer" },
  { id: "web", title: "On the web" },
  { id: "together", title: "Working on bigger jobs" },
];
