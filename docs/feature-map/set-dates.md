# Set a task's dates

A person sets a task's `when` (the plan) and `due` with a day picker: `Today`, then a month of days. It opens from `When…` or `Due…` in a row's [menu](./task-menu.md), or from the When or Due chip or icon on the task's [card](./task-card.md); both open the card with the picker under its chip or icon. A picked day writes `when:<day>` or `due:<day>` (`docs/file-format.md` 5.5); a chip's × removes the field. A `when` on an Inbox task moves its lines to the end of `Tasks.md` with an id, as `T` does (`docs/file-format.md` 6.1); a `due` alone leaves it in the Inbox. Every change has `Undo`. On a phone the card is the only way. Agents: `plaintask when`, `plaintask due`, and the MCP tool `change_task` (`when`, `due`).

## Sub-features

- `dates-open` — `When…` or `Due…` in an open task's menu opens its card with that picker, the keyboard on the task's day or on today. Trash rows offer neither. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker"
- `dates-when` — a picked `When` day writes `when:<day>`; an Inbox task moves to `Tasks.md` with toast `Moved to Upcoming: <title>` (or Today, Anytime); a task that stays gets `Planned for <short date>: <title>`. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox"
- `dates-due` — a picked `Due` day writes `due:<day>` and leaves an Inbox task in `Inbox.md`; toast `Due <short date>: <title>`, or `Moved to Today: <title>` when it puts a `Tasks.md` task in Today. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox, a Due day leaves it"
- `dates-clear` — a chip's × removes its field; toast `Plan removed: <title>`, `Due date removed: <title>`, or `Moved to Anytime: <title>` when the task leaves its list. Covered by: desktop-app.test.mjs "a chip's × removes its field, and the card closes"
- `dates-undo` — `Undo` puts the old `when` and `due` back and a moved Inbox task back in its place; its id stays. Covered by: desktop-app.test.mjs "When… and Due… in a row's menu open the task's card with that day picker"
- `dates-cancel` — Escape closes the picker and writes nothing; a second Escape closes the card. Covered by: desktop-app.test.mjs "the day picker moves by arrow keys, and Escape closes it back to its button and then closes the card"

Drive recipe (page tier): `click --text "Buy milk" --right`; `menu "When…"`; `press ArrowRight`; `press Enter`; `file --tasks` prints `- [ ] Buy milk when:<tomorrow> ^<id>`. For `Due…`, the same with `menu "Due…"`; `file` then shows `due:<tomorrow>` in `Inbox.md`.

## Gotchas

- The native menu is drawn only in the real window; the page tier picks a choice with `menu`.
- A `when` moves an Inbox row out of the list on screen: look for it in the list the toast names.
- Picking the day the task already has writes nothing.
