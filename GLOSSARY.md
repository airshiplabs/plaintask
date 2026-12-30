# Plaintask glossary

The domain terms of Plaintask, and the words to use for each one in code and documentation.

## How to use this

This glossary is Plaintask's **ubiquitous language**, the shared vocabulary of domain-driven design. It applies to every public API name (MCP tools, CLI commands, endpoints and SDK methods), to code identifiers, UI copy, docs, issues and commits. Matthew set the public-API rule on Dec 9, 2026: public names use Plaintask's own domain words, not generic words like list, add, update, change or get. Keeping old names working is not a concern.

- Use the term in the first column. Don't use a word in its **Avoid** column.
- Before you use a new domain word, add it here, in the same pull request.
- The file format spec (`docs/file-format.md`) decides what a term means on disk. When this glossary and the spec disagree, the spec wins; fix the glossary in the same pull request.
- A term marked *planned* is in the format or the plan but not in the shipped apps yet.

## Domain terms

### Tasks and the folder

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **task** | One thing to do: one task line in a list, with the checklist items and notes that belong to it. | A line `- [ ] title` in `Inbox.md`, `Tasks.md`, `Trash.md` or a project; a row in the app (`docs/file-format.md` §5.3) | to-do, item, entry |
| **task folder** | The folder the person picked. It is the only source of truth for their tasks. | The root folder; Settings → `Task folder`; `plaintask folder` and `plaintask link` (setup, in the CLI and the app; not an MCP tool) (`docs/file-format.md` §2, §4) | root (outside the spec), vault, workspace |
| **list** | A file whose tasks the app shows: Inbox, Trash, `Tasks.md` or a project. | A `.md` file in the task folder (`docs/file-format.md` §2) | Do not use for a computed view such as Today |
| **view** | A computed set of tasks shown together: Inbox, Today, Upcoming, Anytime, Someday, Completed, Trash. Only Inbox and Trash have a file of their own. | The sidebar; `docs/file-format.md` §8; `plaintask view`; the `view` tool | list (for Today, Upcoming, Anytime, Someday, Completed) |
| **title** | The words of a task, without its fields, tags and id. | The task line; the title field of the task card | name |
| **tag** | A label written in a task, starting with `#`. | `#work` on the task line; a tag on the row (`docs/file-format.md` §5.5) | label |
| **id** | A short code that tracks one task across files and renames. A writer adds one only when it needs to. | `^abc123`, the last token on the task line (`docs/file-format.md` §5.7) | uuid, key |
| **checklist item** | An indented line under a task that is itself a checkbox. It has no fields, tags or id. | An indented `- [ ]` line under a task (`docs/file-format.md` §5.6) | subtask |
| **notes** | Any other line under a task that belongs to it. | Indented lines under a task (`docs/file-format.md` §5.6) | description, body |
| **conflict copy** | A second copy of a list that a sync tool made. No reader shows its tasks; the app, the CLI and the MCP server warn that they are not shown. | A file such as `Inbox (conflicted copy).md` (`docs/file-format.md` §4.4) | duplicate |

