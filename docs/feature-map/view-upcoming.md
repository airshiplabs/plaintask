# View Upcoming

Upcoming is the open tasks of `Tasks.md` planned (`when`, a date or date-time) for a day after today and not due by today, in order of day, earliest first; two tasks of one day keep their file order. It is the one list not in file order. Its rows sit under headings: one per day for the next seven days, then one per month for twelve months, then one per year. Entry points: the sidebar item `Upcoming`, Command-3, `Show` on a toast that moved a task here, `N` while it shows, and `T`, Space or Return on a focused row.

## Sub-features

- `upcoming-list` — open `Tasks.md` tasks with a later `when`, by day; a `due` by today puts a task in Today instead; no `Inbox.md` line is listed. Covered by: folder.test.ts "Upcoming is in order of day, the other lists in file order"; desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `upcoming-header` — the heading `Upcoming` with no date, `New task`, and a sidebar item with no count. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `upcoming-headings` — a heading over the first row of each group: `Tomorrow` or the weekday with its date (`Saturday 12 Dec`) for the next seven days, then the month (`December`, `January 2027`) for twelve months, then the year (`2028`, or `Later in 2027` for the rest of a year whose first months have their own headings). Only a group with a task has a heading. Covered by: dates.test.ts "an Upcoming day sits under its day for a week"; desktop-app.test.mjs "Upcoming shows one heading per day for a week"
- `upcoming-row-dates` — a row under a day heading shows no day unless it has a time; any other row shows its day: `Tomorrow`, a weekday within a week, then a short date; a time follows the day and a due date follows it. Covered by: dates.test.ts "a when reads as a day relative to today within a week"
- `upcoming-empty-state` — `Nothing coming up` and `Tasks planned for a later day show here.` Covered by: desktop-app.test.mjs "each list with nothing in it shows its own empty state"
- `upcoming-add` — a task added from Upcoming is `- [ ] <title> when:<tomorrow>` at the end of `Tasks.md`, shown in its place by day; a typed `when:` wins. `when:tomorrow`, `when:today` and a weekday (`mon` or `monday`) are that day and are not left in the title. A `when:` this writer does not know stays in the title, and the task is still planned for tomorrow. Another later day stays, with no toast. A task that lands elsewhere gets the move toast (`Moved to Today` or `Moved to Anytime`) with `Show`. Covered by: desktop-app.test.mjs "a task is added to the file of the list that shows"; desktop-app.test.mjs "a task created with a when leaves for the list that day belongs to"; desktop-app.test.mjs "a when word is taken out of a new task's name"
- `upcoming-plan-key` — `T` or `t` writes `when:<today>` in place; the row leaves, toast `Moved to Today`, keyboard to the row that took its place; `Undo` writes the old `when` back; only `Tasks.md` is written. Covered by: desktop-app.test.mjs "T in Today takes a plan away, T in Upcoming and Anytime plans for today"
- `upcoming-complete-rename` — ticks and renames save in `Tasks.md` as in the Inbox; a tick changes neither sidebar count nor the Dock badge. Covered by: desktop-app.test.mjs "renaming a task keeps its dates and tags, in the file its list is read from"; folder.test.ts "complete, reopen and rename change one task of one file"

## Gotchas

- Assert a row's place by its day, not by its line in `Tasks.md`.
- A task planned for tomorrow moves to Today when the date changes.
