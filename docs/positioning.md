# Plaintask positioning

Owner: Mark (Head of Marketing). Status: v1, December 9, 2026. Updated December 21, 2026 for Matthew's decision that the app is free and closed source, the format stays open, and paid plans cover only services that cost us money, starting with sync. Tracked in [#189](https://github.com/airshiplabs/plaintask/issues/189), part of [#177](https://github.com/airshiplabs/plaintask/issues/177).

This is the source for every public line about Plaintask: the three sites, posts, directory listings and the launch story. If a line on a site or in a post disagrees with this file, fix the line. If the product changes, change this file first.

Facts here carry a source. Guesses sit under their own heading at the end.

## The pitch

**One line:** Plaintask is a free to-do app that keeps your tasks in plain Markdown files, so you and your AI agents work on the same list. The file format is open, and the only paid part is a service that runs on our servers, starting with sync.

**Tagline (keep):** Your tasks, open to your agents.

**Hook:** Let your agent reschedule your week, then read exactly what it changed.

Other hooks to test: "Your to-do list, in files your agents can read." and "Your agent can't see your to-do app. This one it can."

**Three benefits** (every one is true of the shipped app today):

1. **One list for you and your agents.** The app, the `plaintask` command and the MCP server read and write the same folder, so Claude Code, Cursor or Codex can add, plan and finish tasks next to you.
2. **Every change is a line you can read.** A task is one line in a `.md` file, so what an agent did shows up in `git diff`.
3. **Nothing to be locked into.** The app is free, and the file format is open. Quit tomorrow and every list still opens in any text editor.

Page copy comes after these three, in that order, and is a separate deliverable.

## Who it is for

**First audience:** people on a Mac who already work with an AI agent every day (Claude Code, Cursor, Codex, Claude Desktop) and keep their own tasks in Things, Todoist, Obsidian or a notes file. They have started pasting tasks into chats or wiring a bridge to their task app, and they want one list both sides can use.

Why this group first: they feel the problem today, they can install a CLI and an MCP server in a minute, and the first release is macOS only.

