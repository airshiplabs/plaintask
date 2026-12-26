# Plaintask desktop feature map

One file per user-facing feature of the desktop app (`apps/desktop`): what it does, which test proves each behaviour, and how to drive what no test proves. Load the `verify-desktop` skill (`.claude/skills/verify-desktop/SKILL.md`) before you drive anything: it is the reference for `control-desktop`, its targets, the stand-in and the two tiers. This file holds only what the skill does not.

The app shows one of five views read from a folder the person picks: Inbox is the open tasks of `Inbox.md`, line for line; Today, Upcoming and Anytime are the open tasks of `Tasks.md` by their `when` and `due`; Trash is every task of `Trash.md`. A task is in one view only (`docs/file-format.md`). Inbox shows at launch. The Dock badge is the Inbox count plus the Today count.

## Features

- [Choose the task folder](./choose-task-folder.md): the folder request, the panel, the remembered choice, the folder notices, Settings → `Change…`.
- [View the Inbox](./view-inbox.md): which lines are tasks, titles, tags and dates on a row, the empty state, read errors, counts, the reread on focus, long lists.
- [View Today](./view-today.md): Today's tasks, changing views, `T` from the Inbox and in Today, adding and ticking in Today, the change of day.
- [View Upcoming](./view-upcoming.md): later days in order of day, adding for tomorrow, `T`.
- [View Anytime](./view-anytime.md): no day or `someday`, adding with no day, `T`.
- [Add a task](./add-task.md): the new-task form, saving, refusals, fields typed in a title, failures.
- [Complete a task and Undo](./complete-task.md): ticking by click and Space, `done`, the toast, Undo, failures and refused files.
- [Rename a task](./rename-task.md): the title field, saving, kept fields and tags, cancelling, failures.
- [Open a task's card](./task-card.md): chips, the day picker, Repeat, closing.
- [Set a task's dates](./set-dates.md): the day picker for `when` and `due`, from the task menu or the card.
- [Task menu](./task-menu.md): the right-click menu on a row, its choices in the lists and in Trash.
- [Repeat a task](./repeat-task.md): the `R` dialog, schedules, named days, ends, after completion, the next copy a tick writes.
- [Delete a task and Undo](./delete-task.md): Delete, Backspace, the row's menu and the card's button, `Trash.md`, Undo.
- [View Trash and restore](./view-trash.md): day headings, Restore, Empty Trash.
- [Keyboard navigation](./keyboard-navigation.md): `j`, `k`, the arrows, Command-1 to Command-5, and the full key table.
- [Keyboard shortcuts list](./keyboard-shortcuts-help.md): the `?` dialog and its find.
- [Link the command line](./link-cli.md): Settings → `Link`, folders opened with the app, the `plaintask` command's side.
- [Connect an agent](./connect-agent.md): Settings → `Connect an agent`, the copy buttons, the Codex config, `plaintask connect`.
- [Pro sync](./pro-sync.md): Settings → `Sign in…`, the sign-in code, the recovery key, the re-read after a sync write.
- [Check for updates](./check-for-updates.md): the update toast, About, a real install with Sparkle.

## Shape of a feature file

An H1, a paragraph of what it does and its entry points, then:

- `## Sub-features`: one line per behaviour, `` - `id` — behaviour. Covered by: <file> "<test title prefix>" ``, where `<file>` is under `tests/` (run one with `node --test --test-name-pattern="<prefix>" tests/<file>`). A line with no test says `No test:` and gives a short drive recipe, or says the real window is needed. `.claude/skills/release/scripts/qa-checklist.test.mjs` reads the IDs from this section: keep the heading and the `` - `id` `` line start, and rename an ID only together with `.claude/skills/release/assets/qa-checklist.md`.
- `## Gotchas`: only what no test can carry: real-window behaviour, timing, what the stand-in cannot show.

Dated observations ("seen in the built window on …") go in the PR body, not here. When a feature is added, changed or removed, update its file and the test titles it cites.

## Driving conventions

`control-desktop <command>` stands for `.claude/skills/verify-desktop/scripts/control-desktop.mjs <command> --run <id>`, from the repo root.

- The baseline file is 123 bytes; with it the list shows `Buy milk`, `Call mum`, `Water plants` and the counts read `3`:

  ```sh
  mkdir -p .verify && printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a checklist item the app leaves alone\n- [x] Done already\n- [ ] Water plants\n' > .verify/baseline.md
  control-desktop launch --inbox .verify/baseline.md
  ```

- Launch a new run rather than restoring files. `reload` shows the Inbox again and removes every toast, so click the list you were in after it. `fail read|write|folder` stays on across `reload`, and `fail read`/`fail write` fail all three files: a failure of one file alone, or of a move's second save, is shown only by the page tests.
- `external` changes `Inbox.md` only. For `Tasks.md` or `Trash.md`, write the path `control-desktop file --tasks --path` (or `--trash --path`) prints, then `refocus`.
- Moves, deletes, When days and repeat copies add a random id: compare with it stripped, `sed -E 's/ \^[a-z0-9]{6}$//'`, and check it with `grep -E ' \^[a-z0-9]{6}$'`.
- Ticks, deletes and adds from Today or Upcoming write today's date: build expected files from `D="$(date +%F)"` and its neighbours (`date -v-1d`, `-v+1d` on macOS; `-d yesterday`, `-d tomorrow` on GNU). Files with dates go stale at midnight, when a task planned for tomorrow moves to Today: write them on the day of the run. A date in another year reads with its year.
- Sidebar items' names hold their counts (`Inbox 3`, `Today 2`), so `--role button --name "Today"` matches only at zero: use `--selector '[data-view="today"]'`; the shown list has `aria-current="true"`. The snapshot's `sidebar badge` is the Inbox count; read Today from `[data-badge="today"]`. After `press <n> --mod meta` the page acts as if Command were still held and hides the counts: read the badge lines or `reload`.
- Other handles: `li[data-row="<n>:<title>"]` (`<n>` counts tasks with that title), `.pt-task__title`, `.pt-task__meta .pt-tag`, `.pt-task__side` (`.pt-due-soon` when due within two days or past), `.pt-group-h` (Trash day heading, Upcoming day, month or year heading), `[data-composer] .pt-error`, `[data-keys]` / `dialog[open]`, `[data-confirm]`, `[data-head] p` (Today's date).
- Row place: `[data-list] li:nth-child(<n>)[data-row="…"]`, and the count with `li:nth-child(<count + 1>)` and `--gone`. That holds while every row is in the page, about 28 rows in an 880 × 620 window. In a longer list use `[aria-posinset]`, `[aria-setsize]` and `scroll <px>`; `wait --text` fails for a row not near the view. A ticked or deleted row stays about 1 s (0.4 s for a delete) with `data-leaving`: count `li[data-row]:not([data-leaving])`.
- Prove the closed new-task form with `wait --role combobox --name "Task" --gone`; an absence check needs `--timeout 500`, or it waits 10 s.
- Join commands that must land inside the 1 s fold or the 5 s toast with `&&` on one line. With two toasts up, `click --role button --name "Undo"` matches two: add `--nth`.
- A `<select>` menu cannot be driven by arrow keys (they open the macOS menu): focus it and `press` the option's first letter.
- After `reload` on a notice, the snapshot's `dock badge` keeps the count from before; `set_badge 0` shows the page sent none since the load.

## Release QA page rows

`.claude/skills/release/assets/qa-checklist.md` names sub-features whose proof is a test; its `page` rows are driven on the baseline run with these (`D="$(date +%F)"`; after each writing step compare with `file | cmp -`):

- Row 2: `wait --selector '[data-list] li:nth-child(3)[data-row="0:Water plants"]'`, `wait --selector '[data-list] li:nth-child(4)' --gone --timeout 500`, `snapshot | grep -x 'sidebar badge: 3'`. For `inbox-not-tasks`, launch on `printf '# Inbox\nNotes.\n- [ ] Order floor tiles\n  - [ ] Measure\n* [ ] Star\n+ [ ] plus\n1. [ ] numbered\n-[ ] no space\n- [] no gap\n- [ ] \n'`: one row.
- Rows 4–5: `press n` (or `click --role button --name "New task N"`), `type "Order floor tiles"`, `press Enter`: `file` is the baseline plus `- [ ] Order floor tiles`. `press n`, `type "   "`, `press Enter`: `wait --text "Give the task a name first."`; then `press Escape`: `wait --role combobox --name "Task" --gone`; the file is unchanged.
- Rows 6–8: `click --role checkbox --name "Complete: Call mum" --expect 'li[data-row="0:Call mum"][data-leaving] .pt-task.is-done'`, or `press j` and `press Space`: the line reads `- [x] Call mum done:$D`. `click … && click --role button --name "Undo"`: the file is the baseline again. On `printf -- '- [x] Done before\n- [ ] Buy milk\n'`, tick `Buy milk`: `wait --text "Inbox zero"`.
- Row 9: `press j` twice, `press Enter`, `fill --role combobox --name "Rename: Call mum" --value "Call mum about Sunday"`, `press Enter`: only that line changes. Again with `press Escape` in place of the last Enter: nothing changes.
- Row 10: `press j`, `press j`, `press k`, each followed by `snapshot | grep '^focus'`: `Buy milk`, `Call mum`, `Buy milk`.
- Row 11: `external --append "- [ ] Typed in another editor"`, then `refocus`: `wait --selector '[data-list] li:nth-child(4)[data-row="0:Typed in another editor"]'`, and the snapshot reads `sidebar badge: 4`.

## Cross-cutting gotchas

- The app has no live file watcher: a change from outside shows when the window regains focus or the app saves an edit of its own. Every edit reads the file from disk first, so lines another editor wrote stay.
- When a tick or a delete fails, its `Completed:` or `Moved to Trash:` toast with `Undo` still shows beside the failure toast.
- A reason with a long path is cut with `…` in its toast; the snapshot's `text` line holds all of it.
- App tier: `.claude/skills/verify-desktop-app/scripts/control-app.mjs` runs a recipe's `click`, `fill`, `type`, `press`, `wait`, `text`, `snapshot` and `file` steps on the built app, where the Rust layer writes the file. The stand-in commands (`external`, `--fail`, `--panel`) exist only in the page tier.
- The command and its MCP server: `.claude/skills/verify-cli/scripts/control-cli.mjs`, alone or on a page run's folder with `--folder-of`. Pro sync between two Macs: `.claude/skills/verify-sync/scripts/control-sync.mjs`.
- Real window: keys reach the window while it is in the background (`N`, Return, Escape, `j`, `k`, the arrows, Space). The folder panel, a drag of the top strip and a double-click need a real mouse on the frontmost window; a synthetic double-click did not open the rename field there.
- Real window: never drive a build under `com.airshiplabs.plaintask`; it shares the installed app's container, remembered folder and `~/.config/plaintask/`.

## Not mapped

- `apps/mobile`: the iPhone and iPad app, mapped in [`mobile/`](./mobile/README.md). Here only `card-open-tap` is mapped.
- `apps/cli`: the `plaintask` command (`apps/cli/README.md`, `tests/cli.test.mjs`). `docs/cli-principles/parity.md` maps each feature across the app, the CLI and MCP.
- `packages/design-system`: the component previews.
- Developer commands in `apps/desktop/README.md`: `measure`, the speed budgets, the release build.

Not built yet (`apps/desktop/README.md`), so search for no control: a Someday or Completed view (`when:someday` shows in Anytime); projects and areas; a control that moves a task from `Tasks.md` back to `Inbox.md` (only `Undo` on the move's toast does it); a list or filter by tag; cancelling a task; deleting a completed task; reordering; a view of completed tasks; a live file watcher.
