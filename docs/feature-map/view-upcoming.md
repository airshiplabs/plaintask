# View Upcoming

The sidebar item `Upcoming` shows the open tasks of `Tasks.md` that are planned for a later day: a task whose `when` field is a date or a date-time after today, and that is not due by today. The rows are in order of day, earliest first, not in file order. Each row shows its day. A task added while Upcoming shows is written to `Tasks.md` with `when:<tomorrow>`. `T` on a focused row writes `when:<today>`, which moves the task to Today.

## Use cases

- As a person who plans ahead, I open Upcoming and read what is planned for the days after today, soonest first.
- As a person who decides to do a planned task now, I press `T` on it and it moves to Today.

## Sub-features

- `upcoming-list` lists every open task of `Tasks.md` whose `when` is a date or date-time after today, in order of `when`, earliest first. Two tasks for the same day keep their file order. A task whose `due` is today or earlier is in Today, whatever its `when`. No task of `Inbox.md` is listed, even one written with a later `when`.
- `upcoming-header` shows the heading `Upcoming` with no date under it, and the button `New task`. The sidebar item `Upcoming` carries no count.
- `upcoming-row-dates` shows each row's day on the right: `Tomorrow`, the weekday within a week, then a short date such as `Sat 12 Dec`. A `when` with a time shows the time after the day. A due date shows after it.
- `upcoming-empty-state` shows `Nothing coming up` and `Tasks planned for a later day show here.` when no task is listed.
- `upcoming-add` writes a task added while Upcoming shows to the end of `Tasks.md` as `- [ ] <title> when:<tomorrow>` and shows it in its place by day. A title typed with its own `when:` keeps that one; when the task then belongs in Today or Anytime, a toast `Added to Today: <title>` or `Added to Anytime: <title>` with the button `Show` opens that list.
- `upcoming-plan-key` acts on `T` or `t` on a focused row: the task's `when` becomes `when:<today>` in place, the row leaves Upcoming, the toast reads `Moved to Today: <title>`, and the keyboard goes to the row that took its place. `Undo` writes the old `when` back. Only `Tasks.md` is written.
- `upcoming-complete-rename` ticks and renames a task as in the Inbox, in `Tasks.md`. A tick changes neither sidebar count nor the Dock badge.

## How to get to it (user POV)

- Click the sidebar item `Upcoming`.
- Tab to the sidebar item and press Return or Space.
- Click `Show` on the toast `Added to Upcoming: <title>`.
- With Upcoming showing, press `N` or click `New task`, type a title and press Return or click `Add task`.
- Move the keyboard to a row with `j`, `k` or the arrow keys, then press `T`, Space or Return.

No control sets a day other than today or tomorrow: write `when:YYYY-MM-DD` in the title when adding the task, or in the file.

## Driving it with control-desktop

Preconditions:

- The dates, the two lists files, the launch command and the reset are the ones in [View Today](./view-today.md), "Driving it with control-desktop". `D`, `Y`, `T` and `L` are today, yesterday, tomorrow and five days ahead.
- A bullet runs `control-desktop click --selector '[data-view="upcoming"]'` first.
- Every proof in this section is from the page tier, run on 2026-11-30 at commit 1a9c72c.

