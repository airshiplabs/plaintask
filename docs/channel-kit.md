# Plaintask channel kit (drafts)

Written for [#189](https://github.com/airshiplabs/plaintask/issues/189), deliverable 5. **Nothing here is posted.** Every post needs Matthew's Send, and Copy Humanizer runs before that. Built from the hook and benefits in [page-copy.md](./page-copy.md).

## Rules

- Accurate today: macOS on Apple Silicon only, never "desktop and mobile". No Obsidian plugin, no agent log, no projects or areas view in the app.
- **Pro and sync stay out of every channel** until sync works ([#178](https://github.com/airshiplabs/plaintask/issues/178)). Matthew's decision, Dec 9, 2026.
- Tool names: the CLI and MCP server use `view`, `capture`, `plan`, `done`, `projects`, `find` and `sync_status`. The 1.0 stability promise ([ADR 0001](decisions/0001-one-point-zero-version-policy.md)) covers six of them: `view`, `capture`, `plan`, `done`, `projects` and `find`. `sync_status` is outside it. The Agent log is not built, so no post mentions it.
- Help first, then product. Disclose that Plaintask is ours in any reply. If a reply already says "we built", skip a second disclosure line.
- X: post from @plaintask only. Links go in a reply under the post, not in the post. LinkedIn: company page only.
- Voice: friendly, first person plural, short. No em dashes. No "not X, it's Y".
- Measure: every piece carries a stage and a metric in [content-brief.md](./content-brief.md). Baseline: 0 search clicks, 44 impressions.

## 1. X (@plaintask)

**Bio (160 characters max):** A free to-do app for Mac that keeps your tasks in plain Markdown files, so you and your AI agents share one list. Open source.

**Pinned post (attention)**

> Let your agent reschedule your week, then read exactly what it changed.
>
> Plaintask keeps your to-do list in plain Markdown files. Your agent edits the same list you do, and `git diff` shows every change.
>
> Free, open source, Mac.

Reply under it (the link): `Download for Mac (Apple Silicon): <plaintask.app/download link once #193 ships>. The code is on GitHub: github.com/airshiplabs/plaintask`

**Five posts to rotate** (one a day at most; Matthew sends each)

1. *Problem.* "My agent can't see my to-do app" is a real thing people are saying. A list in files fixes it: the agent opens the same folder you do.
2. *Proof.* Ask your agent to move Friday's tasks to Monday. Then run `git diff` on your task folder. One line changed per task. That is the whole audit trail.
3. *Benefit 3.* Your tasks live in `Inbox.md`, `Tasks.md` and `Trash.md`. If we vanish tomorrow, you still have your list. Free, MIT licensed.
4. *Build in public.* This week we found our sites promised things the app doesn't do yet, and fixed them. Plain wording beats a longer feature list. (Only after #138 is live.)
5. *Question.* What would you let an agent do to your task list? Reschedule? Add? Delete? We're building for the answers.

**Help-first reply templates** (use only when the thread is already about the problem; always disclose)

- To "how do I let Claude Code manage my todos": "The simplest setup we've found: keep tasks in a Markdown file and point your agent at the folder. We built Plaintask for this (disclosure: it's ours). It's free and has an MCP server, if you want a link."
- To "Things/Todoist has MCP but it's clunky": "Totally fair. If you want something file-based with no account, Plaintask (ours, free, open source, Mac only) keeps tasks as plain `.md` lines your agent can read and `git diff` shows what changed."
- To "todo.txt vs Markdown": give a straight answer first (todo.txt is one line per task with a fixed grammar; Markdown checkboxes render everywhere), then one sentence on Plaintask with disclosure.

**Thread (attention, ~Dec 21)** "Let Claude or Cursor edit your task list: a 6-step setup" (see content brief, piece 3). Draft after the how-to page exists.

**Hashtags (X and LinkedIn, at most 3):** #MCP #Markdown #productivity

## 2. LinkedIn company page

**Tagline:** A free, open-source to-do app for Mac that keeps your tasks in plain Markdown, so you and your AI agents share one list.

**About:** Plaintask is a to-do app built on plain Markdown files. Your tasks sit in a folder you own, and your AI agents (Claude Code, Cursor, Codex) can read and change the same list through an MCP server or a command line. Every change is one line in a file, so you can read it, keep it in Git or undo it. Free, MIT licensed, macOS on Apple Silicon.

**Post 1 (attention, launch week):**

> We are building a to-do app for people who work with AI agents every day.
>
> The idea is simple. Your tasks live in plain Markdown files. Your agent edits the same list you do, and you read every change with `git diff`.
>
> It is free and open source, and it runs on a Mac with Apple Silicon.
>
> What would you let an agent do to your task list?
>
> #MCP #Markdown #productivity

**Post 2 (customer, after the vision posts):** the three benefits as three short paragraphs, ending with the download link in the first comment.

**Post 3 (attention):** A short story from Matthew once the origin story is answered ([#189](https://github.com/airshiplabs/plaintask/issues/189), Q1). Blocked until then.

## 3. Directory descriptions

Greg submits listings Dec 23 after #193 merges ([#188](https://github.com/airshiplabs/plaintask/issues/188)); he checks each site's rules and price first. Use the length that fits.

| Length | Text |
| --- | --- |
| Name | Plaintask |
| 60 characters | A to-do app for Mac that keeps tasks in Markdown files |
| One line (~100) | A free, open-source Mac to-do app that stores tasks in plain Markdown, so your AI agents work on the same list. |
| Short (~250) | Plaintask is a free, open-source to-do app for Mac. Your tasks live in plain Markdown files in a folder you own. A command line and an MCP server let Claude Code, Cursor and Codex read and change the same list, and every change is one line you can read. |
| Long (~600) | Plaintask keeps your to-do list in plain Markdown files: `Inbox.md`, `Tasks.md` and `Trash.md` in a folder you choose. The Mac app (Apple Silicon) shows Inbox, Today, Upcoming and Anytime, with dates, due dates and repeating tasks. The `plaintask` command line and the MCP server work on the same files, so AI agents like Claude Code, Cursor and Codex can add, plan and finish tasks beside you. Each change is one line in a file, so `git diff` shows what an agent did. Free, MIT licensed, no account. |
| MCP registries (server listing) | Plaintask MCP server: lets Claude, Cursor and other MCP clients read and change a Markdown to-do list. Run `npx -y plaintask mcp`. Free, open source. |
| Tags | markdown, todo, tasks, mcp, ai-agents, open-source, macos, cli |
| Categories | Productivity, Developer tools, AI agents |
| Alternatives named (AlternativeTo) | Things, Todoist, todo.txt, Obsidian Tasks |

In the MCP listing, add: "Seven tools: view, capture, plan, done, projects, find and sync_status." The 1.0 stability promise ([ADR 0001](decisions/0001-one-point-zero-version-policy.md)) covers six tools: view, capture, plan, done, projects and find. `sync_status` is outside it.

## 4. Launch copy (blocked)

Show HN and Product Hunt drafts (due Dec 28, earliest post Jan 5, 2027) wait on Matthew's origin story (Q1 in #189). No launch narrative is drafted here.

## 5. Before any Send

- Re-check every claim against [page-copy.md](./page-copy.md) section 6 sources.
- Confirm the download link works and is counted ([#193](https://github.com/airshiplabs/plaintask/issues/193)).
- Confirm the account: @plaintask on X, the Airship Labs company page on LinkedIn.
