import { useEffect, useRef, useState } from "react";
import { pickFiles, readFiles } from "../folderPicker";
import type {
  PendingAttachment,
  BasaltState,
  Chat,
  Checkpoint,
  CheckpointStatus,
  Config,
  Deliverable,
  GateMode,
  PreviewArtifact,
  StoredAttachment,
  ThinkingLevel,
  ToolCard,
} from "../types";
import { CheckpointsPanel } from "./CheckpointsPanel";
import { FileCard } from "./FileCard";

export interface AssistantDraft {
  content: string;
  reasoning: string;
}

interface Props {
  chat: Chat | null;
  draft: AssistantDraft | null;
  toolCards: Record<string, ToolCard>;
  streaming: boolean;
  notice: string | null;
  config: Config | null;
  basalt: BasaltState | null;
  checkpoints: Checkpoint[];
  checkpointStatus: CheckpointStatus | null;
  onSend: (text: string, attachments: PendingAttachment[]) => void;
  onStop: () => void;
  onClearNotice: () => void;
  onPatch: (chatId: string, patch: Record<string, unknown>) => void;
  onSetModel: (chatId: string, model: string) => void;
  onSetThinking: (chatId: string, level: ThinkingLevel) => void;
  onRename: (chatId: string, title: string) => void;
  onDelete: (chatId: string) => void;
  onBranch: (chatId: string, index: number) => void;
  onRewind: (chatId: string, index: number) => void;
  composerSeed: { text: string; nonce: number } | null;
  onRefreshCheckpoints: (chatId: string) => void;
  onCreateCheckpoint: (chatId: string) => void;
  onRestoreCheckpoint: (chatId: string, hash: string) => void;
  onInitRepo: (chatId: string) => void;
  onPreview: (artifact: PreviewArtifact) => void;
}

const THINKING_LEVELS: Array<{ value: ThinkingLevel; label: string }> = [
  { value: "none", label: "Thinking: off" },
  { value: "default", label: "Thinking: model default" },
  { value: "low", label: "Thinking: low" },
  { value: "medium", label: "Thinking: medium" },
  { value: "high", label: "Thinking: high" },
  { value: "max", label: "Thinking: max" },
];