- **`upcoming-list`.** Action: launch on the two lists files and click the sidebar item `Upcoming`. Result: two rows in this order: `Plan the trip` (tomorrow, line 7 of `Tasks.md`) and `See the dentist` (five days ahead, line 5). No Inbox task shows, although `Book flights` in `Inbox.md` has `when:<tomorrow>`. Files: unchanged. Handle: `li[data-row]` inside `[data-list]`. Run `control-desktop click --role button --name "Upcoming"`. It prints `clicked button "Upcoming"`. Run `control-desktop wait --selector '[data-list] li:nth-child(1)[data-row="0:Plan the trip"]'` and `control-desktop wait --selector '[data-list] li:nth-child(2)[data-row="0:See the dentist"]'`. Each prints `found`: the row order is by day, not by line. Run `control-desktop wait --selector '[data-list] li:nth-child(3)' --gone --timeout 500`. It prints `gone`. `control-desktop file | cmp - .verify/lists-inbox.md` and `control-desktop file --tasks | cmp - .verify/lists-tasks.md` print nothing.
- **`upcoming-header`.** Action: with Upcoming showing, read the header and the sidebar. Result: the heading `Upcoming`, no date under it, the item `Upcoming` current and with no count. Handle: heading `Upcoming`; `[data-view="upcoming"]`; `[data-badge="upcoming"]`. Run `control-desktop wait --role heading --name "Upcoming"` and `control-desktop wait --selector '[data-view="upcoming"][aria-current="true"]'`. Each prints `found`. Run `control-desktop wait --selector '[data-head] p' --gone --timeout 500`. It prints `gone`. Run `control-desktop wait --selector '[data-badge="upcoming"]:empty'`. It prints `found`.
- **`upcoming-row-dates`.** Action: with Upcoming showing on the lists files, read the rows. Result: `Plan the trip` shows `Tomorrow`; `See the dentist` shows the weekday of the day five days ahead. Handle: `.pt-task__side` inside the row. Run `control-desktop snapshot --save upcoming-list`. Its list reads `Plan the trip`, `Tomorrow`; `See the dentist`, `Sat` on a run of Monday 2026-11-30. The wording of every case is checked by `tests/dates.test.ts`.
- **`upcoming-empty-state`.** Action: launch on the baseline file with no `Tasks.md` and click `Upcoming`. Result: a status region shows the bold line `Nothing coming up` and the line `Tasks planned for a later day show here.`. Files: `Inbox.md` unchanged; no `Tasks.md`. Handle: status region inside `[data-list]`. Run `control-desktop launch --inbox .verify/baseline.md`, then `control-desktop click --role button --name "Upcoming"`. Run `control-desktop wait --text "Nothing coming up"` and `control-desktop wait --text "Tasks planned for a later day show here."`. Each prints `found`. The snapshot has `Tasks.md: absent` and `write_tasks 0`.
- **`upcoming-add`.** Action: with Upcoming showing and a third row `Order the cake` for five days ahead already added, press `N`, type `Water the garden`, press Return. Then press `N`, type `Sharpen the saw when:someday`, press Return. Result: `Water the garden` is the second row, between `Plan the trip` and `See the dentist`; `Tasks.md` ends with `- [ ] Water the garden when:<tomorrow>`. `Sharpen the saw` is not a row; a toast reads `Added to Anytime: Sharpen the saw` with `Show`. `Inbox.md` is unchanged. Handle: textbox `Task`; `li[data-row]`. On the run of `today-add` in [View Today](./view-today.md), after its `Show` has opened Upcoming, run `control-desktop press n`, `control-desktop type "Water the garden"` and `control-desktop press Enter`. Run `control-desktop wait --selector '[data-list] li:nth-child(2)[data-row="0:Water the garden"]'`. It prints `found`. Run `control-desktop file --tasks | tail -1`. It prints `- [ ] Water the garden when:` and tomorrow's date. Run `control-desktop press n`, `control-desktop type "Sharpen the saw when:someday"` and `control-desktop press Enter`. Run `control-desktop wait --text "Added to Anytime: Sharpen the saw"`. It prints `found`.
- **`upcoming-plan-key`.** Action: with Upcoming showing, press `j` so `Plan the trip` has the keyboard, press `t`, then click `Undo`. Result: the row leaves Upcoming, its line in `Tasks.md` reads `- [ ] Plan the trip when:<today>`, the toast reads `Moved to Today: Plan the trip`, the sidebar reads `Today 4` and the keyboard is on `See the dentist`. After `Undo` the row is first again and `Tasks.md` is the lists Tasks file. Handle: the focused checkbox; button `Undo`. Run `control-desktop press j`, then `control-desktop press t`. It prints `pressed t with the keyboard in checkbox "Complete: Plan the trip"`. Run `control-desktop wait --text "Moved to Today: Plan the trip"` (`found`) and `control-desktop wait --role checkbox --name "Complete: Plan the trip" --gone --timeout 500` (`gone`). Run `control-desktop file --tasks | cmp - <(sed "s/Plan the trip when:$T/Plan the trip when:$D/" .verify/lists-tasks.md)`. It prints nothing and exits 0. The snapshot has `focus: checkbox "Complete: See the dentist"` and `button "Today 4"`. Run `control-desktop click --role button --name "Undo"`, then `control-desktop wait --selector '[data-list] li:nth-child(1)[data-row="0:Plan the trip"]'`. It prints `found`. `control-desktop file --tasks | cmp - .verify/lists-tasks.md` prints nothing.
- **`upcoming-complete-rename`.** Action: with Upcoming showing, click the checkbox `Complete: Plan the trip`. On a fresh reset, press `j`, press Return, replace the title with `Plan the holiday` and press Return. Result: the tick writes `- [x] Plan the trip when:<tomorrow> done:<today>` in `Tasks.md`; the sidebar still reads `Inbox 3` and `Today 3` and the Dock badge `6`. The rename changes only the words, as the task has no tag; the row `Plan the holiday` is first. `Inbox.md` is unchanged by both. Handle: checkbox `Complete: Plan the trip`; textbox `Rename: Plan the trip`. Run `control-desktop click --role checkbox --name "Complete: Plan the trip"`. Run `control-desktop file --tasks | cmp - <(sed "s/- \[ \] Plan the trip when:$T/- [x] Plan the trip when:$T done:$D/" .verify/lists-tasks.md)`. It prints nothing. The snapshot has `button "Inbox 3"`, `button "Today 3"`, `dock badge: 6`, `write_inbox 0` and `write_tasks 1`. Reset, click `Upcoming`, then run `control-desktop press j`, `control-desktop press Enter`, `control-desktop fill --role textbox --name "Rename: Plan the trip" --value "Plan the holiday"` and `control-desktop press Enter`. Run `control-desktop wait --selector '[data-list] li:nth-child(1)[data-row="0:Plan the holiday"]'`. It prints `found`. Run `control-desktop file --tasks | cmp - <(sed "s/Plan the trip/Plan the holiday/" .verify/lists-tasks.md)`. It prints nothing. `control-desktop file | cmp - .verify/lists-inbox.md` prints nothing.

## Gotchas

- Upcoming is the one list that is not in file order. Assert a row's place by its day, not by its line in `Tasks.md`.
- The rows are not grouped under day headings.
- Upcoming reads `Tasks.md` only. A line of `Inbox.md` with a later `when` is in the Inbox.
- The sidebar item has no count, so its accessible name is `Upcoming` at any number of tasks. The Dock badge does not count Upcoming tasks.
- A task planned for tomorrow moves to Today when the date changes. Write the recipe files again on the day of the run.
- A task with a later `when` and a `due` by today is in Today, not in Upcoming.
- `control-desktop reload` shows the Inbox. Click `Upcoming` again after it.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `upcoming-list` | never | | |
| `upcoming-header` | never | | |
| `upcoming-row-dates` | never | | |
| `upcoming-empty-state` | never | | |
| `upcoming-add` | 2026-11-30 | ad-hoc, commit not recorded | Upcoming's order with several days, the dark theme, the window in front |
| `upcoming-plan-key` | never | | |
| `upcoming-complete-rename` | never | | |
