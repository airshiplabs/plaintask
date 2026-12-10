# Set a task's dates

A person sets a task's `when` (the plan) and `due` with a day picker: `Today`, then a month of days. It opens from `When…` or `Due…` in a row's [menu](./task-menu.md), or from the When or Due chip or icon on the task's [card](./task-card.md); both open the card with the picker under its chip or icon. A picked day writes `when:<day>` or `due:<day>` (`docs/file-format.md` 5.5). Replacing or clearing a day the task already has asks first ([Open a task's card](./task-card.md)); a day on a task that had none does not. A chip's × removes the field, after that same question when the field had a value. A `when` on an Inbox task moves its lines to the end of `Tasks.md` with an id, as `T` does (`docs/file-format.md` 6.1); a `due` alone leaves it in the Inbox. Every change has `Undo`. On a phone the card is the only way. Agents: `plaintask when`, `plaintask due`, and the MCP tool `plan` (`when`, `due`).

## Sub-features

- `dates-open` — `When…` or `Due…` in an open task's menu opens its card with that picker, the keyboard on the task's day or on today. Trash rows offer neither. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker"
- `dates-when` — a picked `When` day writes `when:<day>`; an Inbox task moves to `Tasks.md`. When the task leaves the view on screen the toast is `Moved to Upcoming · Fri, Dec 12: <title>` (that day, with the year when it is not this one), or `Moved to Today: <title>`, or `Moved to Anytime: <title>`, with `Undo`. A `when` that leaves the task in the list on screen shows no toast. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox"; desktop-app.test.mjs "changing when to a later day names Upcoming and that day, and changing it to today shows nothing"
- `dates-due` — a picked `Due` day writes `due:<day>` and leaves an Inbox task in `Inbox.md`; toast `Due <short date>: <title>`, or `Moved to Today: <title>` when it puts a `Tasks.md` task in Today. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox, a Due day leaves it"
- `dates-clear` — a chip's × removes its field. Clearing `when` asks `Change When from <day> to none and move to Anytime?` when that takes the task to Anytime, and toasts `Moved to Anytime: <title>` (or Upcoming, with the day) when the task leaves the list, and nothing when it stays. Clearing `due` toasts `Due date removed: <title>` when it stays, or the same move toast when the due date was what kept it in the list. Covered by: desktop-app.test.mjs "a chip's × removes its field, and the card closes"; desktop-app.test.mjs "clearing a When that takes the task to Anytime says so in the question and the toast"
- `dates-undo` — `Undo` puts the old `when` and `due` back and a moved Inbox task back in its place; its id stays. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker"
- `dates-cancel` — Escape closes the picker and writes nothing; a second Escape closes the card. Covered by: desktop-app.test.mjs "the day picker moves by arrow keys, and Escape closes it back to its button and then closes the card"

Drive recipe (page tier): `click --text "Buy milk" --right`; `menu "When…"`; `press ArrowRight`; `press Enter`; `file --tasks` prints `- [ ] Buy milk when:<tomorrow> ^<id>`. For `Due…`, the same with `menu "Due…"`; `file` then shows `due:<tomorrow>` in `Inbox.md`.

## Gotchas

- The native menu is drawn only in the real window; the page tier picks a choice with `menu`.
- A `when` moves an Inbox row out of the list on screen: look for it in the list the toast names.
- Picking the day the task already has writes nothing.
