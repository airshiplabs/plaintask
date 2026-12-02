# Repeat a task

A person presses `R` on a row to choose how its task comes back: every N days, weeks, months or years on a fixed schedule, optionally on named days (Mondays and Thursdays, the 1st, the last Friday, 25 May), or N days, weeks, months or years after it is done. A rule may end on a date or after a number of times. The choice is written as the field `repeat:<rule>` on the task's line (`repeat:weekly`, `repeat:2w`, `repeat:after-10d`, `repeat:daily/5x`; docs/file-format.md 5.4, 5.10). Ticking a repeating task closes it without its `repeat` and writes the next open copy directly under its lines, with a new id and its next `when` and `due` (docs/file-format.md 5.8). The copy shows in whichever list its dates put it in.

## Use cases

- As a person with a chore that comes back every week, I press `R`, pick `Weekly`, and each time I tick it the next one is planned a week later.
- As a person who waters plants 10 days after the last time, not on a calendar, I pick `after completion`, 10, days.
- As a person who ticked a weekly task three weeks late, the next copy is planned for the next weekly date after today, not for a day already past.
- As a person who ticked a repeating task by mistake, `Undo` reopens it with its `repeat` and removes the copy.
- As a person who goes to the gym on Mondays and Thursdays, I pick `weekly` and press `Mon` and `Thu`.
- As a person who pays rent on the 1st, I pick `monthly`, `Add a day`, `1st` `day`.
- As a person with a 5-day course of pills, I pick `daily`, `Ends` `after`, 5 `times`, and the fifth tick writes no copy.
- As a person with physio until the end of June, I pick `weekly`, `Ends` `on date`, 30 June, and no copy is planned after that day.
- As a person who edits the file by hand, I type `repeat:monthly` on a line, or in the new-task form, and the app treats it the same.

## Sub-features