function pretty(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ToolCardView({ card }: { card: ToolCard }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`tool-card ${card.status}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)}>
        <span className={`tool-dot ${card.status}`} />
        <span className="tool-name">{card.name || "tool"}</span>
        <span className="tool-status">{card.status}</span>
      </button>
      {open && (
        <div className="tool-body">
          {card.args && <pre className="tool-args">{card.args}</pre>}
          {card.result !== undefined && <pre className="tool-result">{card.result}</pre>}
        </div>
      )}
    </div>
  );
}

function relTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function IconCopy() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function IconRewind() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  );
}

function IconQuote() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 8H6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-6a4 4 0 0 0-4-4" />
      <path d="M20 8h-4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2v-6a4 4 0 0 0-4-4" />
    </svg>
  );
}

function IconBranch() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="6" y1="3" x2="6" y2="15" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </svg>
  );
}

interface MessageActions {
  onRewind?: (index: number) => void;
  onBranch?: (index: number) => void;
  onQuote?: (content: string) => void;
  onPreview?: (artifact: PreviewArtifact) => void;
  onAttach?: (abs: string) => void;
}

function MessageView({ chat, streaming, actions }: { chat: Chat; streaming: boolean; actions: MessageActions }) {
  const [copied, setCopied] = useState<number | null>(null);

  const copy = (index: number, content: string) => {
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(index);
      setTimeout(() => setCopied(null), 1200);
    });
  };

  return (
    <>
      {chat.messages.map((message, i) => {
        if (message.role === "user") {
          return (
            <div key={i} className="msg user">
              <div className="content">{message.content}</div>
              {message.attachments && message.attachments.length > 0 && (
                <div className="attachments">
                  {message.attachments.map((attachment: StoredAttachment, j) => (
                    <span key={j} className="attachment">
                      {attachment.kind === "image" ? "🖼" : attachment.kind === "text" ? "📄" : "📎"} {(attachment.filename ?? attachment.path).split(/[\\/]/).pop()}
                    </span>
                  ))}
                </div>
              )}
              <div className="msg-meta">
                {typeof message.ts === "number" && (
                  <time dateTime={new Date(message.ts).toISOString()} title={new Date(message.ts).toLocaleString()}>
                    {relTime(message.ts)}
                  </time>
                )}
                <span className="msg-actions">
                  <button type="button" title={copied === i ? "Copied" : "Copy"} onClick={() => copy(i, message.content)}>
                    <IconCopy />
                  </button>
                  {actions.onRewind && (
                    <button type="button" title="Rewind to here" disabled={streaming} onClick={() => actions.onRewind!(i)}>
                      <IconRewind />
                    </button>
                  )}
                  {actions.onQuote && (
                    <button type="button" title="Quote" onClick={() => actions.onQuote!(message.content)}>
                      <IconQuote />
                    </button>
                  )}
                  {actions.onBranch && (
                    <button type="button" title="Branch from here" onClick={() => actions.onBranch!(i)}>
                      <IconBranch />
                    </button>
                  )}
                </span>
              </div>
            </div>
          );
        }
        if (message.role === "tool") {
          return null;
        }
        return (
          <div key={i} className="msg assistant">
            <div className="role">Assistant</div>
            {message.reasoning && (
              <details className="reasoning">
                <summary>reasoning</summary>
                <pre>{message.reasoning}</pre>
              </details>
            )}
            <div className="content">{message.content || "…"}</div>
            {message.toolCalls?.map((call) => (
              <div key={call.id} className="inline-tool">
                <span className="tool-name">{call.name}</span>
                <span className="inline-args">{pretty(call.arguments).slice(0, 200)}</span>
              </div>
            ))}
            {message.deliverables?.length ? (
              <div className="deliverables">
                {message.deliverables.map((file: Deliverable) => (
                  <FileCard
                    key={file.abs}
                    file={file}
                    workspace={chat.workspace}
                    onPreview={actions.onPreview ?? (() => undefined)}
                    onAttach={actions.onAttach ?? (() => undefined)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

export function ChatView(props: Props) {
  const { chat, draft, toolCards, streaming, notice, config, basalt } = props;
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [dragging, setDragging] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat?.messages.length, draft?.content, draft?.reasoning, toolCards]);

  const seed = props.composerSeed;
  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    textareaRef.current?.focus();
  }, [seed]);

  const dropFiles = async (list: FileList | File[]) => {
    const files = await readFiles([...list]);
    if (files.length === 0) return;
    setAttachments((current) => [...current, ...files]);
  };

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      if (!dragging) setDragging(true);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (e.dataTransfer?.files?.length) void dropFiles(e.dataTransfer.files);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragleave", onDragLeave);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragleave", onDragLeave);
    };
  }, [dragging]);

  if (!chat) {
    return <div className="empty">Select or create a chat.</div>;
  }

  const canSend = !!basalt?.running && !streaming && (text.trim().length > 0 || attachments.length > 0);

  const send = () => {
    if (!canSend) return;
    const value = text.trim();
    const files = attachments;
    setText("");
    setAttachments([]);
    props.onSend(value, files);
  };

  const quote = (content: string) => {
    const quoted = content
      .split(/\r?\n/)
      .map((line) => `> ${line}`)
      .join("\n");
    setText((current) => (current.trim() ? `${current.trimEnd()}\n\n${quoted}` : quoted));
    textareaRef.current?.focus();
  };

  const browse = async () => {
    const files = await pickFiles();
    if (files.length === 0) return;
    setAttachments((current) => [...current, ...files]);
  };

  const attachPath = (abs: string) => {
    setAttachments((current) => [
      ...current,
      { name: abs.split(/[\\/]/).pop() ?? abs, mediaType: "application/octet-stream", dataBase64: "", path: abs },
    ]);
  };

  return (
    <div className={`chat ${dragging ? "dragging" : ""}`}>
      {dragging && <div className="drop-overlay">Drop files to attach</div>}
      <header className="chat-header">
        <div className="chat-title-row">
          {renaming ? (
            <input
              value={title}
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  props.onRename(chat.id, title);
                  setRenaming(false);
                }
                if (e.key === "Escape") setRenaming(false);
              }}
              onBlur={() => {
                props.onRename(chat.id, title);
                setRenaming(false);
              }}
            />
          ) : (
            <strong>{chat.title || "New chat"}</strong>
          )}
          <button
            className="link"
            title="Rename chat"
            onClick={() => {
              setTitle(chat.title);
              setRenaming(true);
            }}
          >
            Rename
          </button>
          <span className="workspace" title={chat.workspace}>{chat.workspace}</span>
        </div>
        <div className="chat-controls">
          <label>
            Mode
            <select value={chat.mode} onChange={(e) => props.onPatch(chat.id, { mode: e.target.value as GateMode })}>
              <option value="manual">Manual</option>
              <option value="plan">Plan</option>
              <option value="bypass">Bypass</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={chat.useTools}
              onChange={(e) => props.onPatch(chat.id, { useTools: e.target.checked })}
            />
            Tools
          </label>
          {config && config.models.length > 0 && (
            <label>
              Model
              <select value={chat.model ?? config.models[0]?.alias ?? ""} onChange={(e) => props.onSetModel(chat.id, e.target.value)}>
                {config.models.map((m) => {
                  const alias = m.alias || m.model;
                  return <option key={alias} value={alias}>{alias}</option>;
                })}
              </select>
            </label>
          )}
          <label>
            <select value={chat.thinking} onChange={(e) => props.onSetThinking(chat.id, e.target.value as ThinkingLevel)}>
              {THINKING_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>{level.label}</option>
              ))}
            </select>
          </label>
          <button className={showCheckpoints ? "active" : ""} onClick={() => { setShowCheckpoints((s) => !s); props.onRefreshCheckpoints(chat.id); }}>
            Checkpoints
          </button>
          <button className="link danger" onClick={() => props.onDelete(chat.id)} title="Delete this chat">Delete</button>
        </div>
      </header>

      {notice && (
        <div className="notice" onClick={props.onClearNotice}>
          {notice} <span className="notice-x">×</span>
        </div>
      )}
      {basalt && !basalt.running && <div className="banner">Basalt is not running — start it in Settings.</div>}

      {showCheckpoints && (
        <CheckpointsPanel
          status={props.checkpointStatus}
          checkpoints={props.checkpoints}
          enabled={!!config?.checkpoints.enabled}
          onCreate={() => props.onCreateCheckpoint(chat.id)}
          onRestore={(hash) => props.onRestoreCheckpoint(chat.id, hash)}
          onInit={() => props.onInitRepo(chat.id)}
          onRefresh={() => props.onRefreshCheckpoints(chat.id)}
        />
      )}

      <div className="messages">
        <MessageView
          chat={chat}
          streaming={streaming}
          actions={{
            onRewind: (index) => props.onRewind(chat.id, index),
            onBranch: (index) => props.onBranch(chat.id, index),
            onQuote: quote,
            onPreview: props.onPreview,
            onAttach: attachPath,
          }}
        />
        {draft && (
          <div className="msg assistant drafting">
            <div className="role">Assistant</div>
            {draft.reasoning && (
              <details className="reasoning" open>
                <summary>reasoning</summary>
                <pre>{draft.reasoning}</pre>
              </details>
            )}
            <div className="content">{draft.content || (streaming ? "…" : "")}</div>
          </div>
        )}
        {Object.values(toolCards).map((card) => <ToolCardView key={card.id} card={card} />)}
        <div ref={bottomRef} />
      </div>

      <div className="composer">
        <button className="link" title="Attach files or images" onClick={browse}>Attach</button>
        <textarea
          ref={textareaRef}
          value={text}
          placeholder={basalt?.running ? "Message… (Enter to send)" : "Start Basalt in Settings first"}
          disabled={!basalt?.running || streaming}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        {streaming ? (
          <button className="danger" onClick={props.onStop}>Stop</button>
        ) : (
          <button className="primary" onClick={send} disabled={!canSend}>Send</button>
        )}
      </div>
      {attachments.length > 0 && (
        <div className="attachment-row">
          {attachments.map((attachment, i) => (
            <span key={i} className="attachment" title={attachment.path ?? attachment.name}>
              {attachment.mediaType.startsWith("image/") ? "🖼" : attachment.mediaType.startsWith("text/") ? "📄" : "📎"} {attachment.name}
              <button className="link" onClick={() => setAttachments((list) => list.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
        </div>
      )}
      <div className="hint">
        {config?.chat.mode} · tools {chat.useTools ? "on" : "off"} · thinking {chat.thinking} · checkpoints {config?.checkpoints.enabled ? "on" : "off"}
      </div>
    </div>
  );
}
