# Rename a task

Return on a focused row, or a double-click on the row, opens the combobox `Rename: <old title>` in place, with the title all selected. It is the title of the task's card ([Open a task's card](./task-card.md)). The field holds the words, then the tags (`Order floor tiles #call`). Return or leaving the field saves; Escape keeps the old title. A save changes the line's words and tags. A `when`, `due`, `repeat`, `done` or `cancelled` in the text replaces that field, or adds it when the line has none. Replacing or clearing a field that already has a value asks first ([Open a task's card](./task-card.md)). A field the text does not name stays, and so do the box, the tick, a last `^id`, the spacing and the line ending. A double-click on the checkbox does not open the field; a double-click on the rest of the row, including the empty part beside the title, does. There is no rename button or menu.

## Sub-features

- `rename-open-return` — Return on a focused row opens the field with the title selected; the task is not ticked. Covered by: desktop-app.test.mjs "Return on a focused row edits its title in place"
- `rename-open-double-click` — a double-click on a row opens the same field, including on the empty part beside the title, and when the second click is the only signal. Covered by: desktop-app.test.mjs "a double-click on a title edits it"; desktop-app.test.mjs "a double-click on a task row opens its edit view"
- `rename-save-return` — Return saves; the row and checkbox name show the new title, the keyboard returns to the row, the count is unchanged, no toast. Covered by: desktop-app.test.mjs "Return on a focused row edits its title in place"
- `rename-save-blur` — leaving the field saves a changed title. Covered by: desktop-app.test.mjs "clicking away from the field saves a changed title"
- `rename-title-trimmed` — the new title is written with no space around it. Covered by: inbox.test.ts "a renamed task's new title is one line with no space around it"
- `rename-title-only` — only the title's words change; spacing, line ending and other lines stay. Covered by: inbox.test.ts "renaming a task changes its words and tags, and nothing else in the file"
- `rename-keeps-fields` — fields, id and the tags the text still holds stay; the new title goes where the first word was. Covered by: desktop-app.test.mjs "renaming a task keeps its dates and tags"
- `rename-removes-tag` — a tag left out of the text is removed from the line. Covered by: desktop-app.test.mjs "the rename field shows a task's tags after its words"; inbox.test.ts "a tag deleted from a task's text is removed from its line"
- `rename-no-words` — text of only fields and tags (`when:2026-12-01 #x`) is blank: Return keeps the field open and invalid; leaving puts the old title back. No test: drive it: open the field, `fill --role combobox --name "Rename: <title>" --value "when:2026-12-01 #x"`, `press Enter`; the snapshot shows the combobox `[... focused, invalid]` and no new `write_inbox`.
- `rename-cancel-escape` — Escape closes the field, writes nothing, keyboard back on the row. Covered by: desktop-app.test.mjs "a double-click on a title edits it, and Escape leaves the task as it was"
- `rename-unchanged` — Return with the title unchanged closes the field and writes nothing. Covered by: desktop-app.test.mjs "clicking away from the field saves a changed title, and an unchanged title writes nothing"
- `rename-blank-return` — a blank title on Return keeps the field open, marked invalid, shakes the row, writes nothing; typing clears the mark. Covered by: desktop-app.test.mjs "Return on an empty title keeps the field open and marks it"
- `rename-blank-blur` — leaving a blank field puts the old title back, writing nothing. Covered by: desktop-app.test.mjs "Return on an empty title keeps the field open and marks it"
- `rename-keys-are-text` — `j`, `k` and `n` typed in the field are letters. Covered by: desktop-app.test.mjs "a double-click on a title edits it, and Escape leaves the task as it was"
- `rename-duplicate-source` — with two tasks of one title, the line of the row opened is renamed. Covered by: inbox.test.ts "two tasks with the same title are told apart by their order in the file"
- `rename-to-existing-title` — a title another task has is accepted; both rows show. Covered by: inbox.test.ts "a task renamed to a title another task has is told apart from it by order"
- `rename-keeps-other-lines` — keeps lines another editor wrote and shows them after the save. Covered by: desktop-app.test.mjs "renaming keeps what another editor wrote"
- `rename-task-gone` — a task deleted elsewhere: toast `"<title>" is no longer in the file.`, list redrawn, nothing written. Covered by: desktop-app.test.mjs "renaming keeps what another editor wrote, and a task deleted elsewhere says so"
- `rename-write-failure` — a failed save shows the reason and redraws the list from the file. Covered by: desktop-app.test.mjs "a rename and a tick that cannot be saved say why"
- `rename-blocks-tick` — a row with its rename field open is not ticked by its checkbox. Covered by: desktop-app.test.mjs "a row whose title is being edited cannot be ticked"
- `rename-save-on-scroll-away` — a changed title is saved when its row scrolls more than a view away; an unchanged or blank one closes with no write. Covered by: desktop-app.test.mjs "a title being edited is saved when its row is scrolled out of the list"

## Gotchas

- The page test of `rename-blocks-tick` uses a click that does not move the keyboard; no person can make it. With a real click (`control-desktop click`), a changed title is saved and the row is not ticked, but an unchanged or blank title closes the field first and the same click ticks the row.
- With a changed rename open, a click on another row's checkbox saves the rename and ticks that row.
- Leaving the field saves, a click elsewhere in the window included. Use Escape to leave without saving. `refocus` does not take the keyboard out of the field, so leaving by switching apps needs the real window.
- While the field is open, or a changed title is saving, the reread on window focus is skipped and no second rename field opens.
- A field typed in the rename text replaces that field, or is added when the line has none (`Renew passport when:2026-12-15` on `- [ ] Renew passport when:2026-12-08` writes `- [ ] Renew passport when:2026-12-15`). `due` and `repeat` work the same way, and a second copy of the same field in the typed text is dropped. A day word after `when:` or `due:` (`today`, `tomorrow`, `mon` or `monday`) is written as that date (`Buy milk due:fri` writes `due:2026-12-11` on a Thursday). Covered by: folder.test.ts "a due word is that date in a new task and in a renamed one". In the Inbox the task stays put; in Today, Upcoming or Anytime a typed `when` can move it to another of those lists, and the toast says where (`Moved to Upcoming · Tue, Dec 15`) with `Show`, which opens that list and marks the row. A typed `when` that leaves the task in the list on screen shows no toast.
- A save that would leave a `^word` as the last token of a line with no id is refused with a toast naming it (`docs/file-format.md` 5.7).
- The field keeps the name `Rename: <old title>` while its text changes; after a save, target the row and checkbox by the new title.
