import { useEffect, useRef, useState } from "react";
import { Markdown } from "../lib/markdown";
import { pickFiles, pickFolder, readFiles, saveTextFile } from "../folderPicker";
import { trace } from "../trace";
import type {
  PendingAttachment,
  BasaltState,
  Chat,
  ChatMessage,
  Checkpoint,
  CheckpointStatus,
  Config,
  Deliverable,
  PreviewArtifact,
  Skill,
  StoredAttachment,
  ToolCard,
} from "../types";
import { CheckpointsPanel } from "./CheckpointsPanel";
import { FileCard } from "./FileCard";
import { FilesAccordion } from "./FilesAccordion";
import { Composer } from "./Composer";
import { ResponseSettings } from "./ResponseSettings";

export interface AssistantDraft {
  content: string;
  reasoning: string;
  /** Saved skills whose instructions were injected for this answer. */
  skills?: string[];
}

interface Props {
  chat: Chat | null;
  draft: AssistantDraft | null;
  toolCards: Record<string, ToolCard>;
  streaming: boolean;
  config: Config | null;
  basalt: BasaltState | null;
  availableTools?: string[];
  availableToolGroups?: Array<{ name: string; description?: string | null; tools: string[] }>;
  toolServers?: Array<{ name: string; ready: boolean; tools: number; error: string | null; disabled: boolean }>;
  skillsList?: Skill[];
  onSaveSkill?: (id: string, patch: Partial<Skill>) => void;
  checkpoints: Checkpoint[];
  checkpointStatus: CheckpointStatus | null;
  onSend: (text: string, attachments: PendingAttachment[]) => void;
  onStop: () => void;
  onClearNotice: () => void;
  whileBusy: "wait" | "queue";
  onPatch: (chatId: string, patch: Record<string, unknown>) => void;
  onSetModel: (chatId: string, model: string) => void;
  onRename: (chatId: string, title: string) => void;
  onDelete: (chatId: string) => void;
  onBranch: (chatId: string, index: number) => void;
  onRewind: (chatId: string, index: number) => void;
  composerSeed: { text: string; nonce: number; chatId?: string } | null;
  /** Clears the seed once it has been applied, so it cannot resurface later. */
  onSeedApplied?: () => void;
  onRefreshCheckpoints: (chatId: string) => void;
  onCreateCheckpoint: (chatId: string) => void;
  onRestoreCheckpoint: (chatId: string, hash: string) => void;
  onPreview: (artifact: PreviewArtifact) => void;
}

function HeaderIcon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const HEADER_ICONS = {
  models: "M4 6h16v12H4z M4 10h16",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  chevron: "M6 9l6 6 6-6",
  ellipsis: "M12 6h.01 M12 12h.01 M12 18h.01",
  sliders: "M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M14 4v4 M8 10v4 M16 16v4",
  x: "M18 6L6 18 M6 6l12 12",
  shield: "M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z",
  rename: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z M13 6l4 4",
  download: "M12 3v12 M7 10l5 5 5-5 M5 21h14",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  check: "M20 6L9 17l-5-5",
};

