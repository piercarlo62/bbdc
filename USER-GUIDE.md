# BBDC user guide

BBDC runs a Basalt inference server on your own machine and gives the model tools to read and change a
workspace. This guide walks through the app the way you use it.

---

## 1. The first screen

When BBDC opens you see the sidebar on the left and a chat. The sidebar holds:

- **Search** — find a conversation by title or content.
- **Model card** — what the server has loaded right now, with **Load** / **Unload** on the right.
- **New chat**.
- **Monitor**, **Skills**, **Logs**, **Settings**.
- Your conversations, newest first.

## 2. Start Basalt once

Settings are saved as you change them (a small "Settings saved" toast confirms it), so you only have to do
this once:

1. **Settings → Models**. Set *Basalt root* to a folder that contains `bin\basalt.exe` (for example
   `C:\Users\you\Basalt\basalt-v0.11.0-windows-x64\basalt-v0.11.0-windows-x64`). Press **Browse** to pick it.
2. Press **Start** in the *Basalt server* card. The server starts and loads the configured models; the
   sidebar flips to **Loaded** and **Unload**.
   - *Stop* shuts the server down. Nothing else in BBDC needs the internet.

## 3. Models

**Configured models** are the packs BBDC can load — only models that are **fully on this computer** are
offered. Each row shows:

| Control | What it does |
| --- | --- |
| picker | choose the pack file (relabels the row with that model) |
| Edit | alias, GPU index, KV cache, max context, thinking level |
| Remove | forget the model (the file stays on disk) |

The KV cache picker offers only what that pack accepts and starts on **Automatic** (the engine's own
default), because Basalt refuses a format a model does not support — DeepSeek wants `fp8`, Hy4 `fp8`,
ERNIE and Gemma `fp8`/`fp16`, GLM `fp16` only. PLE I/O is not written unless you ask for it: it exists
only for the models with an n-gram table (Qwen4 35B A3B, Qwen3.8 Flash-Next, DeepSeek V4.1 Flash,
Hy4-flash) — those default to keeping the table in RAM, because reading it back from a slow disk while
the engine warms up can push the start past the engine's ready deadline.

**Downloads** lists every model in the Basalt catalog that is not on disk yet, with a **Download** button
on the right. While a download runs the button is disabled and a bar shows the exact state: bytes fetched of
the total, current speed and the estimated time left. Downloads continue in the background and **resume
from their partial file** if the connection drops — after a few automatic retries the row offers
**Resume** instead. A finished download disappears from the list and becomes available in the picker.

**Video input (FFmpeg)**: Basalt reads video only when FFmpeg's shared libraries sit next to `basalt.exe`.
The card tells you whether they are there; **Download & install the libraries** fetches a shared FFmpeg
build and copies the DLLs for you. Text and images work without it.

## 4. Chats and workspaces

- **New chat** asks which folder the conversation works in (the *workspace*). Files the model writes are
  deliverables you can preview without leaving the chat.
- Drag files onto the chat, or use **+** in the composer, to attach them. Attachments are copied into
  `<workspace>\attachments`.
- **Header**: title, model picker, folder button (opens the workspace in Explorer), the live speed
  (`tok/s · ppts` of the last request), the context meter, and the menu.

### Modes

The composer's mode selector decides how much the model may do on its own:

| Mode | Behaviour |
| --- | --- |
| **Chat only** | answers with no tools |
| **Ask first** | asks before anything that is not provably read-only |
| **Read only** | refuses every change (files, commands, web) |
| **Auto** | never asks |

Read-only commands (`Get-ChildItem`, `Get-Content`, `git status`, …) always run without asking.

### Thinking

The **thinking** selector sets the reasoning level for the conversation (`none`, the model default, or a
level such as `low`/`medium`/`high`). Reasoning is shown collapsed under each answer and scrolls inside its
own block instead of taking over the window.

## 5. Reading the answer

- Answers are markdown: headings, bold, lists, tables, code blocks, links.
- Each turn keeps its earlier narration in a `▸ N earlier messages while working` block; click it to read
  what the model did before the final answer.
- **Tool runs** are summarised on one line — `Tools · shell, read_file · 3 done · 1 errors · 5 runs` — with
  an animated bar, elapsed time and, for shell commands, the last line of output. Open it for the full
  command output.
- **Files** the model created or changed appear as cards with **Preview** and **Open**. A file edited several
  times keeps one card with its history (`1. created +30 · 2. edited +41 −19`). The preview renders markdown,
  code with syntax colours, CSV, PDF, HTML and images.

## 6. Going back: checkpoints, rewind, branch

Every turn is checkpointed in a private git repository for that chat (`%APPDATA%\MCV\snapshots\<chatId>`).

- **Checkpoints** (chat menu) lists them with the message count and time.
- **Rewind to here** (on a user message) deletes everything after it **in the same chat** and puts the
  workspace files back to how they were before it — the files are restored from the checkpoint.
- **Branch from here** keeps the original chat untouched and starts a new one from that message.
- A chat menu item also downloads the whole conversation as a JSON session log.

## 7. Tools, MCP servers and skills

**Settings → Tools** switches capabilities on and off; every change saves itself:

- **On this computer**: run commands, read and change files, find files and text.
- **On the web**: open web pages, search the web (DuckDuckGo, falling back to Bing; "search without asking"
  skips the once-per-chat confirmation in *Ask first*).
