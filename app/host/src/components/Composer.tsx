import { useEffect, useRef, useState } from "react";
import type { CompositionEvent } from "react";
import type { Chat, GateMode, PendingAttachment, ThinkingLevel } from "../types";

const MODES: Array<{ value: GateMode; label: string; hint: string }> = [
  { value: "chat", label: "Chat only", hint: "Just talk — cannot read your files or run commands" },
  { value: "manual", label: "Ask first", hint: "Asks your permission before running commands or editing files" },
  { value: "plan", label: "Read only", hint: "Reads files and plans steps without changing anything" },
  { value: "bypass", label: "Auto", hint: "Reads, edits files, and runs commands automatically" },
];

const EFFORTS = ["Off", "Low", "Medium", "High", "Max"] as const;
const THINKING_VALUE: Record<string, ThinkingLevel> = { Off: "none", Low: "low", Medium: "medium", High: "high", Max: "max" };
const BUDGETS: Array<[number, string]> = [[0, "No limit"], [2048, "2K"], [8192, "8K"], [32768, "32K"]];

type Menu = "add" | "thinking" | "mode" | null;

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  plus: "M12 5v14 M5 12h14",
  thinking: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.8.7 1 1.5 1 2.5h6c0-1 .2-1.8 1-2.5A6 6 0 0 0 12 3z",
  chat: "M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z",
  shield: "M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  bolt: "M13 2L4 14h6l-1 8 9-12h-6z",
  chevron: "M6 9l6 6 6-6",
  attach: "M20 11H8a4 4 0 0 0 0 8h8 M16 7l-8 8",
  folderPlus: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M12 11v6 M9 14h6",
  slash: "M17 4L7 20",
  mic: "M12 2a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z M19 10a7 7 0 0 1-14 0 M12 17v4",
  arrowUp: "M12 19V5 M5 12l7-7 7 7",
  stop: "M6 6h12v12H6z",
  copy: "M9 9h11v11H9z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  refresh: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  check: "M20 6L9 17l-5-5",
};

interface Props {
  chat: Chat;
  text: string;
  setText: (value: string) => void;
  attachments: PendingAttachment[];
  onRemoveAttachment: (index: number) => void;
  canChat: boolean;
  canSend: boolean;
  streaming: boolean;
  whileBusy: "wait" | "queue";
  queued: boolean;
  onSend: () => void;
  onQueue: () => void;
  onStop: () => void;
  onPatch: (patch: Record<string, unknown>) => void;
  onBrowse: () => void;
  onBrowseFolder: () => void;
  onCreateCheckpoint: () => void;
}

