# Plaintask desktop feature map

This directory lists every user-facing feature of the Plaintask desktop app (`apps/desktop`). People read it to learn what the app does, its user flows and its use cases. Coding agents read it before they drive the app: each feature file is the recipe for reaching, driving and proving one feature. Read this index first, then open the matching feature file.

## The app in one screen

The app has one main window, 880 by 620 points at first launch, with no title bar. The app menu also opens a small About window (see [Check for updates](./check-for-updates.md)) and a small Settings window, with `⌘,` (see [Choose the task folder](./choose-task-folder.md) and [Link the command line](./link-cli.md)). It shows one of five lists, read from three files in a folder the person picks. Trash is every task of `Trash.md`, the file a deleted task's lines move to. Inbox is the open tasks of `Inbox.md`, line for line. Today, Upcoming and Anytime are the open tasks of `Tasks.md`, the file for tasks that have left the Inbox and are in no project: Today has the tasks planned for today or earlier or due by today, Upcoming the tasks planned for a later day, and Anytime the rest. A task is in one list only. Inbox shows at launch.

| Region | Holds |
| --- | --- |
| Top strip | Empty. A real mouse drag on it moves the window. The traffic lights sit at its left, over the sidebar. |
| Sidebar (left) | A navigation region named `Lists` with five items: `Inbox`, `Today`, `Upcoming`, `Anytime` and `Trash`. A click on one shows its list. `Inbox` and `Today` carry the count of their open tasks, blank at zero. `Upcoming`, `Anytime` and `Trash` carry no count. |
| Header (top of the main area) | The heading `Inbox`, `Today`, `Upcoming`, `Anytime` or `Trash`. Under `Today`, the date, such as `Mon 30 Nov`. The button `New task` with the key hint `N`, shown only while a list other than Trash is on screen. In Trash, the button `Empty Trash` while Trash holds a task; a click turns it into the question `Delete <n> tasks forever?` with the buttons `Cancel` and `Delete forever`. |
| New-task form (under the header) | Closed until opened. A field labelled `Task` with the placeholder `e.g. Call the tiler`, an error line, and the buttons `Cancel` and `Add task`. |
| List (rest of the main area) | One of three things: the task rows, the list's empty state (`Inbox zero`, `All clear for today`, `Nothing coming up`, `Nothing waiting` or `Trash is empty`), or a notice with one button (`Choose folder` or `Choose another folder`). Each row has a checkbox named `Complete: <title>`, the title, the task's tags under it, its dates at the right, and a button named `Move to Trash: <title>` that shows on hover or focus. A Trash row has no checkbox and no dates: it has the button `Restore: <title>`, and the first row of each day deleted has that day as a heading over it. A long title wraps onto more lines. |
| Keyboard shortcuts dialog (over the window) | Closed until `?` is pressed. It takes most of the window. A search field labelled `Search shortcuts` and the app's shortcuts in two columns under four group titles. |
| Toasts (bottom) | Messages that stay for 5 s each. They stack, and a stack taller than the window scrolls. A completed task's toast reads `Completed: <title>` and has the button `Undo`. `Moved to Trash: <title>`, `Moved to Today: <title>`, `Moved to Anytime: <title>`, `Plan removed: <title>`, `Planned for today: <title>`, `Moved to Upcoming: <title>`, `Planned for <date>: <title>`, `Due <date>: <title>`, `Due date removed: <title>`, `Dates set: <title>`, `Repeats <rule>: <title>` and `Stopped repeating: <title>` have `Undo` too, and `Added to Today: <title>`, `Added to Upcoming: <title>` and `Added to Anytime: <title>` have `Show`. A message too long for the window is cut short with `…`, and the button stays on screen. |
| Dock icon | A badge with the sidebar counts of `Inbox` and `Today` added. Upcoming and Anytime tasks are not counted. No badge at zero. |

## User flows

