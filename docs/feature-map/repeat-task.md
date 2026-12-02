# Repeat a task

A person presses `R` on a row to choose how its task comes back: every N days, weeks, months or years on a fixed schedule, optionally on named days (Mondays and Thursdays, the 1st, the last Friday, 25 May), or N days, weeks, months or years after it is done. The choice is written as the field `repeat:<rule>` on the task's line (`repeat:weekly`, `repeat:2w`, `repeat:after-10d`; docs/file-format.md 5.4). Ticking a repeating task closes it without its `repeat` and writes the next open copy directly under its lines, with a new id and its next `when` and `due` (docs/file-format.md 5.8). The copy shows in whichever list its dates put it in.

## Use cases

- As a person with a chore that comes back every week, I press `R`, pick `Weekly`, and each time I tick it the next one is planned a week later.
- As a person who waters plants 10 days after the last time, not on a calendar, I pick `after completion`, 10, days.
- As a person who ticked a weekly task three weeks late, the next copy is planned for the next weekly date after today, not for a day already past.
- As a person who ticked a repeating task by mistake, `Undo` reopens it with its `repeat` and removes the copy.
- As a person who goes to the gym on Mondays and Thursdays, I pick `weekly` and press `Mon` and `Thu`.
- As a person who pays rent on the 1st, I pick `monthly`, `Add a day`, `1st` `day`.
- As a person who edits the file by hand, I type `repeat:monthly` on a line, or in the new-task form, and the app treats it the same.

## Sub-features

- `repeat-open` opens the dialog `Repeat` on `R` (or `r`) when a row has the keyboard. Its heading is the task's title. The keyboard is on the menu `Repeat`, which offers `after completion`, `daily`, `weekly`, `monthly` and `yearly`. Under the task's title a panel shows the choice and the next dates. The dialog opens on the task's rule, or on every 1 week for a task that does not repeat.
- `repeat-schedule` with `daily`, `weekly`, `monthly` or `yearly`, the panel reads `Every [n] days` (or weeks, months, years) and `Next:` the task's `when` day and the three after it, or one interval from today and the three after that. `OK` writes `repeat:daily`, `weekly`, `monthly` or `yearly` for a count of 1, and `repeat:<n><d|w|m|y>` otherwise.
- `repeat-days` names the days a schedule lands on (docs/file-format.md 5.9). Weekly shows the toggles `Monday` to `Sunday` (shown as `Mon` to `Sun`); pressed ones write `repeat:weekly@mon,thu`. Monthly shows `Add a day`, which adds a line "on the [Which day] [Day]": `1st` to `31st` or `last`, then `day` or a weekday, which limits Which day to `1st` to `4th` and `last`. Each line has a remove button; two lines write `repeat:monthly@1,lastfri`. Yearly allows one line with a `Month` menu: `repeat:yearly@may-25`. With no day named the rule has no `@`. `OK` also moves a `when` that is not on a named day to the first one on or after it, and `due` by as many days; `Undo` puts both back. The row reads `Weekly on Mon, Thu`, `Monthly on the 1st, last Fri` or `Yearly on 25 May`.
- `repeat-after` with `after completion`, the panel reads `Wait [n] [days] after completion`, with a unit menu, and `Next: <date>, if done today`. `OK` writes `repeat:after-<n><d|w|m|y>`.
- `repeat-saved` closes the dialog on `OK`, puts the keyboard back on the row, writes the field in place if the line has a `repeat` or after its last token that is not an id, and shows the toast `Repeats weekly: <title>` (or `Repeats every 3 months`, `Repeats 10 days after done`) with `Undo`. A count that is not a whole number from 1 to 999 keeps the dialog open with `Enter a whole number from 1 to 999.` and writes nothing.
- `repeat-remove` removes the `repeat` field on `Don't repeat`, which shows only for a task that repeats. The toast reads `Stopped repeating: <title>`.
- `repeat-cancel` closes the dialog on `Cancel`, Escape or a click on the backdrop and writes nothing.
- `repeat-row` shows the rule under the title in words (`Weekly`, `Every 2 weeks`, `10 days after done`) with the repeat icon.
- `repeat-complete` writes, on a tick, the closed line without `repeat` and the open copy under it, with checklist items opened and notes kept. `Undo` reopens the line, puts `repeat` back and removes the copy.

