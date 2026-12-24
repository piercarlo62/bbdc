# MCV

A desktop client for the [Basalt](https://github.com/) inference server: it starts a Basalt server, runs chat
inference against it, and gives the model tools — MCP servers (stdio/HTTP), user-defined tools, and shell/file/search
tools — under a Manual/Plan/Bypass approval gate. The tool loop lives in this client, not in Basalt.

## Layout

- `app/desktop` — Tauri v2 shell (Rust): spawns the host, kills its process tree on quit, opens the window on the
  host's loopback URL.
- `app/host/server` — Node/TypeScript host: the client engine.
  - `basalt/` — Basalt lifecycle, generated config writer, API client, log streaming.
  - `agent/` — `loop.ts` (turn + tool loop), `sessions.ts`, `gate.ts`, `tools/` (shell, files, search, custom),
    `mcp/` (stdio + Streamable HTTP hub).
  - `api.ts` — loopback HTTP + WebSocket; serves the built UI.
- `app/host/src` — React + Vite UI.
- `app/host/server/public` — the built UI, served by the host (generated).

## Development

```powershell
npm install
npm --prefix app/host install
npm run dev          # Vite UI on :5173 + host (tsx watch) with a proxy
npm run build        # build the UI into app/host/server/public
npm run typecheck
npm run test         # vitest: gate, config writer, SSE assembly, loop, MCP fixtures
```

The Tauri shell spawns the host itself (dev: `node --import tsx`; release: `node <resources>/index.cjs`):

```powershell
npm run tauri:dev
npm run tauri:build
```

Point the Basalt root at a folder containing `bin/basalt.exe`, add a model, and press **Start** in Settings. MCV
writes its own Basalt config (`<data>/basalt.json`, version 2) and passes the API key on the command line.

## Data

MCV keeps its config, chats, logs and MCP image cache under `%APPDATA%\MCV` (override with `MCV_DATA_DIR`).
`config.json` holds the Basalt root, models, server settings, MCP servers, custom tools, blocked folders and the
default gate. The Basalt API key is never sent to the UI (only a masked form).

## Tools

- Built-in: `shell` (PowerShell on Windows, sh elsewhere), `read_file`, `write_file`, `edit_file`, `list_files`,
  `glob`, `grep` — all workspace-rooted; blocked folders are refused in every mode.
- Custom: instruction tools (return a fixed block of text) and command tools (the model's text is passed in
  `MCV_INPUT`, never spliced into the command line).
- MCP: stdio and Streamable HTTP, tools named `mcp__<server>__<tool>`, paged `tools/list`, restart on crash,
  cancel on Stop, image results cached by SHA-256 and attached for vision models.
- Gate: Manual asks before anything not provably read-only; Plan refuses every non-read-only call; Bypass never
  asks. Read-only tools run without asking in every mode.

## Attribution

MCV mirrors the behavior of Strata Desktop's client. Basalt is a Strata fork, licensed MIT. Strata and Basalt are
credited for the server and the reference client design; MCV's own code is original.