function formatTokens(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}K` : String(Math.round(value));
}

function estimateTokens(messages: Chat["messages"]): number {
  let chars = 0;
  for (const message of messages) {
    chars += message.content.length + (message.reasoning?.length ?? 0);
    chars += (message.toolCalls ?? []).reduce((sum, call) => sum + JSON.stringify(call.arguments ?? {}).length, 0);
  }
  return Math.ceil(chars / 4);
}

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
          {card.output && <pre className="tool-output">{card.output.slice(-6000)}</pre>}
          {card.result !== undefined && <pre className="tool-result">{card.result}</pre>}
        </div>
      )}
    </div>
  );
}

/** All tool runs of this turn on one line: tool names, ok count, error count, live progress. */
function ToolSummary({ cards }: { cards: Record<string, ToolCard> }) {
  const list = Object.values(cards);
  const done = list.filter((card) => card.status === "done").length;
  const failed = list.filter((card) => card.status === "error").length;
  const running = list.filter((card) => card.status === "running");
  const names = [...new Set(list.map((card) => card.name || "tool"))];
  const [open, setOpen] = useState(false);

  // A tick so a long-running command shows an advancing timer instead of looking stuck.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running.length) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running.length]);

  const started = running.reduce((min, card) => Math.min(min, card.startedAt ?? Infinity), Infinity);
  const elapsed = Number.isFinite(started) ? Math.max(0, Math.round((now - started) / 1000)) : 0;
  const budget = running.reduce((max, card) => Math.max(max, card.timeoutMs ?? 0), 0);
  const latest = running.at(-1)?.output?.split(/\r?\n/).filter(Boolean).at(-1)?.trim() ?? "";

  return (
    <div className="tool-summary">
      <button type="button" className="tool-summary__head" onClick={() => setOpen((value) => !value)} title={names.join(", ")}>
        <span className="tool-summary__label">Tools</span>
        <span className="tool-summary__names">{names.slice(0, 3).join(", ")}{names.length > 3 ? "…" : ""}</span>
        <span className="tool-summary__stats">
          {running.length > 0 && (
            <span className="tool-summary__stat run" title={budget ? "time running / asked budget" : undefined}>
              {running.length} running · {elapsed}s{budget ? ` / ${Math.round(budget / 1000)}s` : ""}
            </span>
          )}
          <span className="tool-summary__stat ok">{done} done</span>
          {failed > 0 && <span className="tool-summary__stat err">{failed} errors</span>}
        </span>
        <span className="tool-summary__hint">{open ? "hide" : `${list.length} run${list.length === 1 ? "" : "s"}`}</span>
      </button>
      {running.length > 0 && latest && (
        <div className="tool-summary__live" title={latest}>
          {latest.length > 160 ? `${latest.slice(0, 160)}…` : latest}
        </div>
      )}
      {running.length > 0 && (
        <span className="tool-summary__bar" aria-hidden="true">
          <span />
        </span>
      )}
      {open && (
        <div className="tool-summary__body">
          {list.map((card) => (
            <ToolCardView key={card.id} card={card} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The saved skills whose instructions this answer followed, shown like the tool summary. */
function SkillPills({ names }: { names?: string[] }) {
  if (!names?.length) return null;
  return (
    <div className="msg-skills" title="saved skills used for this answer">
      <span className="msg-skills__label">✦ skill</span>
      {names.map((name) => (
        <span key={name} className="skill-pill">{name}</span>
      ))}
    </div>
  );
}

/** A timing figure: milliseconds under a second, seconds after that. */
function metricSeconds(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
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

  const messages = chat.messages;
  /** An answer that came in several assistant turns: only its last message stays open. */
  const blank = (message: ChatMessage): boolean =>
    !String(message.content ?? "").trim() &&
    !String(message.reasoning ?? "").trim() &&
    !message.toolCalls?.length &&
    !message.deliverables?.length;

  const runs: number[][] = [];
  let current: number[] = [];
  messages.forEach((message, index) => {
    if (message.role === "user") {
      if (current.length) runs.push(current);
      current = [];
      return;
    }
    if (message.role !== "assistant" || blank(message)) return;
    current.push(index);
  });
  if (current.length) runs.push(current);
  const earlier = new Set<number>(runs.flatMap((run) => run.slice(0, -1)));

  // The same file edited several times in one chat gets one card, with the changes as history.
  const byPath = new Map<string, Deliverable[]>();
  const firstSeen = new Map<string, number>();
  messages.forEach((message, index) => {
    for (const file of message.deliverables ?? []) {
      const list = byPath.get(file.abs) ?? [];
      list.push(file);
      byPath.set(file.abs, list);
      if (!firstSeen.has(file.abs)) firstSeen.set(file.abs, index);
    }
  });
  const ownsFile = (index: number, file: Deliverable) => firstSeen.get(file.abs) === index;

  // Which run each message belongs to, and the words that name its finished output. A file the turn
  // never mentions again is a working file; the ones the answer or the question names stay visible.
  const runOf = new Map<number, number[]>();
  for (const run of runs) for (const index of run) runOf.set(index, run);
  const mentions = (text: string, file: Deliverable): boolean => {
    const haystack = text.toLowerCase();
    return (
      haystack.includes(file.name.toLowerCase()) ||
      haystack.includes(file.abs.toLowerCase()) ||
      haystack.includes(file.path.toLowerCase())
    );
  };
  const isFinalFile = (run: number[], file: Deliverable): boolean => {
    const answer = messages[run[run.length - 1]]?.content ?? "";
    const question = run[0] > 0 ? (messages[run[0] - 1]?.content ?? "") : "";
    return mentions(answer, file) || mentions(question, file);
  };
  /** The working files of one run: everything it wrote that its answer does not present as output. */
  const workingFiles = (run: number[]): Deliverable[] => {
    const files: Deliverable[] = [];
    for (const index of run) {
      for (const file of messages[index].deliverables ?? []) {
        if (!ownsFile(index, file) || isFinalFile(run, file)) continue;
        files.push(file);
      }
    }
    return files;
  };

  const renderAssistant = (index: number, step: boolean) => {
    const message = messages[index];
    return (
      <div className={`msg assistant${step ? " msg--step" : ""}`}>
        {!step && <div className="role">Assistant</div>}
        <SkillPills names={message.skills} />
        {message.reasoning && (
          <details className="reasoning">
            <summary>reasoning</summary>
            <pre>{message.reasoning}</pre>
          </details>
        )}
        <div className="content md">{message.content ? <Markdown text={message.content} /> : "…"}</div>
        {message.toolCalls?.map((call) => (
          <div key={call.id} className="inline-tool">
            <span className="tool-name">{call.name}</span>
            <span className="inline-args">{pretty(call.arguments).slice(0, 200)}</span>
          </div>
        ))}
        {message.deliverables?.length && !step ? (
          <div className="deliverables">
            {message.deliverables
              .filter((file) => ownsFile(index, file))
              .filter((file) => runOf.get(index) && isFinalFile(runOf.get(index)!, file))
              .map((file: Deliverable) => (
              <FileCard
                key={file.abs}
                file={file}
                workspace={chat.workspace}
                history={byPath.get(file.abs)}
                onPreview={actions.onPreview ?? (() => undefined)}
                onAttach={actions.onAttach ?? (() => undefined)}
              />
            ))}
          </div>
        ) : null}
        {(() => {
          // A single-step turn can still leave working files: fold those, keep the rest as cards.
          const run = runOf.get(index);
          if (step || !run || run.length > 1) return null;
          const scratch = (message.deliverables ?? []).filter(
            (file) => ownsFile(index, file) && !isFinalFile(run, file),
          );
          if (scratch.length === 0) return null;
          return (
            <FilesAccordion
              files={scratch}
              workspace={chat.workspace}
              history={byPath}
              onPreview={actions.onPreview ?? (() => undefined)}
              onAttach={actions.onAttach ?? (() => undefined)}
            />
          );
        })()}
        {!step && (
          <div className="msg-meta">
            {typeof message.ts === "number" && (
              <time dateTime={new Date(message.ts).toISOString()} title={new Date(message.ts).toLocaleString()}>
                {relTime(message.ts)}
              </time>
            )}
            {message.metrics && (
              <span className="msg-metrics">
                {message.metrics.ttftMs != null && (
                  <span title="time to first token (reported by the server)">
                    TTFT {metricSeconds(message.metrics.ttftMs)}
                  </span>
                )}
                <span title="total elapsed time, from sending the message to this answer">
                  TET {metricSeconds(message.metrics.elapsedMs)}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {messages.map((message, i) => {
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
        if (blank(message)) {
          return null;
        }
        const run = runs.find((group) => group.includes(i));
        if (run && run.length > 1 && run[0] === i) {
          const steps = run.slice(0, -1);
          // A card belongs to the file, not to the bubble: the working files of the whole run go into
          // one collapsed row, and only the files its answer presents stay as normal cards.
          const files = workingFiles(run);
          return (
            <div key={i}>
              {files.length > 0 && (
                <FilesAccordion
                  files={files}
                  workspace={chat.workspace}
                  history={byPath}
                  onPreview={actions.onPreview ?? (() => undefined)}
                  onAttach={actions.onAttach ?? (() => undefined)}
                />
              )}
              <details className="steps">
                <summary>{run.length - 1} earlier message{run.length > 2 ? "s" : ""} while working</summary>
                {steps.map((index) => (
                  <div key={index}>{renderAssistant(index, true)}</div>
                ))}
              </details>
            </div>
          );
        }
        if (earlier.has(i)) {
          return null;
        }
        return renderAssistant(i, false);
      })}
    </>
  );
}

export function ChatView(props: Props) {
  const { chat, draft, toolCards, streaming, config, basalt } = props;
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState("");
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [responseOpen, setResponseOpen] = useState(false);
  const [queued, setQueued] = useState<{ text: string; attachments: PendingAttachment[] } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat?.messages.length, draft?.content, draft?.reasoning, toolCards]);

  const seed = props.composerSeed;
  useEffect(() => {
    if (!seed) return;
    // A seed belongs to one chat and is used once: switching views must never bring an old
    // prompt back, and another chat must not receive this one's.
    if (seed.chatId && seed.chatId !== chat?.id) return;
    setText(seed.text);
    props.onSeedApplied?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  useEffect(() => {
    if (streaming || !queued) return;
    const next = queued;
    setQueued(null);
    if (next.text.trim()) props.onSend(next.text, next.attachments);
  }, [streaming, queued]);

  /** Same file dropped twice must not produce two chips: keyed by name, size and modified time. */
  const attachmentKey = (file: PendingAttachment): string =>
    `${file.name}|${file.size ?? ""}|${file.lastModified ?? ""}`;

  const addFiles = (files: PendingAttachment[]) => {
    setAttachments((current) => {
      const known = new Set(current.map(attachmentKey));
      const fresh = files.filter((file) => !known.has(attachmentKey(file)));
      return [...current, ...fresh];
    });
  };

  const dropFiles = async (list: FileList | File[]) => {
    const files = await readFiles([...list]);
    if (files.length === 0) return;
    addFiles(files);
  };

  // One set of listeners for the whole window; the drop used to be handled here *and* by the
  // element's own onDrop, which inserted the same files twice.
  const dropFilesRef = useRef(dropFiles);
  dropFilesRef.current = dropFiles;
  const draggingRef = useRef(false);

  useEffect(() => {
    const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const onDragOver = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
      if (!draggingRef.current) {
        draggingRef.current = true;
        setDragging(true);
      }
    };
    const onDrop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      draggingRef.current = false;
      setDragging(false);
      if (e.dataTransfer?.files?.length) void dropFilesRef.current(e.dataTransfer.files);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) {
        draggingRef.current = false;
        setDragging(false);
      }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragleave", onDragLeave);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragleave", onDragLeave);
    };
  }, []);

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
  };

  const browse = async () => {
    const files = await pickFiles();
    if (files.length === 0) return;
    addFiles(files);
  };

  const browseFolder = async () => {
    const folder = await pickFolder();
    if (!folder) return;
    const res = await fetch(`/api/files?dir=${encodeURIComponent(folder)}`);
    if (!res.ok) return;
    const data = (await res.json()) as { entries?: Array<{ path: string; name: string; isDir: boolean }> };
    const entries = data.entries ?? [];
    const textExt = /^(txt|md|markdown|csv|ts|tsx|js|jsx|py|json|css|rs|go|sh|html?|ya?ml|toml|xml|log)$/i;
    const loaded: PendingAttachment[] = [];
    for (const entry of entries) {
      if (entry.isDir || !textExt.test(entry.name)) continue;
      const abs = `${folder}\\${entry.path}`;
      const fileRes = await fetch(`/api/file?path=${encodeURIComponent(abs)}&root=${encodeURIComponent(folder)}`);
      if (!fileRes.ok) continue;
      const content = await fileRes.text();
      loaded.push({ name: entry.name, mediaType: "text/plain", dataBase64: btoa(unescape(encodeURIComponent(content))), path: abs });
    }
    if (loaded.length === 0) return;
    setAttachments((current) => [...current, ...loaded]);
  };

  const attachPath = (abs: string) => {
    setAttachments((current) => [
      ...current,
      { name: abs.split(/[\\/]/).pop() ?? abs, mediaType: "application/octet-stream", dataBase64: "", path: abs },
    ]);
  };

  const models = config?.models ?? [];
  const selectedAlias = chat.model ?? models[0]?.alias ?? "";
  const modelLabel = selectedAlias || "No model loaded";
  const folderName = chat.workspace.split(/[\\/]/).filter(Boolean).pop() || chat.workspace;
  const usedTokens = estimateTokens(chat.messages);
  const maxContext = models.find((model) => (model.alias || model.model) === selectedAlias)?.maxContext ?? models[0]?.maxContext ?? 131072;
  const contextPct = Math.min(100, Math.round((usedTokens / maxContext) * 100));
  const stats = basalt?.stats ?? null;
  const speed = {
    tps: stats?.tps != null ? `${stats.tps.toFixed(1)} tok/s` : "— tok/s",
    ppts: stats?.prefillTps != null ? stats.prefillTps.toFixed(1) : "—",
  };

  const changeFolder = async () => {
    const picked = await pickFolder();
    if (picked) props.onPatch(chat.id, { workspace: picked });
  };

  const changeFolderDefault = () => {
    if (config?.workspaceRoot) props.onPatch(chat.id, { workspace: config.workspaceRoot });
  };

  const openInDirectory = async (dir: string) => {
    try {
      await fetch(`/api/files/open?path=${encodeURIComponent(dir)}&root=${encodeURIComponent(chat.workspace)}&how=directory`);
    } catch {
      /* the folder may be gone; nothing to open */
    }
  };

  const downloadSessionLog = async () => {
    trace("download-session-log: click", { chatId: chat.id, title: chat.title });
    try {
      const res = await fetch(`/api/chats/${chat.id}/export`);
      trace("download-session-log: export response", { status: res.status, ok: res.ok });
      if (!res.ok) return;
      const contents = await res.text();
      trace("download-session-log: export bytes", { bytes: contents.length });
      const name = (chat.title || "chat").replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80) || "chat";
      const saved = await saveTextFile(`${name}-session-log.json`, contents);
      trace("download-session-log: saved", { saved, name });
    } catch (e) {
      trace("download-session-log: error", e instanceof Error ? e.message : String(e));
      window.alert(`Download session log failed:\n${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className={`chat ${dragging ? "dragging" : ""}`}>
      {dragging && <div className="drop-overlay">Drop files to attach</div>}
      <header className="chat-header">
        <div className="chat-header__row">
          {renaming ? (
            <input
              className="chat-header__rename"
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
            <h1 className="chat-header__title" title={chat.title}>{chat.title || "New chat"}</h1>
          )}
          <button
            type="button"
            className="chat-pill chat-pill--model"
            title="Choose model"
            aria-haspopup="menu"
            aria-expanded={modelOpen}
            onClick={() => { setModelOpen((v) => !v); setMenuOpen(false); }}
          >
            <HeaderIcon d={HEADER_ICONS.models} size={15} />
            <span>{modelLabel}</span>
            <HeaderIcon d={HEADER_ICONS.chevron} size={12} />
          </button>
          <button
            type="button"
            className="chat-pill chat-pill--folder"
            title={`Open ${chat.workspace} in the file manager`}
            onClick={() => void openInDirectory(chat.workspace)}
          >
            <HeaderIcon d={HEADER_ICONS.folder} size={14} />
            <span>{folderName}</span>
          </button>
          <span className="chat-header__spacer" />
          <div
            className="chat-pill chat-pill--speed"
            title={
              basalt?.stats
                ? `Last request: ${basalt.stats.promptTokens.toLocaleString()} prompt tokens read at ${
                    basalt.stats.prefillTps != null ? `${basalt.stats.prefillTps.toFixed(1)} tok/s` : "—"
                  } · ${basalt.stats.generated.toLocaleString()} generated · ${(basalt.stats.tps ?? 0).toFixed(1)} tok/s`
                : "Speed of the last request: generation (tok/s) and prompt reading (ppts)"
            }
          >
            <span>{speed.tps}</span>
            <span className="chat-pill__dot">·</span>
            <span>{speed.ppts} ppts</span>
          </div>
          <div className="chat-meter" title="Estimated context usage">
            <span className="chat-meter__text">{formatTokens(usedTokens)} / {formatTokens(maxContext)}</span>
            <span className="chat-meter__bar"><span className="chat-meter__fill" style={{ width: `${contextPct}%` }} /></span>
          </div>
          <button
            type="button"
            className="chat-header__menu-btn"
            title="Chat options"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => { setMenuOpen((v) => !v); setModelOpen(false); }}
          >
            <HeaderIcon d={HEADER_ICONS.ellipsis} size={18} />
          </button>
        </div>

        {modelOpen && (
          <div className="chat-menu" role="menu">
            {models.map((model) => {
              const alias = model.alias || model.model;
              return (
                <button
                  key={alias}
                  type="button"
                  role="menuitemradio"
                  aria-checked={alias === selectedAlias}
                  className="chat-menu__row"
                  onClick={() => { props.onSetModel(chat.id, alias); setModelOpen(false); }}
                >
                  <span>{alias}</span>
                  {alias === selectedAlias ? <HeaderIcon d={HEADER_ICONS.check} size={15} /> : null}
                </button>
              );
            })}
            {models.length === 0 && <p className="chat-menu__empty">No model loaded</p>}
          </div>
        )}

        {menuOpen && (
          <div className="chat-menu" role="menu">
            <button type="button" className="chat-menu__row" onClick={() => { setMenuOpen(false); setResponseOpen(true); }}>
              <HeaderIcon d={HEADER_ICONS.sliders} size={16} /> Response settings
            </button>
            <button type="button" className="chat-menu__row" onClick={() => { setMenuOpen(false); void changeFolder(); }}>
              <HeaderIcon d={HEADER_ICONS.folder} size={16} /> Project folder: {folderName}. Change it.
            </button>
            <button type="button" className="chat-menu__row" onClick={() => { setMenuOpen(false); changeFolderDefault(); }}>
              <HeaderIcon d={HEADER_ICONS.x} size={16} /> Use the default folder
            </button>
            <button
              type="button"
              className="chat-menu__row"
              onClick={() => { setMenuOpen(false); setShowCheckpoints((s) => !s); props.onRefreshCheckpoints(chat.id); }}
            >
              <HeaderIcon d={HEADER_ICONS.shield} size={16} /> Checkpoints
            </button>
            <button
              type="button"
              className="chat-menu__row"
              onClick={() => { setMenuOpen(false); setTitle(chat.title); setRenaming(true); }}
            >
              <HeaderIcon d={HEADER_ICONS.rename} size={16} /> Rename chat
            </button>
            <button
              type="button"
              className="chat-menu__row"
              onClick={() => { trace("header-menu: download session log"); setMenuOpen(false); void downloadSessionLog(); }}
            >
              <HeaderIcon d={HEADER_ICONS.download} size={16} /> Download session log
            </button>
            <button type="button" className="chat-menu__row chat-menu__row--danger" onClick={() => { setMenuOpen(false); props.onDelete(chat.id); }}>
              <HeaderIcon d={HEADER_ICONS.trash} size={16} /> Delete chat
            </button>
          </div>
        )}
      </header>

      {basalt && !basalt.running && <div className="banner">Basalt is not running — start it in Settings.</div>}

      {showCheckpoints && (
        <CheckpointsPanel
          status={props.checkpointStatus}
          checkpoints={props.checkpoints}
          enabled={!!config?.checkpoints.enabled}
          onCreate={() => props.onCreateCheckpoint(chat.id)}
          onRestore={(hash) => props.onRestoreCheckpoint(chat.id, hash)}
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
            <SkillPills names={draft.skills} />
            {draft.reasoning && (
              <details className="reasoning" open>
                <summary>reasoning</summary>
                <pre>{draft.reasoning}</pre>
              </details>
            )}
            <div className="content md">{draft.content ? <Markdown text={draft.content} /> : streaming ? "…" : ""}</div>
          </div>
        )}
        {Object.keys(toolCards).length > 0 && <ToolSummary cards={toolCards} />}
        <div ref={bottomRef} />
      </div>

      <Composer
        chat={chat}
        text={text}
        setText={setText}
        attachments={attachments}
        onRemoveAttachment={(index) => setAttachments((list) => list.filter((_, j) => j !== index))}
        canChat={!!basalt?.running}
        canSend={canSend}
        streaming={streaming}
        whileBusy={props.whileBusy}
        queued={queued !== null}
        onSend={send}
        onQueue={() => {
          if (!canSend) return;
          setQueued({ text, attachments });
          setText("");
          setAttachments([]);
        }}
        onStop={props.onStop}
        onPatch={(patch) => props.onPatch(chat.id, patch)}
        onBrowse={browse}
        onBrowseFolder={browseFolder}
        onCreateCheckpoint={() => props.onCreateCheckpoint(chat.id)}
      />

      <ResponseSettings
        open={responseOpen}
        chat={chat}
        tools={props.availableTools ?? []}
        toolGroups={props.availableToolGroups ?? []}
        toolServers={props.toolServers ?? []}
        skills={props.skillsList ?? []}
        onClose={() => setResponseOpen(false)}
        onSave={(response, selection) => {
          props.onPatch(chat.id, {
            response,
            tools: selection.tools,
            skills: selection.skills,
            skillSettings: selection.skillSettings,
          });
        }}
      />
    </div>
  );
}
