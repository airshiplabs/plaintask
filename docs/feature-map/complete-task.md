# Complete a task and Undo

A click on a row's checkbox, or Space on a focused row, ticks the task: its line changes at once from `- [ ]` to `- [x]` with ` done:<today>` (the device's date), the row is struck through, folds away after about 1 s, and the toast `Completed: <title>` offers `Undo` for 5 s. Undo puts the row back in its place and the file back byte for byte. Undo has no key; Return on a row renames, it does not tick. A task ticked in Today, Upcoming or Anytime is saved the same way in `Tasks.md`. A repeating task's tick also writes its next copy (see [Repeat a task](./repeat-task.md), `repeat-next-copy`).

## Sub-features

- `complete-click` — a click ticks: row struck through, checkbox checked, toast with `Undo`, sidebar count and Dock badge drop and the file changes at once. Covered by: desktop-app.test.mjs "ticking a task changes one character of the file at once"
- `complete-space` — Space ticks the focused row. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows, Space ticks"
- `complete-mark-and-date` — the mark becomes `x` and ` done:<today>` goes after the last token that is not an id; line endings and every other line stay. Covered by: inbox.test.ts "completing a task writes x and done:<today>"; desktop-app.test.mjs "ticking a task changes one character of the file at once"
- `complete-row-leaves` — the row leaves about 1 s after the tick. Covered by: desktop-app.test.mjs "ticking a task changes one character of the file at once"
- `complete-last-task` — ticking the last open task shows `Inbox zero`, a blank sidebar count and no Dock badge. Covered by: desktop-app.test.mjs "ticking the last open task shows the empty state"
- `complete-focus-next` — once the row folds, the keyboard is on the row below, or above when none is below. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows, Space ticks"; desktop-app.test.mjs "a mouse tick lands the keyboard on the next row"
- `complete-second-click-ignored` — a second click on a leaving row does nothing; the file is saved once. Covered by: desktop-app.test.mjs "two tasks ticked one straight after the other are both saved"
- `complete-two-in-a-row` — two quick ticks are both saved, with two toasts. Covered by: desktop-app.test.mjs "two tasks ticked one straight after the other are both saved"
- `complete-duplicate-title` — with two tasks of one title, the tick changes the line of the row clicked. Covered by: inbox.test.ts "two tasks with the same title are told apart by their order"
- `complete-keeps-other-lines` — keeps lines another editor wrote since the last read; the list is redrawn from the file. Covered by: desktop-app.test.mjs "ticking a task in a file another editor has changed"
- `complete-task-gone` — a task another editor deleted: toast `"<title>" is no longer in the file.`, list redrawn, nothing written. Covered by: desktop-app.test.mjs "ticking a task another editor has deleted says so"
- `complete-write-failure` — a failed save shows the reason and takes away the `Completed:` toast with its `Undo`; the row comes back unticked and the count is restored. Covered by: desktop-app.test.mjs "a tick that cannot be saved says why and puts the row back unticked"
- `complete-long-title` — every line of a wrapped title is struck; the toast cuts a long title with `…` and keeps `Undo` in the window. Covered by: desktop-app.test.mjs "a long title with no space wraps inside its row"
- `complete-read-only-file` — a read-only or locked `Inbox.md`: toast ending `is read-only or locked, so Plaintask will not change it.`, no `Completed:` toast, row back unticked, file unchanged. Covered by: storage.test.ts "a read-only file is refused and left as it is"; mobile-app.test.mjs "a ${edit} on ${device} that a read-only file refuses says why in a toast whose text is whole, with no toast that says it worked, and puts the row back"
- `complete-hard-linked-file` — a hard-linked `Inbox.md`: toast ending `has a hard link, which a save would leave with the old text, so Plaintask will not change it. A symlink works.`; neither name changes. Covered by: storage.test.ts "a hard-linked file is refused and left as it is"
- `undo-restore` — `Undo` puts the task back between its neighbours, unticked, file byte for byte as before, counts restored; the row does not fold later. Covered by: desktop-app.test.mjs "Undo puts the task back in its place and restores the file exactly"
- `undo-once` — a double-click on `Undo` unticks once. Covered by: desktop-app.test.mjs "a double-click on Undo puts the task back once"
- `undo-expires` — the toast goes 5 s after the tick; then nothing in the app unticks the task. No test: drive it: `click --role checkbox --name "Complete: Call mum"`, then `wait --role button --name "Undo" --gone` prints `gone after <n> ms` with `<n>` under 5000.
- `undo-toasts-stack` — each toast keeps its own 5 s; three ticks show three toasts, each with `Undo`. Covered by: desktop-app.test.mjs "three tasks ticked in a row each keep their Undo"
- `undo-failure` — an Undo that cannot be saved shows the reason and redraws the list from the file. No test: drive it: `click --role checkbox --name "Complete: Call mum" && external --from <file without Call mum> && click --role button --name "Undo"`; `wait --text '"Call mum" is no longer in the file.'` prints `found`.

## Gotchas

- A line that already has `done` on an open task keeps one `done`: the tick changes its date in place. Undo removes `cancelled` as well as `done`.
- Tick from the last row up when a recipe ticks several rows: a row below a folding row moves up, and `click` refuses a target that is covered while it moves.
- `complete-second-click-ignored` needs `click --double`: two separate `click` commands are 0.5 s to 1.2 s apart and the second can find the row gone.
