import { useEffect, useRef, useState } from "react";
import { HostClient, hostUrl } from "./api";
import { pickFolder } from "./folderPicker";
import type {
  ApprovalRequest,
  AgentEvent,
  AvailableModel,
  PendingAttachment,
  BasaltState,
  Chat,
  Checkpoint,
  CheckpointStatus,
  Config,
  DownloadEntry,
  LogLine,
  MonitorSnapshot,
  PreviewArtifact,
  ThinkingLevel,
  ToolCard,
} from "./types";
import { ChatView, type AssistantDraft } from "./components/ChatView";
import { SettingsView, type McpStatus } from "./components/SettingsView";
import { LogsPanel } from "./components/LogsPanel";
import { MonitorPanel } from "./components/MonitorPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { ApprovalCard } from "./components/ApprovalCard";

type View = "chat" | "settings" | "logs" | "monitor";

const THINKING_LEVELS: ThinkingLevel[] = ["none", "default", "low", "medium", "high", "max"];

/** Older chats stored thinking as a boolean; coerce them to a level. */
function normalizeChat(chat: Chat): Chat {
  if (!chat) return chat;
  return {
    ...chat,
    thinking: THINKING_LEVELS.includes(chat.thinking as ThinkingLevel) ? chat.thinking : "default",
    model: chat.model ?? null,
  };
}

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chat, setChat] = useState<Chat | null>(null);
  const [basalt, setBasalt] = useState<BasaltState | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const [mcp, setMcp] = useState<McpStatus[]>([]);
  const [available, setAvailable] = useState<AvailableModel[]>([]);
  const [hfFound, setHfFound] = useState(false);
  const [downloads, setDownloads] = useState<DownloadEntry[]>([]);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [checkpointStatus, setCheckpointStatus] = useState<CheckpointStatus | null>(null);
  const [previews, setPreviews] = useState<PreviewArtifact[]>([]);
  const [selectedPreview, setSelectedPreview] = useState<string | null>(null);
  const [monitor, setMonitor] = useState<MonitorSnapshot | null>(null);
  const [view, setView] = useState<View>("chat");
  const [draft, setDraft] = useState<AssistantDraft | null>(null);
  const [composerSeed, setComposerSeed] = useState<{ text: string; nonce: number } | null>(null);
  const [toolCards, setToolCards] = useState<Record<string, ToolCard>>({});
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newWorkspace, setNewWorkspace] = useState("");
  const clientRef = useRef<HostClient | null>(null);
  const activeId = useRef<string | null>(null);
  const chatRef = useRef<Chat | null>(null);
  chatRef.current = chat;

  useEffect(() => {
    const client = new HostClient(hostUrl());
    clientRef.current = client;
    client.connect();
    const off = client.on((msg) => {
      switch (msg.type) {
        case "config":
          setConfig(msg.config);
          break;
        case "basalt.state":
          setBasalt(msg.state);
          if (msg.result && !msg.result.ok) setNotice(`Basalt: ${msg.result.error}`);
          break;
        case "logs.line":
          setLogs((prev) => [...prev.slice(-499), msg.line as LogLine]);
          break;
        case "logs.tail":
          setLogs(msg.lines as LogLine[]);
          break;
        case "models.available":
          setAvailable((msg.available as AvailableModel[]) ?? []);
          setHfFound(!!msg.hfFound);
          break;
        case "downloads.status":
          setDownloads((msg.downloads as DownloadEntry[]) ?? []);
          break;
        case "monitor.tick":
          setMonitor(msg.snapshot as MonitorSnapshot);
          break;
        case "mcp.status":
          setMcp(msg.servers as McpStatus[]);
          break;
        case "chat.list": {
          const list = ((msg.chats as Chat[]) ?? []).map(normalizeChat);
          setChats(list);
          if (!activeId.current || !list.some((item) => item.id === activeId.current)) {
            if (list.length > 0) selectChat(list[0].id, client);
            else client.send({ type: "chat.create", workspace: "" });
          }
          break;
        }
        case "chat.created": {
          const created = normalizeChat(msg.chat as Chat);
          activeId.current = created.id;
          setChat(created);
          setChats((msg.chats as Chat[]) ?? []);
          setDraft(null);
          setToolCards({});
          setStreaming(false);
          setView("chat");
          const rewindPrompt = typeof msg.rewindPrompt === "string" ? msg.rewindPrompt : null;
          setComposerSeed(rewindPrompt ? { text: rewindPrompt, nonce: Date.now() } : null);
          break;
        }
        case "chat.get":
          if (msg.chat?.id === activeId.current) setChat(normalizeChat(msg.chat as Chat));
          break;
        case "checkpoints.status":
          if (msg.chatId === activeId.current) setCheckpointStatus(msg as unknown as CheckpointStatus);
          break;
        case "checkpoints.list":
          if (msg.chatId === activeId.current) setCheckpoints((msg.checkpoints as Checkpoint[]) ?? []);
          break;
        case "checkpoints.created":
          if (msg.chatId === activeId.current) setNotice(msg.ok ? "checkpoint saved" : `checkpoint failed: ${msg.error ?? "unknown"}`);
          break;
        case "checkpoints.restored":
          if (msg.chatId === activeId.current) setNotice(msg.ok ? "checkpoint restored" : `restore failed: ${msg.error ?? "unknown"}`);
          break;
        case "checkpoints.initialized":
          if (msg.chatId === activeId.current) {
            setNotice(msg.ok ? "git repo initialized" : `init failed: ${msg.error ?? "unknown"}`);
            client.send({ type: "checkpoints.status", chatId: msg.chatId });
          }
          break;
        case "chat.event":
          handleEvent(msg.chatId, msg.event as AgentEvent);
          break;
        case "approval.request":
          setApproval(msg.approval as ApprovalRequest);
          break;
        case "approval.resolved":
          setApproval((current) => (current?.id === msg.approvalId ? null : current));
          break;
        case "error":
          setNotice(msg.message);
          break;
      }
    });
    client.send({ type: "chat.list" });
    client.send({ type: "basalt.status" });
    client.send({ type: "mcp.status" });
    client.send({ type: "models.available" });
    client.send({ type: "downloads.status" });
    return () => {
      off();
      client.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view !== "monitor") return;
    clientRef.current?.send({ type: "monitor.tick" });
    const timer = setInterval(() => clientRef.current?.send({ type: "monitor.tick" }), 4000);
    return () => clearInterval(timer);
  }, [view]);

  function handleEvent(chatId: string, ev: AgentEvent) {
    if (chatId !== activeId.current) return;
    switch (ev.kind) {
      case "reasoning":
        setDraft((d) => ({ ...(d ?? { content: "", reasoning: "" }), reasoning: (d?.reasoning ?? "") + (ev.text ?? "") }));
        break;
      case "delta":
        setDraft((d) => ({ ...(d ?? { content: "", reasoning: "" }), content: (d?.content ?? "") + (ev.text ?? "") }));
        break;
      case "tool_start":
        if (ev.call) {
          setToolCards((cards) => ({
            ...cards,
            [ev.call!.id]: { id: ev.call!.id, name: ev.call!.name, args: "", status: "running" },
          }));
        }
        break;
      case "tool_args":
        if (ev.call) {
          setToolCards((cards) => {
            const card = cards[ev.call!.id];
            return { ...cards, [ev.call!.id]: { ...(card ?? { id: ev.call!.id, name: ev.call!.name, args: "", status: "running" }), args: (card?.args ?? "") + (ev.text ?? "") } };
          });
        }
        break;
      case "tool_call":
        if (ev.call) {
          setToolCards((cards) => {
            const card = cards[ev.call!.id];
            const args = typeof ev.call!.arguments === "string" ? ev.call!.arguments : JSON.stringify(ev.call!.arguments ?? {});
            return { ...cards, [ev.call!.id]: { ...(card ?? { id: ev.call!.id, name: ev.call!.name, args, status: "running" }), name: ev.call!.name, args } };
          });
        }
        break;
      case "tool_result":
        if (ev.call) {
          setToolCards((cards) => ({
            ...cards,
            [ev.call!.id]: {
              ...(cards[ev.call!.id] ?? { id: ev.call!.id, name: ev.call!.name, args: "", status: "running" }),
              status: ev.result?.ok ? "done" : "error",
              result: ev.result?.content ?? "",
            },
          }));
        }
        break;
      case "done":
        setStreaming(false);
        setDraft(null);
        setToolCards({});
        clientRef.current?.send({ type: "chat.get", chatId });
        break;
      case "error":
        setStreaming(false);
        setNotice(ev.message ?? "turn failed");
        break;
    }
  }

  function selectChat(id: string, client?: HostClient) {
    activeId.current = id;
    const target = client ?? clientRef.current;
    target?.send({ type: "chat.get", chatId: id });
    target?.send({ type: "checkpoints.status", chatId: id });
    target?.send({ type: "checkpoints.list", chatId: id });
    setView("chat");
    setDraft(null);
    setToolCards({});
    setStreaming(false);
  }

  function openNewChat() {
    setNewWorkspace(config?.workspaceRoot ?? "");
    if (config?.chat.askWorkspaceOnNewChat) setNewChatOpen(true);
    else createChat(config?.workspaceRoot ?? "");
  }

  function createChat(workspace: string) {
    clientRef.current?.send({ type: "chat.create", workspace: workspace || config?.workspaceRoot || "" });
    setNewChatOpen(false);
  }

  function renameChat(chatId: string, title: string) {
    clientRef.current?.send({ type: "chat.rename", chatId, title });
  }

  function deleteChat(chatId: string) {
    if (!window.confirm("Delete this chat? This cannot be undone.")) return;
    clientRef.current?.send({ type: "chat.delete", chatId });
    if (activeId.current === chatId) {
      activeId.current = null;
      setChat(null);
    }
  }

  function branchChat(chatId: string, index: number, rewind: boolean) {
    clientRef.current?.send({ type: "chat.branch", chatId, index, rewind });
  }

  function refreshCheckpoints(chatId: string) {
    clientRef.current?.send({ type: "checkpoints.status", chatId });
    clientRef.current?.send({ type: "checkpoints.list", chatId });
  }

  function createCheckpoint(chatId: string) {
    clientRef.current?.send({ type: "checkpoints.create", chatId });
  }

  function restoreCheckpoint(chatId: string, hash: string) {
    clientRef.current?.send({ type: "checkpoints.restore", chatId, hash });
  }

  function initRepo(chatId: string) {
    clientRef.current?.send({ type: "checkpoints.init", chatId });
  }

  function openPreview(artifact: PreviewArtifact) {
    setPreviews((current) => {
      const at = current.findIndex((a) => a.id === artifact.id);
      if (at < 0) return [...current, artifact];
      const next = [...current];
      next[at] = artifact;
      return next;
    });
    setSelectedPreview(artifact.id);
  }

  function closePreviewTab(id: string) {
    setPreviews((current) => {
      const next = current.filter((a) => a.id !== id);
      setSelectedPreview((selected) => (selected === id ? next.at(-1)?.id ?? null : selected));
      return next;
    });
  }

  async function browseWorkspace() {
    const picked = await pickFolder(newWorkspace || config?.workspaceRoot);
    if (picked) setNewWorkspace(picked);
  }

  function sendMessage(text: string, attachments: PendingAttachment[] = []) {
    const id = activeId.current;
    if (!id) return;
    const current = chatRef.current;
    if (current) {
      setChat({
        ...current,
        messages: [...current.messages, { role: "user", content: text, ts: Date.now() }],
      });
    }
    setDraft({ content: "", reasoning: "" });
    setToolCards({});
    setStreaming(true);
    setNotice(null);
    clientRef.current?.send({ type: "chat.send", chatId: id, text, attachments });
  }

  function stopChat() {
    if (activeId.current) clientRef.current?.send({ type: "chat.stop", chatId: activeId.current });
    setStreaming(false);
  }

  function patchChat(chatId: string, patch: Record<string, unknown>) {
    clientRef.current?.send({ type: "chat.prefs", chatId, ...patch });
  }

  function setModel(chatId: string, model: string) {
    clientRef.current?.send({ type: "chat.setModel", chatId, model });
  }

  function setThinking(chatId: string, level: ThinkingLevel) {
    clientRef.current?.send({ type: "chat.setThinking", chatId, thinking: level });
  }

  function respondApproval(decision: "allow" | "deny" | "allow_always") {
    if (!approval) return;
    clientRef.current?.send({ type: "approval.respond", approvalId: approval.id, decision });
    setApproval(null);
  }

  function saveConfig(patch: Partial<Config>) {
    clientRef.current?.send({ type: "config.set", config: patch });
  }

  function downloadModel(id: string) {
    clientRef.current?.send({ type: "downloads.start", id });
  }

  function resumeDownload(id: string) {
    clientRef.current?.send({ type: "downloads.resume", id });
  }

  function mcpAction() {
    clientRef.current?.send({ type: "mcp.restart" });
  }

  function controlModel(kind: "load" | "unload" | "sleep" | "wake", model?: string) {
    const type =
      kind === "load" ? "models.load" : kind === "unload" ? "models.unload" : kind === "sleep" ? "models.sleep" : "models.wake";
    clientRef.current?.send({ type, model: model ?? "" });
  }

  function basaltAction(action: "start" | "stop" | "refresh") {
    const type =
      action === "start" ? "basalt.start" : action === "stop" ? "basalt.stop" : "basalt.refresh";
    clientRef.current?.send({ type });
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">MCV</div>
        <button className="primary" onClick={openNewChat}>New chat</button>
        <div className="chat-list">
          {chats.map((c) => (
            <button
              key={c.id}
              className={`chat-item ${c.id === activeId.current ? "active" : ""}`}
              onClick={() => selectChat(c.id)}
              title={c.workspace}
            >
              <span className="chat-title">{c.title || "New chat"}</span>
              <span className="chat-meta">{c.mode}{c.model ? ` · ${c.model}` : ""}</span>
            </button>
          ))}
        </div>
        <div className="side-footer">
          <button className={view === "settings" ? "active" : ""} onClick={() => setView("settings")}>Settings</button>
          <button className={view === "monitor" ? "active" : ""} onClick={() => setView("monitor")}>Monitor</button>
          <button className={view === "logs" ? "active" : ""} onClick={() => setView("logs")}>Logs</button>
        </div>
      </aside>
      <main className="main">
        {view === "settings" && config && (
          <SettingsView
            config={config}
            basalt={basalt}
            mcp={mcp}
            available={available}
            hfFound={hfFound}
            downloads={downloads}
            onSave={saveConfig}
            onBasalt={basaltAction}
            onMcp={mcpAction}
            onDownload={downloadModel}
            onResume={resumeDownload}
            onPickFolder={pickFolder}
          />
        )}
        {view === "monitor" && (
          <MonitorPanel snapshot={monitor} basalt={basalt} onRefresh={() => clientRef.current?.send({ type: "monitor.tick" })} onControl={controlModel} />
        )}
        {view === "logs" && <LogsPanel logs={logs} basalt={basalt} onControl={controlModel} />}
        {view === "chat" && (
          <div className="chat-layout">
          <div className="chat-main">
          <ChatView
            chat={chat}
            draft={draft}
            toolCards={toolCards}
            streaming={streaming}
            notice={notice}
            config={config}
            basalt={basalt}
            checkpoints={checkpoints}
            checkpointStatus={checkpointStatus}
            onSend={sendMessage}
            onStop={stopChat}
            onClearNotice={() => setNotice(null)}
            onPatch={patchChat}
            onSetModel={setModel}
            onSetThinking={setThinking}
            onRename={renameChat}
            onDelete={deleteChat}
            onBranch={(chatId, index) => branchChat(chatId, index, false)}
            onRewind={(chatId, index) => branchChat(chatId, index, true)}
            composerSeed={composerSeed}
            onRefreshCheckpoints={refreshCheckpoints}
            onCreateCheckpoint={createCheckpoint}
            onRestoreCheckpoint={restoreCheckpoint}
            onInitRepo={initRepo}
            onPreview={openPreview}
          />
          </div>
          </div>
        )}
      </main>
      {view === "chat" && previews.length > 0 && (
        <PreviewPanel items={previews} selected={selectedPreview} onSelect={setSelectedPreview} onCloseTab={closePreviewTab} />
      )}
      {approval && <ApprovalCard approval={approval} onRespond={respondApproval} />}
      {newChatOpen && (
        <div className="approval-backdrop">
          <div className="approval-card">
            <h3>New chat workspace</h3>
            <p className="hint">Every chat is rooted in a folder; the model's file tools cannot escape it.</p>
            <div className="row">
              <input value={newWorkspace} onChange={(e) => setNewWorkspace(e.target.value)} />
              <button onClick={browseWorkspace}>Browse…</button>
            </div>
            <div className="approval-actions">
              <button onClick={() => setNewChatOpen(false)}>Cancel</button>
              <button className="primary" onClick={() => createChat(newWorkspace)}>Create chat</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
