import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { CustomToolEditor } from "../src/components/CustomToolEditor";
import { FileCard } from "../src/components/FileCard";
import { NativeMcpEditor } from "../src/components/NativeMcpEditor";
import { PreviewPanel } from "../src/components/PreviewPanel";
import { Composer } from "../src/components/Composer";
import { ResponseSettings } from "../src/components/ResponseSettings";
import { ToolsSettings } from "../src/components/ToolsSettings";
import { defaultConfig } from "../server/config";
import { Markdown } from "../src/lib/markdown";
import { ChatView } from "../src/components/ChatView";
import type { Chat, CustomToolConfig, Deliverable, McpServerConfig, McpStatus, PreviewArtifact } from "../src/types";

const file: Deliverable = {
  path: "deck.html",
  abs: "C:/ws/deck.html",
  name: "deck.html",
  kind: "html",
  status: "created",
  size: 24,
  lines: 1,
  added: 1,
  removed: 0,
};

const artifact: PreviewArtifact = {
  id: "file:C:/ws/deck.html",
  kind: "website",
  title: "deck.html",
  content: "<h1>Hi</h1>",
};

describe("file previews", () => {
  it("renders a file card with its type, name and diff", () => {
    const html = renderToString(<FileCard file={file} workspace="C:/ws" onPreview={() => {}} onAttach={() => {}} />);
    expect(html).toContain("deck.html");
    expect(html).toContain("HTML");
    expect(html).toContain("1 lines added");
    expect(html).toContain("Preview");
  });

  it("renders a preview panel with the live preview subbar", () => {
    const html = renderToString(
      <PreviewPanel items={[artifact]} selected={artifact.id} onSelect={() => {}} onCloseTab={() => {}} />,
    );
    expect(html).toContain("deck.html");
    expect(html).toContain("Live preview");
    expect(html).toContain("Code");
  });

  it("renders a table preview from csv text", () => {
    const csv: PreviewArtifact = { id: "t", kind: "table", title: "plan.csv", content: "a,b\n1,2" };
    const html = renderToString(<PreviewPanel items={[csv]} selected={csv.id} onSelect={() => {}} onCloseTab={() => {}} />);
    expect(html).toContain("Spreadsheet view");
    expect(html).toContain("1,2".split(",")[0]);
  });

  it("renders the composer controls", () => {
    const chat: Chat = {
      id: "c1",
      title: "New chat",
      workspace: "C:/ws",
      sessionId: "s1",
      mode: "manual",
      useTools: true,
      thinking: "medium",
      model: "qwen4",
      messages: [],
      createdAt: 0,
      updatedAt: 0,
    };
    const html = renderToString(
      <Composer
        chat={chat}
        text=""
        setText={() => {}}
        attachments={[]}
        onRemoveAttachment={() => {}}
        canChat
        canSend={false}
        streaming={false}
        whileBusy="wait"
        queued={false}
        onSend={() => {}}
        onQueue={() => {}}
        onStop={() => {}}
        onPatch={() => {}}
        onBrowse={() => {}}
        onBrowseFolder={() => {}}
        onCreateCheckpoint={() => {}}
      />,
    );
    expect(html).toContain("Message");
    expect(html).toContain("Reasoning effort");
    expect(html).toContain("Add or open");
    expect(html).toContain("Ask first");
  });

  it("renders the response settings drawer", () => {
    const chat: Chat = {
      id: "c1",
      title: "New chat",
      workspace: "C:/ws",
      sessionId: "s1",
      mode: "manual",
      useTools: true,
      thinking: "medium",
      model: "qwen4",
      response: { temperature: 0.6, topP: 0.95, topK: 40 },
      messages: [],
      createdAt: 0,
      updatedAt: 0,
    };
    const html = renderToString(<ResponseSettings open chat={chat} onClose={() => {}} onSave={() => {}} />);
    expect(html).toContain("Response settings");
    expect(html).toContain("Sampling");
    expect(html).toContain("Advanced");
    expect(html).toContain("Temperature");
    expect(html).toContain("Top-p");
    expect(html).toContain("Save changes");
  });

  const mcpServers: Record<string, McpServerConfig> = {
    filesystem: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "/ws"] },
  };
  const mcpStatus: McpStatus[] = [
    { name: "filesystem", transport: "stdio", disabled: false, ready: true, tools: 12, error: null },
  ];

  it("renders the native MCP editor with servers, status and add", () => {
    const html = renderToString(<NativeMcpEditor servers={mcpServers} onChange={() => {}} status={mcpStatus} />);
    expect(html).toContain("filesystem");
    expect(html).toContain("12");
    expect(html).toContain("Add tool server");
  });

  const customTools: CustomToolConfig[] = [
    { name: "Release notes", kind: "instruction", description: "Write release notes in our house style" },
  ];

  it("renders the custom tool editor with rows and add", () => {
    const html = renderToString(<CustomToolEditor tools={customTools} onChange={() => {}} />);
    expect(html).toContain("Release notes");
    expect(html).toContain("Write release notes in our house style");
    expect(html).toContain("Add a tool");
  });

  it("renders markdown answers as styled elements", () => {
    const html = renderToString(
      <Markdown
        text={"# Titolo\n\nUna **frase** con `codice` e *corsivo*.\n\n- primo\n- secondo\n\n1. uno\n2. due\n\n> nota"}
      />,
    );
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>frase</strong>");
    expect(html).toContain("<code>codice</code>");
    expect(html).toContain("<em>corsivo</em>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<blockquote>");
    expect(html).not.toContain("**frase**");
  });

  it("shows one card per file, with the edits as history", () => {
    const deliverable = (added: number, removed: number) => ({
      path: "notes.md",
      abs: "/tmp/ws/notes.md",
      name: "notes.md",
      kind: "markdown",
      status: added === 0 && removed === 0 ? "created" : "changed",
      size: 100 + added,
      lines: null,
      added,
      removed,
    });
    const chat = {
      id: "chat-dupes",
      workspace: "/tmp/ws",
      title: "Dupes",
      mode: "bypass",
      thinking: "default",
      useTools: true,
      createdAt: 1,
      updatedAt: 2,
      messages: [
        { role: "user", content: "write it", ts: 1 },
        { role: "assistant", content: "", toolCalls: [{ id: "a", name: "write_file", arguments: "{}" }], deliverables: [deliverable(30, 0)], ts: 2 },
        { role: "tool", toolCallId: "a", content: "wrote" },
        { role: "assistant", content: "", toolCalls: [{ id: "b", name: "edit_file", arguments: "{}" }], deliverables: [deliverable(41, 19)], ts: 3 },
        { role: "tool", toolCallId: "b", content: "edited" },
      ],
    } as unknown as import("../src/types").Chat;
    const html = renderToString(
      <ChatView
        chat={chat}
        draft={null}
        toolCards={{}}
        streaming={false}
        config={null}
        basalt={null}
        checkpoints={[]}
        checkpointStatus={null}
        onSend={() => {}}
        onStop={() => {}}
        onClearNotice={() => {}}
        whileBusy="wait"
        onPatch={() => {}}
        onSetModel={() => {}}
        onRename={() => {}}
        onDelete={() => {}}
        onBranch={() => {}}
        onRewind={() => {}}
        composerSeed={null}
        onRefreshCheckpoints={() => {}}
        onCreateCheckpoint={() => {}}
        onRestoreCheckpoint={() => {}}
        onPreview={() => {}}
      />,
    );
    expect(html.match(/fcard__name/g) ?? []).toHaveLength(1);
    const flat = html.replace(/<!-- -->/g, "");
    expect(flat).toContain("fcard__history");
    expect(flat).toContain("2. edited");
    expect(flat).toContain("+41");
  });

  it("renders code files in the preview with syntax colours", () => {
    const artifact = {
      id: "file:fetch.py",
      kind: "code" as const,
      title: "fetch.py",
      content: "def main():\n    print('hi')\n",
    };
    const html = renderToString(
      <PreviewPanel items={[artifact]} selected={artifact.id} onSelect={() => {}} onCloseTab={() => {}} />,
    );
    expect(html).toContain("preview-hl");
    expect(html).toContain("hljs-keyword");
    expect(html).not.toContain("<pre class=\"preview-code\">");
  });

  it("shows one summary line for the tools of a turn", () => {
    const chat = {
      id: "chat-tools",
      workspace: "/tmp/ws",
      title: "Tools",
      mode: "bypass",
      thinking: "default",
      useTools: true,
      createdAt: 1,
      updatedAt: 2,
      messages: [{ role: "user", content: "go", ts: 1 }],
    } as unknown as import("../src/types").Chat;
    const html = renderToString(
      <ChatView
        chat={chat}
        draft={null}
        toolCards={{
          a: { id: "a", name: "shell", status: "done", args: "", result: "" },
          b: { id: "b", name: "read_file", status: "error", args: "", result: "" },
          c: { id: "c", name: "write_file", status: "running", args: "", result: "" },
        }}
        streaming
        config={null}
        basalt={null}
        checkpoints={[]}
        checkpointStatus={null}
        onSend={() => {}}
        onStop={() => {}}
        onClearNotice={() => {}}
        whileBusy="wait"
        onPatch={() => {}}
        onSetModel={() => {}}
        onRename={() => {}}
        onDelete={() => {}}
        onBranch={() => {}}
        onRewind={() => {}}
        composerSeed={null}
        onRefreshCheckpoints={() => {}}
        onCreateCheckpoint={() => {}}
        onRestoreCheckpoint={() => {}}
        onPreview={() => {}}
      />,
    );
    const flat = html.replace(/<!-- -->/g, "");
    expect(flat).toContain("1 done");
    expect(flat).toContain("1 errors");
    expect(flat).toContain("1 running");
    expect(html).toContain("tool-summary__bar");
    expect(html.match(/class="tool-card /g) ?? []).toHaveLength(0);
  });

  it("renders markdown files in the preview panel as formatted text", () => {
    const artifact = {
      id: "file:notes.md",
      kind: "markdown" as const,
      title: "notes.md",
      content: "# Title\n\nA **bold** line.\n\n- one\n- two",
    };
    const html = renderToString(
      <PreviewPanel items={[artifact]} selected={artifact.id} onSelect={() => {}} onCloseTab={() => {}} />,
    );
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<ul>");
    expect(html).not.toContain("**bold**");
  });

  it("folds the intermediate messages of one answer into a details block", () => {
    const chat = {
      id: "chat-test",
      workspace: "/tmp/ws",
      title: "Fold",
      mode: "bypass",
      useTools: true,
      thinking: "default",
      createdAt: 1,
      updatedAt: 2,
      messages: [
        { role: "user", content: "do the thing", ts: 1 },
        { role: "assistant", content: "First I read it.", toolCalls: [{ id: "a", name: "read_file", arguments: "{}" }], deliverables: [
          { path: "attachments/cv.html", abs: "/tmp/ws/attachments/cv.html", name: "cv.html", kind: "html", status: "created", size: 42, lines: null, added: 42, removed: 0 },
        ], ts: 2 },
        { role: "tool", toolCallId: "a", content: "ok" },
        { role: "assistant", content: "Now I write it.", toolCalls: [{ id: "b", name: "write_file", arguments: "{}" }], ts: 3 },
        { role: "tool", toolCallId: "b", content: "wrote" },
        { role: "assistant", content: "", reasoning: "", ts: 4 },
        { role: "assistant", content: "Done, here is the answer.", ts: 5 },
      ],
    } as unknown as import("../src/types").Chat;
    const html = renderToString(
      <ChatView
        chat={chat}
        draft={null}
        toolCards={{}}
        streaming={false}
        config={null}
        basalt={null}
        checkpoints={[]}
        checkpointStatus={null}
        onSend={() => {}}
        onStop={() => {}}
        onClearNotice={() => {}}
        whileBusy="wait"
        onPatch={() => {}}
        onSetModel={() => {}}
        onRename={() => {}}
        onDelete={() => {}}
        onBranch={() => {}}
        onRewind={() => {}}
        composerSeed={null}
        onRefreshCheckpoints={() => {}}
        onCreateCheckpoint={() => {}}
        onRestoreCheckpoint={() => {}}
        onPreview={() => {}}
      />,
    );
    expect(html).toContain("earlier message");
    expect(html.match(/class="msg assistant"/g)).toHaveLength(1);
    expect(html).toContain("Done, here is the answer.");
    // The blank bubble never renders (the composer placeholder keeps its own ellipsis).
    expect(html).not.toContain('content md">…');
    // A file written while working goes into the collapsed row, not into its own bubble.
    expect(html).toContain('class="file-run"');
    expect(html).toMatch(/>\s*1\s*</);
    expect(html).toContain("written while working");
    expect(html).toContain("cv.html");
    const accordionEnd = html.indexOf("</details>", html.indexOf("file-run"));
    const stepsStart = html.indexOf('class="steps"');
    expect(stepsStart).toBeGreaterThan(accordionEnd);
  });

  it("renders the Strata-style tool switches with sections", () => {
    const config = defaultConfig() as unknown as import("../src/types").Config;
    const html = renderToString(
      <ToolsSettings config={config} mcp={[]} onSave={() => {}} onMcp={() => {}} />,
    );
    for (const label of [
      "On this computer",
      "Run commands",
      "Read and change files",
      "Find files and text",
      "Long-running jobs",
      "On the web",
      "Search the web",
      "Working on bigger jobs",
      "Goals",
      "Questions for you",
      "To-do list",
      "Skills",
      "Show results",
      "Web search",
      "Web browser",
    ]) {
      expect(html).toContain(label);
    }
  });
});
