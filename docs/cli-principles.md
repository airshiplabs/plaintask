# Plaintask CLI principles

The rules every `plaintask` command follows. Read this before you add or change a command. Each principle has a rule, the reason for it, and either the test that enforces it or a check a reviewer can pass or fail.

The method is from John Ousterhout's *A Philosophy of Software Design*: an interface says only what its user means, and the implementation takes the complexity.

## Two guiding rules

**Plaintask is AI-native.** A person and an agent are equal users of the CLI. Every principle below must hold for both.

**The app, the CLI and the MCP server have the same features in every commit to `main`.** A pull request that adds, changes or removes a feature in one does the same in the others, in that pull request, and updates the [parity table](#parity). `packages/core` holds each rule once, so each of the three is: take input, call the core, show the result.

**One exception: the MCP server cannot empty the Trash.** Emptying it deletes tasks for good, so a person does it, in the app or with `plaintask empty-trash`. An agent can move a task to the Trash and restore it, which can be undone. `tests/mcp.test.mjs` fails if `apps/cli/src/mcp.ts` names `emptyTrashIn`, `empty_trash` or a destructive tool.

## A. The interface is small and says only what the person means

### 1. A command is a whole job

`plaintask capture "Call the tiler"` is complete. The person never names a file, an id, a line or today's date.

- Why: a person who must know two commands to finish one job has to learn how the CLI works inside.
- Check: no command needs a second command to finish its job.

### 2. Hide the folder's layout

`Inbox.md`, `Tasks.md`, ids, line endings, the order files are written in and how a failed save is put back never appear in arguments or in the output of a command that worked.

- Why: the layout will grow (projects, areas, Trash). A command that does not name it does not change when it grows.
- Tested: `tests/cli.test.mjs` (13) fails when the usage text names a `.md` file or an id. An error may name a file the person must fix.

### 3. One way to do each thing

No aliases. No short and long form of one command. No flag that repeats a command.

One exception: `plaintask-mcp` and `plaintask mcp` both start the MCP server. `plaintask-mcp` is the one Settings, `plaintask connect` and the documentation give, because an agent app config then needs no arguments. `plaintask mcp` stays because configs people saved before it run that.

- Why: two spellings of one job are two things to learn, document, test and keep working.
- Tested: `tests/repo-rules.test.mjs` (3, 4).

### 4. The common case takes no flags

A flag exists only where the CLI cannot decide for the person. Each new flag needs its reason written in the pull request.

- Why: every flag is a decision handed to every user of the command.
- Tested: `tests/repo-rules.test.mjs` (3, 4) holds the flags to `--folder`, `--help`, `--version`, `capture --to` and `view --json`. A pull request that adds one says why the CLI could not decide.

### 5. Use the app's words

The views are Inbox, Today, Upcoming and Anytime. Output uses the wording of the desktop app's messages: `Completed: Call the tiler`.

- Why: one vocabulary across the app, the CLI and the MCP server means what a person learns in one works in the others.
- Check: no word for a view or an action that the desktop app does not show.

## B. Complexity goes down into the core, not up to the person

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

A command names a task by text from its title, case ignored. A task whose whole title is the text wins over tasks that only contain it. Every command that acts on a task uses this one rule.

- Why: a person learns the rule once. No ids to copy, no numbers that go stale.
- Check: one matcher function, `named` in `packages/core/src/commands.ts`, used by every CLI command and MCP tool that acts on a task.

### 9. Running a command twice is the same as running it once

A command states the result the person wants, not a step to take. `done` on a done task, `reopen` on an open task, `plan` on a task already planned for today, `rename` to the title a task already has, `repeat` with the rule a task already has: each prints the same line as the first run, exits 0 and writes nothing. The same holds for commands added later, such as deleting a deleted task.

Two exceptions. Two tasks may share a title, so `capture` twice writes two. Completing a repeating task writes its next copy, an open task with the same title, so `done` twice completes that copy too.

One limit: when the text matches several tasks with different titles that are all already in the wanted state, the command cannot tell which one was meant. It reports them, as for any text that matches several, and writes nothing.

- Why: a script or an agent that is unsure whether a command ran can run it again.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (9). A command added later joins the list in `running a command twice is the same as running it once`.

## C. Output is plain, exact and safe for scripts

### 10. Say the result, or what to do

A command that worked prints one line: the result and the task. A command that failed prints, on stderr, what is wrong and what to do.

- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (10). A new error gets its own assertion there.

### 11. Fail loudly, change nothing

A failed command writes nothing. Exit 0: done. Exit 1: could not do it. Exit 2: wrong usage.

- Why: a half-made change is worse than none, and a script must be able to tell the three apart.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (11). A new test of a failure asserts that the folder's bytes are unchanged.

### 12. Never ask a question

No prompts, no pager, no colour. stdout holds only the result, so `plaintask view today | wc -l` is right.

- Why: a prompt stops a script and an agent. Colour codes corrupt a pipe.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (12).
- A command that cannot be undone asks nothing either, and takes no flag to confirm it: `plaintask empty-trash`. Its safety is the step before it, which can be undone: `delete` moves a task to the Trash, and `restore` brings it back.

## D. Built for people and agents alike

### 13. An agent can learn the whole CLI from `plaintask --help`

One screen: every command with an example, the rule for naming a task, and the exit codes. No per-command help pages.

- Why: an agent reads the help once per session. A person reads it once per month. Both need all of it in one place.
- Tested: `tests/cli.test.mjs` (13): each command, the matching rule and the three exit codes, in 40 lines or fewer.
- When a new command would take the help past 40 lines, it takes the place of one example: remove the example whose form another example or the Rules line already shows, and name the removed line in the PR body.

### 14. Every result reads well to a person and parses for a program

Default output is one plain line per result. `view --json` gives the same tasks as data. Two runs with the same folder and the same day print the same bytes.

- Tested: `tests/cli.test.mjs` (14).

### 15. An error gives the next call

An error holds the exact command to run, or the exact titles that matched, so the caller can try again without reading documentation. With principle 9, trying again is always safe.

- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (15).

## Versions

`plaintask --version` prints the version, which follows Semantic Versioning. `apps/cli/CHANGELOG.md` lists each release.

A change to any of these breaks a script or an agent that worked before, so its changelog entry starts with `**Breaking:**`:

- the name of a command or a flag, and the arguments it takes
- the exit codes 0, 1 and 2, and which one a result gets
- the line a command prints when it worked
- the fields of `view --json`
- the files `~/.config/plaintask/folder` and `~/.config/plaintask/app-folder`

The wording of an error, and of `--help`, may change in any release.

## Parity

Each feature, and where it is in the desktop app, the iPhone and iPad app, the CLI and the MCP server. A pull request that changes a feature updates its row.

The `iPhone and iPad` column gives the touch way first, then the key on a hardware keyboard. A tap on a task opens its card in its row: the title field, a chip for each of its plan, due day and repeat, and an icon for each it has not. A tap opens it with nothing focused; a tap on the title field brings the keyboard. The four folder rows do not apply there. The app has no row menu: a secondary click on a row, with a pointer on an iPad, selects the row and opens nothing.

Three more ways in on iOS use the same rules as the rows below. The Inbox and Today widgets and the watch's `Today` complication show a view's count. `Plaintask` in the share sheet, and `New task` on Apple Watch, add a task to the Inbox as `plaintask capture` does. A tap on a task on Apple Watch completes it as `plaintask done` does. An agent does each with the CLI or MCP column of the row.

| Feature | Desktop app | iPhone and iPad | CLI | MCP server |
| --- | --- | --- | --- | --- |
| Choose the task folder | Folder panel, from `Choose folder` on a notice or `Change…` in Settings (`⌘,`) | None: the app keeps its files on the device and iOS has no command line | `plaintask folder <path>` | None: set it in the app or with `plaintask folder` before the agent connects |
| See the task folder in use | Settings (`⌘,`), `Task folder` | None: the app keeps its files on the device and iOS has no command line | `plaintask folder` | None: the server uses the folder already set |
| Use the other one's task folder with no setup | First launch offers the CLI's folder: `Use this folder`, then Open | None: the app keeps its files on the device and iOS has no command line | Automatic: the app's folder is used when none is set | Automatic, as in the CLI |
| Make the two use one folder when they differ | Settings (`⌘,`), `Link` | None: the app keeps its files on the device and iOS has no command line | `plaintask link` | None: link the folder in the app or with `plaintask link` |
| Connect an agent app | Settings (`⌘,`), `Connect an agent`: the install command and the config, each with a copy button; `I'm using Codex` shows the config for Codex | None: an agent app on the Mac cannot reach files on the device | `plaintask connect`, or `plaintask connect codex` | None: an agent app is connected before it can call a tool |
| See the Inbox, Today, Upcoming, Anytime | Sidebar, `⌘1` to `⌘4` | Tabs `Inbox`, `Today` and `Upcoming`, and `Browse` then `Anytime`; the sidebar on an iPad; `⌘1` to `⌘4` | `plaintask view <view>` | `view` |
| See the Trash | Sidebar, `⌘5` | `Browse` then `Trash`; the sidebar on an iPad; `⌘5` | `plaintask view trash` | `view` `trash` |
| See a project's tasks | None: the app has no project view yet (#180) | None: the app has no project view yet (#180) | `plaintask view <project>` | `view`, a project's name |
| Add a task to a view | `N` in that view. A `when` in the title puts the task in the view that day belongs to, and the toast names it when it leaves the view on screen. `today`, `tomorrow` and a weekday (`mon` or `monday`) are that day and leave the title. A title made only of `when:` tokens is refused | The + button in that view; `New task` on an iPad; `N`. A `when` in the title puts the task in the view that day belongs to, and the toast names it when it leaves the view on screen. `today`, `tomorrow` and a weekday (`mon` or `monday`) are that day and leave the title. A title made only of `when:` tokens is refused | `plaintask capture <title> [--to <view>]`. A `when` in the title puts the task in the view that day belongs to. `today`, `tomorrow` and a weekday (`mon` or `monday`) are that day and leave the title. A title made only of `when:` tokens is refused | `capture`, `title` and `view`. A `when` in the title puts the task in the view that day belongs to. `today`, `tomorrow` and a weekday (`mon` or `monday`) are that day and leave the title. A title made only of `when:` tokens is refused |
| Complete a task | Tick its checkbox, or `Complete` in its row's menu | Tick its checkbox; `Space` on a selected row | `plaintask done <text>` | `done` |
| Reopen a task | Undo after a tick | Undo after a tick | `plaintask reopen <text>` | `plan`, action `reopen` |
| See a task's plan, due day and repeat | Its card's chips: `Enter`, double-click, or a tap on a phone | Its card's chips: tap the task; `Enter` on a selected row | `plaintask view <view>`, which shows each task's fields | `view`, which shows each task's fields |
| Rename a task | The title field of its card: `Enter`, double-click, `Rename` in its row's menu, or a tap on a phone | Tap the task, then its title field, and type; `Enter` on a selected row | `plaintask rename <text> <new title>` | `plan`, action `rename`, with `title` |
| Plan a task for today | `T`, or `Today` in its card's When picker | Tap the task, its card's When icon or chip, then `Today`; `T` | `plaintask plan <text>` | `plan`, action `plan` |
| Remove a task's plan for today | `T` on a task planned for today, or the × on its card's When chip | Tap the task, then the × on its card's When chip; `T` on a task planned for today | `plaintask unplan <text>` | `plan`, action `unplan` |
| Plan a task for a day | `P`, or right-click its row, `When…`, then a day; or a day in its card's When picker | Tap the task, its card's When icon or chip, then a day; `P` | `plaintask when <text> <date>` | `plan`, action `when`, with `date` |
| Remove a task's plan for a day | The × on its card's When chip | Tap the task, then the × on its card's When chip | `plaintask when <text> none` | `plan`, action `when`, `date` `none` |
| Give a task a due date | `D`, or right-click its row, `Due…`, then a day; or a day in its card's Due picker | Tap the task, its card's Due day icon or chip, then a day; `D` | `plaintask due <text> <date>` | `plan`, action `due`, with `date` |
| Remove a task's due date | The × on its card's Due chip | Tap the task, then the × on its card's Due chip | `plaintask due <text> none` | `plan`, action `due`, `date` `none` |
| Remove a tag from a task | Delete it in the rename field | Delete it in the task's title field | `plaintask rename <text> <new title>`, with the tags to keep in the title | `plan`, action `rename`, with the tags to keep in `title` |
| Make a task repeat | `R`, `Repeat…` in its row's menu, or its card's Repeat chip or icon, then `OK` | Tap the task, its card's Repeat icon or chip, then `OK`; `R` | `plaintask repeat <text> <rule>` | `plan`, action `repeat`, with `rule` |
| End a repeat on a day, or after a number of times | `R`, then `Ends`: `on date` or `after`, then `OK` | Tap the task, its card's Repeat chip, then `Ends`: `on date` or `after`, then `OK`; `R` | `plaintask repeat <text> <rule>/until-<date>` or `<rule>/<n>x` | `plan`, action `repeat`, with `rule` ending `/until-<date>` or `/<n>x` |
| Remove a repeat's end | `R`, then `Ends`: `never`, then `OK` | Tap the task, its card's Repeat chip, then `Ends`: `never`, then `OK`; `R` | `plaintask repeat <text> <rule>`, the rule with no end | `plan`, action `repeat`, with the `rule` with no end |
| Stop a task repeating | `R`, then `Don't repeat` | Tap the task, then the × on its card's Repeat chip; `R`, then `Don't repeat` | `plaintask repeat <text> never` | `plan`, action `repeat`, `rule` `never` |
| See how a task repeats | The label under its title | The label under its title, and its card's Repeat chip | `repeat:<rule>` in `plaintask view <view>` | `repeat:<rule>` in `view` |
| Write a repeating task's next copy | Tick its checkbox | Tick its checkbox | `plaintask done <text>` | `done` |
| Delete a task | `Delete`, `Move to Trash` in its row's menu, or the Move to Trash button on its card | A swipe left on its row, or the Move to Trash button on its card; `Delete` on a selected row | `plaintask delete <text>` | `plan`, action `delete` |
| Restore a deleted task | `Restore` on its row in Trash or in its row's menu, or Undo after a delete | `Restore` on its row in Trash, or Undo after a delete | `plaintask restore <text>` | `plan`, action `restore` |
| Claim a task | None: a person does not claim; the app shows Saving… while a save waits, and a save keeps a claim | None: a person does not claim; the app shows Saving… while a save waits, and a save keeps a claim | `plaintask claim <text>` | `plan`, action `claim` |
| Give up a claim | None: a person does not hold a claim | None: a person does not hold a claim | `plaintask release <text>` | `plan`, action `release` |
| See the areas and projects | None: areas and projects are not in the app yet (#180) | None: areas and projects are not in the app yet (#180) | `plaintask projects` | `projects` |
| Find tasks by words, `#tag`, `when:` and `due:` | `F`, `⌘F` or the header's Find button, then type; `today`, `tomorrow` and a weekday are that day. Return shows the first task in its list. Completed tasks are left out, since no list shows them, and tasks in projects are not found yet (#180) | The header's Find button, then type; `⌘F` | `plaintask find <words>` | `find` |
| Get suggestions while typing a task or a find | A list under the Task, rename and Find fields offers `when:`, `due:`, `repeat:`, days, rules and the folder's tags; Tab or Return takes one. Fields and tags are marked as you type | The same list under the field | None: an agent writes the fields itself; `VALUE_WORDS` in each refusal names them | None, as in the CLI |
| Empty the Trash | `Empty Trash` in Trash, then `Delete forever` | `Empty Trash` in Trash, then `Delete forever` | `plaintask empty-trash` | None: a person empties the Trash |
| Sign in to Pro sync | Settings (`⌘,`), `Pro sync`, `Sign in…`: email, the 6-digit code, then the recovery key | None: Pro sync on iPhone and iPad is #257 | None: only the app syncs, and the CLI works on the files it syncs | None: only the app syncs, and the server works on the files it syncs |
| Sign a Mac out of Pro sync | Settings (`⌘,`), `Pro sync`: `Sign out` beside each Mac in the list | None: Pro sync on iPhone and iPad is #257 | None: only the app signs in, and `plaintask sync-status` says when this Mac is signed out | None: only the app signs in, and `sync_status` says when this Mac is signed out |
| See the Pro sync status | The line at the foot of the sidebar, and Settings (`⌘,`), `Pro sync` | None: Pro sync on iPhone and iPad is #257 | `plaintask sync-status` | `sync_status` |

Only in the window, with no counterpart to build: moving between rows with the keyboard, the shortcuts list, Undo of the last change, the Dock count, and checking for app updates. The iPhone and iPad app has Undo by touch, and the first two with a hardware keyboard. It has no Dock count, and the App Store updates it.

Only in the CLI: `plaintask --version`. The desktop app shows its own version in `About Plaintask`, and the MCP server gives it as `serverInfo.version` when an agent app connects.

## The MCP server

`plaintask-mcp` serves the CLI's jobs to an agent app over MCP, on stdin and stdout. The agent app starts it; a person never runs it. Every principle above holds for its tools, with a tool for a command:

- Seven tools, so an agent app sends few definitions with each turn: `view`, `capture`, `plan` (one `action` for each edit that does not tick a task off), `done`, `projects`, `find` and `sync_status`. `tests/mcp.test.mjs` holds their size to a budget. The task folder is not a tool: it is set with `plaintask folder` or in the app before the agent connects.
- A tool that worked says the line the CLI prints, and leaves the same bytes. An empty view says the app's empty state, such as `Inbox zero`.
- A tool that cannot do the job writes nothing and answers `isError` with the next call to make (15), never a protocol error, so the agent reads why.
- No tool is destructive: each action of `plan` has an action that takes it back, and `done` is taken back with `plan` action `reopen`. There is no tool to empty the Trash, which cannot be undone (see the exception at the top).
- The task folder is found on each call, as each CLI command finds it, so a folder set in the CLI or the app while the server runs is used.
- Calls run one at a time, in the order they came, so two changes an agent sends at once do not save over each other.
- Its text answers carry no structured copy: the same data twice would cost the agent twice the tokens.
