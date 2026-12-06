# Set a task's dates

A person sets a task's `when`, the day they plan to do it, and its `due`, the day it must be done by, with a day picker: `Today`, then a month of days. The picker opens from `When…` or `Due…` in a row's [menu](./task-menu.md), or from the When or Due chip or icon on the task's [card](./task-card.md). Both open the task's card with the picker under its chip or icon. A picked day is written as `when:<day>` or `due:<day>` on the task's line (docs/file-format.md 5.5); a chip's × removes the field. A `when` on an Inbox task moves its lines from `Inbox.md` to the end of `Tasks.md` with an id, as `T` does, so it shows in Today, Upcoming or Anytime by its dates (docs/file-format.md 6.1). A `due` alone leaves an Inbox task in the Inbox. Every change has `Undo`.

## Use cases

- As a person who plans ahead, I right-click a task, pick `When…`, pick next Friday, and it waits in Upcoming until that day.
- As a person with a deadline, I right-click a task, pick `Due…`, pick the day, and the task shows in Today from that day whatever its plan says.
- As a person whose plan changed, I open the task's card and click the × on its When chip, and the task goes to Anytime.

## Sub-features

- `dates-open` opens the task's card with the When or Due picker open, on `When…` or `Due…` in the menu a right-click (or Control-click) on an open task's row opens. The keyboard is on the task's day in the picker, or on today. Trash rows offer neither.
- `dates-when` a picked `When` day writes `when:<day>`. On an Inbox task the lines move to the end of `Tasks.md` with an id; the toast reads `Moved to Upcoming: <title>` (or `Today`, `Anytime`). On a task that stays in its list the toast reads `Planned for <short date>: <title>`.
- `dates-due` a picked `Due` day writes `due:<day>` and leaves an Inbox task in `Inbox.md`. The toast reads `Due <short date>: <title>`, or `Moved to Today: <title>` when the day puts a `Tasks.md` task in Today.
- `dates-clear` a chip's × removes its field. The toast reads `Plan removed: <title>` or `Due date removed: <title>`, or `Moved to Anytime: <title>` when the task leaves its list.
- `dates-undo` `Undo` on the toast puts the old `when` and `due` back, and a moved Inbox task back where it was; its id stays.
- `dates-cancel` Escape closes the picker and writes nothing; a second Escape closes the card.

## How to get to it (user POV)

- Right-click, or Control-click, a task's row, then pick `When…` or `Due…`.
- Open the task's card and use its When or Due chip or icon ([Open a task's card](./task-card.md)). On a phone this is the only way, as a phone has no right-click.
- Click `Undo` on the toast the change shows.
- The `plaintask when` and `plaintask due` commands and the MCP tool `change_task`, actions `when` and `due`, do the same from outside the app.

## Driving it with control-desktop

Preconditions:

- Write the Inbox file: `printf -- "# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler #home\n" > .verify/dates-inbox.md`.
- Launch with `control-desktop launch --inbox .verify/dates-inbox.md`.
- Every proof in this section is from the page tier, run on 2026-12-05. The native menu is real window only: follow the checking-desktop-app skill.

- **`dates-open`, `dates-when`.** Action: right-click `Buy milk`, pick `When…`, then tomorrow. Result: `Inbox.md` loses `Buy milk`; `Tasks.md` reads `- [ ] Buy milk when:<tomorrow> ^<id>`. Run `control-desktop click --text "Buy milk" --right` (`right-clicked text "Buy milk" at …`), `control-desktop menu "When…"` (`picked "When…" from the task menu`), `control-desktop snapshot` (`focus: button "<today in full, such as Saturday 5 December 2026>"`), `control-desktop press ArrowRight`, `control-desktop press Enter`, then `control-desktop file --tasks`. It prints the line above.
- **`dates-due`.** Action: right-click `Call the tiler`, pick `Due…`, then tomorrow. Result: `Inbox.md` reads `- [ ] Call the tiler #home due:<tomorrow>`; the toast reads `Due <short date>: Call the tiler`. Run `control-desktop click --text "Call the tiler" --right`, `control-desktop menu "Due…"`, `control-desktop press ArrowRight`, `control-desktop press Enter`, `control-desktop file`. It prints the line above.
- **`dates-undo`.** Action: after `dates-due`, click `Undo`. Result: `Inbox.md` reads `- [ ] Call the tiler #home` again. Run `control-desktop click --role button --name "Undo"`, then `control-desktop file`.
- **`dates-clear`, `dates-cancel`.** The page tests `a chip's × removes its field, and the card closes` and `When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox, a Due day leaves it, and Undo takes each back` in `tests/desktop-app.test.mjs` cover them.

## Gotchas

- A `When` day moves an Inbox row out of the list on screen: look for it in the list the toast names.
- Undo of a moved Inbox task keeps the id the move added, as after `T`.
- Picking the day the task already has writes nothing.

## Seen in the built app's window

None yet.