export function Composer(props: Props) {
  const { chat, text, setText, attachments, onRemoveAttachment, streaming } = props;
  const [menu, setMenu] = useState<Menu>(null);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Voice typing (and other IME input) can write its composed text back after the state has been
  // cleared on send; remember a clear that has to wait for the composition to finish.
  const composingRef = useRef(false);
  const pendingClearRef = useRef(false);

  useEffect(() => {
    if (text !== "") return;
    const element = textareaRef.current;
    if (!element || element.value === "") return;
    if (composingRef.current) {
      pendingClearRef.current = true;
      return;
    }
    element.value = "";
  }, [text]);

  const onCompositionStart = () => {
    composingRef.current = true;
  };

  const onCompositionEnd = (event: CompositionEvent<HTMLTextAreaElement>) => {
    composingRef.current = false;
    if (pendingClearRef.current) {
      pendingClearRef.current = false;
      event.currentTarget.value = "";
    }
  };

  useEffect(() => {
    if (!streaming) return;
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [streaming]);

  useEffect(() => {
    if (!slashOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSlashOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slashOpen]);

  const submit = () => {
    if (streaming && props.whileBusy === "queue") {
      props.onQueue();
      return;
    }
    props.onSend();
  };

  const mode = MODES.find((option) => option.value === chat.mode) ?? MODES[1];
  const effortKey = chat.thinking === "none" ? "Off" : chat.thinking === "default" ? "Medium" : chat.thinking.charAt(0).toUpperCase() + chat.thinking.slice(1);
  const effort = (EFFORTS as readonly string[]).includes(effortKey) ? effortKey : "Medium";
  const budget = chat.thinkingBudget ?? 0;

  const slashCommands = [
    { id: "/checkpoint", label: "Save a checkpoint now", hint: "Snapshot the workspace and chat", run: () => { props.onCreateCheckpoint(); } },
    { id: "/attach", label: "Add files or photos", hint: "Pick files to attach", run: () => { void props.onBrowse(); } },
    { id: "/clear", label: "Clear the input", hint: "Empty this message", run: () => setText("") },
  ].filter((command) => command.id.includes(slashQuery.replace(/^\//, "")) || command.label.toLowerCase().includes(slashQuery.toLowerCase()));

  const closeMenus = () => setMenu(null);

  return (
    <div className="composer" ref={cardRef}>
      <div className="composer-card">
        <div className="composer-status">
          <span className="composer-status__item">{chat.messages.length} messages</span>
          {streaming && <span className="composer-status__item">{elapsed}s</span>}
          <span className="composer-status__spacer" />
          <button type="button" className="composer-status__icon" title="Copy the chat" onClick={() => void navigator.clipboard?.writeText(chat.messages.map((m) => `${m.role}: ${m.content}`).join("\n"))}>
            <Icon d={ICONS.copy} size={14} />
          </button>
          <button type="button" className="composer-status__icon" title="New checkpoint" onClick={props.onCreateCheckpoint}>
            <Icon d={ICONS.refresh} size={14} />
          </button>
        </div>

        {attachments.length > 0 && (
          <div className="composer-attachments">
            {attachments.map((attachment, index) => (
              <span key={index} className="attachment" title={attachment.path ?? attachment.name}>
                {attachment.mediaType.startsWith("image/") ? "🖼" : attachment.mediaType.startsWith("text/") ? "📄" : "📎"} {attachment.name}
                <button type="button" className="link" onClick={() => onRemoveAttachment(index)}>×</button>
              </span>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          className="composer-input"
          value={text}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          rows={1}
          placeholder={
            streaming && props.whileBusy === "queue"
              ? "Write a message — it will be sent after the answer…"
              : props.canChat
                ? "Message…"
                : "Load a model to start chatting…"
          }
          disabled={!props.canChat || (streaming && props.whileBusy === "wait")}
          onChange={(event) => {
            const value = event.target.value;
            setText(value);
            if (value.trimStart().startsWith("/")) {
              setSlashOpen(true);
              setSlashQuery(value.trimStart().split(/\s/)[0]);
            } else if (slashOpen) {
              setSlashOpen(false);
            }
          }}
          onKeyDown={(event) => {
            // While a composition (voice typing, IME) is open, Enter confirms the candidate text
            // rather than sending the message.
            if (composingRef.current || event.nativeEvent.isComposing) return;
            if (slashOpen && slashCommands.length > 0 && event.key === "Enter") {
              event.preventDefault();
              const command = slashCommands[0];
              setSlashOpen(false);
              command.run();
              return;
            }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />

        <div className="composer-bar">
          <div className="composer-bar__group">
            <button type="button" className="composer-icon-btn" title="Add or open" aria-haspopup="menu" aria-expanded={menu === "add"} onClick={() => setMenu((current) => (current === "add" ? null : "add"))}>
              <Icon d={ICONS.plus} size={20} />
            </button>
            <button type="button" className="composer-choice" title="Reasoning effort" aria-haspopup="menu" aria-expanded={menu === "thinking"} onClick={() => setMenu((current) => (current === "thinking" ? null : "thinking"))}>
              <Icon d={ICONS.thinking} size={15} />
              <span>{effort}</span>
              <Icon d={ICONS.chevron} size={12} />
            </button>
            <button type="button" className="composer-choice" title="Mode" aria-haspopup="menu" aria-expanded={menu === "mode"} onClick={() => setMenu((current) => (current === "mode" ? null : "mode"))}>
              <Icon d={mode.value === "chat" ? ICONS.chat : mode.value === "plan" ? ICONS.search : mode.value === "bypass" ? ICONS.bolt : ICONS.shield} size={15} />
              <span>{mode.label}</span>
              <Icon d={ICONS.chevron} size={12} />
            </button>
          </div>
          <div className="composer-bar__group">
            <button type="button" className="composer-icon-btn" title="Voice input is not available" disabled>
              <Icon d={ICONS.mic} size={17} />
            </button>
            {streaming && props.whileBusy === "wait" ? (
              <button type="button" className="composer-send composer-send--stop" title="Stop" onClick={props.onStop}>
                <Icon d={ICONS.stop} size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="composer-send"
                title={streaming && props.whileBusy === "queue" ? "Send after the answer" : "Send"}
                disabled={!props.canSend}
                onClick={submit}
              >
                <Icon d={ICONS.arrowUp} size={17} />
              </button>
            )}
          </div>
        </div>

        {menu === "add" && (
          <div className="composer-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => { closeMenus(); void props.onBrowse(); }}>
              <Icon d={ICONS.attach} size={16} /> Add files or photos
            </button>
            <button type="button" role="menuitem" onClick={() => { closeMenus(); void props.onBrowseFolder(); }}>
              <Icon d={ICONS.folderPlus} size={16} /> Add folder
            </button>
            <button type="button" role="menuitem" onClick={() => { closeMenus(); setSlashOpen(true); setText("/"); }}>
              <Icon d={ICONS.slash} size={16} /> Slash commands
            </button>
          </div>
        )}

        {menu === "thinking" && (
          <div className="composer-menu composer-menu--wide" role="menu">
            <p className="composer-menu__heading">Reasoning effort</p>
            {EFFORTS.map((option) => (
              <button
                key={option}
                type="button"
                role="menuitemradio"
                aria-checked={effort === option}
                className="composer-menu__row"
                onClick={() => { props.onPatch({ thinking: THINKING_VALUE[option] }); closeMenus(); }}
              >
                <span>{option}</span>
                {effort === option ? <Icon d={ICONS.check} size={15} /> : null}
              </button>
            ))}
            <p className="composer-menu__heading">Token limit</p>
            {BUDGETS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={budget === value}
                className="composer-menu__row"
                disabled={effort === "Off"}
                onClick={() => { props.onPatch({ thinkingBudget: value }); closeMenus(); }}
              >
                <span>{label}</span>
                {budget === value ? <Icon d={ICONS.check} size={15} /> : null}
              </button>
            ))}
          </div>
        )}

        {menu === "mode" && (
          <div className="composer-menu composer-menu--wide" role="menu">
            {MODES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={mode.value === option.value}
                className="composer-menu__row composer-menu__row--mode"
                onClick={() => { props.onPatch({ mode: option.value }); closeMenus(); }}
              >
                <span className="composer-menu__icon">
                  <Icon d={option.value === "chat" ? ICONS.chat : option.value === "plan" ? ICONS.search : option.value === "bypass" ? ICONS.bolt : ICONS.shield} size={18} />
                </span>
                <span className="composer-menu__copy">
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                </span>
                {mode.value === option.value ? <Icon d={ICONS.check} size={15} /> : null}
              </button>
            ))}
          </div>
        )}

        {slashOpen && (
          <div className="composer-menu" role="menu">
            {slashCommands.map((command) => (
              <button
                key={command.id}
                type="button"
                role="menuitem"
                className="composer-menu__row"
                onClick={() => { setSlashOpen(false); command.run(); }}
              >
                <span className="composer-menu__icon">
                  <Icon d={ICONS.slash} size={16} />
                </span>
                <span className="composer-menu__copy">
                  <strong>{command.label}</strong>
                  <small>{command.hint}</small>
                </span>
                <kbd>{command.id}</kbd>
              </button>
            ))}
            {slashCommands.length === 0 && <p className="composer-menu__empty">No command matches {slashQuery}.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
