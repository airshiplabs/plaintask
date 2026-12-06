# Set a task's dates

A right-click (or Control-click) on an open task's row opens the dialog `Dates`, headed with the task's title, with two day fields: `When` (the plan) and `Due`. `OK` writes `when:<day>` and `due:<day>` (`docs/file-format.md` 5.5); an emptied field removes its field; any day, past or future, is taken. A `When` day on an Inbox task moves its lines to the end of `Tasks.md` with an id, as `T` does (`docs/file-format.md` 6.1); a `Due` day alone leaves it in the Inbox. Every change has `Undo`. The card's When and Due chips write the same fields ([Open a task's card](./task-card.md)), the only way on a phone. Agents: `plaintask when`, `plaintask due`, and the MCP tool `change_task` (`when`, `due`).

## Sub-features

- `dates-open` — a right-click opens `Dates`, heading the task's title, keyboard in `When`, fields holding the task's days (a `when` with a time shows its day; `when:someday` shows empty). Trash rows open nothing. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates"
- `dates-when` — a new `When` day writes `when:<day>`; an Inbox task moves to `Tasks.md` with toast `Moved to Upcoming: <title>` (or Today, Anytime); a task that stays gets `Planned for <short date>: <title>`. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates; a When day moves an Inbox task out of the Inbox"
- `dates-due` — a new `Due` day writes `due:<day>` and leaves an Inbox task in `Inbox.md`; toast `Due <short date>: <title>`, or `Moved to Today: <title>` when it puts a `Tasks.md` task in Today. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates; a When day moves an Inbox task out of the Inbox, a Due day leaves it"
- `dates-both` — both days changed write both; a task that stays gets `Dates set: <title>`. Covered by: folder.test.ts "dates on a Tasks.md task are set in place" (the file; the toast has no test)
- `dates-clear` — an emptied field removes its field; toast `Plan removed: <title>`, `Due date removed: <title>`, or `Moved to Anytime: <title>` when the task leaves its list. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates"
- `dates-keep` — a field left as it opened changes nothing (a time or `someday` stays); `OK` with nothing changed writes nothing and shows no toast. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates"
- `dates-undo` — `Undo` puts the old `when` and `due` back and a moved Inbox task back in its place; its id stays. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates"
- `dates-cancel` — `Cancel`, Escape or a click on the backdrop writes nothing; the keyboard goes back to the row. Covered by: desktop-app.test.mjs "a right-click on a row opens its dates"

Drive recipe (page tier): `click --text "Buy milk" --right`; `wait --role dialog --name "Dates"`; `M="$(date -v+7d +%m%d%Y)"` (GNU: `date -d +7days +%m%d%Y`); `type $M`; `click --role button --name "OK"`; `wait --text "Moved to Upcoming: Buy milk"`. To reach `Due`, `press Tab` four times (Chrome's day field has month, day, year and a picker button).

## Gotchas

- The day field is typed one part at a time, in the order the system's locale gives (month first in en-US), in Chrome and in WKWebView. The right-click and the date field in WKWebView need the real window.
- A `When` day moves an Inbox row out of the list on screen: look for it in the list the toast names.
- A run that only opens the dialog and clicks `OK` proves no write.
