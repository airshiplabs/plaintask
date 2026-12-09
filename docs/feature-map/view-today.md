# View Today

Today is the open tasks of `Tasks.md` planned (`when`, a date or date-time) for today or earlier, or due today or earlier, in file order. A line of `Inbox.md` is never in Today, whatever its dates. Entry points: the sidebar item `Today` (or Tab to it and Return or Space), Command-2 ([Keyboard navigation](./keyboard-navigation.md)), `T` on a focused Inbox row to move a task here, `T` on a Today row, and `N` or `New task` while Today shows. `T` has no button.

## Sub-features

- `today-list` — the open `Tasks.md` tasks for today or earlier, or due by today whatever their `when`; a later `when` is Upcoming, `when:someday` or none is Anytime. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"; folder.test.ts "a Tasks.md task is in Today, Upcoming or Anytime by its when and due"; dates.test.ts "a task is in Today when it is planned for today or earlier"
- `today-header` — the heading `Today` with the date (`Mon 30 Nov`) beside it on the same line, and `New task`. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `today-empty-state` — `All clear for today` and `Nothing left on Today. Enjoy the evening.`; a folder with no `Tasks.md` gets none until a task goes into it. Covered by: desktop-app.test.mjs "each list with nothing in it shows its own empty state"
- `today-sidebar-count` — the sidebar item `Today` counts Today's tasks, whichever list shows, blank at zero; the Dock badge is Inbox plus Today; Upcoming and Anytime carry no count. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `today-select` — a click on a sidebar item shows that view and makes it current; an open new-task form closes; nothing is read or written. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"; desktop-app.test.mjs "each list with nothing in it shows its own empty state"
- `today-move-from-inbox` — `T` or `t` on an Inbox row moves its line and indented lines to the end of `Tasks.md` with `when:<today>` (replacing any `when`) and a ` ^xxxxxx` id unless it has one; `Tasks.md` is saved first; toast `Moved to Today: <title>`; the keyboard goes to the row that took its place. `Undo` puts the lines back with their old `when`; the id stays. A failed second save puts `Tasks.md` back. Covered by: desktop-app.test.mjs "T on an Inbox row moves its lines to the end of Tasks.md"; desktop-app.test.mjs "a move whose second save fails puts the first file back"
- `today-add` — a task added from Today is `- [ ] <title> when:<today>` at the end of `Tasks.md`, the last row; a typed `when:` wins, and a task that lands in another view gets the move toast (`Moved to Upcoming · Fri, Dec 12: <title>` or `Moved to Anytime: <title>`) with `Show`. A `when` that leaves it in Today shows no toast. Covered by: desktop-app.test.mjs "a task is added to the file of the list that shows"; desktop-app.test.mjs "a task created with a when leaves for the list that day belongs to"
- `today-plan-key` — `T` on a Today row planned for today or earlier removes its `when` (`Moved to Anytime: <title>`, or `Plan removed: <title>` when it is also due and stays); on a row in Today by `due` alone it writes `when:<today>` (`Planned for today: <title>`). Each has `Undo`; only `Tasks.md` is written. Covered by: desktop-app.test.mjs "T in Today takes a plan away"
- `today-complete` — a tick in Today writes `x` and `done:<today>` in `Tasks.md`, drops the Today count and the Dock badge, leaves the Inbox count; `Undo` restores the file. Covered by: desktop-app.test.mjs "ticking a task in Today completes it in Tasks.md"
- `today-row-dates` — a Today row shows its tags and its due date, not its `when`. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `today-new-day` — when the date changes the views, the header date and the counts are drawn for the new day: about a second after midnight, and on window focus. Covered by: desktop-app.test.mjs "when the day changes, the lists are drawn for the new day" (the focus path; the redraw at midnight without a focus change has no test, and `control-desktop` cannot change the page's date)

## Gotchas

- A row moved by `T` leaves its list at once, with no fold.
- `T` on a task with a later `when` or `when:someday` replaces that value with today; `Undo` gives it back for 5 s, then it is gone from the file. A due date has no key.
- A task with `when` at a time later today (`when:<today>T23:00`) is in Today all day; the time is not shown on a Today row.
- With a notice in place of the list (`Your task folder cannot be found`), a click on `Today` changes the heading and the notice stays; both sidebar counts are blank.
- No control moves a task from `Tasks.md` back to `Inbox.md` except `Undo` on the move's own toast.
- A `Tasks.md` that alone cannot be read shows `Could not open Tasks.md`; only the page test "a Tasks.md that cannot be read says so by name" shows it, because `control-desktop fail read` fails both files.