- `repeat-open` opens the dialog `Repeat` on `R` (or `r`) when a row has the keyboard. The dialog stays inside the window at every size the app allows. Its heading is the task's title. The keyboard is on the menu `Repeat`, which offers `after completion`, `daily`, `weekly`, `monthly` and `yearly`. Under the task's title a panel shows the choice and the next dates. The dialog opens on the task's rule, or on every 1 week for a task that does not repeat.
- `repeat-schedule` with `daily`, `weekly`, `monthly` or `yearly`, the panel reads `Every [n] days` (or weeks, months, years) and `Next:` the task's `when` day and the three after it, or one interval from today and the three after that. `OK` writes `repeat:daily`, `weekly`, `monthly` or `yearly` for a count of 1, and `repeat:<n><d|w|m|y>` otherwise.
- `repeat-days` names the days a schedule lands on (docs/file-format.md 5.9). Weekly shows the toggles `Monday` to `Sunday` (shown as `Mon` to `Sun`); pressed ones write `repeat:weekly@mon,thu`. Monthly shows `Add a day`, which adds a line "on the [Which day] [Day]": `1st` to `31st` or `last`, then `day` or a weekday, which limits Which day to `1st` to `4th` and `last`. Each line has a remove button; two lines write `repeat:monthly@1,lastfri`. Yearly allows one line with a `Month` menu: `repeat:yearly@may-25`. With no day named the rule has no `@`. `OK` also moves a `when` that is not on a named day to the first one on or after it, and `due` by as many days; `Undo` puts both back. The row reads `Weekly on Mon, Thu`, `Monthly on the 1st, last Fri` or `Yearly on 25 May`.
- `repeat-ends` gives any rule an end with the menu `Ends`: `never`, `on date` or `after` (docs/file-format.md 5.10). `on date` shows the date field `Last day` and writes `repeat:weekly/until-2027-06-30`. `after` shows the field `Times` and the word `times`, and writes `repeat:daily/5x`: 5 times, the task itself included. `Next:` shows no date past the end, has no `…` when no more follow, and reads `none: this is the last time` when no copy will be written. The dialog opens on the end the task has. An empty `Last day` keeps the dialog open with `Enter the last day it repeats.`; `Times` that is not a whole number from 1 to 999 keeps it open with `Enter a whole number from 1 to 999.`. The message goes once the dialog holds a whole rule again. The row reads `Weekly until 30 Jun 2027` or `Daily, 5 times left`, and the toast `Repeats daily, 5 times left: <title>`.
- `repeat-after` with `after completion`, the panel reads `Wait [n] [days] after completion`, with a unit menu, and `Next: <date>, if done today`. `OK` writes `repeat:after-<n><d|w|m|y>`.
- `repeat-saved` closes the dialog on `OK`, puts the keyboard back on the row, writes the field in place if the line has a `repeat` or after its last token that is not an id, and shows the toast `Repeats weekly: <title>` (or `Repeats every 3 months`, `Repeats 10 days after done`) with `Undo`. A count that is not a whole number from 1 to 999 keeps the dialog open with `Enter a whole number from 1 to 999.` and writes nothing.
- `repeat-remove` removes the `repeat` field on `Don't repeat`, which shows only for a task that repeats. The toast reads `Stopped repeating: <title>`.
- `repeat-cancel` closes the dialog on `Cancel`, Escape or a click on the backdrop and writes nothing.
- `repeat-row` shows the rule under the title in words (`Weekly`, `Every 2 weeks`, `10 days after done`) with the repeat icon.
- `repeat-complete` writes, on a tick, the closed line without `repeat` and the open copy under it, with checklist items opened and notes kept. `Undo` reopens the line, puts `repeat` back and removes the copy. The copy of an `<n>x` rule carries one fewer (`daily/4x`). A tick on a rule that has ended, the `1x` task or one whose copy would be planned after the end date, closes the line without `repeat` and writes no copy; `Undo` reopens it with its rule.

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
- **`repeat-ends`.** Action: press `j`, press `r`, press Tab nine times to reach `Ends` (past `Count` and the seven weekday toggles), press `a`, press Tab, type `2`, click `OK`; tick the task; open Upcoming and tick its copy. Result: `Tasks.md` line reads `- [ ] Call the tiler when:<today> #call repeat:weekly/2x` and the toast reads `Repeats weekly, 2 times left: Call the tiler`; the first tick writes the copy `- [ ] Call the tiler when:<a week from today> #call repeat:weekly/1x ^<id>`; the second tick writes no copy. Run `control-desktop press j`, `control-desktop press r`, `control-desktop wait --role dialog --name "Repeat"` (`found`), `control-desktop press Tab` nine times (the last prints `in button "Sunday"`), `control-desktop press a` (`in combobox "Ends"`), `control-desktop press Tab`, `control-desktop type 2` (`in textbox "Times"`), `control-desktop click --role button --name "OK"`. Run `control-desktop wait --text "Repeats weekly, 2 times left: Call the tiler"` (`found`). Run `control-desktop file --tasks | cmp - <(sed "s/#call/#call repeat:weekly\/2x/" .verify/repeat-tasks.md)`. It prints nothing. Run `control-desktop click --role checkbox --name "Complete: Call the tiler"`, `control-desktop wait --role checkbox --name "Complete: Call the tiler" --gone`, then `control-desktop file --tasks | grep -cE "^- \[ \] Call the tiler when:$W #call repeat:weekly/1x \^[a-z0-9]{6}$"`. It prints `1`. Run `control-desktop click --selector '[data-view="upcoming"]'`, the same click and wait, then `control-desktop file --tasks | grep -c "^- \[ \] Call the tiler"`. It prints `0`. For `on date`, press `o` in place of `a`, press Tab and type the date's digits, month first (`06302027`): the line reads `repeat:weekly/until-2027-06-30`. Run on the page tier on 2026-12-02.

The page tests `R on a row opens the repeat choices, a choice writes repeat to the task, and Undo takes it back` and `ticking a repeating task writes its next copy under it, which shows in its list, and Undo removes the copy` in `tests/desktop-app.test.mjs` cover every 3 months, after completion, a bad count, `Don't repeat` and `Cancel`. `the repeat dialog ends a rule on a date or after a number of times, and opens on the end a task has` and `ticking a repeating task on its last time closes it with no copy, and Undo puts its rule back` cover `repeat-ends`. `in the smallest window the app allows, the repeat dialog stays inside the window and OK can be clicked` covers the window's size. `control-desktop` cannot pick a menu item by arrow keys, because macOS Chrome opens the menu on them; typing the item's first letter on the focused menu works (`control-desktop press a` picks `after completion`). The dates of the next copy are covered by `tests/dates.test.ts`.

## Gotchas

