<p align="center">
  <img src="icons/icon.png" width="140" height="140" alt="BBDC logo" />
</p>

<h1 align="center">BBDC</h1>

<p align="center">
  <strong>B</strong>etter <strong>B</strong>asalt <strong>D</strong>esktop <strong>C</strong>lient<br />
  A desktop client for the <a href="https://github.com/jesdga95/basalt">Basalt</a> inference server —
  built to improve on the minimal client Basalt ships with.
</p>

<p align="center">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2.x-FFC131?logo=tauri&logoColor=black" />
  <img alt="React" src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0078D6?logo=windows&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-23A55E" />
</p>

---

BBDC starts a Basalt server for you, talks to it on a loopback port, and gives the model real
tools — MCP servers (stdio and HTTP), your own instruction/command tools, and workspace
shell/file/search tools — under an approval gate you control. The tool loop lives in this
client, not in Basalt.

- **Windows 10/11** (the shell and installer are Windows-first; macOS/Linux build from source).
- **Local only**: the server binds `127.0.0.1`, and nothing about your chats or prompts leaves the machine.

## What "BBDC" means

**BBDC** is the initials of **B**etter **B**asalt **D**esktop **C**lient — "the better desktop
client for Basalt". It is the project's name and the name of the app you run; the model and the
server it talks to are still Basalt.

## Where BBDC comes from

Basalt ships with its own desktop client, and that client is deliberately minimal: start the
server, load a model, chat, and little else. **BBDC is a desktop client for the same Basalt
server that exists to improve on that default** — same server, same models, a much larger
feature set.

It gets there in two steps:

1. **It mirrors Strata Desktop.** Strata is the project Basalt's server forked from, and its
   client is the reference for how a desktop agent should behave. BBDC reproduces that
   behaviour — the workspace-per-chat model, the approval gate and its modes, the turn loop
   that keeps running tools until the model answers, MCP servers, skills, the model picker,
   the settings layout — so anyone who knows Strata feels at home.
2. **It adds its own features on top**, the things neither client has: per-chat checkpoints
   with rewind and branch, deliverable file cards with a preview pane, a live metrics
   Monitor, a download manager with progress/ETA/resume, one-click FFmpeg libraries, a
   one-file installer, and web search tools.

| Area | What BBDC adds |
| --- | --- |
| **Checkpoints** | A git snapshot per chat before/after every turn: rewind to a message and put the files back, or branch a new chat from it |
| **Answers** | Markdown in chat, and a preview panel with syntax highlighting for code, plus CSV, PDF, HTML and images; one card per file with its edit history |
| **Monitor** | Live engine metrics (GPU util/temperature/power/VRAM, RAM, CPU, PCIe, disk, KV fill, queue depth, prefix reuse) from Basalt's `/metrics` |
| **Models** | Packs fetched with a progress bar, an ETA and resume after an interruption; per-model alias, GPU index, KV cache, context and thinking level |
| **Installation** | One-file installer: checks the requirements, installs the Basalt server, the app and both uninstallers, and writes the Basalt root into the app's settings |
| **Video** | One click installs the FFmpeg shared libraries Basalt needs (and reuses a system FFmpeg when it can) |
| **Web** | Optional `web_search` and `fetch_page` tools, and a switch that lets the model browse without asking |
| **Tools** | Built-in shell/file/search tools, custom instruction and command tools, MCP servers that start with the app |
| **Safety** | Blocked folders enforced in every mode, and a guard that refuses commands which would stop python/basalt/node by name |
| **Portability** | Everything is local: the server binds `127.0.0.1`, and the data folder is a single directory you can move or delete |

## Features

- **One-click Basalt**: start/stop the server, load/unload the model, and watch its real state and
  per-request numbers (tokens/s, prompt tokens, KV fill) in the sidebar and the Monitor page.
- **Models**: pick from Basalt's catalog, download packs with a progress bar, ETA and resume after
  an interruption; edit alias, GPU index, KV cache, context and thinking level per model.
- **Chat**: workspaces, attachments (drag & drop or the + menu), four approval modes, thinking
  levels, reasoning that stays collapsed, markdown answers, and a preview panel that renders
  markdown, code with syntax highlighting, CSV, PDF, HTML and images.
- **Tools**: built-in shell/file/search tools, custom instruction and command tools, and MCP
  servers (stdio + Streamable HTTP) whose tools appear as `mcp__<server>__<tool>`.
- **Memory**: per-chat git checkpoints before/after every turn — rewind to a message (restores the
  files) or branch from it, plus skills you can write yourself.
- **MCP auto-start**: configured servers come up with the app; "Restart MCP" is only needed after
  editing a server's command.

## Requirements

- Node.js 20 or newer, and Rust stable with the MSVC build tools (for `tauri build`).
- Basalt (`basalt-v*-windows-x64` with `bin\basalt.exe`). `install/install.ps1` downloads it for you.
- Optional: FFmpeg (for video input — see Settings → Models → Video input); `uv` if you want the
  installer to prepare Basalt's Python environment.

## Install (Windows)

**One file**: `install/make-single-file.ps1` embeds the built installer in a single PowerShell
script (`BBDC-<version>-setup.ps1`), which checks the requirements, installs Basalt, installs BBDC and
registers both uninstallers:

