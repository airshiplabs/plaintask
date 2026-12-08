# Open a task's card

Return on a focused row, a double-click on a row, or a tap on a task on a phone opens the task's card in its row. Its title is the rename field ([Rename a task](./rename-task.md)). Under it: a chip for each of `when`, due day and repeat the task has, and an icon for each it has not. A When or Due chip or icon opens a day picker (`Today`, then a month); a day picked writes the field ([Set a task's dates](./set-dates.md)); `When…` and `Due…` in a row's [menu](./task-menu.md) open the card with that picker open. Repeat opens the dialog `R` opens. While the card is open the row's own tags, repeat label and dates are hidden. The card shows no key hints. Agents do the same with `plaintask rename`, `when`, `due`, `repeat` and the MCP tool `change_task`; `plaintask list` and `list_tasks` show the fields.

The card grows out of the row it came from, in about 240ms, and the rows around it slide to make room. The title, then When, Due day and Repeat, fade and rise in one after another. The open card lifts on a soft shadow and the other rows dim. Escape, Return or a click outside folds it back into the row in about 160ms. With reduced motion the card appears and disappears at once. The same motion runs in the mobile app, which draws this page.

## Sub-features

- `card-open-return` — Return on a focused row opens the card with the title selected. Covered by: desktop-app.test.mjs "the card's Repeat opens the Repeat dialog for the task, and Return on a row opens the card"
- `card-open-double-click` — a double-click on a row opens it. Covered by: desktop-app.test.mjs "a double-click opens the task's card"; desktop-app.test.mjs "a double-click on a task row opens its edit view"
- `card-open-tap` — a tap on a task in the mobile app opens it; a tap on the checkbox still completes. Covered by: mobile-app.test.mjs "a tap on a task opens its card"; mobile-app.test.mjs "a tap on a task's When icon opens a day picker that fits the screen"
- `card-motion` — the card grows out of its row (about 240ms) and closes back into it (about 160ms); the title, When, Due day and Repeat follow a step apart; reduced motion shows the card at once. Covered by: desktop-app.test.mjs "the card grows out of its row and closes back into it"
- `card-chips` — chips word the fields as the row does (`When: Tomorrow`, `Due soon · Tomorrow` with `warn`, `Repeat: Every 2 weeks`); each × (`Remove plan`, `Remove due day`, `Stop repeating`) shows on hover or focus, always on touch. Covered by: desktop-app.test.mjs "a double-click opens the task's card"
- `card-tools` — an icon at the end for each field the task has not: `When`, `Due day`, `Repeat`. Covered by: desktop-app.test.mjs "the card's Repeat opens the Repeat dialog for the task"
- `card-picker` — opens under its chip, over the page, reading `When` or `Due`, `Today`, then the month of the task's day or today; arrows move a day or week, PageUp/PageDown a month; Escape closes it back to its chip; a press outside closes it (the card stays when the press is on the card); page keys do nothing in it. Covered by: desktop-app.test.mjs "the day picker moves by arrow keys"; picker.test.ts "days and months step across the ends of months and years"
- `card-pick-day` — the day picked writes `when:<day>` or `due:<day>`. A `when` that moves the task out of the list on screen toasts where it went, with the day when that list is Upcoming, and `Undo`; a `when` that leaves it there shows no toast. A `due` toasts as in [Set a task's dates](./set-dates.md). `Today` on an Inbox task moves it to Today as `T` does. The day the task already has writes nothing. Covered by: desktop-app.test.mjs "the card's When opens a day picker on today"; desktop-app.test.mjs "Today in the picker moves an Inbox task to Today"; desktop-app.test.mjs "changing when to a later day names Upcoming and that day, and changing it to today shows nothing"
- `card-clear` — × removes the field, with a toast and Undo. Covered by: desktop-app.test.mjs "a chip's × removes its field"
- `card-repeat` — Repeat opens the Repeat dialog headed with the task's title. Covered by: desktop-app.test.mjs "the card's Repeat opens the Repeat dialog for the task"
- `card-acts-saves-title` — a day, an × or Repeat saves a changed title first; a blank title keeps the card open and invalid and nothing else happens. Covered by: desktop-app.test.mjs "the card's When opens a day picker on today; a day picked there saves a changed title first"
- `card-close-escape` — Escape from the field or a chip closes the card and writes nothing. Covered by: desktop-app.test.mjs "a double-click opens the task's card"; desktop-app.test.mjs "the day picker moves by arrow keys, and Escape closes it back"
- `card-close-outside` — the keyboard or a click leaving the card (the picker included) closes it, saving a changed title. Covered by: desktop-app.test.mjs "clicking away from the field saves a changed title"; desktop-app.test.mjs "a saved title that draws the row the same"
- `card-no-trash` — the card does not open in Trash. Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"

## Gotchas

- A click outside the open card only closes it. The row gets shorter, so a click aimed at a row below lands elsewhere and does not tick it: click again. During the close the rows are still sliding, for about 160ms, and a click in that time lands on the card's row.
- The open card's shadow paints over the next row. The fold wrapper clips every other row.
- WebKit gives a clicked button no focus, so the card and the picker keep the keyboard where it was while one of their buttons is pressed.
- The picker is drawn over the page, not in the row, because the row's fold wrapper clips overflow; it closes when the page scrolls or the window resizes.
- `click --role button --name "Today"` matches the sidebar item too at a zero Today count: add `--nth 2` for the picker's.
- The chips and the picker are the design system's `Chip` and `DayPicker` (`Plaintask.Chip`, `Plaintask.DayPicker`).