```mermaid
flowchart TD
  launch["Launch"] --> recall{"Task folder known?"}
  recall -- "no folder chosen yet" --> ask["Notice: 'Choose a folder for your tasks'<br>Button: 'Choose folder'"]
  recall -- "the choice cannot be recalled" --> folderErr["Notice: 'Could not open your task folder'<br>Button: 'Choose folder'"]
  recall -- "remembered folder, or PLAINTASK_ROOT set" --> read{"Read Inbox.md"}

  ask -- "click the button, pick a folder" --> read
  ask -- "click the button, cancel the panel" --> ask
  folderErr -- "click the button, pick a folder" --> read
  readErr -- "click the button, pick a folder" --> read
  gone -- "click the button, pick a folder" --> read

  read -- "a file cannot be read" --> readErr["Notice: 'Could not open Inbox.md' or 'Could not open Tasks.md'<br>Button: 'Choose another folder'"]
  read -- "the folder is gone" --> gone["Notice: 'Your task folder cannot be found'<br>Button: 'Choose folder'"]
  read -- "no Inbox.md, or no open task in it" --> zero["Empty state: 'Inbox zero'"]
  read -- "one or more open tasks in Inbox.md" --> rows["Task rows, sidebar count, Dock badge"]

  zero -- "N or 'New task', type a title, Return" --> rows
  rows -- "N or 'New task', type a title, Return" --> rows
  rows -- "Return on a row or double-click a title, edit, Return" --> rows
  rows -- "click a checkbox, or Space on a row" --> done["Row folds away<br>Toast: 'Completed: title' with 'Undo'"]
  done -- "'Undo' within 5 s" --> rows
  done -- "other open tasks remain" --> rows
  done -- "no open task remains" --> zero

  rows -- "click 'Today', 'Upcoming' or 'Anytime' in the sidebar" --> today["That list: open tasks of Tasks.md<br>or its empty state"]
  zero -- "click 'Today', 'Upcoming' or 'Anytime' in the sidebar" --> today
  today -- "click 'Inbox' in the sidebar" --> rows
  rows -- "T on a row: its lines move from Inbox.md to Tasks.md with when:today" --> rows
  rows -- "right-click a row, When…, pick a day: its lines move from Inbox.md to Tasks.md" --> rows
  today -- "right-click a row, When… or Due…, pick a day: Tasks.md is written" --> today
  today -- "T on a row, add, tick, rename: Tasks.md is written" --> today

  rows -- "window regains focus" --> read
  zero -- "window regains focus" --> read
  readErr -- "window regains focus" --> read
  gone -- "window regains focus" --> read
```

Every edit (add, complete, Undo, rename) reads `Inbox.md` from disk, changes it and saves it. Lines another editor wrote since the last read stay in the file. An edit made after the folder has gone saves nothing and shows the notice `Your task folder cannot be found`. An edit to a file that is read-only, locked or hard-linked saves nothing and shows a toast with the reason.

## Use cases

