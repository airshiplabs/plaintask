# View Trash and restore

Trash (sidebar item `Trash`, or Command-5) is every task of `Trash.md`, open or ticked, under one heading per day deleted, newest first: `Today Tue 1 Dec`, `Yesterday Mon 30 Nov`, then the date alone. A row has no checkbox, dates or `Move to Trash`; it shows the title, tags, repeat label and `Restore: <title>`. Trash has no sidebar count and no `New task`. Restore moves the task's lines to the end of the file its `from` names (else `Inbox.md`), without `from` and `deleted`, with the toast `Restored: <title>`; `Tasks.md` or `Inbox.md` is saved before `Trash.md`. While Trash holds a task the header has `Empty Trash`; a click turns it into `Delete <n> tasks forever?` with `Cancel` and `Delete forever`. Emptying is the one change with no Undo, and the MCP server has no tool for it (`tests/mcp.test.mjs`).

## Sub-features

- `trash-open` — the sidebar item or Command-5 shows Trash, heading `Trash`, no `New task`. Covered by: desktop-app.test.mjs "Command-1 to Command-5 show the Inbox"; desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"
- `trash-day-headings` — one heading per day over its first row, day deleted last first; a task with no `deleted` comes last under `Unknown day`. Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"; folder.test.ts "a deleted task is in Trash and in no other list, newest deleted first"
- `trash-row` — `Restore: <title>`, tags and repeat label; no checkbox, date or `Move to Trash`. Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"
- `trash-empty` — `Trash is empty` with no task or no `Trash.md`; the file is not created. Covered by: desktop-app.test.mjs "the Empty Trash question counts the tasks as they are now"
- `trash-not-counted` — a deleted task is in no other list, count or Dock badge. Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"; folder.test.ts "a deleted task is in Trash and in no other list"
- `trash-keys-ignored` — `N`, `T`, `R`, Delete, Backspace and a double-click on a title do nothing; `j`, `k` and the arrows move between rows, the keyboard on `Restore`. Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"
- `trash-restore` — `Restore`, or Return or Space on it, restores; the keyboard moves to the row that takes its place; a ticked task goes back ticked. Covered by: desktop-app.test.mjs "Restore moves a task to the end of the list it was deleted from"
- `trash-restore-inbox-fallback` — a `from` that names no list the app has, or none, restores to the end of `Inbox.md`. Covered by: folder.test.ts "a task whose from names no list the app has"
- `trash-restore-last` — restoring the last task shows `Trash is empty`. Covered by: desktop-app.test.mjs "the Empty Trash question counts the tasks as they are now, and goes with the last one"
- `trash-empty-ask` — `Empty Trash` becomes the question, keyboard on `Cancel`; nothing written. Covered by: desktop-app.test.mjs "Empty Trash asks in the header first"
- `trash-empty-cancel` — `Cancel`, Escape or showing another list takes the question away; the keyboard goes back to `Empty Trash`. Covered by: desktop-app.test.mjs "Empty Trash asks in the header first, Cancel and Escape take the question away"
- `trash-empty-forever` — `Delete forever` removes every task with its lines and keeps other lines (`# Trash`); `Trash is empty`, the button goes, no toast. Covered by: desktop-app.test.mjs "Empty Trash asks in the header first"; folder.test.ts "emptying the Trash removes every task of Trash.md"
- `trash-empty-double-click` — a double-click on `Empty Trash` deletes nothing: its second click lands on `Delete forever`, which ignores it. Covered by: desktop-app.test.mjs "Empty Trash asks in the header first"
- `trash-empty-no-button` — no `Empty Trash` while Trash holds no task. Covered by: desktop-app.test.mjs "the Empty Trash question counts the tasks as they are now"
- `trash-empty-count` — the question's number follows restores, and the question goes with the last task. Covered by: desktop-app.test.mjs "the Empty Trash question counts the tasks as they are now"
- `trash-empty-write-failure` — a `Trash.md` that cannot be saved: toast with the reason, the tasks and the button stay. Covered by: desktop-app.test.mjs "an Empty Trash that cannot be saved"

## Gotchas

- Return and Space on a focused Trash row press `Restore`: do not send them in a step meant to change nothing.
- Trash rows are drawn again on every change: find rows by `li[data-row]`, not a handle kept from before.
- While the question shows, `--role button --name "Empty Trash"` matches nothing; the group holding the question is also named `Empty Trash`: target it with `--selector '[data-confirm]'`.
- `Delete forever` has no Undo: a recipe that needs the tasks afterwards launches a new run.
- The `Today` and `Yesterday` headings follow the device's date.
