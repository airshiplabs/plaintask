# Set a task's dates

A person right-clicks a row, or presses `Dates…` on its card ([Open a task's card](./task-card.md)), to open the dialog `Dates`, headed with the task's title. It has two day fields: `When`, the day the person plans to do the task, and `Due`, the day it must be done by. `OK` writes them as the fields `when:<day>` and `due:<day>` on the task's line (docs/file-format.md 5.5); an emptied field removes its field. Any day is taken, past or future. A `When` day on an Inbox task moves its lines from `Inbox.md` to the end of `Tasks.md` with an id, as `T` does, so it shows in Today, Upcoming or Anytime by its dates (docs/file-format.md 6.1). A `Due` day alone leaves an Inbox task in the Inbox. Every change has `Undo`.

## Use cases

- As a person who plans ahead, I right-click a task, pick next Friday under `When`, and it waits in Upcoming until that day.
- As a person with a deadline, I set `Due`, and the task shows in Today from that day whatever its plan says.
- As a person whose plan changed, I empty `When`, and the task goes to Anytime.

## Sub-features

- `dates-open` opens the dialog `Dates` on a right-click (or Control-click) on an open task's row. Its heading is the task's title, the keyboard is on `When`, and the fields show the task's days, empty for none. A `when` with a time shows its day; `when:someday` shows an empty field. Trash rows open nothing. `Dates…` on a task's card saves a changed title first, then opens the same dialog.
- `dates-when` `OK` with a new `When` day writes `when:<day>`. On an Inbox task the lines move to the end of `Tasks.md` with an id; the toast reads `Moved to Upcoming: <title>` (or `Today`, `Anytime`). On a task that stays in its list the toast reads `Planned for <short date>: <title>`.
- `dates-due` `OK` with a new `Due` day writes `due:<day>` and leaves an Inbox task in `Inbox.md`. The toast reads `Due <short date>: <title>`, or `Moved to Today: <title>` when the day puts a `Tasks.md` task in Today.
- `dates-both` `OK` with both days changed writes both; a task that stays in its list gets the toast `Dates set: <title>`.
- `dates-clear` an emptied field removes its field. The toast reads `Plan removed: <title>` or `Due date removed: <title>`, or `Moved to Anytime: <title>` when the task leaves its list.
- `dates-keep` a field left as it opened changes nothing, so a `when` with a time or `when:someday` stays. `OK` with neither field changed writes nothing and shows no toast.
- `dates-undo` `Undo` on the toast puts the old `when` and `due` back, and a moved Inbox task back where it was; its id stays.
- `dates-cancel` `Cancel`, Escape or a click on the backdrop closes the dialog and writes nothing. The keyboard goes back to the row.

## How to get to it (user POV)

- Right-click, or Control-click, a task's row.
- Open the task's card and press `Dates…`. On a phone, tap the task, then `Dates…`.
- Click `Undo` on the toast the change shows.
- The `plaintask when` and `plaintask due` commands and the MCP tool `change_task`, actions `when` and `due`, do the same from outside the app.

## Driving it with control-desktop

Preconditions:

- Write the Inbox file: `printf -- "# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler #home\n" > .verify/dates-inbox.md`.
- Launch with `control-desktop launch --inbox .verify/dates-inbox.md`.
- Set the day once per shell, month first, as the day field takes it: `M="$(date -v+7d +%m%d%Y)"` (on Linux `date -d +7days +%m%d%Y`).
- Every proof in this section is from the page tier, run on 2026-12-04. The right-click and the date field in WKWebView are real window only: follow the checking-desktop-app skill.

- **`dates-open`.** Action: right-click `Buy milk`. Result: the dialog `Dates` with the heading `Buy milk`, the keyboard in `When`. Run `control-desktop click --text "Buy milk" --right` (`right-clicked text "Buy milk" at …`), then `control-desktop wait --role dialog --name "Dates"` (`found`).
- **`dates-when`.** Action: after `dates-open`, type the day, click `OK`. Result: `Inbox.md` loses `Buy milk`; `Tasks.md` reads `- [ ] Buy milk when:<a week from today> ^<id>`; the toast reads `Moved to Upcoming: Buy milk`. Run `control-desktop type $M`, `control-desktop click --role button --name "OK"`, `control-desktop wait --text "Moved to Upcoming: Buy milk"` (`found`), then `control-desktop file --tasks`. It prints the line above.
- **`dates-due`.** Action: right-click `Call the tiler`, Tab to `Due`, type the day, click `OK`. Result: `Inbox.md` reads `- [ ] Call the tiler #home due:<a week from today>`; the toast reads `Due <short date>: Call the tiler`. Run `control-desktop click --text "Call the tiler" --right`, `control-desktop press Tab` four times (Chrome's day field has month, day, year and a picker button; the fourth prints `in button "Show date picker …"`), `control-desktop type $M` (`in spinbutton "Month Month"`), `control-desktop click --role button --name "OK"`, `control-desktop wait --text "Due <short date>: Call the tiler"` (`found`), `control-desktop file`. It prints the line above.
- **`dates-undo`.** Action: after `dates-due`, click `Undo`. Result: `Inbox.md` is the file it launched with. Run `control-desktop click --role button --name "Undo"`, then `control-desktop file | cmp - .verify/dates-inbox.md`. It prints nothing.
- **`dates-both`, `dates-clear`, `dates-keep`, `dates-cancel`.** Command: TBD. The page test `a right-click on a row opens its dates; a When day moves an Inbox task out of the Inbox, a Due day leaves it, and Undo takes each back` in `tests/desktop-app.test.mjs` covers `dates-clear`, `dates-keep` and `dates-cancel`.

## Gotchas

- The day field is typed one part at a time, month first in an en-US Chrome. Its parts and their order follow the system's locale, in Chrome and in WKWebView.
- A `When` day moves an Inbox row out of the list on screen: look for it in the list the toast names.
- Undo of a moved Inbox task keeps the id the move added, as after `T`.
- `OK` on a dialog whose fields were not changed writes nothing: a run that only opens and closes the dialog proves no write.

## Seen in the built app's window

None yet.