1. As a person who keeps tasks as plain Markdown files in a folder I own, I point the app at that folder once and it opens there on every launch. See [Choose the task folder](./choose-task-folder.md).
2. As a person who wants to know what is open, I read the Inbox list, the sidebar count and the Dock badge. See [View the Inbox](./view-inbox.md).
3. As a person who thinks of a task in the middle of other work, I press `N`, type the title and press Return. See [Add a task](./add-task.md).
4. As a person who works from the keyboard, I move between tasks, tick them and rename them without the mouse. See [Keyboard navigation](./keyboard-navigation.md), [Complete a task and Undo](./complete-task.md) and [Rename a task](./rename-task.md).
5. As a person who also edits `Inbox.md` in a text editor, or lets a script or an agent write to it, I switch back to the app and it shows the file as it is. Its own edits keep my lines. See [View the Inbox](./view-inbox.md), [Add a task](./add-task.md), [Complete a task and Undo](./complete-task.md) and [Rename a task](./rename-task.md).
6. As a person who wants the newest version, I click Update when the app offers one, and it installs in place. See [Check for updates](./check-for-updates.md).
7. As a person who plans the day, I open Today and see the tasks planned for today or earlier and the tasks due by today. I press `T` on an Inbox row to move the task out of `Inbox.md` and into Today. See [View Today](./view-today.md).
8. As a person who plans ahead, I read what is planned for later days in Upcoming and what has no day in Anytime, and press `T` on a task there to do it today. See [View Upcoming](./view-upcoming.md) and [View Anytime](./view-anytime.md).
9. As a person who forgot a key, I press `?`, type what I want to do, such as `today`, and read the shortcuts for it. See [Keyboard shortcuts list](./keyboard-shortcuts-help.md).
10. As a person with tasks that come back, I press `R` on a row and pick how it repeats; ticking it writes the next one. See [Repeat a task](./repeat-task.md).
11. As a person who plans ahead or has a deadline, I right-click a row, pick `When…` or `Due…`, and pick the day I plan to do it or the day it is due. See [Set a task's dates](./set-dates.md).
12. As a person who uses the app and the `plaintask` command, I link them once and both work on the same folder. See [Link the command line](./link-cli.md).

## Feature entry contract

Each feature file starts with an H1 title and one paragraph that describes the user-visible behaviour. It then uses exactly six H2 sections in this order.

1. `Use cases` gives one to three lines on who uses the feature and why.
2. `Sub-features` lists short kebab-case IDs with one line for each behaviour and edge case.
3. `How to get to it (user POV)` lists every user entry point: button, key and mouse gesture.
4. `Driving it with control-desktop` starts with `Preconditions:` and then has one labelled bullet per sub-feature. Each bullet gives the user action, the observable result, what `Inbox.md` on disk must contain afterwards, and the stable handle to target. Each bullet then ends in one of four ways: the `control-desktop` commands that were run and what each one printed; `Real window only: follow the checking-desktop-app skill.`, with a page-tier check where one exists and what that check does not show; `Not drivable: <reason>`; or `Command: TBD` where no pass has filled in and proved the command yet.
5. `Gotchas` lists mistakes that waste or invalidate a verification run.
6. `Seen in the built app's window` lists, as `Sub-feature | Last seen`, each sub-feature seen working in the built app (the `checking-desktop-app` skill) and the date of the newest check. A sub-feature not listed has not been checked there.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands and observable proof.

## Baseline preconditions

The harness is the `verify-desktop` skill (`.claude/skills/verify-desktop/SKILL.md`). Load it before you drive anything. It has two tiers.

| Tier | What runs | Driven by |
| --- | --- | --- |
| Page | The built page in headless Chrome, on a task folder under `.verify/<id>/` | The helper `control-desktop` |
| Real window | The built, sandboxed app under the test identifier `com.airshiplabs.plaintask.dev` | The `checking-desktop-app` skill |

In every feature file, `control-desktop <command>` stands for this, run from the repo root:

```sh
.claude/skills/verify-desktop/scripts/control-desktop.mjs <command> --run <id>
```

`<id>` names one run. Add the same `--run <id>` to every command of a recipe. The feature files leave it out.

Page tier:

- Write the baseline file once, then launch each run on it:

```sh
mkdir -p .verify
printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n' > .verify/baseline.md
.claude/skills/verify-desktop/scripts/control-desktop.mjs launch --inbox .verify/baseline.md --run <id>
```

- `launch` with no `--inbox` uses the helper's own seed file, which is not the baseline file. Every recipe that starts from the baseline passes `--inbox .verify/baseline.md`.
- `launch` exits 0 and its last line starts with `ready:`. Then run `control-desktop doctor`. It ends with `healthy`. Run `doctor` again after any command that fails in a way the recipe does not state.
- `launch` refuses a run id that still has scratch state. Run `control-desktop cleanup` first, or use a new id.
- Do not run `launch` while `pnpm test` runs in the same checkout. Both rebuild `apps/desktop/dist`.
- Drive only a run that you launched. Give each agent its own run ids. Do not clean up another agent's run.
- Run `control-desktop cleanup` for every run you launched, a failed one included. It stops the run's processes and keeps `.verify/<id>/evidence/`.

Real window:

- Drive only an app instance that this verification run started.
- Never drive a build that carries the identifier `com.airshiplabs.plaintask`. That build shares its container and its remembered folder with the installed app, so typing into it writes to the person's own `Inbox.md`.
- Use a disposable task folder that holds nothing the person owns.
- The screen is unlocked and awake. macOS paints no new window while the screen is locked.

Both tiers:

- Unless a feature file says otherwise, the task folder holds `Inbox.md` with this text, with `\n` line endings and a final newline. Feature files call it the baseline file. It is 116 bytes. The baseline folder has no `Tasks.md`, so Today, Upcoming and Anytime are empty and the snapshot reads `Tasks.md: absent`.

```markdown
# Inbox

- [ ] Buy milk
- [ ] Call mum
  - [ ] a subtask the app leaves alone
- [x] Done already
- [ ] Water plants
```

- With the baseline file, the list shows three rows in this order: `Buy milk`, `Call mum`, `Water plants`. The sidebar count is `3`. The Dock badge is `3`. In the page tier, `control-desktop snapshot` prints `sidebar badge: 3` and `dock badge: 3`.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Target a control by its role and accessible name first, then by a data attribute, then by visible text. Do not target by position.
- The stable handles are:

| Thing | Handle |
| --- | --- |
| Sidebar | navigation named `Lists`; items with text `Inbox`, `Today`, `Upcoming`, `Anytime` and `Trash`, `data-view="inbox"`, `"today"`, `"upcoming"`, `"anytime"` and `"trash"`; the shown one has `aria-current="true"`. The accessible name of `Inbox` and `Today` ends with the count: `Inbox 3`, `Today 2`, or `Today` at zero. `Upcoming`, `Anytime` and `Trash` are named just that |
| Sidebar count | `[data-badge="inbox"]`, `[data-badge="today"]`. The snapshot line `sidebar badge` reads the first only. `[data-badge="upcoming"]` and `[data-badge="anytime"]` are always empty |
| Header | heading `Inbox`, `Today`, `Upcoming`, `Anytime` or `Trash`; the date under `Today` is `[data-head] p`; button with text `New task` and key hint `N` inside `[data-head]` |
| Keyboard shortcuts dialog | dialog named `Keyboard shortcuts`, `[data-keys]`, `dialog[open]` while it shows; textbox labelled `Search shortcuts`; one `listitem` per shortcut under a level 3 heading per group; role `status` when none match |
| New-task form | `[data-composer]`; textbox labelled `Task`; buttons `Cancel` and `Add task`; error line `[data-composer] .pt-error` |
| List | `[data-list]` |
| Row | `li[data-row="<n>:<title>"]`, where `<n>` is `0` for the first task with that title, `1` for the second |
| Row checkbox | role `checkbox`, name `Complete: <title>`, state `aria-checked` |
| Row Move to Trash button | role `button`, name `Move to Trash: <title>`, `.pt-trash-btn` inside the row |
| Trash row | `li[data-row]` with `.pt-task.is-trashed`; button named `Restore: <title>`, `.pt-restore`; the day heading is `.pt-group-h` inside the first row of that day |
| Row title | `.pt-task__title` inside the row |
| Row tags | `.pt-task__meta .pt-tag` inside the row, with the `#` |
| Row dates | `.pt-task__side` inside the row; a due date at two days or less, or past, has the class `pt-due-soon` |
| Rename field | textbox named `Rename: <title>` |
| Empty state and notices | role `status` inside `[data-list]`; the bold line is the title |
| Notice button | button inside `[data-choose]` |
| Toast | `[data-toasts] .pt-toast`; the button `Undo` or `Show` inside it |

- Quote titles, visible strings and key names exactly as the feature file has them.
- In the page tier, name a target with exactly one of `--role <role> --name <name>`, `--selector <css>` or `--text <exact text>`. `click` and `fill` fail when several elements match; add `--nth <n>`. With `--nth <n>`, `wait` passes when `n` or more match, and `wait --gone` passes when fewer than `n` match.
- Page-tier checks that a thing is present: `control-desktop wait <target>` exits 0. Checks that a thing is absent: `control-desktop wait <target> --gone --timeout 500` exits 0. Without `--timeout`, a failing `wait` takes 10 s.
- Page-tier check of row order: `control-desktop wait --selector '[data-list] li:nth-child(<n>)[data-row="<occurrence>:<title>"]'`. Check of the row count: `control-desktop wait --selector '[data-list] li:nth-child(<count + 1>)' --gone --timeout 500`. Both hold while every row is in the page, about 28 rows at the top of the window. For a longer list use `[aria-posinset="<n>"]`, `[aria-setsize="<count>"]` and `control-desktop scroll <pixels>`.
- Page-tier check of the counts: `control-desktop snapshot | grep -x 'sidebar badge: 3'` and `control-desktop snapshot | grep -x 'dock badge: 3'`. A blank sidebar count prints `sidebar badge: none`. `sidebar badge` is the Inbox count and `dock badge` is the Inbox count plus the Today count; the two are equal while no task is in Today, as with the baseline file. The snapshot line `commands since load` counts each command the page called; `write_inbox 0` and `write_tasks 0` together mean the page saved nothing since it loaded.
- Page-tier check of the file: `control-desktop file | cmp - <file with the expected bytes>`, or `cmp - <(printf '...')`. `cmp` prints nothing and exits 0 on a match. `control-desktop file` exits 3 when the folder has no `Inbox.md`.
- Page-tier check of `Trash.md`: `control-desktop file --trash | cmp - <file>`, with the snapshot line `Trash.md: …` and `control-desktop launch --trash <file>`, as for `Tasks.md` below. A deleted task gets a random id like a moved one; strip it the same way.
- Page-tier check of `Tasks.md`: `control-desktop file --tasks | cmp - <file>`. It exits 3 when the folder has no `Tasks.md`, which is the case until a task goes into it. The snapshot has the line `Tasks.md: <n> bytes, sha256 …` or `Tasks.md: absent` after its `Inbox.md:` line. `control-desktop launch --tasks <file>` starts a run with that file as `Tasks.md`. A step that touches a task of Today, Upcoming or Anytime, or moves one with `T`, is checked against both files.
- A task that `T` moves out of the Inbox gets a random id, ` ^` and six characters. Compare the file with the id stripped, `sed -E 's/ \^[a-z0-9]{6}$//'`, and check the id with `grep -E`.
- A recipe that needs another file writes it under `.verify/` with `printf` and launches with `--inbox <file>` and `--tasks <file>`, or replaces the running `Inbox.md` with `control-desktop external --from <file>` and then `control-desktop refocus`. `external` changes `Inbox.md` only: write `Tasks.md` at the path `control-desktop file --tasks --path` prints.
- What the page tier stands in for: `panel pick|cancel` is the folder panel's answer, `refocus` is the window regaining focus, `reload` is a relaunch with the folder still chosen, `external` is another editor, `external --move-folder` and `external --return-folder` are a task folder that is moved away and put back, and `fail read|write|folder "<message>"` is a failure with that reason; `fail read` and `fail write` fail both files. The skill's section "Simulating what is outside the page" lists them.
- A ticked row stays for about 1 s and a toast for about 5 s. Use `wait`, not a fixed sleep.
- A tick writes `done:<today>` and a task added from Today or moved or planned with `T` gets `when:<today>`, so an expected file that holds one is built with the date: `D="$(date +%F)"`, then `cmp - <(printf "- [x] Buy milk done:$D\n")`. Write recipe files that hold dates from `$(date +%F)`, `$(date -v-1d +%F)` and `$(date -v+1d +%F)` (macOS `date`; GNU `date` takes `-d yesterday` and `-d tomorrow`).
- With two toasts on screen, `click --role button --name "Undo"` matches two buttons and fails. Run `control-desktop reload` between steps, wait 5 s, or add `--nth`.
- In the real window, keys reach the window while it is in the background: `N`, Return, Escape, `j`, `k`, the arrow keys and Space.
- In the real window, three things need a real mouse on the frontmost window: the system folder panel, a drag of the window by its top strip, and a double-click. The page tier sends a double-click with `control-desktop click <target> --double`.
- The page tier does not cover the folder panel, the remembered folder, `PLAINTASK_ROOT`, the app's file layer, the Dock icon, a right-click menu or a window drag. A bullet that needs one of them says `Real window only: follow the checking-desktop-app skill.`
- The app's file layer decides four things the page only reports: a file that is not UTF-8 is not read, a file that is read-only, locked or hard-linked is not saved, a folder that is gone is not an empty Inbox, and a save keeps the file's metadata. The helper refuses the same files with the same texts, so a page-tier check shows what the page does with the refusal. It does not show that the app refuses.
- A `snapshot` or `screenshot` sent as a second command after a tick can arrive after the row has left. Assert the ticked state in the click itself with `control-desktop click <target> --expect <css>`, and take the picture with `control-desktop click <target> --screenshot <name>`.
- A page-tier run starts from its own copy of the file, so launch a new run in place of restoring the baseline file. In the real window, restore the baseline file after a recipe that changes it. Do not remove proof artifacts during cleanup.
- A bullet that still ends with `Command: TBD` has no proved command yet.
- A `<select>` menu: `control-desktop` cannot pick its option by click or arrow keys, which open the macOS menu. Focus the menu, then `control-desktop press <first letter of the option>`; the snapshot's `combobox` line shows the new `value`.

## Proof and skip reporting

- Capture the user action and the resulting state. A final screen alone is not proof.
- After every step that can write, compare `Inbox.md` on disk byte for byte with the expected text. A row on screen does not show what was written.
- A step that must not write is proved by `Inbox.md` being byte for byte what it was before the step.
- Window proof shows the Plaintask window with the list, the sidebar count and any toast.
- Page-tier proof is saved with `control-desktop snapshot --save <name>` (state lines and the accessibility tree), `control-desktop screenshot <name>` (a PNG) and `control-desktop file --save <name>` (a byte copy of `Inbox.md`). They go to `.verify/<id>/evidence/`. An existing evidence file is never overwritten.
- `.verify/<id>/evidence/transcript.log` records every helper command and every command the page called, with a time. Keep it with the proof.
- A step that must not write is also shown by `write_inbox 0` in the snapshot, or by a `write_inbox` count that did not rise.
- Record the sub-feature ID and the entry point used with every artifact.
- A proof that drives one entry point does not cover the other entry points the feature file lists.
- Report an unreachable path with the attempted action and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.
- State the tier of each proof: the real window, the page tier (`control-desktop`), or the page tests in headless Chrome (`tests/desktop-app.test.mjs`). The page tier and the page tests do not cover the folder panel, the remembered folder, the Dock icon, window dragging or a right-click menu.
- A page-tier check under a `Real window only` bullet proves the page's part and no more. Report it as a page-tier check of that part, not as proof of the sub-feature.
- A step that fails is reported as failed, with the command and its output. Do not change the step until it passes.
- Report a `Not drivable` bullet with its reason. Do not report it as verified.

## Features

- [Choose the task folder](./choose-task-folder.md) covers the first-launch request, the folder panel, cancelling, the remembered choice, the two folder notices at launch, the notice for a folder that has gone, and the Settings window's `Task folder` row, whose `Change…` button picks another folder while a list shows.
- [View the Inbox](./view-inbox.md) covers which lines are tasks, what a title is, the tags and dates a row shows, code blocks and HTML comments, long titles, the list, the empty state, the read-error notice and its recovery, the sidebar count, the Dock badge and the reread on window focus.
- [View Today](./view-today.md) covers which tasks of `Tasks.md` are in Today, its header and empty state, its sidebar count, changing lists, the move of an Inbox task to `Tasks.md` with `T` and its Undo, adding from Today, the `T` key in Today, ticking in Today and the change of day.
- [View Upcoming](./view-upcoming.md) covers the tasks planned for a later day, their order by day, the empty state, adding from Upcoming, the `T` key, ticking and renaming.
- [View Anytime](./view-anytime.md) covers the tasks with no day or for some day, the empty state, adding from Anytime and the `T` key.
- [Add a task](./add-task.md) covers the new-task form, saving, a blank title, fields and tags typed in a title, cancelling, the first task in an empty folder, a failed save and a folder that has gone.
- [Complete a task and Undo](./complete-task.md) covers ticking by mouse and by Space, the `done` date, the toast, Undo, a double-click on Undo, the last task, repeated ticks, long titles, failed saves and a read-only or hard-linked file.
- [Delete a task and Undo](./delete-task.md) covers deleting by Delete, by Backspace and by the row's button, the lines `Trash.md` gains, the toast, Undo, a task of `Tasks.md`, a repeating task and a failed save.
- [View Trash and restore](./view-trash.md) covers the Trash list, its day headings and order, its empty state, the keys it leaves alone, Restore to `Inbox.md` and to `Tasks.md`, and Empty Trash with its question.
- [Open a task's card](./task-card.md) covers opening a task's card by Return, double-click and a tap on a phone, its plan, due and repeat lines, its buttons, and closing it.
- [Rename a task](./rename-task.md) covers opening the title field by Return and by double-click, saving, the fields a rename keeps, removing a tag, cancelling, a blank title and failed saves.
- [Keyboard navigation](./keyboard-navigation.md) covers `j`, `k` and the arrow keys, the full key list, and when keys are left alone.
- [Keyboard shortcuts list](./keyboard-shortcuts-help.md) covers the dialog `?` opens, its search, closing it, and when `?` is left alone.
- [Task menu](./task-menu.md) covers the right-click menu on a row, its choices in the lists and in Trash, and what each choice opens or does.
- [Repeat a task](./repeat-task.md) covers the `R` dialog, its mode menu, every N days, weeks, months or years, named days (weekdays, days of the month, a day of a year), N units after completion, an end on a date or after a number of times, the next dates it shows, removing a repeat, the row's repeat label, and the next copy a tick writes and its Undo.
- [Link the command line](./link-cli.md) covers the Settings window's `Command line` row, whose `Link` button gives the task folder to the `plaintask` command, and a folder opened with the app.
- [Check for updates](./check-for-updates.md) covers the daily check, the update toast, the restart that waits for the form, the About window and a real install.

## Not mapped

These exist in the repo and have no entry here.

- `apps/mobile`: the iPhone and iPad app. It mounts this app's page and has its own map, with its own index, tiers and feature contract, in [`mobile/`](./mobile/README.md). The files in this folder are about the desktop app only.
- `apps/cli`: the `plaintask` command. Its commands and their output are in `apps/cli/README.md`, and `tests/cli.test.mjs` drives each one. `docs/cli-principles.md` lists each feature with its place in the app and in the CLI.
- `packages/design-system`: the component previews. The desktop app uses its components; the previews are not part of the app.
- Developer commands in `apps/desktop/README.md`: launch timing (`measure`), the speed budgets and the release build.

These are listed as "Not built yet" in `apps/desktop/README.md`. The app has no control for any of them, so do not search for one.

- Lists other than Inbox, Today, Upcoming, Anytime and Trash: Someday, Completed. A task with `when:someday` shows in Anytime
- Day headings in Upcoming: its rows are in order of day with no groups
- A control that moves a task from `Tasks.md` back to `Inbox.md`. Only `Undo` on the toast of the move does it
- Projects
- Areas
- A control that sets a date other than today, a due date or a tag. The app shows the ones written in the file, `T` and an add from Today write `when:<today>`, and an add from Upcoming writes `when:<tomorrow>`
- A list or a filter by tag
- Repeating tasks: `repeat` is read as a field and left on the line, and a tick writes no next copy
- Cancelling a task
- Ids: a last `^id` is kept, and the app writes none
- Deleting a completed task
- Reordering
- A view of completed tasks
- A live file watcher
- Sync