## How to get to it (user POV)

- Move the keyboard to a row with `j`, `k` or the arrows, then press `R`. `R` has no button.
- Click `Undo` on the toast `Repeats …: <title>`, `Stopped repeating: <title>` or `Completed: <title>`.
- Type `repeat:<rule>` in a title in the new-task form, or in the file.

## Driving it with control-desktop

Preconditions:

- Set the dates once per shell: `D="$(date +%F)"; W="$(date -v+7d +%F)"`.
- Write the Tasks file: `printf -- "# Tasks\n\n- [ ] Call the tiler when:$D #call\n- [ ] Sort the shed\n" > .verify/repeat-tasks.md`.
- Launch with `control-desktop launch --tasks .verify/repeat-tasks.md`, then `control-desktop click --selector '[data-view="today"]'`.
- Every proof in this section is from the page tier, run on 2026-12-01. The `<dialog>` and the `R` key in WKWebView are real window only: follow the checking-desktop-app skill.

- **`repeat-schedule`.** Action: press `j`, press `r`, click `OK`. Result: `Tasks.md` line reads `- [ ] Call the tiler when:<today> #call repeat:weekly`, the row shows `Weekly`, the toast reads `Repeats weekly: Call the tiler`. Run `control-desktop press j`, `control-desktop press r`, then `control-desktop wait --role dialog --name "Repeat"` (`found`). Run `control-desktop click --role button --name "OK"`. Run `control-desktop wait --text "Repeats weekly: Call the tiler"` (`found`). Run `control-desktop file --tasks | cmp - <(sed "s/#call/#call repeat:weekly/" .verify/repeat-tasks.md)`. It prints nothing.
- **`repeat-complete`.** Action: after `repeat-schedule`, click `Complete: Call the tiler`, then `Undo`. Result: after the tick `Tasks.md` has `- [x] Call the tiler when:<today> #call done:<today>` and under it `- [ ] Call the tiler when:<a week from today> #call repeat:weekly ^<id>`; Today shows `Today` with no row and Upcoming lists the copy. After `Undo`, `Tasks.md` is as after `repeat-schedule`. Run `control-desktop click --role checkbox --name "Complete: Call the tiler"`, then `control-desktop file --tasks | grep -cE "^- \[ \] Call the tiler when:$W #call repeat:weekly \^[a-z0-9]{6}$"`. It prints `1`. Run `control-desktop click --role button --name "Undo"`, then `control-desktop file --tasks | cmp - <(sed "s/#call/#call repeat:weekly/" .verify/repeat-tasks.md)`. It prints nothing.

The page tests `R on a row opens the repeat choices, a choice writes repeat to the task, and Undo takes it back` and `ticking a repeating task writes its next copy under it, which shows in its list, and Undo removes the copy` in `tests/desktop-app.test.mjs` cover every 3 months, after completion, a bad count, `Don't repeat` and `Cancel`. `control-desktop` cannot pick a menu item by arrow keys, because macOS Chrome opens the menu on them; typing the item's first letter on the focused menu works (`control-desktop press a` picks `after completion`). The dates of the next copy are covered by `tests/dates.test.ts`.

## Gotchas

- A repeating task in the Inbox writes its copy in `Inbox.md`, so the copy shows in the Inbox at once, whatever its `when`.
- The copy's id is random. Check it with `grep -E`, as above.
- Ticking a task late on a fixed schedule skips the missed dates: the copy's `when` is the first date on the schedule after today.
- Only the open copy carries `repeat`. Editing the closed line's fields changes nothing about the series.
- `Undo` within 5 s of `Repeats …` matches two buttons. Click the newer one with `--nth 2`, or wait for the first toast to leave.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `repeat-open` | never | | |
| `repeat-schedule` | never | | |
| `repeat-days` | never | | |
| `repeat-after` | never | | |
| `repeat-saved` | never | | |
| `repeat-remove` | never | | |
| `repeat-cancel` | never | | |
| `repeat-row` | never | | |
| `repeat-complete` | never | | |
