import { useEffect, useRef, useState, type CSSProperties } from "react";
import { HostClient, hostUrl } from "./api";
import { setTraceSender } from "./trace";
import { Sidebar } from "./components/Sidebar";
import { SkillsPage } from "./components/SkillsPage";
import { pickFolder } from "./folderPicker";
import { exitApp } from "./exitApp";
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
  FfmpegStatus,
  MonitorSnapshot,
  PreviewArtifact,
  Skill,
  StorageInfo,
  UpdateCheck,
  UpdateVersions,
  ThinkingLevel,
  ToolCard,
} from "./types";
import { ChatView, type AssistantDraft } from "./components/ChatView";
import { SettingsView, type McpStatus } from "./components/SettingsView";
import { LogsPanel } from "./components/LogsPanel";
import { MonitorPanel } from "./components/MonitorPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { ApprovalCard } from "./components/ApprovalCard";

type View = "chat" | "settings" | "logs" | "monitor" | "skills";

const THINKING_LEVELS: ThinkingLevel[] = ["none", "default", "low", "medium", "high", "max"];

function normalizeSkill(skill: Skill): Skill {
  if (!skill) return skill;
  return { ...skill, triggers: Array.isArray(skill.triggers) ? skill.triggers : [] };
}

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
  const downloadsRef = useRef<DownloadEntry[]>([]);
  const scanTimer = useRef<number | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [checkpointStatus, setCheckpointStatus] = useState<CheckpointStatus | null>(null);
  const [previews, setPreviews] = useState<PreviewArtifact[]>([]);
  const [selectedPreview, setSelectedPreview] = useState<string | null>(null);
  const [previewWidth, setPreviewWidth] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem("mcv.previewWidth"));
    return saved >= 300 && saved <= 900 ? saved : null;
  });
  const [awaitingModel, setAwaitingModel] = useState(false);
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus | null>(null);
  const [ffmpegProgress, setFfmpegProgress] = useState<{ phase: string; loaded: number; total: number | null } | null>(null);
  const [debugLog, setDebugLog] = useState<{ enabled: boolean; path: string | null; text: string; lines: number; error: string | null } | null>(null);
  const ffmpegProgressAt = useRef(0);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const resizing = useRef<{ startX: number; startWidth: number } | null>(null);
  const [monitor, setMonitor] = useState<MonitorSnapshot | null>(null);
  const [skillsList, setSkillsList] = useState<Skill[]>([]);
  const [availableTools, setAvailableTools] = useState<string[]>([]);
  const [availableToolGroups, setAvailableToolGroups] = useState<Array<{ name: string; description?: string | null; tools: string[] }>>([]);
  const [toolServers, setToolServers] = useState<Array<{ name: string; ready: boolean; tools: number; error: string | null; disabled: boolean }>>([]);
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheck | null>(null);
  const [updateVersions, setUpdateVersions] = useState<UpdateVersions>({ mcv: [], basalt: [] });
  const [updateBusy, setUpdateBusy] = useState(false);
  const [basaltProgress, setBasaltProgress] = useState<{ received: number; total: number; etaSeconds: number | null } | null>(null);
  const [appProgress, setAppProgress] = useState<{ received: number; total: number; etaSeconds: number | null } | null>(null);
  const installedBasalt = (() => {
    const root = config?.basaltRoot ?? "";
    const fromName = /basalt-v(\d+(?:\.\d+)*)/i.exec(root.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
    if (fromName) return fromName[1];
    const matches = root.match(/basalt-v(\d+(?:\.\d+)*)/gi) ?? [];
    return matches.length ? matches[matches.length - 1].replace(/^basalt-v/i, "") : null;
  })();
  const [view, setView] = useState<View>("chat");
  const [draft, setDraft] = useState<AssistantDraft | null>(null);
  const [composerSeed, setComposerSeed] = useState<{ text: string; nonce: number; chatId?: string } | null>(null);
  const [toolCards, setToolCards] = useState<Record<string, ToolCard>>({});
  const [streaming, setStreaming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [deletingChat, setDeletingChat] = useState<{ id: string; title: string } | null>(null);
  const deletingChatRef = useRef<{ id: string; title: string } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [newWorkspace, setNewWorkspace] = useState("");
  const clientRef = useRef<HostClient | null>(null);
  const activeId = useRef<string | null>(null);
  const chatRef = useRef<Chat | null>(null);
  chatRef.current = chat;

  useEffect(() => {
    const client = new HostClient(hostUrl());
    clientRef.current = client;
    setTraceSender((message) => client.send(message));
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
        case "debug.log":
          setDebugLog({
            enabled: !!msg.enabled,
            path: (msg.path as string) ?? null,
            text: String(msg.text ?? ""),
            lines: Number(msg.lines ?? 0),
            error: (msg.error as string) ?? null,
          });
          break;
        case "ffmpeg.status":
          setFfmpeg(msg.status as FfmpegStatus);
          // A status that says "ready" ends any install, even if its result was missed.
          if ((msg.status as FfmpegStatus).ready) setFfmpegProgress(null);
          break;
        case "ffmpeg.progress":
          ffmpegProgressAt.current = Date.now();
          setFfmpegProgress({
            phase: String(msg.phase ?? "download"),
            loaded: Number(msg.loaded ?? 0),
            total: typeof msg.total === "number" ? msg.total : null,
          });
          break;
        case "ffmpeg.result": {
          const result = msg.result as { ok: boolean; error?: string; copied?: string[] };
          setFfmpeg(msg.status as FfmpegStatus);
          setFfmpegProgress(null);
          setNotice(
            result.ok
              ? result.copied?.length
                ? `Video ready: ${result.copied.length} FFmpeg libraries installed next to Basalt.`
                : "Video libraries were already in place."
              : `FFmpeg: ${result.error ?? "could not install"}`,
          );
          break;
        }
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
        case "downloads.status": {
          const next = (msg.downloads as DownloadEntry[]) ?? [];
          const previous = downloadsRef.current;
          downloadsRef.current = next;
          setDownloads(next);
          // A row that finished or disappeared means the models folder changed: re-read it so the
          // model shows up in the configured-models picker instead of lingering in Downloads.
          const changed =
            next.length !== previous.length ||
            next.some((entry) => {
              const before = previous.find((item) => item.id === entry.id);
              return !before || before.state !== entry.state;
            });
          if (changed) {
            if (scanTimer.current) window.clearTimeout(scanTimer.current);
            scanTimer.current = window.setTimeout(() => clientRef.current?.send({ type: "models.available" }), 400);
          }
          break;
        }
        case "monitor.tick":
          setMonitor(msg.snapshot as MonitorSnapshot);
          break;
        case "storage.info":
          setStorageInfo(msg as unknown as StorageInfo);
          break;
        case "updates.checked":
          setUpdateCheck(msg.check as UpdateCheck);
          break;
        case "basalt.progress":
          setBasaltProgress({ received: Number(msg.received ?? 0), total: Number(msg.total ?? 0), etaSeconds: msg.etaSeconds ?? null });
          break;
        case "config.get":
          setConfig(msg.config as Config);
          break;
        case "updates.versions":
          setUpdateVersions({
            mcv: (msg.mcv as UpdateVersions["mcv"]) ?? [],
            basalt: (msg.basalt as UpdateVersions["basalt"]) ?? [],
          });
          break;
        case "basalt.updated":
          setBasaltProgress(null);
          setNotice(msg.ok ? `Basalt updated to ${msg.version}` : msg.error ?? "Could not update Basalt");
          if (msg.ok) {
            clientRef.current?.send({ type: "updates.check" });
            clientRef.current?.send({ type: "updates.versions" });
          }
          break;
        case "app.progress":
          setAppProgress({
            received: Number(msg.received ?? 0),
            total: Number(msg.total ?? 0),
            etaSeconds: msg.etaSeconds ?? null,
          });
          break;
        case "app.installed":
          setAppProgress(null);
          if (!msg.ok) setNotice(`Update: ${msg.error ?? "could not download the installer"}`);
          break;
        case "app.quit":
          // The host has the installer ready and waiting for this process to disappear.
          void exitApp();
          break;
        case "storage.deleted":
          setNotice(msg.ok ? "Model files deleted" : msg.error ?? "Could not delete the model");
          break;
        case "skills.list":
          setSkillsList(((msg.skills as Skill[]) ?? []).map(normalizeSkill));
          break;
        case "tools.list":
          setAvailableTools(((msg.tools as Array<{ name: string }>) ?? []).map((tool) => tool.name));
          setAvailableToolGroups(
            ((msg.groups as Array<{ name: string; description?: string | null; tools: string[] }>) ?? []).map((group) => ({
              name: group.name,
              description: group.description ?? null,
              tools: group.tools ?? [],
            })),
          );
          setToolServers(
            ((msg.servers as Array<{ name: string; ready: boolean; tools: number; error: string | null; disabled: boolean }>) ?? []).map(
              (server) => ({
                name: server.name,
                ready: server.ready,
                tools: server.tools,
                error: server.error,
                disabled: server.disabled,
              }),
            ),
          );
          break;
        case "skills.saved":
          setNotice(msg.skill ? `Skill “${(msg.skill as Skill).name}” saved` : null);
          break;
        case "skills.added":
          setNotice(msg.ok ? "Skill added" : msg.error ?? "Could not add the skill folder");
          break;
        case "mcp.status":
          setMcp(msg.servers as McpStatus[]);
          break;
        case "chat.list": {
          const list = ((msg.chats as Chat[]) ?? []).map(normalizeChat);
          setChats(list);
          // The delete finished when the refreshed list no longer holds the chat; stop the spinner.
          const deleting = deletingChatRef.current;
          if (deleting && !list.some((item) => item.id === deleting.id)) {
            deletingChatRef.current = null;
            setDeletingChat(null);
          }
          if (!deletingChatRef.current && (!activeId.current || !list.some((item) => item.id === activeId.current))) {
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
          setComposerSeed(rewindPrompt ? { text: rewindPrompt, nonce: Date.now(), chatId: created.id } : null);
          break;
        }
        case "chat.get": {
          if (msg.chat?.id !== activeId.current) break;
          setChat(normalizeChat(msg.chat as Chat));
          // The host knows whether this chat is still generating: coming back from another view must
          // not unlock the composer while an answer runs.
          if (typeof msg.busy === "boolean") setStreaming(msg.busy);
          break;
        }
        case "chat.rewound": {
          const rewound = normalizeChat(msg.chat as Chat);
          activeId.current = rewound.id;
          setChat(rewound);
          setChats((msg.chats as Chat[]) ?? []);
          setDraft(null);
          setToolCards({});
          setStreaming(false);
          setView("chat");
          setNotice(
            msg.restored
              ? "Rewound: later messages removed and the workspace put back to this point."
              : "Rewound: later messages removed. No checkpoint existed for this point, so the files were not changed.",
          );
          const prompt = typeof msg.prompt === "string" && msg.prompt.trim() ? msg.prompt : null;
          setComposerSeed(prompt ? { text: prompt, nonce: Date.now(), chatId: rewound.id } : null);
          break;
        }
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
          // A refused or failed send must leave the composer usable again.
          setStreaming(false);
          setDraft(null);
          setToolCards({});
          if (deletingChatRef.current) {
            deletingChatRef.current = null;
            setDeletingChat(null);
          }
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
    if (view === "skills") clientRef.current?.send({ type: "skills.list" });
    if (view === "chat") {
      const client = clientRef.current;
      if (!client) return;
      client.send({ type: "tools.list" });
      // Coming back mid-answer: re-read the chat so a still-running turn locks the composer again.
      if (activeId.current) client.send({ type: "chat.get", chatId: activeId.current });
    }
  }, [view]);

  useEffect(() => {
    // Saving settings rebuilds the tool registry: pick up the new list.
    clientRef.current?.send({ type: "tools.list" });
  }, [config]);

  useEffect(() => {
    clientRef.current?.send({ type: "ffmpeg.probe" });
  }, [config?.basaltRoot]);

  // On a (re)connect, ask for the FFmpeg state so a stale spinner clears.
  useEffect(() => {
    const timer = setInterval(() => clientRef.current?.send({ type: "ffmpeg.status" }), 30_000);
    clientRef.current?.send({ type: "ffmpeg.status" });
    return () => clearInterval(timer);
  }, [config?.basaltRoot]);

  // Keep the model list's download rows in step even if a broadcast was missed.
  useEffect(() => {
    const timer = setInterval(() => clientRef.current?.send({ type: "downloads.status" }), 3000);
    return () => clearInterval(timer);
  }, []);

  // An install that stops reporting is not a stuck install: re-read the status.
  useEffect(() => {
    if (!ffmpegProgress) return;
    const timer = setInterval(() => {
      if (Date.now() - ffmpegProgressAt.current > 60_000) {
        setFfmpegProgress(null);
        clientRef.current?.send({ type: "ffmpeg.status" });
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [ffmpegProgress]);

  // A new models folder (or Basalt root) means the packs on disk changed: re-scan.
  useEffect(() => {
    clientRef.current?.send({ type: "models.available" });
  }, [config?.modelsFolder, config?.basaltRoot]);

  useEffect(() => {
    if (view !== "settings") return;
    clientRef.current?.send({ type: "storage.info" });
    clientRef.current?.send({ type: "updates.versions" });
    if (config?.update?.autoCheck) checkUpdates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, config?.modelsFolder]);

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
      case "compaction":
        setNotice(ev.message ?? "History compacted");
        break;
      case "skill":
        if (ev.skill) {
          setDraft((d) => {
            const names = d?.skills ?? [];
            return { ...(d ?? { content: "", reasoning: "" }), skills: names.includes(ev.skill!) ? names : [...names, ev.skill!] };
          });
        }
        break;
      case "tool_start":
        if (ev.call) {
          setToolCards((cards) => ({
            ...cards,
            [ev.call!.id]: {
              id: ev.call!.id,
              name: ev.call!.name,
              args: "",
              status: "running",
              startedAt: Date.now(),
            },
          }));
        }
        break;
      case "tool_output":
        if (ev.call && ev.text) {
          setToolCards((cards) => {
            const card = cards[ev.call!.id];
            if (!card) return cards;
            const output = `${card.output ?? ""}${ev.text}`;
            return { ...cards, [ev.call!.id]: { ...card, output: output.slice(-6000) } };
          });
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
            let timeoutMs: number | undefined;
            if (ev.call!.name === "shell") {
              try {
                timeoutMs = Number(JSON.parse(args).timeoutMs) || undefined;
              } catch {
                /* no budget given */
              }
            }
            return { ...cards, [ev.call!.id]: { ...(card ?? { id: ev.call!.id, name: ev.call!.name, args, status: "running", startedAt: Date.now() }), name: ev.call!.name, args, timeoutMs } };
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
        setDraft(null);
        setToolCards({});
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
    // The chat.get above reports whether this chat is still generating; do not guess.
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

  /** Deleting asks first: the webview's window.confirm is not a real, answerable dialog here. */
  function deleteChat(chatId: string) {
    const target = chats.find((entry) => entry.id === chatId);
    setPendingDelete({ id: chatId, title: target?.title?.trim() || "this chat" });
  }

  function confirmDeleteChat() {
    const pending = pendingDelete;
    setPendingDelete(null);
    if (!pending) return;
    // Removing a long chat (its file and its checkpoint repository) can take seconds; keep the
    // dialog up with a spinner until the refreshed chat list no longer contains it.
    deletingChatRef.current = pending;
    setDeletingChat(pending);
    window.setTimeout(() => {
      deletingChatRef.current = null;
      setDeletingChat(null);
    }, 20_000);
    clientRef.current?.send({ type: "chat.delete", chatId: pending.id });
    if (activeId.current === pending.id) {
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

  function beginResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const current = previewWidth ?? previewBoxRef.current?.getBoundingClientRect().width ?? 520;
    resizing.current = { startX: event.clientX, startWidth: current };
    document.body.classList.add("resizing");
    window.addEventListener("pointermove", onResizeMove);
    window.addEventListener("pointerup", endResize, { once: true });
  }

  function onResizeMove(event: PointerEvent) {
    const state = resizing.current;
    if (!state) return;
    const next = Math.min(900, Math.max(300, state.startWidth - (event.clientX - state.startX)));
    setPreviewWidth(Math.round(next));
  }

  function endResize() {
    resizing.current = null;
    document.body.classList.remove("resizing");
    window.removeEventListener("pointermove", onResizeMove);
    setPreviewWidth((width) => {
      if (width) localStorage.setItem("mcv.previewWidth", String(width));
      return width;
    });
  }

  useEffect(() => () => {
    window.removeEventListener("pointermove", onResizeMove);
    window.removeEventListener("pointerup", endResize);
  }, []);

  // "Starting…" stays until the weights are in memory or the attempt failed.
  const modelStarting = !!basalt?.loading || awaitingModel;
  useEffect(() => {
    if (!awaitingModel) return;
    if (basalt?.loaded || basalt?.lastError) setAwaitingModel(false);
  }, [awaitingModel, basalt?.loaded, basalt?.lastError]);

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

  /** Re-read the catalog and the models folder (also fires when either path changes). */
  function scanModels() {
    clientRef.current?.send({ type: "models.available" });
  }

  function resumeDownload(id: string) {
    clientRef.current?.send({ type: "downloads.resume", id });
  }

  function mcpAction() {
    clientRef.current?.send({ type: "mcp.restart" });
  }

  function deleteModel(name: string) {
    clientRef.current?.send({ type: "storage.delete", name });
  }

  function checkUpdates() {
    setUpdateBusy(true);
    clientRef.current?.send({ type: "updates.check" });
    clientRef.current?.send({ type: "updates.versions" });
    setTimeout(() => setUpdateBusy(false), 1200);
  }

  function updateBasalt(version?: string) {
    setNotice(version ? `Installing Basalt ${version}…` : "Downloading the newest Basalt release…");
    clientRef.current?.send(version ? { type: "basalt.install", version } : { type: "basalt.update" });
    setTimeout(() => clientRef.current?.send({ type: "basalt.status" }), 4000);
  }

  /** Download the new BBDC release and hand over to its installer; the app quits for the swap. */
  function installApp(version?: string) {
    setNotice(version ? `Downloading BBDC ${version}…` : "Downloading the newest BBDC release…");
    clientRef.current?.send(version ? { type: "app.install", version } : { type: "app.install" });
  }

  function saveSkill(patch: Partial<Skill> & { id?: string }) {
    clientRef.current?.send({ type: "skills.save", id: patch.id ?? "", patch });
  }

  function toggleSkill(id: string, enabled: boolean) {
    clientRef.current?.send({ type: "skills.toggle", id, enabled });
  }

  function deleteSkill(id: string) {
    clientRef.current?.send({ type: "skills.delete", id });
  }

  function addSkillFolder() {
    void pickFolder().then((dir) => {
      if (dir) clientRef.current?.send({ type: "skills.add", dir });
    });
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

  function probeFfmpeg() {
    clientRef.current?.send({ type: "ffmpeg.probe" });
  }

  function openDebugLog() {
    clientRef.current?.send({ type: "debug.read" });
  }

  function installFfmpeg() {
    setNotice("Looking for FFmpeg libraries…");
    clientRef.current?.send({ type: "ffmpeg.install" });
  }

  /** Same thing as Settings → Models → Basalt server → Start selected. */
  function loadSelectedModel() {    if (!basalt?.running) {
      setAwaitingModel(true);
      basaltAction("start");
      return;
    }
    setAwaitingModel(true);
    const selected = (config?.models ?? []).find((model) => model.selected !== false);
    controlModel("load", selected?.alias || "");
  }

  return (
    <div
      className={`app${config?.appearance?.theme === "light" ? " light" : ""}`}
      data-density={config?.appearance?.density ?? "comfortable"}
      data-motion={config?.appearance?.motion ?? "full"}
      data-focus={config?.appearance?.focusReading ? "true" : "false"}
      data-reply={config?.appearance?.replyWidth ?? "comfortable"}
      data-transparency={config?.appearance?.transparency ?? "opaque"}
      style={
        {
          "--content-size": `${config?.appearance?.readingSize ?? 14}px`,
          "--app-font": `'${config?.appearance?.font ?? "Segoe UI"}', system-ui, sans-serif`,
          zoom: String(config?.appearance?.uiScale ?? 1),
        } as CSSProperties
      }
    >
      <Sidebar
        chats={chats}
        activeId={activeId.current}
        view={view}
        basalt={basalt}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        onSelect={(id) => selectChat(id)}
        onNewChat={openNewChat}
        onView={(next) => setView(next)}
        onControlModel={(kind) => (kind === "load" ? loadSelectedModel() : controlModel("unload"))}
        modelStarting={modelStarting}
        loadsModel={
          (config?.models ?? []).find((model) => model.alias && basalt?.model === model.alias)?.alias ??
          (config?.models[0]?.alias ?? basalt?.model ?? null)
        }
      />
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
            onScanModels={scanModels}
            onPickFolder={pickFolder}
            storage={storageInfo}
            onDeleteModel={deleteModel}
            update={updateCheck}
            installedBasalt={installedBasalt}
            versions={updateVersions}
            basaltProgress={basaltProgress}
            appProgress={appProgress}
            updateBusy={updateBusy}
            onCheckUpdates={checkUpdates}
            onUpdateBasalt={updateBasalt}
            onInstallApp={installApp}
            ffmpeg={ffmpeg}
            onProbeFfmpeg={probeFfmpeg}
            onInstallFfmpeg={installFfmpeg}
            ffmpegProgress={ffmpegProgress}
            onOpenDebugLog={openDebugLog}
            debugLog={debugLog}
            onClose={() => setView("chat")}
          />
        )}
        {view === "monitor" && (
          <MonitorPanel snapshot={monitor} basalt={basalt} onRefresh={() => clientRef.current?.send({ type: "monitor.tick" })} onControl={controlModel} />
        )}
        {view === "logs" && <LogsPanel logs={logs} basalt={basalt} />}
        {view === "skills" && (
          <SkillsPage
            skills={skillsList}
            workspaces={Array.from(
              new Map(
                chats.map((chat) => [
                  chat.workspace,
                  { id: chat.workspace, name: chat.workspace.split(/[\\/]/).filter(Boolean).pop() || chat.workspace },
                ]),
              ).values(),
            )}
            onSave={saveSkill}
            onToggle={toggleSkill}
            onDelete={deleteSkill}
            onAddFolder={addSkillFolder}
            onRefresh={() => clientRef.current?.send({ type: "skills.list" })}
          />
        )}
        {view === "chat" && (
          <div className="chat-layout">
          <div className="chat-main">
          <ChatView
            chat={chat}
            draft={draft}
            toolCards={toolCards}
            streaming={streaming}
            config={config}
            basalt={basalt}
            availableTools={availableTools}
            availableToolGroups={availableToolGroups}
            toolServers={toolServers}
            skillsList={skillsList}
            onSaveSkill={(id, patch) => saveSkill({ id, ...patch })}
            checkpoints={checkpoints}
            checkpointStatus={checkpointStatus}
            onSend={sendMessage}
            onStop={stopChat}
            onClearNotice={() => setNotice(null)}
            whileBusy={config?.appearance?.whileBusy ?? "wait"}
            onPatch={patchChat}
            onSetModel={setModel}
            onRename={renameChat}
            onDelete={deleteChat}
            onBranch={(chatId, index) => branchChat(chatId, index, false)}
            onRewind={(chatId, index) => branchChat(chatId, index, true)}
            composerSeed={composerSeed}
            onSeedApplied={() => setComposerSeed(null)}
            onRefreshCheckpoints={refreshCheckpoints}
            onCreateCheckpoint={createCheckpoint}
            onRestoreCheckpoint={restoreCheckpoint}
            onPreview={openPreview}
          />
          </div>
          </div>
        )}
      </main>
      {view === "chat" && previews.length > 0 && (
        <>
          <div
            className="preview-resize"
            role="separator"
            aria-orientation="vertical"
            title="Drag to resize · double-click to reset"
            onPointerDown={beginResize}
            onDoubleClick={() => setPreviewWidth(null)}
          />
          <div className="preview-wrap" ref={previewBoxRef} style={previewWidth ? { width: `${previewWidth}px` } : undefined}>
            <PreviewPanel items={previews} selected={selectedPreview} onSelect={setSelectedPreview} onCloseTab={closePreviewTab} />
          </div>
        </>
      )}
      {notice && (
        <div className="app-notice" onClick={() => setNotice(null)}>
          {notice} <span className="notice-x">×</span>
        </div>
      )}
      {approval && <ApprovalCard approval={approval} onRespond={respondApproval} />}
      {view === "chat" && config?.appearance?.focusReading && (
        <button
          type="button"
          className="focus-exit"
          onClick={() => saveConfig({ appearance: { ...config.appearance, focusReading: false } })}
          title="Exit focus reading"
        >
          Exit focus
        </button>
      )}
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
      {pendingDelete && (
        <div className="approval-backdrop">
          <div className="approval-card">
            <h3>Delete chat?</h3>
            <p className="hint">
              “{pendingDelete.title}” and its messages will be removed. This cannot be undone.
            </p>
            <div className="approval-actions">
              <button onClick={() => setPendingDelete(null)}>Cancel</button>
              <button className="danger" onClick={confirmDeleteChat}>Delete chat</button>
            </div>
          </div>
        </div>
      )}
      {deletingChat && (
        <div className="approval-backdrop">
          <div className="approval-card">
            <h3>Deleting chat</h3>
            <div className="approval-progress">
              <span className="spinner" aria-hidden="true" />
              <span>Deleting “{deletingChat.title}” — removing the chat and its checkpoints…</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