- A repeating task in the Inbox writes its copy in `Inbox.md`, so the copy shows in the Inbox at once, whatever its `when`.
- The copy's id is random. Check it with `grep -E`, as above.
- Ticking a task late on a fixed schedule skips the missed dates: the copy's `when` is the first date on the schedule after today.
- The number in `<n>x` is the times left, not the times set: after two ticks of `daily/5x` the open copy reads `daily/3x` and its row `Daily, 3 times left`.
- An end date is compared with the copy's `when`, so ticking late can end a rule early: the copy that would be planned after the date is not written.
- The dialog starts 96px from the top in a window 620px tall or more, and moves up as the window gets shorter, to 16px from the top. It is never taller than the window: when its lines do not fit, they scroll inside it and `Cancel` and `OK` stay at its bottom edge. In the smallest window, 640 by 400, `daily` and `after completion` fit whole and `weekly` and `monthly` scroll.
- Only the open copy carries `repeat`. Editing the closed line's fields changes nothing about the series.
- `Undo` within 5 s of `Repeats …` matches two buttons. Click the newer one with `--nth 2`, or wait for the first toast to leave.

## Seen in the built app's window

Sub-features seen working in the built, sandboxed app (the `checking-desktop-app` skill), with the date of the newest check. A sub-feature not listed has not been checked there.

| Sub-feature | Last seen |
| --- | --- |
| `repeat-open` | 2026-12-02 |
| `repeat-ends` | 2026-12-02 |
| `repeat-saved` | 2026-12-02 |
| `repeat-complete` | 2026-12-02 |

What each check saw:

- `repeat-open` (2026-12-02): `R` on a focused row opened the dialog, headed with the task's title, on the task's rule.
- `repeat-ends` (2026-12-02): the dialog opened on `after` `2` `times` for `repeat:daily/2x` and on `on date` `06/30/2027` for `repeat:weekly/until-2027-06-30`. `3` typed in `Times`, then `OK`, wrote `repeat:daily/3x`. The date field drew, took digit keys in its month, and `OK` wrote the date it showed (`repeat:weekly/until-2027-12-30`). The rows read `Daily, 3 times left`, `Daily, 1 time left` and `Weekly until 30 Dec 2027`. With the window in front: `on date` picked from the `Ends` pop-up showed the empty date field, `OK` kept the dialog open with `Enter the last day it repeats.`, a day picked in the field's calendar and `OK` wrote `repeat:weekly/until-2026-12-16`; `after` with no number kept the dialog open with `Enter a whole number from 1 to 999.`; `never` and `OK` wrote `repeat:weekly`. In a build whose window is set to the dark theme (`"theme": "Dark"` passed to the build with `--config`; the app has no theme switch of its own and follows the system): the rows, the dialog on `after` `2` `times` and on `on date` `06/30/2027`, and the error message for `Times` drew in the dark colours, with no light field or unreadable text.
- `repeat-saved` (2026-12-02): `Times` holding `2x`, then `OK`, kept the dialog open with `Enter a whole number from 1 to 999.` and the field marked; `23` in the field took the message and the mark away.
- `repeat-open` in a build whose window is 640 by 400 (2026-12-02): the dialog was as wide as in the 880px window with every line on one row, and sat inside the window, 16px from its top, with `Cancel` and `OK` in view. Its lines scrolled under the buttons for `weekly` and for `monthly` with two `on the` lines. `3` typed in `Times`, then a click on `OK`, wrote `repeat:weekly/3x`. A dialog opened for a second task after the first was scrolled started at its top.
- `repeat-open` with the window dragged shorter, 880 wide (2026-12-02). At 560px tall the dialog started 36px from the top; `weekly` showed whole, and `monthly` with four `on the` lines scrolled under `Cancel` and `OK`. At 500px it started 16px from the top; `weekly` showed whole and `monthly` with two lines scrolled. At 440px `weekly` showed whole, `monthly` with four lines scrolled, and `4` typed in `Times`, then a click on `OK`, wrote `repeat:weekly/4x`. The buttons were in view at each height.
- `repeat-complete` (2026-12-02): a tick on `repeat:daily/3x` wrote the copy with `repeat:daily/2x` for the next day, and a tick on `repeat:daily/1x` closed the line and wrote no copy. `Undo` on the toast, with each change to the file recorded: for `repeat:weekly/2x` the file held the ticked line and its `repeat:weekly/1x` copy, then its bytes from before the tick; for `repeat:daily/1x` it held the ticked line and no copy, then its bytes from before the tick.
