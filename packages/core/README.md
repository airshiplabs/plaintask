# Plaintask core

The task rules the desktop app, the CLI and the MCP server share. One copy of each rule, so every app reads and writes a task folder the same way. [docs/file-format.md](../../docs/file-format.md) is the spec.

It has no window and no file system. A caller gives it a `Storage` with two methods, `read(file)` and `write(file, text)`, and today's date.

## What a caller uses

| Call | Does |
| --- | --- |
| `readFiles(storage)` then `parseAll(texts)` | Reads `Inbox.md` and `Tasks.md`. `null` when the folder is gone |
| `listsOf(docs, today)` | The open tasks of Inbox, Today, Upcoming and Anytime |
| `doneOf(docs)` | The done tasks, each with the file it is in |
| `add`, `complete`, `reopen`, `rename`, `planForToday` | Each returns a `Change`: the edit, not yet saved |
| `completion(file, task, today)`, `repeatChange(file, task, rule)` | Each returns an `apply` and an `undo` `Change`: ticking a task (a repeating one writes its next copy, unless its rule has ended), and setting how it repeats |
| `save(storage, change)` | Reads the files again, applies the change, writes only the files it altered, and puts the first file back if a second write fails |
| `listTasks`, `addTask`, `changeTask(storage, action, text, today, value)`, `emptyTrashIn` | A whole job of the CLI and the MCP server (`emptyTrashIn`: the CLI only): names the task by text from its title, saves, and returns the line to say, such as `Completed: Call the tiler`, or the tasks the text matched |

A caller never names a line, an id or a write order.

## Layout

| Path | Holds |
| --- | --- |
| `src/inbox.ts` | One task file as pure functions over its text: parse, list tasks, complete (with a repeating task's next copy), reopen, rename, set `when`, `due` and `repeat`, take, put, append, serialize |
| `src/dates.ts` | Which tasks are for today, how `when`, `due` and `repeat` read, and a repeat rule's next dates. Pure: today is an argument |
| `src/folder.ts` | The folder: lists, each change, and the save |
| `src/commands.ts` | Each job of the CLI and the MCP server, and the one rule for naming a task by text |
| `src/index.ts` | What the package exports |

## Test

```bash
pnpm test
pnpm --filter @plaintask/core typecheck
```

The tests are `tests/inbox.test.ts`, `tests/dates.test.ts` and `tests/folder.test.ts`.
