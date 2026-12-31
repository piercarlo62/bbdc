import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  AvailableModel,
  BasaltModelConfig,
  BasaltState,
  Config,
  DownloadEntry,
  FfmpegStatus,
  GateMode,
  McpStatus,
  StorageInfo,
  ThinkingLevel,
  UpdateCheck,
  UpdateComponent,
  UpdateVersions,
} from "../types";
import { ToolsSettings } from "./ToolsSettings";
import { openLink } from "../openLink";
import pkg from "../../package.json";

const APP_VERSION: string = pkg.version;

export type { McpStatus } from "../types";

interface Props {
  config: Config;
  basalt: BasaltState | null;
  mcp: McpStatus[];
  available: AvailableModel[];
    hfFound: boolean;
  downloads: DownloadEntry[];  onSave: (patch: Partial<Config>) => void;
  onBasalt: (action: "start" | "stop" | "refresh") => void;
  onMcp: (action: "restart") => void;
  onDownload: (id: string) => void;
  onResume: (id: string) => void;
  onScanModels: () => void;
  onPickFolder: (defaultPath?: string) => Promise<string | null>;
  storage: StorageInfo | null;
  onDeleteModel: (name: string) => void;
  update: UpdateCheck | null;
  installedBasalt: string | null;
  versions: UpdateVersions;
  basaltProgress: { received: number; total: number; etaSeconds: number | null } | null;
  appProgress: { received: number; total: number; etaSeconds: number | null } | null;
  updateBusy: boolean;
  onCheckUpdates: () => void;
  onUpdateBasalt: (version?: string) => void;
  onInstallApp: (version?: string) => void;
  ffmpeg: FfmpegStatus | null;
  ffmpegProgress: { phase: string; loaded: number; total: number | null } | null;
  onProbeFfmpeg: () => void;
  onInstallFfmpeg: () => void;
  onOpenDebugLog: () => void;
  debugLog: { enabled: boolean; path: string | null; text: string; lines: number; error: string | null } | null;
  onClose: () => void;
}

const EFFORTS: ThinkingLevel[] = ["none", "low", "medium", "high", "max"];

const SETTINGS_ICONS = {
  appearance: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2",
  models: "M4 6h16v12H4z M4 10h16",
  context: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  tools: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.1-2.1z",
  storage: "M4 6h16v12H4z M8 14h8",
  about: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v6 M12 8h.01",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
};

const PANELS: Array<{ id: string; label: string; icon: string; search: string }> = [
  { id: "appearance", label: "Appearance", icon: SETTINGS_ICONS.appearance, search: "appearance theme light dark reading size font interface scale reply width spacing density motion focus transparency" },
  { id: "models", label: "Models", icon: SETTINGS_ICONS.models, search: "models basalt server download context memory" },
  { id: "context", label: "Context and memory", icon: SETTINGS_ICONS.context, search: "context memory checkpoints compaction workspace mode thinking trace" },
  { id: "tools", label: "Tools", icon: SETTINGS_ICONS.tools, search: "tools mcp custom blocked folders groups shell files search" },
  { id: "storage", label: "Storage", icon: SETTINGS_ICONS.storage, search: "storage workspace attachments folder disk" },
  { id: "about", label: "About", icon: SETTINGS_ICONS.about, search: "about version basalt running loaded pid" },
];

