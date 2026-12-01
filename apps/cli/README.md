# Plaintask CLI

Plaintask on the command line, for people and agents. It reads and writes the same task folder as the desktop app, by the same rules ([docs/file-format.md](../../docs/file-format.md)), through `packages/core`.

Every command follows [docs/cli-principles.md](../../docs/cli-principles.md). Read it before you add or change one.

Not published yet: build it from this repo. Needs Node 22.

```bash
pnpm install
pnpm --filter @plaintask/cli build
node apps/cli/dist/plaintask.mjs --help
```

`dist/plaintask.mjs` is one file with no dependencies. Copy it anywhere, or point a shell alias named `plaintask` at it.

## Commands

| Job | Command | Prints |
| --- | --- | --- |
| Set the task folder | `plaintask folder ~/Tasks` | `Task folder: /Users/you/Tasks` |
| Print the task folder in use | `plaintask folder` | `/Users/you/Tasks` |
| See a list | `plaintask list today` | One task per line: `Call the tiler when:2026-12-01 #home` |
| See a list as data | `plaintask list today --json` | An array of `{"title", "when", "due", "tags"}` |
| Add a task to the Inbox | `plaintask add "Call the tiler"` | `Added to Inbox: Call the tiler` |
| Add a task to another list | `plaintask add "Pay rent" --to today` | `Added to Today: Pay rent` |
| Complete a task | `plaintask done tiler` | `Completed: Call the tiler` |
| Reopen a completed task | `plaintask reopen tiler` | `Reopened: Call the tiler` |
| Rename a task | `plaintask rename tiler "Call the plumber"` | `Renamed: Call the plumber` |
| Plan a task for today | `plaintask plan tiler` | `Planned for today: Call the tiler` |
| Remove a task's plan for today | `plaintask unplan tiler` | `Plan removed: Call the tiler` |

The lists are `inbox`, `today`, `upcoming` and `anytime`.

- **Naming a task.** The text is any part of the task's title, case ignored. A task whose whole title is the text wins. When several tasks match, the command lists them and changes nothing; pass one of the listed titles.
- **A title can hold fields and tags**, as in the file: `plaintask add "Renew passport due:2027-01-15 #admin"`.
- **Running a command again is safe.** `done`, `reopen`, `rename`, `plan`, `unplan` and `folder <path>` print the same result the second time and write nothing. `add` adds another task.
- **A failed command writes nothing.** Exit 0: done. Exit 1: could not do it; stderr says why and what to do. Exit 2: wrong usage.
- **The task folder** is `--folder <path>`, else `$PLAINTASK_ROOT`, else the path set with `plaintask folder <path>`. That path is kept as one line in `$XDG_CONFIG_HOME/plaintask/folder`, or `~/.config/plaintask/folder`. The CLI cannot read the folder chosen in the desktop app, which the macOS sandbox keeps inside the app.

## What it does not do yet

- Two tasks with the same title cannot be told apart by text. The command lists both and changes nothing.
- A save keeps the file's permissions and follows a symlink, but does not keep extended attributes (Finder tags), the ACL, the owner or the creation date. The desktop app keeps them.
- Completing a task with a `repeat` field does not write its next copy. The desktop app does not either.
- The CLI and the desktop app do not lock the files. If both save within the same few milliseconds, the later save wins.
- Everything the desktop app lists under "Not built yet": Someday, projects, areas, Trash, due dates and tags as controls, reordering, a view of completed tasks.

## Layout

| Path | Holds |
| --- | --- |
| `src/main.ts` | The only file that touches `process` |
| `src/cli.ts` | Every command: `run(argv, env, now)` returns the exit code and what to print |
| `src/storage.ts` | The task folder on disk: read a file, replace a file through a temporary file and a rename |
| `src/config.ts` | Which folder to use, and where the choice is saved |
| `build.mjs` | Bundles `src/main.ts` and `packages/core` into `dist/plaintask.mjs` |

## Test

```bash
pnpm test
pnpm --filter @plaintask/cli typecheck
```

`tests/cli.test.mjs` builds the CLI and runs it on temporary folders: output, exit code and file bytes for every command. `tests/storage.test.ts` checks the file layer.
