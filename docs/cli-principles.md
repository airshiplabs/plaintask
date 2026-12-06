# Plaintask CLI principles

The rules every `plaintask` command follows. Read this before you add or change a command. Each principle has a rule, the reason for it, and a check a reviewer can pass or fail.

The method is from John Ousterhout's *A Philosophy of Software Design*: an interface says only what its user means, and the implementation takes the complexity.

## Two guiding rules

**Plaintask is AI-native.** A person and an agent are equal users of the CLI. Every principle below must hold for both.

**The app, the CLI and the MCP server have the same features in every commit to `main`.** A pull request that adds, changes or removes a feature in one does the same in the others, in that pull request, and updates the [parity table](#parity). `packages/core` holds each rule once, so each of the three is: take input, call the core, show the result.

**One exception: the MCP server cannot empty the Trash.** Emptying it deletes tasks for good, so a person does it, in the app or with `plaintask empty-trash`. An agent can move a task to the Trash and restore it, which can be undone. `tests/mcp.test.mjs` fails if `apps/cli/src/mcp.ts` names `emptyTrashIn`, `empty_trash` or a destructive tool.

## A. The interface is small and says only what the person means

### 1. A command is a whole job

`plaintask add "Call the tiler"` is complete. The person never names a file, an id, a line or today's date.

- Why: a person who must know two commands to finish one job has to learn how the CLI works inside.
- Check: no command needs a second command to finish its job.

### 2. Hide the folder's layout

`Inbox.md`, `Tasks.md`, ids, line endings, the order files are written in and how a failed save is put back never appear in arguments or in the output of a command that worked.

- Why: the layout will grow (projects, areas, Trash). A command that does not name it does not change when it grows.
- Check: the usage text has no `.md`, no `id` and no `line`. An error may name a file the person must fix.

### 3. One way to do each thing

No aliases. No short and long form of one command. No flag that repeats a command.

- Why: two spellings of one job are two things to learn, document, test and keep working.
- Check: each job in `apps/cli/README.md` maps to one command line.

### 4. The common case takes no flags

A flag exists only where the CLI cannot decide for the person. Each new flag needs its reason written in the pull request.

- Why: every flag is a decision handed to every user of the command.
- Check: the flags are `--folder`, `--help`, `--version`, `add --to` and `list --json`. A pull request that adds one says why the CLI could not decide.

### 5. Use the app's words

The lists are Inbox, Today, Upcoming and Anytime. Output uses the wording of the desktop app's messages: `Completed: Call the tiler`.

- Why: one vocabulary across the app, the CLI and the MCP server means what a person learns in one works in the others.
- Check: no word for a list or an action that the desktop app does not show.

## B. Complexity goes down into the core, not up to the person

### 6. The CLI holds no task rule

Which list a task is in, which file holds it and how a move is saved are all in `@plaintask/core`. A command reads its arguments, calls the core and prints.

- Why: a rule written twice is two rules the day one copy changes.
- Check: `apps/cli/src` uses `node:fs` only in `storage.ts` and `config.ts`, and imports nothing from `packages/core/src/inbox.ts`.

### 7. Define errors out of existence

A missing `Inbox.md` is an empty Inbox. Extra spaces in a title are cleaned. An empty list prints nothing and exits 0.

- Why: each error is a case every caller must handle. A case with one sensible result needs no error.
- Check: every error message in the code names something the person must act on.

### 8. One rule for naming a task

A command names a task by text from its title, case ignored. A task whose whole title is the text wins over tasks that only contain it. Every command that acts on a task uses this one rule.

- Why: a person learns the rule once. No ids to copy, no numbers that go stale.
- Check: one matcher function, `named` in `packages/core/src/commands.ts`, used by every CLI command and MCP tool that acts on a task.

### 9. Running a command twice is the same as running it once

A command states the result the person wants, not a step to take. `done` on a done task, `reopen` on an open task, `plan` on a task already planned for today, `rename` to the title a task already has, `repeat` with the rule a task already has: each prints the same line as the first run, exits 0 and writes nothing. The same holds for commands added later, such as deleting a deleted task.

Two exceptions. Two tasks may share a title, so `add` twice adds two. Completing a repeating task writes its next copy, an open task with the same title, so `done` twice completes that copy too.

One limit: when the text matches several tasks with different titles that are all already in the wanted state, the command cannot tell which one was meant. It reports them, as for any text that matches several, and writes nothing.

- Why: a script or an agent that is unsure whether a command ran can run it again.
- Check: each such command has a test that runs it twice and asserts the same stdout, exit 0, and the same bytes after each run.

## C. Output is plain, exact and safe for scripts

### 10. Say the result, or what to do

A command that worked prints one line: the result and the task. A command that failed prints, on stderr, what is wrong and what to do.

- Check: each error string states the fix, or the exact thing to change.

### 11. Fail loudly, change nothing

A failed command writes nothing. Exit 0: done. Exit 1: could not do it. Exit 2: wrong usage.

- Why: a half-made change is worse than none, and a script must be able to tell the three apart.
- Check: every test of a failure asserts that the folder's bytes are unchanged.

### 12. Never ask a question

No prompts, no pager, no colour. stdout holds only the result, so `plaintask list today | wc -l` is right.

- Why: a prompt stops a script and an agent. Colour codes corrupt a pipe.
- Check: the tests run with no terminal attached.
- A command that cannot be undone asks nothing either, and takes no flag to confirm it: `plaintask empty-trash`. Its safety is the step before it, which can be undone: `delete` moves a task to the Trash, and `restore` brings it back.

## D. Built for people and agents alike

### 13. An agent can learn the whole CLI from `plaintask --help`

One screen: every command with an example, the rule for naming a task, and the exit codes. No per-command help pages.

- Why: an agent reads the help once per session. A person reads it once per month. Both need all of it in one place.
- Check: a test asserts that each command, the matching rule and the three exit codes appear, in 40 lines or fewer.
- The help is at its 40 lines. A new command takes the place of one example: remove the example whose form another example or the Rules line already shows, and name the removed line in the PR body.

### 14. Every result reads well to a person and parses for a program

Default output is one plain line per result. `list --json` gives the same tasks as data. Two runs with the same folder and the same day print the same bytes.

- Check: the `list` and `list --json` tests assert the same tasks in the same order.

### 15. An error gives the next call

An error holds the exact command to run, or the exact titles that matched, so the caller can try again without reading documentation. With principle 9, trying again is always safe.

- Check: in each error test, the suggested command, or a listed title, passed back unchanged, succeeds.

## Versions

`plaintask --version` prints the version, which follows Semantic Versioning. `apps/cli/CHANGELOG.md` lists each release.

A change to any of these breaks a script or an agent that worked before, so its changelog entry starts with `**Breaking:**`:

- the name of a command or a flag, and the arguments it takes
- the exit codes 0, 1 and 2, and which one a result gets
- the line a command prints when it worked
- the fields of `list --json`
- the files `~/.config/plaintask/folder` and `~/.config/plaintask/app-folder`

The wording of an error, and of `--help`, may change in any release.

## Parity

Each feature, and where it is in the desktop app, the iPhone and iPad app, the CLI and the MCP server. A pull request that changes a feature updates its row.

The `iPhone and iPad` column gives the touch way first, then the key on a hardware keyboard. A tap on a task opens its card in its row: the title field, a chip for each of its plan, due day and repeat, and an icon for each it has not. The four folder rows do not apply there. The app has no row menu.

| Feature | Desktop app | iPhone and iPad | CLI | MCP server |
| --- | --- | --- | --- | --- |
| Choose the task folder | Folder panel, from `Choose folder` on a notice or `Change…` in Settings (`⌘,`) | None: the app keeps its files on the device and iOS has no command line | `plaintask folder <path>` | `task_folder`, action `set` |
| See the task folder in use | Settings (`⌘,`), `Task folder` | None: the app keeps its files on the device and iOS has no command line | `plaintask folder` | `task_folder`, action `show` |
| Use the other one's task folder with no setup | First launch offers the CLI's folder: `Use this folder`, then Open | None: the app keeps its files on the device and iOS has no command line | Automatic: the app's folder is used when none is set | Automatic, as in the CLI |
| Make the two use one folder when they differ | Settings (`⌘,`), `Link` | None: the app keeps its files on the device and iOS has no command line | `plaintask link` | `task_folder`, action `link` |
| See the Inbox, Today, Upcoming, Anytime | Sidebar, `⌘1` to `⌘4` | Tabs `Inbox`, `Today` and `Upcoming`, and `Browse` then `Anytime`; the sidebar on an iPad; `⌘1` to `⌘4` | `plaintask list <list>` | `list_tasks`, `list` |
| See the Trash | Sidebar, `⌘5` | `Browse` then `Trash`; the sidebar on an iPad; `⌘5` | `plaintask list trash` | `list_tasks`, `list` `trash` |
| Add a task to a list | `N` in that list | The + button in that list; `New task` on an iPad; `N` | `plaintask add <title> [--to <list>]` | `add_task`, `title` and `list` |
| Complete a task | Tick its checkbox, or `Complete` in its row's menu | Tick its checkbox; `Space` on a selected row | `plaintask done <text>` | `change_task`, action `done` |
| Reopen a task | Undo after a tick | Undo after a tick | `plaintask reopen <text>` | `change_task`, action `reopen` |
| See a task's plan, due day and repeat | Its card's chips: `Enter`, double-click, or a tap on a phone | Its card's chips: tap the task; `Enter` on a selected row | `plaintask list <list>`, which shows each task's fields | `list_tasks`, which shows each task's fields |
| Rename a task | The title field of its card: `Enter`, double-click, `Rename` in its row's menu, or a tap on a phone | Tap the task, then type in its title field; `Enter` on a selected row | `plaintask rename <text> <new title>` | `change_task`, action `rename`, with `title` |
| Plan a task for today | `T`, or `Today` in its card's When picker | Tap the task, its card's When icon or chip, then `Today`; `T` | `plaintask plan <text>` | `change_task`, action `plan` |
| Remove a task's plan for today | `T` on a task planned for today, or the × on its card's When chip | Tap the task, then the × on its card's When chip; `T` on a task planned for today | `plaintask unplan <text>` | `change_task`, action `unplan` |
| Plan a task for a day | Right-click its row, `When…`, then a day; or a day in its card's When picker | Tap the task, its card's When icon or chip, then a day | `plaintask when <text> <date>` | `change_task`, action `when`, with `date` |
| Remove a task's plan for a day | The × on its card's When chip | Tap the task, then the × on its card's When chip | `plaintask when <text> none` | `change_task`, action `when`, `date` `none` |
| Give a task a due date | Right-click its row, `Due…`, then a day; or a day in its card's Due picker | Tap the task, its card's Due day icon or chip, then a day | `plaintask due <text> <date>` | `change_task`, action `due`, with `date` |
| Remove a task's due date | The × on its card's Due chip | Tap the task, then the × on its card's Due chip | `plaintask due <text> none` | `change_task`, action `due`, `date` `none` |
| Remove a tag from a task | Delete it in the rename field | Delete it in the task's title field | `plaintask rename <text> <new title>`, with the tags to keep in the title | `change_task`, action `rename`, with the tags to keep in `title` |
| Make a task repeat | `R`, `Repeat…` in its row's menu, or its card's Repeat chip or icon, then `OK` | Tap the task, its card's Repeat icon or chip, then `OK`; `R` | `plaintask repeat <text> <rule>` | `change_task`, action `repeat`, with `rule` |
| End a repeat on a day, or after a number of times | `R`, then `Ends`: `on date` or `after`, then `OK` | Tap the task, its card's Repeat chip, then `Ends`: `on date` or `after`, then `OK`; `R` | `plaintask repeat <text> <rule>/until-<date>` or `<rule>/<n>x` | `change_task`, action `repeat`, with `rule` ending `/until-<date>` or `/<n>x` |
| Remove a repeat's end | `R`, then `Ends`: `never`, then `OK` | Tap the task, its card's Repeat chip, then `Ends`: `never`, then `OK`; `R` | `plaintask repeat <text> <rule>`, the rule with no end | `change_task`, action `repeat`, with the `rule` with no end |
| Stop a task repeating | `R`, then `Don't repeat` | Tap the task, then the × on its card's Repeat chip; `R`, then `Don't repeat` | `plaintask repeat <text> never` | `change_task`, action `repeat`, `rule` `never` |
| See how a task repeats | The label under its title | The label under its title, and its card's Repeat chip | `repeat:<rule>` in `plaintask list <list>` | `repeat:<rule>` in `list_tasks` |
| Write a repeating task's next copy | Tick its checkbox | Tick its checkbox | `plaintask done <text>` | `change_task`, action `done` |
| Delete a task | `Delete`, the row's Move to Trash button, or `Move to Trash` in its row's menu | The row's Move to Trash button; `Delete` on a selected row | `plaintask delete <text>` | `change_task`, action `delete` |
| Restore a deleted task | `Restore` on its row in Trash or in its row's menu, or Undo after a delete | `Restore` on its row in Trash, or Undo after a delete | `plaintask restore <text>` | `change_task`, action `restore` |
| Empty the Trash | `Empty Trash` in Trash, then `Delete forever` | `Empty Trash` in Trash, then `Delete forever` | `plaintask empty-trash` | None: a person empties the Trash |

Only in the window, with no counterpart to build: moving between rows with the keyboard, the shortcuts list, Undo of the last change, the Dock count, and checking for app updates. The iPhone and iPad app has Undo by touch, and the first two with a hardware keyboard. It has no Dock count, and the App Store updates it.

Only in the CLI: `plaintask --version`. The desktop app shows its own version in `About Plaintask`, and the MCP server gives it as `serverInfo.version` when an agent app connects.

## The MCP server

`plaintask mcp` serves the CLI's jobs to an agent app over MCP, on stdin and stdout. The agent app starts it; a person never runs it. Every principle above holds for its tools, with a tool for a command:

- Four tools, so an agent app sends few definitions with each turn: `list_tasks`, `add_task`, `change_task` (one `action` for each command that acts on a task) and `task_folder`. `tests/mcp.test.mjs` holds their size to a budget.
- A tool that worked says the line the CLI prints, and leaves the same bytes. An empty list says the app's empty state, such as `Inbox zero`.
- A tool that cannot do the job writes nothing and answers `isError` with the next call to make (15), never a protocol error, so the agent reads why.
- No tool is destructive: each action of `change_task` has an action that takes it back. There is no tool to empty the Trash, which cannot be undone (see the exception at the top).
- The task folder is found on each call, as each CLI command finds it, so a folder set in the CLI or the app while the server runs is used.
- Calls run one at a time, in the order they came, so two changes an agent sends at once do not save over each other.
- Its text answers carry no structured copy: the same data twice would cost the agent twice the tokens.
