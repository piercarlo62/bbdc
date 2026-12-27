import { useState, type ReactNode } from "react";
import type { Config, McpStatus } from "../types";
import { AREAS, TOOL_GROUPS, type ToolGroup } from "../lib/toolGroups";
import { CustomToolEditor } from "./CustomToolEditor";
import { NativeMcpEditor } from "./NativeMcpEditor";

interface Props {
  config: Config;
  mcp: McpStatus[];
  busy?: boolean;
  onSave: (patch: Partial<Config>) => void;
  onMcp: (action: "restart") => void;
}

function Switch({
  on,
  disabled,
  label,
  onClick,
}: {
  on: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`toggle ${on ? "on" : ""}`}
      onClick={onClick}
    >
      <span />
    </button>
  );
}

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-row__copy">
        <strong>{label}</strong>
        {hint ? <p className="hint">{hint}</p> : null}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

const PROVIDERS = [
  { value: "duckduckgo", label: "DuckDuckGo (no key)" },
  { value: "bing", label: "Bing (no key)" },
];

export function ToolsSettings({ config, mcp, busy, onSave, onMcp }: Props) {
  const [blockedDraft, setBlockedDraft] = useState(config.blockedFolders.join("\n"));
  const off = new Set(config.toolGroupsOff ?? []);
  const toggleGroup = (group: ToolGroup, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(group.id);
    else next.add(group.id);
    onSave({ toolGroupsOff: [...next] });
  };

  const browserServer = mcp.find((entry) => /playwright|browser|puppeteer/i.test(entry.name));
  const blockedText = blockedDraft.trim().replace(/^"(.*)"$/, "$1");
  const blockedOk =
    !blockedText ||
    (/^[A-Za-z]:[\\/]/.test(blockedText) || blockedText.startsWith("/") || /^\\\\[^\\]+\\/.test(blockedText));

  return (
    <div className="stack">
      <p className="hint">
        Choose what the assistant may use in your chats. A change applies from your next message. In Manual mode,
        anything that changes your computer still asks you first.
      </p>

      {AREAS.map((area) => (
        <section
          key={area.id}
          data-panel="tools"
          data-search={`tools ${area.title.toLowerCase()} ${TOOL_GROUPS.filter((g) => g.area === area.id)
            .map((g) => `${g.name} ${g.about}`.toLowerCase())
            .join(" ")}`}
        >
          <h3>{area.title}</h3>
          <div className="tool-rows">
            {TOOL_GROUPS.filter((group) => group.area === area.id).map((group) => (
              <Row
                key={group.id}
                label={group.name}
                hint={
                  group.available ? (
                    group.about
                  ) : (
                    <>
                      {group.about} <span style={{ color: "var(--muted)" }}>· {group.missing ?? "Not part of this build yet."}</span>
                    </>
                  )
                }
              >
                <Switch
                  on={!off.has(group.id)}
                  disabled={busy || !group.available}
                  label={group.name}
                  onClick={() => toggleGroup(group, off.has(group.id))}
                />
              </Row>
            ))}
          </div>
        </section>
      ))}

      <section data-panel="tools" data-search="web search provider duckduckgo bing without asking manual">
        <h3>Web search</h3>
        <div className="tool-rows">
          <Row
            label="Where results come from"
            hint="Results come from DuckDuckGo, or from Bing when DuckDuckGo is busy. You do not need an account or a key."
          >
            <select
              value={config.web.provider}
              onChange={(event) => onSave({ web: { ...config.web, provider: event.target.value } })}
            >
              {PROVIDERS.map((provider) => (
                <option key={provider.value} value={provider.value}>
                  {provider.label}
                </option>
              ))}
            </select>
          </Row>
          <Row
            label="Let the assistant search the web without asking"
            hint="In Manual mode the assistant asks once per chat before it searches the web or opens a web page. Turn this on to skip that question."
          >
            <Switch
              on={!!config.web.withoutAsking}
              disabled={busy}
              label="Let the assistant search the web without asking"
              onClick={() => onSave({ web: { ...config.web, withoutAsking: !config.web.withoutAsking } })}
            />
          </Row>
        </div>
      </section>

      <section data-panel="tools" data-search="web browser playwright open pages click type chrome manual">
        <h3>Web browser</h3>
        <div className="tool-rows">
          <Row
            label="Use a web browser"
            hint={
              browserServer?.ready
                ? `The assistant can open pages, click and type through the ${browserServer.name} tool server. In Manual mode every action asks first.`
                : browserServer
                  ? `${browserServer.name} is configured but not connected yet. Restart MCP and try again.`
                  : "No Playwright or browser tool server is configured. Add one under MCP servers, then turn this on."
            }
          >
            <Switch
              on={!!config.browser?.enabled && !!browserServer?.ready}
              disabled={busy || !browserServer?.ready}
              label="Use a web browser"
              onClick={() => onSave({ browser: { enabled: !config.browser?.enabled } })}
            />
          </Row>
        </div>
      </section>

      <section data-panel="tools" data-search="blocked folders refused never read write">
        <h3>Blocked folders</h3>
        <p className="hint">
          BBDC refuses any request from the assistant that names a file or folder inside these folders, in every mode,
          until you remove them here.
        </p>
        {config.blockedFolders.length ? (
          <div className="tool-rows">
            {config.blockedFolders.map((folder) => (
              <Row
                key={folder}
                label={<code>{folder}</code>}
                hint={undefined}
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onSave({ blockedFolders: config.blockedFolders.filter((item) => item !== folder) })
                  }
                >
                  Remove
                </button>
              </Row>
            ))}
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 10 }}>
          <input
            value={blockedDraft}
            onChange={(event) => setBlockedDraft(event.target.value)}
            placeholder="D:\Private"
            spellCheck={false}
          />
          <button
            type="button"
            disabled={busy || !blockedOk}
            onClick={() => {
              const next = blockedText
                ? [...new Set([...config.blockedFolders, blockedText])]
                : [...config.blockedFolders];
              onSave({ blockedFolders: next });
              setBlockedDraft("");
            }}
          >
            Apply
          </button>
        </div>
      </section>

      <section data-panel="tools" data-search="mcp servers tools model context protocol stdio http add remove restart">
        <h3>MCP servers</h3>
        <div className="row">
          <button type="button" onClick={() => onMcp("restart")}>
            Restart MCP
          </button>
          <span className="hint">Tools are named mcp__server__tool and ask in Manual mode.</span>
        </div>
        <NativeMcpEditor
          servers={config.mcpServers}
          onChange={(next) => onSave({ mcpServers: next })}
          busy={busy}
          status={mcp}
        />
      </section>

      <section data-panel="tools" data-search="custom tools instruction command add remove enabled">
        <h3>Your own tools</h3>
        <CustomToolEditor tools={config.customTools} onChange={(next) => onSave({ customTools: next })} busy={busy} />
        <p className="hint">
          Command tools run with the model's text in MCV_INPUT; it is never spliced into the command line.
        </p>
      </section>
    </div>
  );
}