function Icon({ d, size = 17 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function SettingRow({ label, hint, control }: { label: string; hint?: string; control: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-row__copy">
        <strong>{label}</strong>
        {hint ? <p className="hint">{hint}</p> : null}
      </div>
      <div className="setting-row__control">{control}</div>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

/** "1 h 24 m" / "3 m 10 s" for the download ETA. */
function formatEta(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function updateStatus(component: UpdateComponent): string {  switch (component.status) {
    case "available":
      return component.message || "Update available";
    case "current":
      return "Up to date";
    case "error":
      return "Check failed";
    case "unavailable":
      return component.message || "Check unavailable";
  }
}

function aliasOf(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.basalt$/i, "");
}

export function SettingsView({
  config,
  basalt,
  mcp,
  available,
  downloads,
  onSave,
  onBasalt,
  onMcp,
  onDownload,
  onResume,
  onScanModels,
  onPickFolder,
  storage,
  onDeleteModel,
  update,
  installedBasalt,
  versions,
    basaltProgress,
    appProgress,
    updateBusy,
    onCheckUpdates,
    onUpdateBasalt,
    onInstallApp,
  ffmpeg,
  ffmpegProgress,
  onProbeFfmpeg,
  onInstallFfmpeg,
  onOpenDebugLog,
  debugLog,
  onClose,
}: Props) {
  const [section, setSection] = useState("appearance");
  const [theme, setTheme] = useState<"dark" | "light">(config.appearance?.theme ?? "dark");
  const [font, setFont] = useState(config.appearance?.font ?? "Segoe UI");
  const [transparency, setTransparency] = useState<"opaque" | "translucent">(config.appearance?.transparency ?? "opaque");
  const [whileBusy, setWhileBusy] = useState<"wait" | "queue">(config.appearance?.whileBusy ?? "wait");
  const [readingSize, setReadingSize] = useState(config.appearance?.readingSize ?? 14);
  const [uiScale, setUiScale] = useState(config.appearance?.uiScale ?? 1);
  const [replyWidth, setReplyWidth] = useState<"comfortable" | "wide" | "full">(config.appearance?.replyWidth ?? "comfortable");
  const [density, setDensity] = useState<"comfortable" | "compact">(config.appearance?.density ?? "comfortable");
  const [motion, setMotion] = useState<"full" | "reduced">(config.appearance?.motion ?? "full");
  const [focusReading, setFocusReading] = useState(config.appearance?.focusReading ?? false);
  const [updateAuto, setUpdateAuto] = useState(config.update?.autoCheck ?? false);
  const [updateRepo, setUpdateRepo] = useState(config.update?.repo ?? "");
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [root, setRoot] = useState(config.basaltRoot);
  const [modelsFolder, setModelsFolder] = useState(config.modelsFolder);
  const [editingModel, setEditingModel] = useState<number | null>(null);
  /** The list as it was when the edit panel opened, so Cancel can put it back. */
  const [editSnapshot, setEditSnapshot] = useState<Config["models"] | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);

  // the Basalt install (and the models folder) can change outside Settings — follow it
  useEffect(() => {
    setRoot(config.basaltRoot);
  }, [config.basaltRoot]);
  useEffect(() => {
    setModelsFolder(config.modelsFolder);
  }, [config.modelsFolder]);
  const [models, setModels] = useState<BasaltModelConfig[]>(config.models);
  const [host, setHost] = useState(config.server.host);
  const [port, setPort] = useState(config.server.port);
  const [maxRunning, setMaxRunning] = useState(config.server.maxRunning);
  const [apiKey, setApiKey] = useState("");
  const [workspace, setWorkspace] = useState(config.workspaceRoot);
  const [attachmentsDir, setAttachmentsDir] = useState(config.chat.attachmentsDir);
  const [mode, setMode] = useState<GateMode>(config.chat.mode);
  const [useTools, setUseTools] = useState(config.chat.useTools);
  const [defaultThinking, setDefaultThinking] = useState<ThinkingLevel>(config.chat.defaultThinking);
  const [askWorkspace, setAskWorkspace] = useState(config.chat.askWorkspaceOnNewChat);
  const [checkpointsEnabled, setCheckpointsEnabled] = useState(config.checkpoints.enabled);
  const [traceEnabled, setTraceEnabled] = useState(config.debugTrace?.enabled ?? false);
  const [traceDir, setTraceDir] = useState(config.debugTrace?.dir ?? "");
  const [compactionEnabled, setCompactionEnabled] = useState(config.chat.compaction.enabled);
  const [compactionPct, setCompactionPct] = useState(config.chat.compaction.thresholdPct);
  const [compactionKeep, setCompactionKeep] = useState(config.chat.compaction.keepLast);
  const [compactionMode, setCompactionMode] = useState<"summarize" | "drop">(config.chat.compaction.mode);
  const [maxReasoning, setMaxReasoning] = useState(config.chat.maxReasoningTokens);
  const [saved, setSaved] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const persistRef = useRef<() => void>(() => {});
  const firstAutoSave = useRef(true);
  const autoSaveKey = JSON.stringify({
    root,
    modelsFolder,
    models,
    host,
    port,
    maxRunning,
    apiKey,
    workspace,
    checkpointsEnabled,
    theme,
    font,
    readingSize,
    uiScale,
    replyWidth,
    density,
    motion,
    transparency,
    focusReading,
    whileBusy,
    updateAuto,
    updateRepo,
    traceEnabled,
    traceDir,
    mode,
    useTools,
    defaultThinking,
    askWorkspace,
    compactionEnabled,
    compactionPct,
    compactionKeep,
    compactionMode,
    maxReasoning,
    attachmentsDir,
  });
  // Every change is written straight away; the toast confirms it.
  useEffect(() => {
    if (firstAutoSave.current) {
      firstAutoSave.current = false;
      return;
    }
    const timer = window.setTimeout(() => persistRef.current(), 350);
    return () => window.clearTimeout(timer);
  }, [autoSaveKey]);

  /** Writes the current local settings to the host and says so with a toast. */
  const persist = () => {    const patch = {
      basaltRoot: root,
      modelsFolder,
      models,
      server: {
        host,
        port,
        maxRunning,
        apiKey: apiKey || (config.server.apiKeyMasked ? config.server.apiKeyMasked : ""),
      } as unknown as Config["server"],
      workspaceRoot: workspace,
      checkpoints: { enabled: checkpointsEnabled },
      appearance: { theme, font, readingSize, uiScale, replyWidth, density, motion, transparency, focusReading, whileBusy },
      update: { autoCheck: updateAuto, repo: updateRepo },
      debugTrace: { enabled: traceEnabled, dir: traceDir },
      chat: {
        mode,
        useTools,
        thinking: config.chat.thinking,
        defaultThinking,
        askWorkspaceOnNewChat: askWorkspace,
        compaction: { enabled: compactionEnabled, thresholdPct: compactionPct, keepLast: compactionKeep, mode: compactionMode },
        maxReasoningTokens: maxReasoning,
        attachmentsDir,
      },
    };
    onSave(patch);
    setSaved(true);
    window.clearTimeout(saveTimer.current ?? undefined);
    saveTimer.current = window.setTimeout(() => setSaved(false), 1600);
  };
  persistRef.current = persist;

  const pick = async (current: string, apply: (value: string) => void) => {
    const picked = await onPickFolder(current);
    if (picked) apply(picked);
  };

  const updateModel = (index: number, patch: Partial<BasaltModelConfig>) => {
    setModels((list) => list.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  };

  /** A pack's own KV recommendation wins unless the user already picked one it accepts. */
  const kvFor = (entry: AvailableModel | undefined, current: string | undefined): string => {
    const options = entry?.kvOptions ?? [];
    if (current && options.includes(current)) return current;
    return options[0] ?? "";
  };

  /** Only packs that take images or video get a --vision flag. */
  const visionFor = (entry: AvailableModel | undefined, current: string | undefined): string => {
    const inputs = entry?.input ?? [];
    if (!inputs.some((kind) => kind === "image" || kind === "video")) return "";
    return current || "dynamic";
  };

  /** The section holds one model: the selector chooses it, switching keeps the tuned values. */
  const chooseModelFile = (file: string) => {
    const entry = available.find((item) => item.file === file);
    if (!entry) return;
    const current = models[0];
    const cap = entry.maxContext ?? Number.POSITIVE_INFINITY;
    const context = current?.maxContext || entry.maxContext || 131_072;
    setModels([
      {
        model: file,
        alias: entry.name ?? entry.id,
        gpu: current?.gpu || "0",
        kv: kvFor(entry, current?.kv),
        maxContext: Math.min(context, cap),
        vision: visionFor(entry, current?.vision),
        effort: current?.effort || "default",
        pack: entry.pack ?? current?.pack,
      },
    ]);
  };

  const removeConfiguredModel = () => setModels([]);

  const needle = query.trim().toLowerCase();
  useEffect(() => {
    const container = document.querySelector(".settings-panels");
    if (!container) return;
    container.querySelectorAll("section[data-search]").forEach((element) => {
      if (!needle) {
        element.removeAttribute("data-match");
        return;
      }
      element.toggleAttribute("data-match", (element.getAttribute("data-search") ?? "").includes(needle));
    });
  }, [needle, section]);

  return (
    <div className="settings">
      <div className="settings__head">
        <h2>Settings</h2>
        <button type="button" className="settings__close" onClick={onClose} title="Close settings">×</button>
      </div>
      <div className="settings__body">
        <nav className="settings-nav">
          {PANELS.map((panel) => (
            <button
              key={panel.id}
              type="button"
              className={`settings-nav__item ${section === panel.id ? "active" : ""}`}
              onClick={() => setSection(panel.id)}
            >
              <Icon d={panel.icon} size={17} />
              <span>{panel.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-pane">
          <div className="settings-search">
            <Icon d={SETTINGS_ICONS.search} size={16} />
            <input placeholder="Search settings…" value={query} onChange={(event) => setQuery(event.target.value)} />
            {query && <button type="button" onClick={() => setQuery("")}>Clear</button>}
          </div>
          <div className="settings-panels" data-active={section} data-query={needle}>
      <section data-panel="appearance" data-search="appearance theme light dark reading size font interface scale reply width spacing density motion transparency focus while answer written">
        <h3>General</h3>
        <SettingRow
          label="While an answer is being written"
          hint="What Enter does when you send a message while the assistant is still answering."
          control={
            <select value={whileBusy} onChange={(event) => setWhileBusy(event.target.value as "wait" | "queue")}>
              <option value="wait">Wait for the answer</option>
              <option value="queue">Send after the answer</option>
            </select>
          }
        />
        <SettingRow
          label="Font"
          hint="Choose an installed font for the interface and conversations."
          control={
            <select value={font} onChange={(event) => setFont(event.target.value)}>
              {["Segoe UI", "Arial", "Consolas", "Georgia", "Tahoma", "Verdana", "system-ui"].map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          }
        />
        <h3 className="settings-subhead">Reading &amp; focus</h3>
        <SettingRow
          label="Appearance"
          hint="System follows your computer by default."
          control={
            <select value={theme} onChange={(event) => setTheme(event.target.value as "dark" | "light")}>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          }
        />
        <SettingRow
          label="Reading size"
          hint="Conversation text size. Interface controls stay separate."
          control={<input className="settings-range" type="range" min={12} max={20} step={1} value={readingSize} onChange={(event) => setReadingSize(Number(event.target.value))} />}
        />
        <SettingRow
          label="Interface size"
          hint="Makes all text, buttons and menus larger or smaller."
          control={<input className="settings-range" type="range" min={0.9} max={1.25} step={0.05} value={uiScale} onChange={(event) => setUiScale(Number(event.target.value))} />}
        />
        <SettingRow
          label="Reply width"
          hint="How wide the text of an answer can be. Tables and code always use the whole width."
          control={
            <select value={replyWidth} onChange={(event) => setReplyWidth(event.target.value as "comfortable" | "wide" | "full")}>
              <option value="comfortable">Comfortable</option>
              <option value="wide">Wide</option>
              <option value="full">Full width</option>
            </select>
          }
        />
        <SettingRow
          label="Spacing"
          hint="Comfortable spacing by default."
          control={
            <select value={density} onChange={(event) => setDensity(event.target.value as "comfortable" | "compact")}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          }
        />
        <SettingRow
          label="Motion"
          hint="Reduced motion also disables smooth scrolling."
          control={
            <select value={motion} onChange={(event) => setMotion(event.target.value as "full" | "reduced")}>
              <option value="full">Full</option>
              <option value="reduced">Reduced</option>
            </select>
          }
        />
        <SettingRow
          label="Transparency"
          hint="Translucent controls or solid surfaces. Text stays opaque."
          control={
            <select value={transparency} onChange={(event) => setTransparency(event.target.value as "opaque" | "translucent")}>
              <option value="opaque">Opaque</option>
              <option value="translucent">Translucent</option>
            </select>
          }
        />
        <SettingRow
          label="Focus reading"
          hint="Hides navigation in chat. Settings stays open above the conversation."
          control={
            <button
              type="button"
              role="switch"
              aria-checked={focusReading}
              className={`toggle ${focusReading ? "on" : ""}`}
              onClick={() => setFocusReading(!focusReading)}
            >
              <span />
            </button>
          }
        />
      </section>

      <section data-panel="models" data-search="basalt server root models folder host port api key start stop running">
        <h3>Basalt server</h3>
        <label className="field">
          <span>Basalt root (folder with bin/basalt)</span>
          <div className="row">
            <input value={root} onChange={(e) => setRoot(e.target.value)} placeholder="C:\Users\you\Basalt\basalt-v0.8.0-windows-x64" />
            <button onClick={() => pick(root, setRoot)}>Browse…</button>
          </div>
        </label>
        <label className="field">
          <span>Models folder (scanned for downloaded .basalt packs)</span>
          <div className="row">
            <input value={modelsFolder} onChange={(e) => setModelsFolder(e.target.value)} />
            <button onClick={() => pick(modelsFolder, setModelsFolder)}>Browse…</button>
            <button type="button" onClick={onScanModels} title="Look for .basalt packs in this folder again">
              Scan dir
            </button>
          </div>
        </label>
        <div className="row">
          <label className="field">
            <span>Host</span>
            <input value={host} onChange={(e) => setHost(e.target.value)} />
          </label>
          <label className="field">
            <span>Port</span>
            <input type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Max running</span>
            <input type="number" value={maxRunning} onChange={(e) => setMaxRunning(Number(e.target.value))} />
          </label>
        </div>
        <label className="field">
          <span>API key (leave blank to keep the current one)</span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={config.server.apiKeySet ? config.server.apiKeyMasked : "not set"}
          />
        </label>
        <div className="row">
          <button onClick={() => onBasalt("start")}>Start selected</button>
          <button onClick={() => onBasalt("stop")}>Stop</button>
          <button onClick={() => onBasalt("refresh")}>Refresh</button>
          {basalt?.running && <span className="ok">running · pid {basalt.pid}</span>}
          {basalt?.loaded && <span className="ok">loaded · {basalt.model}</span>}
          {basalt?.lastError && <span className="err">{basalt.lastError}</span>}
        </div>
        <p className="hint">Start loads the configured models, as many as memory allows.</p>
      </section>

      <section data-panel="models" data-search="configured models add remove alias gpu kv context effort selected download">
        <div className="row">
          <h3>Configured models</h3>
        </div>
        {models.length === 0 && (
          <p className="hint">No models configured. Pick one of the downloaded packs from a row above.</p>
        )}
        {models.length === 0 && (
          <div className="model-row">
            <div className="model-row__head">
              <select
                value=""
                onChange={(e) => {
                  const file = e.target.value;
                  if (!file) return;
                  const entry = available.find((item) => item.file === file);
                  setModels([
                    {
                      model: file,
                      alias: entry?.name ?? aliasOf(file),
                      gpu: "0",
                      kv: kvFor(entry, undefined),
                      maxContext: entry?.maxContext || 131_072,
                      vision: visionFor(entry, undefined),
                      effort: "default",
                      pack: entry?.pack ?? undefined,
                    },
                  ]);
                }}
              >
                <option value="">Choose a downloaded model…</option>
                {available
                  .filter((entry) => entry.downloaded && entry.file)
                  .map((entry) => (
                    <option key={entry.id} value={entry.file ?? ""}>
                      {entry.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        )}
        {models.slice(0, 1).map((m, i) => {
          const options = available.filter((entry) => entry.downloaded && entry.file);
          const catalogEntry = m.model ? available.find((entry) => entry.file === m.model) : undefined;
          return (
            <div key={i} className="model-row">
              <div className="model-row__head">
                <select
                  value={m.model}
                  onChange={(e) => chooseModelFile(e.target.value)}
                  title={m.model || undefined}
                  disabled={editingModel === i}
                >
                  {m.model && !options.some((o) => o.file === m.model) && <option value={m.model}>{aliasOf(m.model)}</option>}
                  {options.map((entry) => (
                    <option key={entry.id} value={entry.file ?? ""}>
                      {entry.name}
                    </option>
                  ))}
                </select>
                <span className="model-row__name" title={m.model}>
                  {m.alias || aliasOf(m.model)}
                </span>
                <button
                  type="button"
                  disabled={editingModel === i}
                  onClick={() => {
                    setEditSnapshot(models);
                    setEditingModel(editingModel === i ? null : i);
                  }}
                  title={editingModel === i ? "Close settings" : "Edit this model"}
                >
                  Edit
                </button>
                <button type="button" disabled={editingModel === i} onClick={removeConfiguredModel}>
                  Remove
                </button>
              </div>

              {editingModel === i && (
                <div className="model-row__edit card">
                  <label className="field">
                    <span>Alias</span>
                    <input value={m.alias} onChange={(e) => updateModel(i, { alias: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>GPU index</span>
                    <input value={m.gpu} onChange={(e) => updateModel(i, { gpu: e.target.value })} placeholder="gpu" />
                  </label>
                  <label className="field">
                    <span>KV cache</span>
                    <select value={m.kv} onChange={(e) => updateModel(i, { kv: e.target.value })}>
                      <option value="">Automatic</option>
                      {(catalogEntry?.kvOptions ?? []).map((value) => (
                        <option key={value} value={value}>{value}</option>
                      ))}
                      {m.kv && !(catalogEntry?.kvOptions ?? []).includes(m.kv) ? (
                        <option value={m.kv}>{m.kv} (not offered by this pack)</option>
                      ) : null}
                    </select>
                    <small className="hint">
                      Empty leaves the engine default; not every model accepts every format.
                    </small>
                  </label>
                  <label className="field">
                    <span>Max context</span>
                    <select
                      value={String(m.maxContext)}
                      onChange={(e) => updateModel(i, { maxContext: Number(e.target.value) })}
                    >
                      {(catalogEntry?.contextOptions ?? [32768, 65536, 131072, 262144]).map((value) => (
                        <option key={value} value={value}>{value.toLocaleString("en-US")}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Thinking</span>
                    <select
                      value={m.effort ?? "default"}
                      onChange={(e) => updateModel(i, { effort: e.target.value === "default" ? undefined : e.target.value })}
                    >
                      {(["default", ...EFFORTS] as const).map((level) => (
                        <option key={level} value={level}>{level === "default" ? "thinking: model default" : `thinking: ${level}`}</option>
                      ))}
                    </select>
                  </label>
                  <div className="model-row__actions">
                    <button
                      type="button"
                      onClick={() => {
                        if (editSnapshot) setModels(editSnapshot);
                        setEditSnapshot(null);
                        setEditingModel(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        setEditSnapshot(null);
                        setEditingModel(null);
                        persist();
                      }}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section data-panel="models" data-search="video ffmpeg dll libraries install copy download shared build">
        <h3>Video input (FFmpeg)</h3>
        <p className="hint">
          Basalt reads video only when FFmpeg&apos;s shared libraries sit next to basalt.exe. Text and images work
          without them.
        </p>
        {ffmpeg ? (
          <>
            <div className="row" style={{ marginTop: 8 }}>
              <span className={ffmpeg.ready ? "ok" : "err"}>
                {ffmpeg.ready ? `Ready · avformat ${ffmpeg.versions.join(", ")}` : ffmpeg.detail}
              </span>
            </div>
            {!ffmpeg.ready && ffmpeg.dllDir && (
              <div className="row">
                <span className="hint">Shared libraries found in {ffmpeg.dllDir}</span>
              </div>
            )}
            {!ffmpeg.ready && ffmpeg.exe && !ffmpeg.dllDir && (
              <div className="row">
                <span className="hint">An FFmpeg executable is on this PC ({ffmpeg.exe}) but it ships no DLLs.</span>
              </div>
            )}
            <div className="row">
              <button type="button" onClick={onProbeFfmpeg}>Recheck</button>
              {!ffmpeg.ready && (
              <button
                type="button"
                className="primary"
                disabled={!!ffmpegProgress}
                onClick={onInstallFfmpeg}
              >
                {ffmpegProgress
                  ? "Installing…"
                  : ffmpeg.dllDir
                    ? "Copy the libraries next to Basalt"
                    : "Download & install the libraries"}
              </button>
            )}
            </div>
            {ffmpegProgress && (
              <div className="ffmpeg-progress">
                <span className="model-row__bar">
                  <span
                    style={{
                      width:
                        ffmpegProgress.total && ffmpegProgress.phase === "download"
                          ? `${Math.min(100, Math.round((ffmpegProgress.loaded / ffmpegProgress.total) * 100))}%`
                          : undefined,
                    }}
                  />
                </span>
                <small>
                  {ffmpegProgress.phase === "download"
                    ? `Downloading the shared build · ${formatBytes(ffmpegProgress.loaded)}${ffmpegProgress.total ? ` of ${formatBytes(ffmpegProgress.total)}` : ""}`
                    : ffmpegProgress.phase === "extract"
                      ? "Extracting the libraries…"
                      : "Copying the libraries next to Basalt…"}
                </small>
              </div>
            )}
          </>
        ) : (
          <div className="row">
            <span className="hint">Checking…</span>
            <button type="button" onClick={onProbeFfmpeg}>Check now</button>
          </div>
        )}
      </section>

      <section data-panel="models" data-search="downloads hf hugging face resume background progress">
        <h3>Downloads</h3>
        {available.length === 0 ? (
          <p className="hint">
            No Basalt catalog found, so there is nothing to fetch yet. Set the Basalt root in Models (a folder
            holding bin\basalt.exe) and the available packs will be listed here.
          </p>
        ) : available.filter((entry) => !entry.downloaded).length === 0 ? (
          <p className="hint">Every model in the catalog is on this computer.</p>
        ) : (
          available
            .filter((entry) => !entry.downloaded)
            .map((entry) => {
            const download = downloads.find((d) => d.id === entry.id);
            const running = download?.state === "running";
            const total = download?.totalBytes ?? null;
            const percent = running && total ? Math.min(100, Math.round((download!.bytes / total) * 100)) : null;
            const etaSeconds =
              running && total && download!.rateBytesPerSec
                ? Math.max(0, Math.round((total - download!.bytes) / download!.rateBytesPerSec))
                : null;
            return (
              <div key={entry.id} className={`download-row ${running ? "is-running" : ""}`}>
                <div className="download-row__head">
                  <span className="download-row__copy">
                    <strong>{entry.name}</strong>
                    <small>{entry.pack ?? "no published pack"}</small>
                  </span>
                  <span className={`download-row__status ${running ? "" : download?.state === "done" ? "ok" : download?.state === "interrupted" ? "err" : ""}`}>
                    {running
                      ? `${percent === null ? formatBytes(download?.bytes ?? 0) : `${percent}%`}${etaSeconds !== null ? ` · ${formatEta(etaSeconds)} left` : ""}`
                      : download?.state === "interrupted"
                        ? "interrupted"
                        : download?.state === "done"
                          ? "done"
                          : "not downloaded"}
                  </span>
                  {download?.state === "interrupted" ? (
                    <button type="button" onClick={() => onResume(entry.id)}>Resume</button>
                  ) : (
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => onDownload(entry.id)}
                    >
                      {running ? "Downloading…" : "Download"}
                    </button>
                  )}
                </div>
                {(running || download?.state === "interrupted") && (
                  <div className="download-row__progress">
                    <span className="model-row__bar"><span style={percent === null ? undefined : { width: `${percent}%` }} /></span>
                    <small>
                      {formatBytes(download?.bytes ?? 0)}
                      {total ? ` of ${formatBytes(total)}` : ""}
                      {download?.rateBytesPerSec ? ` · ${formatBytes(download.rateBytesPerSec)}/s` : ""}
                      {download?.error ? ` · ${download.error}` : ""}
                    </small>
                  </div>
                )}
              </div>
            );
          })
        )}
        <p className="hint">Downloads run in the background and resume from their partial files if interrupted.</p>
      </section>

      <section data-panel="storage" data-search="storage workspace default folder attachments disk models downloaded delete drive free">
        <h3>Models folder</h3>
        <p className="hint">BBDC saves the big model files here.</p>
        <div className="storage-bar">
          <div className="storage-bar__track">
            <span
              className="storage-bar__fill"
              style={{
                width: `${storage?.totalBytes ? Math.min(100, Math.round((storage.usedBytes / storage.totalBytes) * 100)) : 0}%`,
              }}
            />
          </div>
          <div className="storage-bar__meta">
            <span><strong>{formatBytes(storage?.freeBytes ?? 0)} free</strong> on this drive</span>
            <span>Your models use {formatBytes(storage?.usedBytes ?? 0)}</span>
          </div>
        </div>
        <div className="row">
          <input value={modelsFolder} onChange={(event) => setModelsFolder(event.target.value)} />
          <button onClick={() => pick(modelsFolder, setModelsFolder)}>Change folder</button>
          <button type="button" onClick={onScanModels} title="Look for .basalt packs in this folder again">
            Scan dir
          </button>
        </div>

        <h3 className="settings-subhead">Downloaded models</h3>
        <p className="hint">
          {formatBytes(storage?.usedBytes ?? 0)} on this computer. Choose a version to delete its files.
        </p>
        {storage?.models.length ? (
          <div className="storage-models">
            {storage.models.map((model) => (
              <div key={model.name} className="storage-model">
                <strong>{model.name}</strong>
                <span className="storage-model__size">{formatBytes(model.sizeBytes)}</span>
                <button type="button" className="danger" onClick={() => onDeleteModel(model.name)}>Delete</button>
              </div>
            ))}
          </div>
        ) : (
          <p className="hint">No downloaded model files.</p>
        )}

        <h3 className="settings-subhead">Workspace</h3>
        <label className="field">
          <span>Default workspace (new chats start here)</span>
          <div className="row">
            <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} />
            <button onClick={() => pick(workspace, setWorkspace)}>Browse…</button>
          </div>
        </label>
        <label className="field">
          <span>Attachments folder (blank = &lt;workspace&gt;/attachments)</span>
          <div className="row">
            <input value={attachmentsDir} onChange={(e) => setAttachmentsDir(e.target.value)} placeholder="attachments" />
            <button onClick={() => pick(attachmentsDir || workspace, setAttachmentsDir)}>Browse…</button>
          </div>
        </label>
        <p className="hint">Attached files are copied here, so the model can always read them with its file tools.</p>
      </section>

      <section data-panel="context" data-search="context memory chat defaults mode tools thinking reasoning ask workspace new chat">
        <h3>Chat defaults</h3>
        <div className="row">
          <label className="field">
            <span>Default mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as GateMode)}>
              <option value="chat">Chat only</option>
              <option value="manual">Ask first</option>
              <option value="plan">Read only</option>
              <option value="bypass">Auto</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={useTools} onChange={(e) => setUseTools(e.target.checked)} />
            Tools by default
          </label>
          <label className="check">
            <input type="checkbox" checked={askWorkspace} onChange={(e) => setAskWorkspace(e.target.checked)} />
            Ask for a workspace on every new chat
          </label>
        </div>
        <label className="field">
          <span>Default thinking level</span>
          <select value={defaultThinking} onChange={(e) => setDefaultThinking(e.target.value as ThinkingLevel)}>
            <option value="none">none</option>
            <option value="default">model default</option>
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
            <option value="max">max</option>
          </select>
        </label>
      </section>

      <section data-panel="tools" data-search="tools on this computer web browser search helpers goals questions todo skills show results mcp custom">
        <h3>Tools</h3>
        <ToolsSettings config={config} mcp={mcp} busy={saved} onSave={onSave} onMcp={onMcp} />
      </section>

      <section data-panel="context" data-search="checkpoints git snapshot restore before after turn">
        <h3>Checkpoints</h3>
        <label className="check">
          <input type="checkbox" checked={checkpointsEnabled} onChange={(e) => setCheckpointsEnabled(e.target.checked)} />
          Save a git checkpoint for the chat before and after every turn
        </label>
        <p className="hint">
          Each chat gets its own private git repository (created automatically, outside the workspace) and a
          checkpoint is saved before and after every turn. The chat’s Checkpoints panel lists them and restores the
          tracked files to a chosen one.
        </p>
      </section>

      <section data-panel="context" data-search="debug trace log detailed step file folder">
        <h3>Debug trace log</h3>
        <label className="check">
          <input type="checkbox" checked={traceEnabled} onChange={(e) => setTraceEnabled(e.target.checked)} />
          Write a detailed step-by-step trace
        </label>
        {traceEnabled && (
          <div className="field">
            <span>Trace file folder</span>
            <div className="row">
              <input value={traceDir} onChange={(e) => setTraceDir(e.target.value)} placeholder="C:\path\to\trace" />
              <button type="button" onClick={() => void pick(traceDir, setTraceDir)}>Browse</button>
            </div>
            <p className="hint">
              Every step the app and host take is appended to <code>mcv-trace.log</code> in this folder.
            </p>
          </div>
        )}
      </section>

      <section data-panel="context" data-search="context memory chat compaction summarize threshold keep messages drop">
        <h3>Chat compaction</h3>        <label className="check">
          <input type="checkbox" checked={compactionEnabled} onChange={(e) => setCompactionEnabled(e.target.checked)} />
          Compact automatically when a chat approaches the model context
        </label>
        <div className="row">
          <label className="field">
            <span>Threshold (% of context)</span>
            <input type="number" min={1} max={100} value={compactionPct} onChange={(e) => setCompactionPct(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Keep last messages</span>
            <input type="number" min={0} max={50} value={compactionKeep} onChange={(e) => setCompactionKeep(Number(e.target.value))} />
          </label>
          <label className="field">
            <span>Mode</span>
            <select value={compactionMode} onChange={(e) => setCompactionMode(e.target.value as "summarize" | "drop")}>
              <option value="summarize">Summarize with the model</option>
              <option value="drop">Drop older messages</option>
            </select>
          </label>
          <label className="field">
            <span>Reasoning ceiling per answer (0 = unlimited)</span>
            <input
              type="number"
              min={0}
              step={1024}
              value={maxReasoning}
              onChange={(e) => setMaxReasoning(Math.max(0, Math.round(Number(e.target.value))))}
            />
          </label>
        </div>
        <p className="hint">
          The ceiling applies when a chat does not set its own reasoning budget. Without one a long
          reasoning turn can fill the context and come back empty.
        </p>
      </section>

          <section data-panel="about" data-search="about version basalt running loaded pid error app update check diagnostics privacy logs">
            <h3>About</h3>
            <p className="about-rows">
              <strong>BBDC {APP_VERSION}</strong>
              {basalt?.running ? <span className="muted"> · Basalt running · pid {basalt.pid}</span> : <span className="muted"> · Basalt stopped</span>}
              {basalt?.loaded ? <span className="muted"> · {basalt.model}</span> : null}
              {basalt?.lastError ? <span className="err"> · {basalt.lastError}</span> : null}
            </p>

            <h3 className="settings-subhead">Update</h3>
            <div className="update-rows">
              {(["mcv", "basalt"] as const).map((key) => {
                const component = update?.[key];
                return (
                  <div key={key} className="update-row">
                    <span className="update-row__icon">
                      <Icon d={key === "mcv" ? SETTINGS_ICONS.models : SETTINGS_ICONS.tools} size={20} />
                    </span>
                    {(() => {
                      const installed = key === "basalt" ? (installedBasalt ?? component?.current ?? "none") : (component?.current || APP_VERSION);
                      const label = installed === "none" ? "Not installed" : installed;
                      return (
                        <>
                          <span className="update-row__copy">
                            <strong>{key === "mcv" ? "BBDC" : "Basalt"}</strong>
                            <small>{label}</small>
                            {component && !updateBusy ? <small className="update-row__msg">{updateStatus(component)}</small> : null}
                          </span>
                          <select
                            className="update-row__select"
                            value={selections[key] ?? installed}
                            onChange={(event) => setSelections((current) => ({ ...current, [key]: event.target.value }))}
                          >
                            <option value={installed}>{label} (installed)</option>
                            {(key === "mcv" ? versions.mcv : versions.basalt)
                              .filter((entry) => entry.version !== installed)
                              .map((entry) => (
                                <option key={entry.version} value={entry.version}>
                                  {entry.version}{entry.version === component?.latest ? " (latest)" : ""}
                                </option>
                              ))}
                          </select>
                          {key === "basalt" ? (
                            <button
                              type="button"
                              className="primary"
                              disabled={updateBusy || versions.basalt.length === 0 || (selections.basalt ?? installed) === installedBasalt}
                              onClick={() => onUpdateBasalt(selections.basalt ?? component?.latest ?? "")}
                            >
                              Install
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="primary"
                                disabled={
                                  updateBusy ||
                                  appProgress !== null ||
                                  component?.status !== "available" ||
                                  !component?.latest
                                }
                                onClick={() => onInstallApp(selections.mcv ?? component?.latest ?? "")}
                              >
                                {appProgress ? "Downloading…" : "Install update"}
                              </button>
                              {component?.releaseUrl ? (
                                <a
                                  className="link"
                                  href={component.releaseUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    if (component?.releaseUrl) void openLink(component.releaseUrl);
                                  }}
                                >
                                  Release notes
                                </a>
                              ) : null}
                            </>
                          )}
                        </>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
            <div className="update-actions">
              <button onClick={onCheckUpdates} disabled={updateBusy}>{updateBusy ? "Checking…" : update ? "Check again" : "Check for updates"}</button>
            </div>
            {(() => {
              const progress = basaltProgress ?? appProgress;
              if (!progress) return null;
              return (
                <div className="update-progress">
                  <div className="update-progress__track">
                    <span
                      style={{
                        width: `${progress.total ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="update-progress__meta">
                    <span>{formatBytes(progress.received)} / {formatBytes(progress.total)}</span>
                    <span>
                      {progress.etaSeconds === null
                        ? ""
                        : progress.etaSeconds <= 0
                          ? "finishing…"
                          : `about ${Math.max(1, Math.ceil(progress.etaSeconds / 60))} min left`}
                    </span>
                  </div>
                </div>
              );
            })()}
            <div className="setting-row">
              <div className="setting-row__copy">
                <strong>Check for updates automatically</strong>
                <p className="hint">Quietly checks on startup whether a newer release is available.</p>
              </div>
              <label className="check"><input type="checkbox" checked={updateAuto} onChange={(event) => setUpdateAuto(event.target.checked)} /> Automatic</label>
            </div>
            <label className="field">
              <span>BBDC repository (owner/name on GitHub)</span>
              <input value={updateRepo} onChange={(event) => setUpdateRepo(event.target.value)} placeholder="owner/repo" />
              <small className="hint">Used to check for BBDC updates. Leave empty to skip.</small>
            </label>
            {update ? <p className="hint">Checked at {new Date(update.checkedAt).toLocaleString()}</p> : null}

            <h3 className="settings-subhead">Diagnostics</h3>
            <div className="setting-row">
              <div className="setting-row__copy">
                <strong>View debug log</strong>
                <p className="hint">
                  The detailed step-by-step trace (requests, tools, downloads) is written when debug logging is
                  on. Turn it on under <em>Debug trace log</em> (Context and memory).
                </p>
              </div>
              <button onClick={() => { onOpenDebugLog(); setDebugOpen(true); }}>View debug log</button>
            </div>
            {debugLog && !debugLog.enabled && (
              <p className="hint" role="status">
                Debug logging is off — enable <em>Debug trace log</em> (Context and memory) and the log will appear
                here.
              </p>
            )}

            <h3 className="settings-subhead">Privacy</h3>
            <p className="hint">
              BBDC sends no usage telemetry. Conversations stay on this computer, in BBDC's data folder. The Basalt server
              runs locally. Connected tools access the resources you configure.
            </p>
          </section>
          </div>
          <footer className="settings-footer">
            <span className="hint">Settings save themselves as you change them.</span>
          </footer>
          {saved && (
            <div className="save-toast" role="status">
              <span className="ok">✓</span> Settings saved
            </div>
          )}
          {debugOpen && debugLog?.enabled && (
            <div className="approval-backdrop">
              <div className="approval-card debug-log">
                <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <h3>Debug trace log</h3>
                  <button type="button" onClick={() => setDebugOpen(false)}>Close</button>
                </div>
                <p className="hint">
                  {debugLog.path} · {debugLog.lines.toLocaleString("en-US")} lines · {formatBytes(debugLog.text.length)}
                </p>
                <pre className="debug-log__body">{debugLog.text.trim() || "(empty)"}</pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
