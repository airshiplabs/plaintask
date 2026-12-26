# Plaintask CLI

Plaintask on the command line, for people and agents. It reads and writes the same task folder as the desktop app, by the same rules ([docs/file-format.md](https://github.com/airshiplabs/plaintask/blob/main/docs/file-format.md)), through `packages/core`.

Every command follows [docs/cli-principles](https://github.com/airshiplabs/plaintask/blob/main/docs/cli-principles/README.md). Read it before you add or change one.

## Install

Needs Node 22 or later.

```bash
npm install --global plaintask
```

Or run it without installing: `npx plaintask --help`.

Or download `plaintask.mjs` from a `cli-v` release on the [releases page](https://github.com/airshiplabs/plaintask/releases). It is one file: `--help`, `--version` and reading a view need nothing else. A save needs the lock package, which `npm install --global plaintask` installs. On macOS and Linux, a save without it says to install that way.

`plaintask --version` prints the version, and [CHANGELOG.md](https://github.com/airshiplabs/plaintask/blob/main/apps/cli/CHANGELOG.md) lists what each one changed.

To build it from this repo:

```bash
pnpm install
pnpm --filter ./apps/cli build
node apps/cli/dist/plaintask.mjs --help
```

## Commands

| Job | Command | Prints |
| --- | --- | --- |
| Set the task folder | `plaintask folder ~/Tasks` | `Task folder: /Users/you/Tasks` |
| Print the task folder in use | `plaintask folder` | `/Users/you/Tasks` |
| Use one task folder in the desktop app and here | `plaintask link` | `Linked. The desktop app and plaintask use: /Users/you/Tasks` |
| Print the version | `plaintask --version` | The version, for example `0.7.0` |
| See a view | `plaintask view today` | One task per line: `- Call the tiler when:2026-12-01 #home` |
| See a view as data | `plaintask view today --json` | An array of `{"title", "when", "due", "repeat", "claimed", "tags"}`. `claimed` is there only when the task has one |
| See a project | `plaintask view "Q1 launch"` | The open tasks in that project, one per line |
| Capture a task to the Inbox | `plaintask capture "Call the tiler"` | `Added to Inbox: Call the tiler` |
| Capture a task to another view | `plaintask capture "Pay rent" --to today` | `Added to Today: Pay rent` |
| Show areas and projects | `plaintask projects` | One line each: `Work/`, then `Work/Q1 launch deadline:2026-12-31` |
| Find tasks | `plaintask find "floor tiles"` | `Work/Q1 launch: - Order tiles` |
| Complete a task | `plaintask done tiler` | `Completed: Call the tiler` |
| Reopen a completed task | `plaintask reopen tiler` | `Reopened: Call the tiler` |
| Rename a task | `plaintask rename tiler "Call the plumber"` | `Renamed: Call the plumber` |
| Plan a task for today | `plaintask plan tiler` | `Planned for today: Call the tiler` |
| Remove a task's plan for today | `plaintask unplan tiler` | `Plan removed: Call the tiler` |
| Plan a task for a day | `plaintask when tiler 2027-01-15` | `Planned for Fri 15 Jan 2027: Call the tiler` |
| Remove a task's plan | `plaintask when tiler none` | `Plan removed: Call the tiler` |
| Give a task a due date | `plaintask due tiler 2027-01-15` | `Due Fri 15 Jan 2027: Call the tiler` |
| Remove a task's due date | `plaintask due tiler none` | `Due date removed: Call the tiler` |
| Make a task repeat | `plaintask repeat tiler weekly` | `Repeats weekly: Call the tiler` |
| End a repeat on a day | `plaintask repeat tiler weekly/until-2027-06-30` | `Repeats weekly until 30 Jun 2027: Call the tiler` |
| End a repeat after a number of times | `plaintask repeat tiler weekly/5x` | `Repeats weekly, 5 times left: Call the tiler` |
| Stop a task repeating | `plaintask repeat tiler never` | `Stopped repeating: Call the tiler` |
| Delete a task | `plaintask delete tiler` | `Moved to Trash: Call the tiler` |
| Restore a deleted task | `plaintask restore tiler` | `Restored: Call the tiler` |
| Claim a task, then sync and re-read | `plaintask claim tiler` | `Claimed: Call the tiler` |
| Give up a claim this command holds | `plaintask release tiler` | `Released: Call the tiler` |
| Delete every task in the Trash forever | `plaintask empty-trash` | `Trash is empty` |
| See where sync stands | `plaintask sync-status` | `Synced at 2026-12-10 14:02.` |
| Connect an agent app | `plaintask connect`, or `plaintask connect codex` | The MCP config to paste |

The views are `inbox`, `today`, `upcoming`, `anytime` and `trash`. `view trash` prints the deleted tasks, the day deleted last first, each with `deleted:<day>`. A task cannot be captured to `trash`.

- **Naming a task.** The text is any part of the task's title, case ignored. A task whose whole title is the text wins. When several tasks match, the command lists them and changes nothing; pass one of the listed titles.
- **A title can hold fields and tags**, as in the file: `plaintask capture "Renew passport due:2027-01-15 #admin"`.
- **A rename sets the tags too.** The new title is the task's words and its tags: `plaintask rename tiler "Call the plumber #home"` keeps `#home` and removes every other tag. The dates and the repeat rule stay.
- **A repeat rule** is written as in the file ([docs/file-format.md](https://github.com/airshiplabs/plaintask/blob/main/docs/file-format.md) 5.4, 5.9 and 5.10): `daily`, `weekly`, `monthly`, `yearly`, `2w` for every 2 weeks, `weekly@mon,thu`, `monthly@1,lastfri`, `yearly@may-25`, or `after-10d` for 10 days after the task is completed. `never` stops it. A rule with named days moves a planned day that is not one of them to the next one. Completing a repeating task writes its next copy under it. Any rule may end after `/`: `weekly/until-2027-06-30` writes no copy planned after that day, and `daily/5x` is 5 times, this task included, so each copy has one fewer (`daily/4x`) and completing the `1x` task writes no copy. To remove an end, set the rule without it.
- **Running a command again is safe.** `done`, `reopen`, `rename`, `plan`, `unplan`, `repeat`, `delete`, `restore`, `claim`, `release`, `empty-trash`, `link` and `folder <path>` print the same result the second time and write nothing. Two differ: `capture` writes another task, and `done` on a repeating task completes its next copy. `claim` renews its lease only in the last 5 minutes, so a second run before that writes nothing. The agent name is `$PLAINTASK_AGENT`, or `cli` when it is unset.
- **A failed command writes nothing.** Exit 0: done. Exit 1: could not do it; stderr says why and what to do. Exit 2: wrong usage.
- **The task folder** is `--folder <path>`, else `$PLAINTASK_ROOT`, else the path set with `plaintask folder <path>`, else the desktop app's folder. The set path is kept as one line in `$XDG_CONFIG_HOME/plaintask/folder`, or `~/.config/plaintask/folder`.
- **No setup beside the desktop app.** With no folder set, every command works on the folder the desktop app uses, and saves nothing. `plaintask folder <path>` gives the folder to a desktop app that has none: it opens the app on it, behind the other windows. An app with a folder of its own is left alone, and no app installed is no error. An app first run after the CLI offers the CLI's folder: one button, then Open in the folder panel.
- **One folder when the two differ.** `plaintask link` gives the folder set with `plaintask folder <path>` to the desktop app: it opens the app on that folder, and the app uses it from then on. With no folder set, it takes the app's folder as its own. It ignores `$PLAINTASK_ROOT` and refuses `--folder`. In the app, `Link` in Settings (`⌘,`) does the same from the other side: it makes the app's folder the CLI's saved one. The app writes the folder it uses to `~/.config/plaintask/app-folder`, and `Link` writes `~/.config/plaintask/folder`. The app does not read `$XDG_CONFIG_HOME`: with it set, link from the CLI.

## Use with an agent (MCP)

`plaintask-mcp` is the same commands as tools for an agent app, over the Model Context Protocol. `npm install --global plaintask` installs it beside `plaintask`. The agent app starts it in the background and stops it on quit; you never run it yourself. Add it once to your agent app's MCP config, such as `.mcp.json` in your project for Claude Code or `~/.cursor/mcp.json` for Cursor, then restart the agent app:

```json
{
  "mcpServers": {
    "plaintask": {
      "command": "plaintask-mcp"
    }
  }
}
```

For Codex, put this in `~/.codex/config.toml`:

```toml
[mcp_servers.plaintask]
command = "plaintask-mcp"
```

`plaintask connect` prints the first and `plaintask connect codex` the second. The desktop app shows both in Settings (`⌘,`), under `Connect an agent`. A config that runs `plaintask mcp` or `npx -y plaintask mcp` keeps working.

The server finds the task folder on each call, as each command does, so the desktop app's folder works with no setup. The task folder is not a tool. Set it with `plaintask folder` or in the app before the agent connects. To fix the folder for one agent app, add `"args": ["--folder", "/path/to/Tasks"]` beside `"command"`. A server started with `--folder` or `$PLAINTASK_ROOT` uses that folder.

The official MCP Registry lists this server as `io.github.airshiplabs/plaintask`.

| Tool | Does | Command |
| --- | --- | --- |
| `view` | The tasks in one view, or in a project, one per line. Read-only | `view` |
| `capture` | Capture a task, to the Inbox unless `view` names another | `capture` |
| `plan` | `reopen`, `rename` (with `title`), `plan`, `unplan`, `when`, `due`, `repeat` (with `rule`), `delete`, `restore`, `claim` or `release` one task | each of those |
| `done` | Tick a task off. A repeating task writes its next copy | `done` |
| `projects` | The areas and projects, with their deadlines. Read-only | `projects` |
| `find` | Tasks whose line or notes contain the words and that carry each `#tag`, `when:` and `due:` given. Read-only | `find` |
| `sync_status` | Where sync stands, as the app shows it. Check it before you act. Read-only | `sync-status` |

There is no tool to empty the Trash. It deletes tasks for good, so only a person does it, in the app or with `plaintask empty-trash`. An agent can move a task to the Trash and restore it.

The server has seven tools. The 1.0 stability promise ([ADR 0001](https://github.com/airshiplabs/plaintask/blob/main/docs/decisions/0001-one-point-zero-version-policy.md)) covers six of them: `view`, `capture`, `plan`, `done`, `projects` and `find`. `sync_status` is outside it.

Each answer is the line the command prints. A call that cannot be done changes nothing and says what to call instead. [docs/cli-principles/mcp-server.md](https://github.com/airshiplabs/plaintask/blob/main/docs/cli-principles/mcp-server.md) has the rules.

## What it does not do yet

- Two tasks with the same title cannot be told apart by text. The command lists both and changes nothing.
- A save keeps the file's permissions and follows a symlink, but does not keep extended attributes (Finder tags), the ACL, the owner or the creation date. The desktop app keeps them.
- `reopen` on a completed repeating task reopens that line only. Its next copy stays and the `repeat` rule stays on the copy. Undo in the desktop app removes the copy and puts the rule back.
- `repeat` shows no dates before it saves. The desktop app's dialog shows the next four.
- A save holds a short advisory lock (`flock`) on this machine, on macOS and Linux, then re-reads and renames a temporary file into place, so two writers on one machine do not drop each other's edits. The lock is outside the task folder and is not reliable on a network drive. [docs/task-claims.md](https://github.com/airshiplabs/plaintask/blob/main/docs/task-claims.md) is the claim field, the merge rule and that lock.
- `delete` names open tasks only: a completed task cannot be deleted. The desktop app cannot delete one either.
- `empty-trash` asks nothing and has no undo: the tasks in the Trash are gone once it runs. The desktop app asks "Delete N tasks forever?" first.
- Someday and Completed as views, capturing a task into a project, and moving a task between projects. The edit commands change a task that is already in a project file. `projects`, `find` and `view` of a project read those files. The app does not show areas or projects yet, and its Find covers open tasks in the Inbox, Tasks and Trash only.

## Layout

| Path | Holds |
| --- | --- |
| `src/main.ts` | The only file that touches `process`, besides `src/plaintask-mcp.mjs` |
| `src/cli.ts` | Every command: `run(argv, env, now, stdio)` returns the exit code and what to print |
| `src/mcp.ts` | The MCP server: the tools, and JSON-RPC on stdin and stdout |
| `src/plaintask-mcp.mjs` | The `plaintask-mcp` command: starts `dist/plaintask.mjs` as the MCP server |
| `src/storage.ts` | The task folder on disk: read a file, replace a file through a temporary file and a rename |
| `src/config.ts` | Which folder to use, where the choice is saved, the desktop app's folder, and opening the app on a folder |
| `build.mjs` | Bundles `src/main.ts` and `packages/core` into `dist/plaintask.mjs` |

## Release

The `release` skill (`.claude/skills/release/SKILL.md`) releases the CLI: it finds out whether a release is needed, cuts this changelog, publishes to npm and makes the `cli-v<version>` GitHub release.

## Test

```bash
pnpm test
pnpm --filter ./apps/cli typecheck
```

`tests/cli.test.mjs` builds the CLI and runs it on temporary folders: output, exit code and file bytes for every command. `tests/storage.test.ts` checks the file layer.