```powershell
powershell -ExecutionPolicy Bypass -File .\install\make-single-file.ps1 -Installer .\app\desktop\target\release\bundle\nsis\BBDC_0.1.0_x64-setup.exe
# then, on the target machine:
powershell -ExecutionPolicy Bypass -File .\BBDC-0.1.0-setup.ps1
```

The same installer is available as plain scripts (no embedded installer):

```powershell
powershell -ExecutionPolicy Bypass -File .\install\install.ps1                       # needs -Repo or -Source
powershell -ExecutionPolicy Bypass -File .\install\install.ps1 -Repo owner/repo      # download from a release
powershell -ExecutionPolicy Bypass -File .\install\install.ps1 -Source ..\app\desktop\target\release\bundle\nsis
```

- **Requirements check**: Windows 10+, Node.js 20+, `uv`, the Visual C++ runtime and free disk space
  (missing pieces are installed through `winget` when it is available; `-SkipRequirements` skips the check).
- **Basalt**: downloaded from its latest GitHub release (or an existing install is reused).
- **Uninstall**: *Settings → Apps* has an entry for **BBDC** and one for the **BBDC Basalt server**; both run
  `install/uninstall.ps1`, which removes the app, Basalt, shortcuts and the registry entries, and asks
  before deleting the data folder.

## Build from source

```powershell
npm install
npm --prefix app/host install
npm run tauri:build        # installers in app/desktop/target/release/bundle/{nsis,msi}
```

Development (Vite UI + host with reload):

```powershell
npm run dev                # http://127.0.0.1:5173
npm run tauri:dev          # the real window
```

## Quick start

1. Open BBDC → **Settings → Models**. The *Basalt root* is filled in by the installer; if it is empty,
   point it at a folder containing `bin\basalt.exe`.
2. Press **Start** in the *Basalt server* card. The sidebar flips to **Loaded** when the weights are in memory.
3. **Add New Model** (only fully downloaded packs are listed) or fetch one from the **Downloads** list.
4. Open a chat: choose a workspace, pick the model in the header, and send a message.

The end-to-end workflow is in [USER-GUIDE.md](USER-GUIDE.md).

## Configuration and data

Everything lives under `%APPDATA%\MCV` (override with `MCV_DATA_DIR`):

| Path | Contents |
| --- | --- |
| `config.json` | Basalt root, models folder, models, server settings, MCP servers, custom tools, blocked folders, chat and appearance defaults |
| `chats/` | one JSON file per chat (branch and rewound chats keep their own) |
| `logs/mcv.log` | host log; `mcv-trace.log` when the debug trace is on |
| `downloads.json` | pack downloads, their state and progress |
| `snapshots/<chatId>/` | per-chat git checkpoint repos (rewind/branch) |
| `skills.json` | your saved skills |
| `basalt.json` | the Basalt config BBDC writes for the server |

The Basalt API key is written into that file and passed on the command line; the UI only ever sees a
masked form.

## Tools and the gate

- Built-in: `shell` (PowerShell on Windows), `read_file`, `write_file`, `edit_file`, `list_files`,
  `glob`, `grep`, plus `web_search` and `fetch_page` when the web switches are on. All file paths are
  workspace-rooted, and blocked folders are refused in every mode.
- Custom tools: instruction tools answer with a fixed block of text; command tools receive the model's
  text in the `MCV_INPUT` environment variable (never spliced into the command line).
- MCP: stdio and Streamable HTTP; tools are named `mcp__<server>__<tool>`; servers restart if they crash.
- Gate modes: **Chat only** (no tools), **Ask first** (ask before anything not provably read-only),
  **Read only** (refuse every change), **Auto** (never ask). Read-only tools run without asking.

## Project layout

- `app/desktop` — Tauri v2 shell (Rust): spawns the host, kills its process tree on quit, opens the
  window on the host's loopback URL.
- `app/host/server` — Node/TypeScript host: the engine.
  - `basalt/` — lifecycle, generated config writer, API client, log streaming.
  - `agent/` — `loop.ts` (turn + tool loop), `sessions.ts`, `gate.ts`, `tools/` (shell, files, search,
    web, custom), `mcp/` (stdio + Streamable HTTP hub), `deliverables.ts`, `checkpoints.ts`.
  - `api.ts` — loopback HTTP + WebSocket; serves the built UI.
- `app/host/src` — React + Vite UI.
- `app/host/server/public` — the built UI, served by the host (generated).
- `install/` — Windows installer: `install.ps1`, `uninstall.ps1`, `make-single-file.ps1`.
- `icons/` — the app icon in every size the bundle needs.

## Development

```powershell
npm run typecheck          # tsc --noEmit
npm run test               # vitest: gate, config writer, SSE assembly, loop, MCP, monitor, downloads
```

## Attribution

BBDC's behaviour follows Strata Desktop's client (see [Where BBDC comes from](#where-bbdc-comes-from)),
and its own code is original — released under the [MIT License](LICENSE). Basalt, the server it
drives, is a Strata fork and is also MIT; both are credited for the server and the reference
design. That licence covers BBDC's own code only — Basalt, MCP servers, models/packs and FFmpeg
libraries you install keep their own terms.
