# Plaintask page copy

Written for [#189](https://github.com/airshiplabs/plaintask/issues/189), deliverable 3. Built from the hook and the three benefits in [positioning.md](./positioning.md), in that order. Status: draft for Devin or Preston to apply to `plaintask-internal/sites`; the live sites were fixed to say only what ships in [plaintask-internal#138](https://github.com/airshiplabs/plaintask-internal/pull/138).

## Rules this copy follows

- **Only what the app does today.** The app is macOS on Apple Silicon. Never "desktop and mobile". No Obsidian plugin, no Pro sync promise (sync is [#178](https://github.com/airshiplabs/plaintask/issues/178), not settled), no agent log, no areas or projects, no Find.
- Lines marked **[after #184]** use the six new tool names (`view`, `capture`, `plan`, `done`, `projects`, `find`) or the Agent log. They wait until [#184](https://github.com/airshiplabs/plaintask/issues/184) ships.
- Pro is not in any channel. On the pricing card it keeps the "Sync is coming" label.
- Voice: friendly, first person plural, short. No em dashes. No "not X, it's Y". Claims that need a number carry a source in the table at the end.

## 1. The hook

> **Let your agent reschedule your week, then read exactly what it changed.**

Why this one: it names the job (agent plans my tasks), and the proof is checkable in one command (`git diff`). Alternates for the A/B on X, per [positioning.md](./positioning.md): "Your to-do list, in files your agents can read." and "Your agent can't see your to-do app. This one it can."

## 2. The three benefits

1. **One list for you and your agents.** The app, the `plaintask` command and the MCP server read and write the same folder, so Claude Code, Cursor or Codex can add, plan and finish tasks next to you.
2. **Every change is a line you can read.** A task is one line in a `.md` file. What an agent did shows up in `git diff`.
3. **Nothing to be locked into.** The app is free, and the file format is open. Quit tomorrow and every list still opens in any text editor.

## 3. plaintask.app (the app)

**Title tag (60 characters):** Plaintask: a free to-do app for Mac, in plain Markdown

**Meta description:** A free to-do app for Mac. Your tasks live in plain Markdown files, so you and your AI agents work on the same list.

**Hero**

- Kicker: A free to-do app for Mac
- H1: Let your agent reschedule your week
- Lead: Plaintask keeps your tasks in plain Markdown files. Your agent edits the same list you do, and you read every change as a line in the file.
- Buttons: `Download for Mac` (Apple Silicon) / `See how agents use it`
- Under the buttons: Free. macOS on Apple Silicon.

**Three benefits band** (one card each)

- **One list for you and your agents.** The app, the command line and the MCP server open the same folder. Claude Code, Cursor and Codex work on the list you see.
- **Every change is a line you can read.** One task is one line in a `.md` file. Run `git diff` and see what your agent did.
- **Nothing to be locked into.** Free app, open file format, plain files. Open them in any editor, now or in ten years.

**How it works** (three steps)

1. Pick a folder. Plaintask keeps `Inbox.md`, `Tasks.md` and `Trash.md` there.
2. Plan your day in the app: Inbox, Today, Upcoming and Anytime, with dates, due dates and repeats.
3. Point your agent at the same folder with `plaintask mcp`. It reads and changes the list. The app shows the change when you switch back to the window.

**The files section**

- H2: Your lists are files on your disk
- Body: A task is one checkbox line. Its day, due date, repeat rule and tags are written after it, like `due:2026-12-18 #call`. Nothing sits in a database.

**Agents section**

- H2: Your agent can use the list you use
- Body (today): The Plaintask MCP server lets Claude, Cursor and other MCP clients read your list, add tasks, plan them and tick them off. Each change is one line in a file, so you can read it, keep it in Git or undo it.
- Body **[after #184]**: Seven tools (`view`, `capture`, `plan`, `done`, `projects`, `find`, `sync_status`) cover the whole loop. The Agent log in the app lists every call, newest first.

**Pricing section**

- H2: Free to use, with paid sync coming
- Free card: The Mac app, the command line and the MCP server. Free.
- Pro card: Sync is coming. It is not in the app yet. `$1 for the first month, then $5/month or $48/year.` (Checkout stays live by Matthew's decision. Do not describe sync beyond "coming".)

**FAQ lead (the first six, short answers)**

- What is Plaintask? A to-do app that saves your tasks as Markdown files.
- How is it different? Tasks are plain files, so people and AI agents can read them.
- Does it work with Obsidian? Obsidian can open the same folder, because tasks are plain Markdown files. Plaintask has no Obsidian plugin.
- How do agents use it? A command-line tool and an MCP server read and change the same Markdown files as the app, one line per task.
- Is the format open? Yes. The task folder format is open, so any editor, script or agent can read and write your files. (Replaces "Is it open source?")
- What does it cost? The Mac app, the command-line tool and the MCP server are free. Plaintask Pro pays for sync.

**Closing CTA:** Download for Mac. Your tasks stay in your files.

## 4. plaintask.ai (the MCP server)

**Title tag:** Plaintask MCP server: let Claude or Cursor edit your task list

**Meta description:** Give Claude, Cursor and other MCP clients your Markdown to-do list. Every change an agent makes is one readable line in a file.

**Hero**

- H1: Let Claude or Cursor edit your task list
- Lead: The Plaintask MCP server gives your agent your tasks, kept in plain Markdown files. Each change is one line you can read.
- Button: `Add the MCP server` / `See the tools`
- Proof line: Free. Your agent app starts it with `npx -y plaintask mcp`.

**Three benefits**

- One list, shared. The server works on the same folder as the Plaintask app and the `plaintask` command.
- Changes you can read. `git diff` shows what your agent wrote.
- No account, no cloud. Your agent talks to files on your disk.

**Tools section**

- Today: seven tools. `view` reads a view or a project, `capture` writes a task, `plan` schedules and edits one task, `done` ticks a task off, `projects` shows areas and projects, `find` finds tasks by words, `sync_status` says where Pro sync stands. The task folder is set in the app or with `plaintask folder`, not by a tool.
- **[after #184]** H2: Seven tools for your tasks. `view` reads a view or a project. `capture` writes a new task. `plan` schedules, moves, renames, repeats, trashes or restores. `done` ticks a task off. `projects` shows areas and projects with their deadlines. `find` finds tasks by words in the task lines and notes. `sync_status` says whether Pro sync has brought the folder up to date.

**Setup** (keep the existing tabs; check each client's snippet against its current docs before it ships)

- H2: Add it in a minute
- Body: One line in your client's MCP config. Point it at the folder you want, or leave the folder out and use the one the app uses.

**FAQ lead:** same six answers as plaintask.app.

## 5. plaintask.sh (the command line)

Today the page shows commands the CLI does not have (`init`, `completion`, `show`, `log`, brew), tracked as a follow-up. This is the copy for the commands that exist today: `folder, link, list, add, done, reopen, rename, plan, unplan, when, due, repeat, delete, restore, claim, release, empty-trash`. After #184: `list` becomes `view` and `add` becomes `capture`.

**Title tag:** plaintask: a terminal to-do list for Markdown files

**Meta description:** Add, plan and finish tasks from your shell. plaintask edits the same Markdown files the Plaintask app reads, one line per task.

**Hero**

- H1: A to-do list in your terminal, in plain Markdown
- Lead: plaintask captures, plans and finishes tasks from your shell. It edits the same `.md` files the Plaintask app reads, one line per task.
- Button: `Get the CLI` (install line: `npm install -g plaintask`, until the Homebrew tap in [#194](https://github.com/airshiplabs/plaintask/issues/194) exists)
- Proof line: Free.

**Three commands a day** (names after #184 in brackets)

1. Capture: `plaintask capture "Call the plumber"` writes a line to `Inbox.md`.
2. Plan: `plaintask plan plumber` puts it on today; `plaintask when plumber 2027-01-15` picks a day. A part of the title is enough.
3. Finish: `plaintask done plumber` ticks it off. A repeating task writes its next copy.

**Scripts section lead:** Plain text in, plain text out. Your task list is a file, so `grep`, `sed` and cron work on it.

## 6. Sources for the claims

| Claim | Source |
| --- | --- |
| App is macOS, Apple Silicon only | [desktop release 0.8.0](https://github.com/airshiplabs/plaintask/releases/tag/desktop-v0.8.0) |
| MCP server has 4 tools today | [apps/cli/src/mcp.ts](../apps/cli/src/mcp.ts) |
| App rereads files when the window regains focus (no live watcher) | [docs/feature-map/README.md](./feature-map/README.md) |
| Free app, open format | Matthew's decision, Dec 21, 2026, [positioning.md](./positioning.md#pricing-model-dec-21-2026) |
| Six tool names, CLI renames | [#184 spec](https://github.com/airshiplabs/plaintask/issues/184#issuecomment-7566313437) |
| Pro sync not built | [#178](https://github.com/airshiplabs/plaintask/issues/178) |

## 7. Open items

- The task folder is not an MCP tool. A person sets it in the app or with `plaintask folder` / `plaintask link`. The server uses the folder already configured.
- The `plaintask.sh` page still shows commands that do not exist. This copy replaces it; the page rewrite is a separate task.
