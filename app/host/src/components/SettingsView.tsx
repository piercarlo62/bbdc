import { useState } from "react";
import type {
  AvailableModel,
  BasaltModelConfig,
  BasaltState,
  Config,
  CustomToolConfig,
  DownloadEntry,
  GateMode,
  McpServerConfig,
  McpStatus,
  ThinkingLevel,
} from "../types";

export type { McpStatus } from "../types";

interface Props {
  config: Config;
  basalt: BasaltState | null;
  mcp: McpStatus[];
  available: AvailableModel[];
  hfFound: boolean;
  downloads: DownloadEntry[];
  onSave: (patch: Partial<Config>) => void;
  onBasalt: (action: "start" | "stop" | "refresh") => void;
  onMcp: (action: "restart") => void;
  onDownload: (id: string) => void;
  onResume: (id: string) => void;
  onPickFolder: (defaultPath?: string) => Promise<string | null>;
}

const EFFORTS: ThinkingLevel[] = ["none", "low", "medium", "high", "max"];

function aliasOf(file: string): string {
  const base = file.split(/[\\/]/).pop() ?? file;
  return base.replace(/\.basalt$/i, "");
}

export function SettingsView({
  config,
  basalt,
  mcp,
  available,
  hfFound,
  downloads,
  onSave,
  onBasalt,
  onMcp,
  onDownload,
  onResume,
  onPickFolder,
}: Props) {
  const [root, setRoot] = useState(config.basaltRoot);
  const [modelsFolder, setModelsFolder] = useState(config.modelsFolder);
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
  const [compactionEnabled, setCompactionEnabled] = useState(config.chat.compaction.enabled);
  const [compactionPct, setCompactionPct] = useState(config.chat.compaction.thresholdPct);
  const [compactionKeep, setCompactionKeep] = useState(config.chat.compaction.keepLast);
  const [compactionMode, setCompactionMode] = useState<"summarize" | "drop">(config.chat.compaction.mode);
  const [blocked, setBlocked] = useState(config.blockedFolders.join("\n"));
  const [mcpServers, setMcpServers] = useState<Record<string, McpServerConfig>>(config.mcpServers);
  const [customTools, setCustomTools] = useState<CustomToolConfig[]>(config.customTools);
  const [groupsOff, setGroupsOff] = useState(config.toolGroupsOff.join("\n"));
  const [saved, setSaved] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addSelection, setAddSelection] = useState("");

  const dirty =
    root !== config.basaltRoot ||
    modelsFolder !== config.modelsFolder ||
    host !== config.server.host ||
    port !== config.server.port ||
    maxRunning !== config.server.maxRunning ||
    workspace !== config.workspaceRoot ||
    attachmentsDir !== config.chat.attachmentsDir ||
    mode !== config.chat.mode ||
    useTools !== config.chat.useTools ||
    defaultThinking !== config.chat.defaultThinking ||
    askWorkspace !== config.chat.askWorkspaceOnNewChat ||
    checkpointsEnabled !== config.checkpoints.enabled ||
    compactionEnabled !== config.chat.compaction.enabled ||
    compactionPct !== config.chat.compaction.thresholdPct ||
    compactionKeep !== config.chat.compaction.keepLast ||
    compactionMode !== config.chat.compaction.mode ||
    blocked !== config.blockedFolders.join("\n") ||
    groupsOff !== config.toolGroupsOff.join("\n") ||
    JSON.stringify(models) !== JSON.stringify(config.models) ||
    JSON.stringify(mcpServers) !== JSON.stringify(config.mcpServers) ||
    JSON.stringify(customTools) !== JSON.stringify(config.customTools) ||
    apiKey !== "";

  const save = () => {
    onSave({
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
      blockedFolders: blocked.split("\n").map((s) => s.trim()).filter(Boolean),
      toolGroupsOff: groupsOff.split("\n").map((s) => s.trim()).filter(Boolean),
      mcpServers,
      customTools,
      chat: {
        mode,
        useTools,
        thinking: config.chat.thinking,
        defaultThinking,
        askWorkspaceOnNewChat: askWorkspace,
        compaction: { enabled: compactionEnabled, thresholdPct: compactionPct, keepLast: compactionKeep, mode: compactionMode },
        attachmentsDir,
      },
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  const pick = async (current: string, apply: (value: string) => void) => {
    const picked = await onPickFolder(current);
    if (picked) apply(picked);
  };

  const availableById = new Map(available.map((entry) => [entry.id, entry]));
  const configuredFiles = new Set(models.map((m) => m.model.toLowerCase()));
  const remaining = available.filter((entry) => !entry.file || !configuredFiles.has(entry.file.toLowerCase()));

  const updateModel = (index: number, patch: Partial<BasaltModelConfig>) => {
    setModels((list) => list.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  };

  const chooseModelFile = (index: number, file: string) => {
    const entry = available.find((item) => item.file === file);
    updateModel(index, {
      model: file,
      alias: entry?.id ?? aliasOf(file),
      pack: entry?.pack ?? undefined,
      maxContext: entry?.maxContext || models[index].maxContext,
    });
  };

  const addSelected = () => {
    const entry = availableById.get(addSelection);
    if (!entry) return;
    setModels((list) => [
      ...list,
      {
        model: entry.file ?? "",
        alias: entry.id,
        gpu: "0",
        kv: "int8",
        maxContext: entry.maxContext || 131072,
        vision: "dynamic",
        effort: "default",
        pack: entry.pack ?? undefined,
        selected: false,
      },
    ]);
    setAddOpen(false);
    setAddSelection("");
  };

  const updateMcp = (name: string, patch: Partial<McpServerConfig>) => {
    setMcpServers((all) => ({ ...all, [name]: { ...all[name], ...patch } }));
  };

  const addMcp = () => {
    const name = `server${Object.keys(mcpServers).length + 1}`;
    setMcpServers((all) => ({ ...all, [name]: { command: "", args: [] } }));
  };

  const updateCustom = (index: number, patch: Partial<CustomToolConfig>) => {
    setCustomTools((list) => list.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  };

  const pendingDownload = (id: string) => downloads.find((d) => d.id === id)?.state === "running";

  return (
    <div className="settings">
      <h2>Settings</h2>

      <section>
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
        <p className="hint">Start loads every model whose <strong>Selected</strong> box is ticked (as many as memory allows).</p>
      </section>

      <section>
        <div className="row">
          <h3>Configured models</h3>
          <button onClick={() => setAddOpen(true)}>Add New Model</button>
        </div>
        {models.length === 0 && <p className="hint">No models configured. Use Add New Model.</p>}
        {models.map((m, i) => {
          const options = available.filter((entry) => entry.file && (entry.file === m.model || !configuredFiles.has(entry.file.toLowerCase())));
          const downloaded = m.model && available.find((entry) => entry.file === m.model)?.downloaded;
          return (
            <div key={i} className="model-row">
              <select
                value={m.model}
                onChange={(e) => chooseModelFile(i, e.target.value)}
                title={m.model}
              >
                {m.model && !options.some((o) => o.file === m.model) && <option value={m.model}>{aliasOf(m.model)}</option>}
                {options.map((entry) => (
                  <option key={entry.id} value={entry.file ?? ""}>
                    {entry.name} {entry.downloaded ? "✓" : "(not downloaded)"}
                  </option>
                ))}
              </select>
              <input value={m.alias} disabled title="Model name (from the selector)" />
              <input value={m.gpu} onChange={(e) => updateModel(i, { gpu: e.target.value })} placeholder="gpu" />
              <input value={m.kv} onChange={(e) => updateModel(i, { kv: e.target.value })} placeholder="kv" />
              <input
                type="number"
                value={m.maxContext}
                onChange={(e) => updateModel(i, { maxContext: Number(e.target.value) })}
                placeholder="max-context"
              />
              <select
                value={m.effort ?? "default"}
                onChange={(e) => updateModel(i, { effort: e.target.value === "default" ? undefined : e.target.value })}
                title="Default thinking level"
              >
                {(["default", ...EFFORTS] as const).map((level) => (
                  <option key={level} value={level}>{level === "default" ? "thinking: model default" : `thinking: ${level}`}</option>
                ))}
              </select>
              <label className="check" title="Load this model when Basalt starts">
                <input
                  type="checkbox"
                  checked={m.selected !== false}
                  onChange={(e) => updateModel(i, { selected: e.target.checked })}
                />
                Selected
              </label>
              <button onClick={() => setModels((list) => list.filter((_, j) => j !== i))}>Remove</button>
              {downloaded === false && m.pack && (
                <button onClick={() => onDownload(m.alias)} disabled={pendingDownload(m.alias)}>
                  {pendingDownload(m.alias) ? "Downloading…" : "Download"}
                </button>
              )}
              {downloaded === false && !m.pack && <span className="err">not downloaded</span>}
            </div>
          );
        })}
      </section>

      <section>
        <h3>Downloads</h3>
        {!hfFound && <p className="hint">hf (Hugging Face CLI) was not found; downloads are unavailable.</p>}
        {downloads.length === 0 && <p className="hint">No downloads yet.</p>}
        {downloads.map((download) => (
          <div key={download.id} className="download-row">
            <div>
              <strong>{download.id}</strong>
              <span className="hint">{download.pack}</span>
              <span className={download.state === "done" ? "ok" : download.state === "interrupted" ? "err" : ""}>
                {download.state}
              </span>
              {download.state === "interrupted" && (
                <button onClick={() => onResume(download.id)}>Resume</button>
              )}
            </div>
            {download.logTail && <pre className="download-log">{download.logTail}</pre>}
          </div>
        ))}
        <p className="hint">Downloads run in the background and resume from their partial files if interrupted.</p>
      </section>

      <section>
        <h3>Workspace and gate</h3>
        <label className="field">
          <span>Default workspace (new chats start here)</span>
          <div className="row">
            <input value={workspace} onChange={(e) => setWorkspace(e.target.value)} />
            <button onClick={() => pick(workspace, setWorkspace)}>Browse…</button>
          </div>
        </label>
        <div className="row">
          <label className="field">
            <span>Default mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as GateMode)}>
              <option value="manual">Manual</option>
              <option value="plan">Plan</option>
              <option value="bypass">Bypass</option>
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
          <span>Attachments folder (blank = &lt;workspace&gt;/attachments)</span>
          <div className="row">
            <input value={attachmentsDir} onChange={(e) => setAttachmentsDir(e.target.value)} placeholder="attachments" />
            <button onClick={() => pick(attachmentsDir || workspace, setAttachmentsDir)}>Browse…</button>
          </div>
        </label>
        <p className="hint">Attached files are copied here, so the model can always read them with its file tools.</p>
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
        <label className="field">
          <span>Blocked folders (one per line, refused in every mode)</span>
          <textarea value={blocked} onChange={(e) => setBlocked(e.target.value)} rows={4} />
        </label>
        <label className="field">
          <span>Tool groups off (one per line: shell, files, search, mcp, custom)</span>
          <textarea value={groupsOff} onChange={(e) => setGroupsOff(e.target.value)} rows={2} />
        </label>
      </section>

      <section>
        <h3>Checkpoints</h3>
        <label className="check">
          <input type="checkbox" checked={checkpointsEnabled} onChange={(e) => setCheckpointsEnabled(e.target.checked)} />
          Save a git checkpoint in the chat workspace before every turn
        </label>
        <p className="hint">
          Checkpoints need a git repository in the workspace. The chat’s Checkpoints panel lists them and restores
          tracked files to a chosen one.
        </p>
      </section>

      <section>
        <h3>Chat compaction</h3>
        <label className="check">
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
        </div>
      </section>

      <section>
        <h3>MCP servers</h3>
        <div className="row">
          <button onClick={() => onMcp("restart")}>Restart MCP</button>
          <span className="hint">Tools are named mcp__server__tool and ask in Manual mode.</span>
        </div>
        {Object.entries(mcpServers).map(([name, server]) => (
          <div key={name} className="mcp-row">
            <input value={name} disabled={true} title="Server name (rename by removing and re-adding)" />
            <select
              value={server.url ? "http" : "stdio"}
              onChange={(e) => {
                const next = { ...server };
                if (e.target.value === "http") {
                  delete (next as { command?: string }).command;
                  delete next.args;
                  next.url = "http://127.0.0.1:8080/mcp";
                } else {
                  delete next.url;
                  next.command = "npx";
                  next.args = ["-y", "@modelcontextprotocol/server-everything"];
                }
                updateMcp(name, next);
              }}
            >
              <option value="stdio">stdio</option>
              <option value="http">HTTP</option>
            </select>
            {server.url ? (
              <input value={server.url} onChange={(e) => updateMcp(name, { url: e.target.value })} placeholder="http://127.0.0.1:8080/mcp" />
            ) : (
              <>
                <input value={server.command ?? ""} onChange={(e) => updateMcp(name, { command: e.target.value })} placeholder="command" />
                <input
                  value={(server.args ?? []).join(" ")}
                  onChange={(e) => updateMcp(name, { args: e.target.value.split(/\s+/).filter(Boolean) })}
                  placeholder="args"
                />
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={!server.disabled}
                onChange={(e) => updateMcp(name, { disabled: !e.target.checked })}
              />
              on
            </label>
            <button onClick={() => setMcpServers((all) => { const next = { ...all }; delete next[name]; return next; })}>Remove</button>
            {(() => {
              const status = mcp.find((s) => s.name === name);
              if (!status) return null;
              return status.ready ? <span className="ok">{status.tools} tools</span> : <span className="err">{status.error ?? "not started"}</span>;
            })()}
          </div>
        ))}
        <button onClick={addMcp}>Add MCP server</button>
      </section>

      <section>
        <h3>Custom tools</h3>
        {customTools.map((tool, i) => (
          <div key={i} className="custom-row">
            <input value={tool.name} onChange={(e) => updateCustom(i, { name: e.target.value })} placeholder="name" />
            <select value={tool.kind} onChange={(e) => updateCustom(i, { kind: e.target.value as "instruction" | "command" })}>
              <option value="instruction">instruction</option>
              <option value="command">command</option>
            </select>
            <input value={tool.description} onChange={(e) => updateCustom(i, { description: e.target.value })} placeholder="description / instruction text" />
            {tool.kind === "command" && (
              <input value={tool.command ?? ""} onChange={(e) => updateCustom(i, { command: e.target.value })} placeholder="command (model text in MCV_INPUT)" />
            )}
            <label className="check">
              <input type="checkbox" checked={tool.enabled !== false} onChange={(e) => updateCustom(i, { enabled: e.target.checked })} />
              on
            </label>
            <button onClick={() => setCustomTools((list) => list.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button
          onClick={() =>
            setCustomTools((list) => [...list, { name: `tool${list.length + 1}`, kind: "instruction", description: "" }])
          }
        >
          Add custom tool
        </button>
        <p className="hint">Command tools run with the model's text in MCV_INPUT; it is never spliced into the command line.</p>
      </section>

      <footer className="settings-footer">
        <button className="primary" onClick={save} disabled={!dirty}>Save</button>
        {saved && <span className="ok">saved</span>}
      </footer>

      {addOpen && (
        <div className="approval-backdrop">
          <div className="approval-card">
            <h3>Add New Model</h3>
            <p className="hint">Models not yet configured. Picking one adds it to Configured models.</p>
            <select value={addSelection} onChange={(e) => setAddSelection(e.target.value)}>
              <option value="">Choose a model…</option>
              {remaining.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} {entry.downloaded ? "✓" : "(not downloaded)"}
                </option>
              ))}
            </select>
            {addSelection && (
              <p className="hint">
                {availableById.get(addSelection)?.pack ?? "no published pack"} ·{" "}
                {availableById.get(addSelection)?.downloaded ? "downloaded" : "not downloaded"}
              </p>
            )}
            <div className="approval-actions">
              <button onClick={() => setAddOpen(false)}>Cancel</button>
              {addSelection && availableById.get(addSelection)?.downloaded === false && (
                <button onClick={() => { onDownload(addSelection); }} disabled={pendingDownload(addSelection)}>
                  {pendingDownload(addSelection) ? "Downloading…" : "Download"}
                </button>
              )}
              <button className="primary" onClick={addSelected} disabled={!addSelection}>Add</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
