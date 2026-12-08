# Delete a task and Undo

Delete or Backspace on a focused row, or the row's `Move to Trash: <title>` button (a bin at its right end), moves the task's line and the indented lines that belong to it to the end of `Trash.md` with ` from:<file> deleted:<today>` and an id if it had none. `Trash.md` is saved first, then the file the task left. The row folds away in about 0.4 s with no tick, and the toast `Moved to Trash: <title>` offers `Undo` for 5 s; Undo puts the lines back in place without `from` and `deleted`, keeping the id. A deleted task shows in [Trash](./view-trash.md) only. A completed task has no row, so it cannot be deleted. Undo has no key.

## Sub-features

- `delete-key` — Delete on a focused row: toast, counts drop and both files change at once. Covered by: desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md"
- `delete-backspace-undo` — Backspace deletes as Delete does; `Undo` puts the lines back between their neighbours with the id. Covered by: desktop-app.test.mjs "Backspace and the row's Move to Trash button delete a task of Tasks.md"; desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md with from, deleted and an id, and Undo puts them back"
- `delete-button` — the row's `Move to Trash: <title>` button, shown on hover or focus, deletes it. Covered by: desktop-app.test.mjs "Backspace and the row's Move to Trash button delete a task of Tasks.md"
- `delete-lines-and-fields` — the line and its indented lines go to the end of `Trash.md`, with ` from:<file> deleted:<today>` after the last token that is not an id. Covered by: folder.test.ts "deleting a task moves its lines to the end of Trash.md"; desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md"
- `delete-focus-next` — the keyboard moves to the row below, or above when none is below. Covered by: desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md"
- `delete-tasks-file` — a task of Today, Upcoming or Anytime leaves `Tasks.md` with `from:Tasks.md`, keeping `when`, `due`, `repeat` and tags. Covered by: desktop-app.test.mjs "Backspace and the row's Move to Trash button delete a task of Tasks.md"
- `delete-repeating` — a task with `repeat` gets no next copy. Covered by: folder.test.ts "a deleted Tasks.md task keeps its fields and its id, and a repeating one gets no next copy"
- `delete-write-failure` — a failed save shows the reason and takes away the `Moved to Trash:` toast with its `Undo`; the row and counts come back and no file is changed, and a `Trash.md` the save made is removed again. Covered by: desktop-app.test.mjs "a delete that cannot be saved says why, puts the row back"; folder.test.ts "a delete whose second write fails removes the Trash.md its first write made"
- `delete-not-in-trash` — Delete and Backspace do nothing in Trash (`trash-keys-ignored`). Covered by: desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day"

## Gotchas

- The row stays in the page about 0.4 s with `data-leaving`: assert it in the click itself (`click --role button --name "Move to Trash: <title>" --expect 'li[data-row="0:<title>"][data-leaving]'`).
- In the page tier `fail write` fails every save, so a failed delete stops at `Trash.md`. A `Trash.md` save that works followed by a failed save of the other file puts `Trash.md` back, or removes it when that save made it; only the page test of `delete-write-failure` and folder.test.ts show that.
- The `Move to Trash` button is in the page on every row, see-through until hover or focus; `click` moves the mouse onto it first, so it works on any row. It takes 32 px at the row's right end.