**Next audience (later):** people leaving Things who want a calm app without lock-in. They need the Things import ([#187](https://github.com/airshiplabs/plaintask/issues/187)) and sync ([#178](https://github.com/airshiplabs/plaintask/issues/178)) first.

**Not for now:** Windows, Linux and Android users (not in the [#177](https://github.com/airshiplabs/plaintask/issues/177) plan), teams that assign work to each other, and people who want the AI built into the app.

## The problem, in their words

Confidence follows the research guardrails: High is 3 or more independent sources, Medium is 2, Low is 1.

### 1. "I want my agent to work on my tasks." (High)

- "My to-do app is an MCP server now. 'What's left on my day? Keep the high-priority one and move the rest to Thursday.'" ([@_Jarrettt, Nov 7, 2026](https://x.com/_Jarrettt/status/2119132165153648814))
- "I prefer Todoist because it's simple, supports MCP, and lets me manage the same tasks from other AI agents like Claude Code. One task list, multiple agents." ([@dani_avila7, Oct 28, 2026](https://x.com/dani_avila7/status/2115511415369052559))
- "A Claude Code session is not a task. ... Now each goal gets its own task in my task manager ... all managed through MCP." ([@joshuagoodell, Nov 28, 2026](https://x.com/joshuagoodell/status/2126468310384492767))
- "I connected TickTick to AI Agents and it's so amazing! ... manually entering and editing tasks is a little bit tedious." ([r/ticktick, Feb 10, 2026](https://www.reddit.com/r/ticktick/comments/1r10dvk/i_connected_ticktick_to_ai_agents_and_its_so/))
- "What is the best way to give AI access to my To Do / Task list and have it actually help me?" ([r/AI_Agents, Apr 8, 2026](https://www.reddit.com/r/AI_Agents/comments/1sfym67/what_is_the_best_way_to_give_ai_access_to_my_to/))

### 2. "My task app fights the agent." (Medium)

- "Things 3 ... in 2026 it still doesn't have an official API. ... I started with ... a local Things 3 MCP server ... It was super flaky. Every other day something broke. The MCP dropped its connection, Things didn't respond because the Mac was locked, or macOS decided some automation permission needed attention." ([@o_kwasniewski, Dec 5, 2026](https://x.com/o_kwasniewski/status/2129163542091731137), quoted from the linked article as search returned it)
- Cultured Code's own page: "Things does not currently offer direct integration with these tools" and "Any method not listed above is not safe and can corrupt your database and cause data loss." ([Third-Party AI Tools and Things, updated Apr 2, 2026](https://culturedcode.com/things/support/articles/5510170/))
- "MS To Do ... you slam face-first into Graph API authentication headaches. It's a walled garden that actively fights outside bots." ([r/AI_Agents reply, Apr 8, 2026](https://www.reddit.com/r/AI_Agents/comments/1sfym67/what_is_the_best_way_to_give_ai_access_to_my_to/))

### 3. "Plain files are the answer, but I have to build it myself." (Medium)

- "Local Markdown (e.g., Obsidian): If you want total control and zero API limits, keep your tasks in plain text. A local agent script can literally just read, edit, and write directly to your files." (r/AI_Agents reply, same thread)
- "If you struggle with task managers like I do (I change mine a few times a year), try building your own with Claude Code." ([@durach, Nov 7, 2026](https://x.com/durach/status/2119104061798523284))
- "The setup was painful at first. ... It once wiped the comments out of my GTD file. (Dont give it full access)." ([r/gtd, Nov 2026](http://reddit.com/r/gtd/comments/1xnl21v/gtd_claude_code_my_experience/))
- "It's also *very* nerdy." and "Push Notifications with Obsidian are hard or impossible." ([Evan Travers on moving from Things to Obsidian Tasks, Jan 6, 2025](https://evantravers.com/articles/2025/01/06/setting-up-obsidian-tasks-as-a-things-app-user/); older than 12 months, so low weight)

### 4. "Several agents, one list, and nobody knows which copy is real." (Medium)

- "I searched for an old task and found 20+ duplicate copies of the same unchecked task across weeks of daily notes ... Neither I nor my terminal agents could tell which was canonical." ([r/ObsidianMD, Oct 19, 2026](https://www.reddit.com/r/ObsidianMD/comments/1x9gcgt/i_built_tkmd_a_local_cli_task_manager_and_mcp/))
- "Any plans for basic agent-friendly conventions ... so multiple agents do not step on each other?" ([r/ClaudeAI comment on nod, Apr 2026](https://www.reddit.com/r/ClaudeAI/comments/1sdsec0/i_built_nod_a_kanban_markdown_based_task_manager/))

Plaintask answers this one with task claims ([docs/task-claims.md](task-claims.md)): an agent takes a task for 15 minutes and the other agents see it.

### Reading these honestly

- These are builders posting about their own setups. Nobody here said what they would pay, and none of them is a customer. Outcome 3 of [#189](https://github.com/airshiplabs/plaintask/issues/189) (talk to real people) is still open.
- X and Reddit lean toward developers. That matches the first audience and says little about everyone else.
- The only price signals are other apps' prices, listed below.

## What they use today

| Option | What people like | Where it falls short for this job | Source |
| --- | --- | --- | --- |
| Things 3 | Fast, calm, won design awards. $49.99 Mac, $9.99 iPhone, one time. | No official API or AI connection. Third-party MCP servers read its database, and Cultured Code warns that unsafe methods can corrupt it. Apple only. | [Cultured Code](https://culturedcode.com/things/support/articles/5510170/), [Alcove price guide, Oct 28, 2026](https://alcovetasks.com/guides/to-do-app-prices), [than/things-mcp](https://github.com/than/things-mcp) |
| Todoist | Official MCP server, works on every platform. Pro is $5 a month billed yearly ($60). | Tasks live on their servers, not in files you own. An agent needs OAuth or an API key. | [Todoist pricing](https://www.todoist.com/pricing), [Todoist API and MCP, Nov 27, 2026](https://offerncodes.com/todoist-api-mcp) |
| Obsidian with the Tasks plugin | Plain Markdown, free, queries across a vault. | Runs inside Obsidian: no standalone app, no reminders when it is closed, a query language to learn, and you assemble the Today view yourself. | [TaskForge's plugin guide, Feb 1, 2026](https://taskforge.md/blog/obsidian-task-plugins-guide/), [Obsidian Mate, Nov 27, 2026](https://obsidianmate.com/article/obsidian-task-management) |
| TaskForge | Markdown tasks with native apps and an agent CLI and MCP server. The closest direct competitor. | Built around an Obsidian vault. Some features are Premium. Needs its own profile. | [taskforge.md/ai](https://taskforge.md/ai/) |
| Agent task tools for coding projects (nod, tkmd, tick-md, taskmd, tsk) | Markdown files, CLI, MCP, Git history. Free. | Made for a project's task board, not a person's day. No app with Today and Upcoming. | [nod](https://www.reddit.com/r/ClaudeAI/comments/1sdsec0/i_built_nod_a_kanban_markdown_based_task_manager/), [tkmd](https://www.reddit.com/r/ObsidianMD/comments/1x9gcgt/i_built_tkmd_a_local_cli_task_manager_and_mcp/), [tick-md](https://purplehorizons.io/work/tick-md), [taskmd](https://github.com/driangle/taskmd) |
| Build your own with Claude Code and Markdown | Fits you exactly. | You build and maintain it, and an agent with full access can damage the file. | [ChatPRD workflow, Jan 19, 2026](https://www.chatprd.ai/how-i-ai/workflows/how-to-build-a-personalized-task-manager-with-claude-code-and-markdown), r/gtd above |

## What only Plaintask does

The claim is the combination. Several tools have one or two of these. I found none that has all three, but I have only read TaskForge's marketing page, and it is the closest.

1. **A finished app and agent access on the same files.** `AGENTS.md` makes it a rule: a feature is not done until a person and an agent can both use it, and each ships in the app, the CLI and MCP in one PR. The Parity table is in [docs/cli-principles.md](cli-principles.md).
2. **A design for several writers.** Files are the only store, a lock protects each save, and claims let an agent hold a task for 15 minutes ([docs/task-claims.md](task-claims.md)).
3. **Free app, open format.** The app is free, the MCP server is free to install, and the file format is open, so any editor, script or agent can read a task folder. Only services that cost us money to run are paid, starting with sync.

The best single proof is a diff: ask an agent to plan the week, then show `git diff --stat` on the task folder.

## Proof

**Have today (verified Dec 9, 2026):**

- The open file format specification: [docs/file-format.md](file-format.md).
- macOS app 0.8.0 with Inbox, Today, Upcoming, Anytime and Trash, dates, repeats and tags ([release](https://github.com/airshiplabs/plaintask/releases/tag/desktop-v0.8.0)).
- `plaintask` CLI on npm, and `plaintask mcp` with seven tools: `view`, `capture`, `plan`, `done`, `projects`, `find` and `sync_status` ([apps/cli/src/mcp.ts](../apps/cli/src/mcp.ts)). The task folder is set in the app or with `plaintask folder`, not by a tool. The Agent log is not built yet ([#184](https://github.com/airshiplabs/plaintask/issues/184)).
- A file format document, a parity table, and TLA+ models of the app's state machines ([specs](../specs)).

**Need:** screenshots of the real 0.8.0 app, a 60 to 90 second demo of an agent working in a task folder, and the first customer quotes. None exists yet.

**Do not use as proof:** stars (1), downloads (6 to 54 per release), or any customer claim. There are no customers to quote.

## Say now, say later

Public copy (posts, directory listings, the launch story) uses only the left column. The sites already promise more than the app does today. Matthew's direction on Dec 9 is to build the product up to the sites, so this table tells channel copy what is safe until each item ships.

| Say now | Wait for |
| --- | --- |
| Tasks are Markdown files in a folder you pick | |
| Mac app: Inbox, Today, Upcoming, Anytime, Trash | Projects and areas ([#180](https://github.com/airshiplabs/plaintask/issues/180)); Someday and Completed ([#181](https://github.com/airshiplabs/plaintask/issues/181)) |
| `plaintask` command on npm (needs Node 22) | Agent connection with no Node.js ([#91](https://github.com/airshiplabs/plaintask/issues/91)) |
| MCP server with seven tools: `view`, `capture`, `plan`, `done`, `projects`, `find`, `sync_status` | The Agent log ([#184](https://github.com/airshiplabs/plaintask/issues/184)) |
| Agents and the app share one folder | "Changes appear at once" ([#182](https://github.com/airshiplabs/plaintask/issues/182)) |
| Free app; open file format | Task claims, after `plaintask@0.4.0` is on npm (merged Dec 9, not yet published) |
| | Saved searches ([#186](https://github.com/airshiplabs/plaintask/issues/186)); quick capture ([#185](https://github.com/airshiplabs/plaintask/issues/185)); reminders ([#183](https://github.com/airshiplabs/plaintask/issues/183)); Things import ([#187](https://github.com/airshiplabs/plaintask/issues/187)) |
| | Anything about sync, iPhone or Plaintask Pro ([#178](https://github.com/airshiplabs/plaintask/issues/178)). `docs/task-claims.md` says "Pro sync is not built." |
| | The Obsidian plugin. The sites advertise it, and #177 lists it as not in this plan. |

## Words

- **Use:** your tasks, your files, your agents, one line per task, plain Markdown, free, open file format.
- **Do not say:** that the app is open source. Say the app is free, and that the format is open.
- **Say plainly:** "to-do app" first. Say "task manager" only where a search needs it.
- **Avoid:** platform, workflow, seamless, supercharge, second brain, "AI-powered". The agent is yours; the app is not the AI.
- **Names:** Plaintask, `plaintask` for the command, MCP server. Things, Todoist and Obsidian are named as they write themselves.
- **Voice:** friendly and first person from Matthew, plain, a little dry. No em dashes in short copy.

## Open items

- **Origin story.** The launch narrative needs why Matthew built Plaintask and how he uses it with his own agents. `[NEED: Matthew's story]`.
- **Pro before sync.** The sites sell Plaintask Pro at $1 for the first month, then $5 a month or $48 a year, for sync that is not built. Channel copy will not mention Pro until #178 works. The checkout itself is Matthew's call.
- **Closest competitor.** TaskForge needs a full profile (price, platforms, how agents connect) before any comparison page.
- **Real conversations.** Five people outside the team, asked how they track tasks with agents and what they would pay. Outreach waits for Matthew's Send.

## Pricing model (Dec 21, 2026)

Matthew decided: "i don't charge for the app; neither does obsidian. charge for the services that require our costs; like sync and possibly others." The app is free and its source is closed. The file format stays open. The MCP server stays free to install. Plaintask Pro keeps its prices ($5/month or $48/year, $1 first month) and pays for services that cost us money to run, starting with Pro sync. The plan and the candidate paid services are in `docs/free-app-paid-services.md` in the private repo airshiplabs/plaintask-internal. Site copy that still says "open source" changes once the repo and license move lands.

## Guesses

These are my judgment, not findings. Each should be tested.

- The first audience is agent-heavy Mac users, not Things leavers in general. The posts say the agent need is real; I have no evidence that this group converts to paid.
- "Reschedule your week" is a stronger hook than "Markdown to-do app". Untested; worth a split test on X.
- The combination (finished app, shared files, several writers) is what separates Plaintask from TaskForge. I have only read TaskForge's marketing page.
- People will pay for sync alone. Todoist's $60 a year and Things' one-time $49.99 bracket the range, but no one has been asked.

## Sources

Research done Dec 9, 2026 with web search and X post search. Quotes are as the pages appeared in search results and fetches that day; re-check a quote against its page before using it in public. Product facts come from this repo at commit `910949a`, the three sites (plaintask.app, plaintask.ai, plaintask.sh) and the GitHub releases page.

## Tool names

Matthew's Dec 9, 2026 naming rule: MCP tools and CLI commands use Plaintask's own words, not generic ones ([#184 spec](https://github.com/airshiplabs/plaintask/issues/184#issuecomment-7566313437)). The CLI and MCP server use these names. Site and channel copy still wait for the Agent log before leading with the tool list.

| Tool | Command | What it does |
| --- | --- | --- |
| `view` | `plaintask view` | Read the tasks in a view or a project |
| `capture` | `plaintask capture` | Write a new task, to the Inbox unless told otherwise |
| `plan` | the edits other than `done` | Schedule, rename, repeat, trash or restore a task |
| `done` | `plaintask done` | Tick a task off; a repeating task writes its next copy |
| `projects` | `plaintask projects` | Show areas and projects with deadlines |
| `find` | `plaintask find` | Find tasks by words in the line or notes |

The task folder is not a tool. A person sets it in the app or with `plaintask folder` / `plaintask link`.