- **Working on bigger jobs**: skills, show results. (Helpers, goals, questions and to-do lists are listed
  but not part of this build yet — they show as unavailable.)
- **Web browser**: drives a Playwright/browser MCP server when one is configured.
- **MCP servers**: add a stdio or HTTP server, describe it in *What it does* (the model reads that to pick
  the right tool), edit it, switch it on or off, and remove it. Servers start with the app and appear in the
  tool list as one entry per server (for example Playwright, not its 21 tools); the chat's Tools tab shows
  each server's state, including why one is not connected.
- **Your own tools**: instruction tools answer with a fixed block of text; command tools run a shell command
  and receive the model's text in the `MCV_INPUT` variable.
- **Blocked folders**: paths the assistant may never read or write, in any mode.

**Skills** (sidebar) are instruction packs you write yourself: a name, a description, the instructions and
optional trigger phrases and a workspace restriction. A skill fires when its trigger rule matches your
message — a phrase, or a combination joined with AND / OR, for example `spelling AND "email"` — or when
you name the skill. Its full instructions are then added to that answer, and the chat shows which skills
were used (✦ skill, while it streams and on the saved message). A **Stateless** skill answers from the
current message alone, without the earlier conversation.

**Per-chat settings** live in the chat header → ⋯ → *Response settings*:

- **Tools**: with no selection the chat can use every registered tool; pick a few and only those are
  offered (and accepted) in that chat.
- **Skills**: choose which enabled skills this chat may use, and edit each one's trigger rule and
  Stateless switch right there.

## 8. Monitor, logs and diagnostics

- **Monitor** shows the server state, context fill, and (detailed view) GPU utilisation, temperature, power,
  VRAM, system RAM, CPU, PCIe and disk throughput, clocks and the energy used since start. *Recent requests*
  lists the requests the server reports while it is serving them.
- **Logs** is the host log; **Settings → About → Diagnostics** opens the debug trace, which records every
  step (including each HTTP request) to `mcv-trace.log` in the folder you choose.

## 9. Appearance

Settings → **Appearance**: light/dark theme, font, reading size, interface scale, reply width, density,
motion, window transparency, focus reading, and what happens when you answer while a turn is still running
(wait or queue).

## 10. Updates

Settings → **About**: the app and Basalt versions, *Check now*, a version picker to install or downgrade
Basalt, an optional GitHub repository to check for BBDC releases, and automatic update checks.

When a newer BBDC release exists, the BBDC row shows **Install update**: it downloads the installer,
quits the app, installs the new build and starts it again. The button is disabled while the download
runs or when the running build is already the newest. **Release notes** opens the release page in your
browser; Basalt installs come from its own *Install* button.

## 11. Where things live

| Path | Contents |
| --- | --- |
| `%APPDATA%\MCV\config.json` | all settings (auto-saved) |
| `%APPDATA%\MCV\chats\` | one JSON file per chat |
| `%APPDATA%\MCV\snapshots\<chatId>\` | per-chat git checkpoints |
| `%APPDATA%\MCV\logs\mcv.log` | host log (open it from Logs) |
| `%APPDATA%\MCV\basalt.json` | the config BBDC writes for Basalt |
| `%APPDATA%\MCV\downloads.json` | pack downloads and their progress |

Set `MCV_DATA_DIR` before starting BBDC to keep all of this somewhere else.

## 12. Installing and uninstalling

**Installing BBDC** is one file. On this machine, run the installer (the build produces
`BBDC-<version>-setup.ps1`, or the `.exe`/`.msi` in `app\desktop\target\release\bundle`):

```powershell
powershell -ExecutionPolicy Bypass -File .\BBDC-0.1.0-setup.ps1
```

The installer checks Windows 10+, Node.js 20+, `uv`, the Visual C++ runtime and free disk space — installing
what is missing through `winget` when it can — then downloads the Basalt server, installs BBDC to
`%LOCALAPPDATA%\Programs\BBDC` and creates Start menu and desktop shortcuts.

**Uninstalling**: open *Settings → Apps*. There are two entries:

- **BBDC** — the app itself.
- **BBDC Basalt server** — removes the Basalt server as well, and can also delete BBDC's data
  (chats, checkpoints, logs) after asking.

Both use the same script, `uninstall-basalt.ps1`, which you can also run by hand.

## 13. Troubleshooting

| Symptom | What to check |
| --- | --- |
| Sidebar says *No model loaded* | Settings → Models: Basalt root, then **Start**. Errors appear under the model card. |
| Model never becomes ready | Logs: weight loading takes several minutes for a 30 GB pack; the bar in the sidebar tracks it. |
| MCP server "not started" | Its command must be on `PATH` (`npx`, `uvx`, …). Press **Restart MCP**; the error is shown on the row. |
| Download stalls | The row shows the retry attempt; after three, press **Resume** — it continues from the partial file. |
| Video not supported | Settings → Models → Video input: install the FFmpeg libraries. |
| A turn seems stuck | The tool pill shows `N running · …s`; Stop cancels it. Very long shell commands show their live output. |
| Settings seem lost | They are written on every change — look for the "Settings saved" toast, and check `%APPDATA%\MCV\config.json`. |