### Views

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **Inbox** | Open tasks the person has captured and not yet planned or filed. | `Inbox.md`; the sidebar; `⌘1` (`docs/file-format.md` §6) | backlog |
| **Today** | Open tasks outside the Inbox that are planned for today or earlier, or due today or earlier. | Computed (`docs/file-format.md` §8); the sidebar; `⌘2` | |
| **Upcoming** | Open tasks outside the Inbox whose `when` is after today, grouped by day for a week, then by month, then by year. | Computed (`docs/file-format.md` §8); the sidebar; `⌘3` | scheduled |
| **Anytime** | Open tasks with no `when`, in `Tasks.md` or in active projects. The shipped app also shows `someday` tasks here. | Computed (`docs/file-format.md` §8); the sidebar; `⌘4`; `Tasks.md` (§6.1) | |
| **Someday** | Open tasks outside the Inbox with `when:someday`, and undated open tasks in `someday` projects. *Planned (#181).* | Computed (`docs/file-format.md` §8) | later, maybe |
| **Completed** | Closed tasks outside the Trash, grouped by the day they were done or cancelled. *Planned (#181).* | Computed (`docs/file-format.md` §8) | logbook, archive, history |
| **Trash** | Deleted tasks, grouped by the day they were deleted. They stay until a person empties the Trash. | `Trash.md`; the sidebar; `⌘5`; `plaintask view trash` (`docs/file-format.md` §7) | bin, deleted items |

### Areas and projects

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **area** | A group of projects: a folder directly in the task folder that is not hidden. Format 1 has no nested areas. *Planned (#180).* | A folder such as `Work/` (`docs/file-format.md` §4.2) | category, group |
| **project** | A list of related tasks: any `.md` file in the task folder other than `Inbox.md`, `Tasks.md` and `Trash.md`. *Planned (#180).* | A file such as `Work/Q1 launch.md`; its name is `title` in its front matter (§4.3, §5.1) | file, list (when you mean a project) |
| **project status** | Where a project stands: `active`, `someday`, `done` or `cancelled`. A finished project keeps its place. | `status:` in the project's front matter (§5.1) | state |
| **deadline** | The day a project must be finished by. A task's own deadline is its `due`. | `deadline:` in the project's front matter (§5.1) | due date (for a project) |
| **sidebar order** | The order of areas and projects in the sidebar. | `.plaintask/order` (`docs/file-format.md` §9.2) | sort order |

### Fields and dates

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **field** | A `key:value` token on a task line. The keys are `when`, `due`, `repeat`, `done`, `cancelled`, `claimed`, and, in the Trash only, `from` and `deleted`. | The task line (`docs/file-format.md` §5.4) | attribute, property, metadata |
| **`when`** | The day the person plans to do the task, or `someday`. In the app it is the **When** chip. | `when:2026-12-10`, `when:someday`; `P`; `plaintask when`; the card's When chip and When picker | start date, scheduled date |
| **`due`** | The day the task must be done by. In the app it is the **Due** chip. | `due:2026-12-12`; `D`; `plaintask due`; the card's Due chip and Due picker | deadline (for a task) |
| **repeat** | How often a task comes back. Completing a repeating task writes its **next copy**, an open task with the same title. | `repeat:<rule>` on the task line; `plaintask repeat`; the `R` dialog; the card's Repeat chip (§5.8–5.10) | recurrence, recurring |
| **repeat rule** | The value of `repeat`: a fixed schedule (`weekly`, `2w`, `weekly@mon,thu`), a rule counted from completion (`after-10d`), and an optional end (`/until-2027-06-30`, `/5x`). | The value after `repeat:` (§5.4, §5.9, §5.10) | cron, interval |
| **task state** | Where a task stands: open, done, cancelled or deleted. | The box on the task line and its fields (§5.8) | status (that is the project's field) |

### Actions

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **capture** | Write a new task. It goes to the Inbox unless a project or `when` is given. | `N` in a view, the new-task form; `plaintask capture`; the `capture` tool; `Inbox.md` "holds tasks the person has captured" (§6) | add, create, insert |
| **plan** | Set a task's `when`. Today, `plaintask plan` plans a task for today and `plaintask unplan` removes that plan. | `T`, or `Today` in the card's When picker; `P` for any day; `plaintask plan`, `unplan`, `when` | schedule (as a command) |
| **done** | Tick a task off. A repeating task writes its next copy. The toast reads `Completed`. | Tick the checkbox; `plaintask done`; `done:<date>` on the task line | complete (as a command or field name), finish, check off |
| **reopen** | Make a done task open again, removing `done` and `cancelled`. | Undo after a tick; `plaintask reopen` | uncomplete |
| **cancel** (a task) | Close a task without doing it. | `x` and `cancelled:<date>` on the task line (§5.8) | |
| **delete** | Move a task to the Trash. It can be restored. | `Delete`, or `Move to Trash` in the task menu; `plaintask delete`; the toast reads `Moved to Trash` | remove, destroy |
| **restore** | Move a deleted task back to the list it came from. | `Restore` in Trash; `plaintask restore` | undelete |
| **empty the Trash** | Delete every task in the Trash for good. Only a person does this. | `Empty Trash` in Trash, then `Delete forever`; `plaintask empty-trash`. No MCP tool (§7) | purge, clear |
| **rename** | Change a task's title. | The title field of the task card; `plaintask rename` | edit title |
| **Undo** | Take back the last change in the app. | The `Undo` button on a toast | revert |
| **find** | Find tasks by words in the task line or notes, by `#tag`, and by `when:` or `due:`. | `plaintask find`; the `find` tool; `⌘F` and the Find dialog in the app | search (as a tool or command name) |
| **suggestion** | A field name, day, repeat rule or tag the app offers under a field while a person types; Tab or Return takes it. | The list under the Task, rename and Find fields | autocomplete, completion |

### Agents and claims

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **claim** | An agent's hold on a task, so two agents don't do the same task. A claim lasts 15 minutes after it is made or last renewed. A person does not claim. | `claimed:<agent>@<millis>.<counter>/<expires>` on the task line; `plaintask claim`; `docs/task-claims.md` | lock, reserve, assign |
| **release** | Give up this agent's claim. | `plaintask release`; `plan`, action `release` | unlock |
| **lease** | How long a claim holds before it ends. | The `expires` part of `claimed` (`docs/task-claims.md`) | timeout, TTL |
| **agent app** | An app that runs a person's agent and starts MCP servers for it, such as Claude Code, Codex or Cursor. | Settings → `Connect an agent`; `plaintask connect` | client, host |
| **connect** | Give an agent app the MCP config that starts the MCP server. | Settings → `Connect an agent`; `plaintask connect` | link (that is the task folder), install, integrate |
| **MCP server** | `plaintask-mcp`, which serves the CLI's jobs to an agent app as tools. Configs saved earlier run `plaintask mcp`, the same server. | `apps/cli`; `plaintask-mcp` | plugin |
| **MCP Registry** | The official catalog of MCP servers. This server is named `io.github.airshiplabs/plaintask`; the listing appears after the next CLI release publishes it. | `apps/cli/server.json`; `https://registry.modelcontextprotocol.io` | plugin store, marketplace |
| **agent log** | A record of every tool call against the task folder, with Undo for each. *Planned (#184).* | Not built yet | audit log, history |

### Pro sync

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **Pro sync** | The paid service that keeps one task folder the same on a person's devices. The server stores only encrypted files. | The app's sync engine (`packages/core/src/sync.ts`); `docs/sync-protocol.md` | cloud sync, backup |
| **device** | One installation signed in to Pro sync, with its own id and token. | `device.json` in the app's data folder; the server's device list (`docs/sync-protocol.md`) | client, machine |
| **account key** | The 32-byte key that encrypts every file of one Pro sync account. Only the person's devices hold it. | `device.json` on each device; sealed under the recovery key on the server (`docs/sync-protocol.md`) | master key, password |
| **recovery key** | The 24 words that open the account key on another device. The person writes them down once. | Shown in Settings after the first sign-in; typed on each later device (`docs/sync-protocol.md`) | seed phrase, mnemonic, passphrase |
| **sync status** | Where Pro sync stands on this device: off, synced, syncing, offline or an error, said as one line. | The foot of the sidebar; Settings → `Pro sync`; the file `sync-status` in the command's config folder (`docs/sync-protocol.md`) | sync state (outside code), connection |
| **sign out** | Ending one device's Pro sync. Its token stops working, its records go, and its task files stay. Any of the account's devices can sign out itself or another. | Settings → `Pro sync` → `Sign out` beside a device; `DELETE /v1/devices/{id}` (`docs/sync-protocol.md`) | revoke, log out, remove device |
| **sign-in code** | The 6-digit code Pro sync emails to sign a device in. It works for 10 minutes, once. | Settings → `Pro sync` → `Sign in…`; `POST /v1/sign-in` (`docs/sync-protocol.md`) | password, OTP, magic link |
| **upload** | One request that sends one or more changed files to the server. By default, changes made within 5 seconds go up as one upload. | `POST /v1/uploads` (`docs/sync-protocol.md`) | push, commit |
| **server copy** | The newest version of a file that the server holds, encrypted. | The server's store (`docs/sync-protocol.md`) | cloud copy, backup |
| **grace period** | The 14 days after a cancel or a failed payment in which Pro sync keeps working. *Planned (#256).* | Not built | trial |

### The app

| Term | Meaning | Where it lives | Avoid |
| --- | --- | --- | --- |
| **sidebar** | The column of views, and later areas and projects, that the person picks from. | The desktop and mobile apps | nav, menu (the menu is the task menu) |
| **task card** | The task opened in its row, to rename it or change its When, Due or Repeat. | `Enter`, a double-click, or a tap on a task | detail view, editor |
| **chip** | A small label on the task card for one field: the When chip, the Due chip, the Repeat chip. | The task card | pill, badge |
| **new-task form** | The form `N` opens to capture a task. | The app | composer |
| **toast** | A short message after a change, often with `Undo`. | The bottom of the app window | notification, snackbar |
| **task menu** | The right-click menu on a task's row. | A row in a view or in Trash | context menu |
| **widget** | A view's count on the iPhone or iPad home screen or lock screen. A tap opens that view. | The Inbox and Today widgets of the mobile app | tile, card |
| **complication** | The Today count on an Apple Watch face. | The watch app | watch widget |
| **share sheet** | The iOS sheet that sends text or a link from another app to Plaintask, which captures it to the Inbox. | `Plaintask` in the iOS share sheet | share extension (that is the code), import |
| **watch app** | Plaintask on Apple Watch: the Inbox and Today, a tick, and a capture, each applied by the iPhone. | `apps/mobile/native/Watch` | companion app |

## Public API names

Matthew's rule (Dec 9, 2026): MCP tool names and every other public API name use the domain terms above. The CLI and the MCP server ship the names below ([#184](https://github.com/airshiplabs/plaintask/issues/184#issuecomment-7566313437)).

### MCP tools

| Tool | What it does | Domain term |
| --- | --- | --- |
| `view` | Read the tasks in a view (inbox, today, upcoming, anytime, trash) or in a project | view |
| `capture` | Write a new task, to the Inbox unless a view or `when` is given | capture |
| `plan` | Schedule a task (`when`, plan for today, `due`) and the other edits that don't tick it off (rename, repeat, delete to Trash, restore, claim, release, reopen) | plan |
| `done` | Tick a task off; a repeating task writes its next copy | done |
| `projects` | Show the areas and projects, with their deadlines | project, area |
| `find` | Find tasks by words, `#tag`, `when:` and `due:` | find |
| `sync_status` | Say where Pro sync stands on this device, as the app shows it | sync status |

The MCP surface is exactly these seven tools. Choosing and linking the task folder is a setup step done through the CLI (`plaintask folder` / `plaintask link`) and the app, and the MCP server works on the folder that's already configured ([#184](https://github.com/airshiplabs/plaintask/issues/184#issuecomment-7566516843)). Someday and Completed are not views yet (#181). `capture` does not yet write into a project, and `plan` does not yet move a task into one (#180).

### CLI commands

| Command | What it does |
| --- | --- |
| `plaintask view <view>` | Read the tasks in a view or a project |
| `plaintask capture <title>` | Write a new task |
| `plaintask projects` | Show the areas and projects |
| `plaintask find <words>` | Find tasks by words |
| `plaintask sync-status` | Say where Pro sync stands on this device |
| `plaintask connect [codex]` | Print the MCP config that connects an agent app |

`plaintask done` stays. The other commands (`when`, `due`, `plan`, `unplan`, `rename`, `repeat`, `delete`, `restore`, `reopen`, `claim`, `release`, `empty-trash`, `folder`, `link`) already use domain words or specific action names and stay.
