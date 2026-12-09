# Add a task

`N` (keyboard outside a text field, no Command, Control or Option held) or the header's `New task` button opens the new-task form: one field labelled `Task`, placeholder `e.g. Call the tiler`, and the buttons `Cancel` and `Add task`. Return or `Add task` saves; Escape or `Cancel` closes. From the Inbox a task with no `when` becomes the last line of `Inbox.md` (after any headings and blank lines that follow the other tasks) and the last row. A `when` in the title is not saved there: the task goes to the end of `Tasks.md` with an id, in Today, Upcoming or Anytime by that day, and the toast says where it went. A `due` alone stays in the Inbox. From Today, Upcoming or Anytime the task goes to the end of `Tasks.md` (see `today-add`, `upcoming-add`, `anytime-add`). The form has no date picker: type `when:YYYY-MM-DD`, `due:YYYY-MM-DD` or `#tag` in the title. A day picked later, on the task's card, is the same move.

## Sub-features

- `add-open-key` — `N` or `n` opens the form empty, keyboard in `Task`. Covered by: desktop-app.test.mjs "N opens the new-task form, Return adds the task"
- `add-open-button` — a click on `New task` opens the same form. Covered by: desktop-app.test.mjs "the first task added to an empty Inbox replaces the empty state"
- `add-save` — appends `- [ ] <title>` as the last line and row; the form closes, the keyboard returns to `New task`, sidebar count and Dock badge go up by one. Covered by: desktop-app.test.mjs "N opens the new-task form, Return adds the task"
- `add-save-button` — a click on `Add task` saves as Return does. No test: drive it: `click --role button --name "New task N"`, `type "Order floor tiles"`, `click --role button --name "Add task"`; `file | tail -1` prints `- [ ] Order floor tiles`.
- `add-title-trimmed` — the title is written with no space around it. Covered by: inbox.test.ts "a new task's title is one line with no space around it"
- `add-first-task` — replaces `Inbox zero` and creates `Inbox.md` with one line. Covered by: desktop-app.test.mjs "the first task added to an empty Inbox replaces the empty state"
- `add-line-ending` — the new line uses the file's line ending; a last line with no newline gets one first. Covered by: inbox.test.ts "a new task goes on its own line at the end of the file"
- `add-keeps-other-lines` — keeps every other byte, including lines another editor wrote since the last read. Covered by: desktop-app.test.mjs "adding a task keeps what another editor wrote"
- `add-duplicate-title` — a task with a title already listed is added; both rows show. Covered by: desktop-app.test.mjs "a task added with the title of a task already listed"
- `add-blank-title` — a blank title shows `Give the task a name first.`, marks the field invalid, shakes the form, keeps it open and writes nothing; typing clears the message. Covered by: desktop-app.test.mjs "Return with no title keeps the form open"
- `add-no-words` — a title of only fields and tags (`when:2026-12-01 #call`) is refused the same way. Covered by: desktop-app.test.mjs "a task is added to the file of the list that shows"; folder.test.ts "a title with no words is refused"
- `add-typed-fields` — fields and tags typed in the title are written as typed; the row's title is the words, with tags and dates beside it. A `when` (`YYYY-MM-DD`, a date-time, or `someday`) on a task added from the Inbox moves it to `Tasks.md`: a later day is Upcoming, today or a past day is Today, and `someday` is Anytime. The toast is the move toast (`Moved to Upcoming · Fri, Dec 12: <title>`, or the list alone) with `Show`, which opens that list and marks the row. A `when` that leaves the task in the list on screen shows no toast. A `due` alone, or a `when:` that is not a date (`when:tomorrow`), stays in the Inbox with no toast. A day picked on the new task's card moves it the same way, with `Undo`. Covered by: inbox.test.ts "a task line reads as fields, tags, an id and words"; folder.test.ts "a new Inbox task with a when leaves the Inbox"; desktop-app.test.mjs "a task created with a when leaves for the list that day belongs to"
- `add-cancel-escape` — Escape closes the form, adds nothing, keyboard to `New task`. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding"
- `add-cancel-button` — `Cancel` closes the form and adds nothing. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding"
- `add-opens-empty` — the form opens empty after a cancelled entry. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding"
- `add-key-in-field` — `N` typed in `Task` is a letter. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding"
- `add-write-failure` — a failed save shows the reason in a toast, adds no row, keeps the form open with the title. Covered by: desktop-app.test.mjs "a task that cannot be saved is not shown as added"
- `add-folder-gone` — a folder gone since the form opened: nothing saved, the form closes, the notice `Your task folder cannot be found` replaces the list and a toast says the same; the folder is not made again. Covered by: desktop-app.test.mjs "a task added after the folder is gone is not saved"; desktop-app.test.mjs "a folder that goes away between the read and the save"
- `add-needs-inbox` — while a notice replaces the list there is no `New task` button and `N` does nothing. Covered by: desktop-app.test.mjs "a folder that is moved away says it cannot be found"
- `add-long-list` — a long list scrolls to its end so the new last row is in view. Covered by: desktop-app.test.mjs "a task added to a long Inbox shows as its last row"
- `add-saved-but-hidden` — a line saved but not read as a task (a title holding U+2028, which a paste can carry) adds no row; the toast reads `"<title>" is saved at the end of Inbox.md, but a line above it hides it.` Covered by: folder.test.ts "added() is null when the new line is saved but is not read as a task"
- `add-saving` — a save that is still waiting after about 2 seconds shows Saving… beside the title, then takes it away when the save finishes. Covered by: desktop-app.test.mjs "a save that waits shows Saving"

## Gotchas

- The `add-saved-but-hidden` toast blames "a line above"; for U+2028 the new line itself is not a task. Reported as a product fault; the toast text has no test.
- While the form is open, `j`, `k`, the arrow keys and Return on a row are ignored. Close the form before driving the list.
- After a save, Escape or `Cancel` the keyboard is on `New task`, so Return or Space there opens the form again.
- `add-write-failure` in the page tier (`fail write "<message>"`) shows only what the page does with a refusal; the real text for a read-only folder needs the real window.
