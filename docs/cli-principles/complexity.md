# B. Complexity goes down into the core, not up to the person

Part of [Plaintask CLI principles](README.md).

### 6. The CLI holds no task rule

Which view a task is in, which file holds it and how a move is saved are all in `@plaintask/core`. A command reads its arguments, calls the core and prints.

- Why: a rule written twice is two rules the day one copy changes.
- Tested: `tests/repo-rules.test.mjs` (6): `apps/cli/src` uses `node:fs` only in `storage.ts` and `config.ts`, reads a date or repeat word only through `valueOf`, and `packages/core` imports no `node:` module.
- Check: `apps/cli/src` imports nothing from `packages/core/src/inbox.ts`.

### 7. Define errors out of existence

A missing `Inbox.md` is an empty Inbox. Extra spaces in a title are cleaned. An empty view prints nothing and exits 0.

- Why: each error is a case every caller must handle. A case with one sensible result needs no error.
- Check: every error message in the code names something the person must act on.

### 8. One rule for naming a task

A command names a task by text from its title, case ignored. A task whose whole title is the text wins over tasks that only contain it. The match covers the Inbox, Tasks, the Trash and every project file together. Every command that acts on a task uses this one rule.

- Why: a person learns the rule once. No ids to copy, no numbers that go stale.
- Check: one matcher function, `named` in `packages/core/src/commands.ts`, used by every CLI command and MCP tool that acts on a task.

### 9. Running a command twice is the same as running it once

A command states the result the person wants, not a step to take. `done` on a done task, `reopen` on an open task, `plan` on a task already planned for today, `rename` to the title a task already has, `repeat` with the rule a task already has: each prints the same line as the first run, exits 0 and writes nothing. The same holds for commands added later, such as deleting a deleted task.

Two exceptions. Two tasks may share a title, so `capture` twice writes two. Completing a repeating task writes its next copy, an open task with the same title, so `done` twice completes that copy too.

One limit: when the text matches several tasks with different titles that are all already in the wanted state, the command cannot tell which one was meant. It reports them, as for any text that matches several, and writes nothing.

- Why: a script or an agent that is unsure whether a command ran can run it again.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (9). A command added later joins the list in `running a command twice is the same as running it once`.
