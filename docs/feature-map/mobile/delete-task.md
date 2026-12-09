# Delete a task and Undo

A tap on a row's `Move to Trash: <title>` button, which always shows on a touch screen, moves the task's line and its indented lines to the end of `Trash.md` with `from:<file>`, `deleted:<today>` and an id, and the toast `Moved to Trash: <title>` offers `Undo` for 5 s. Delete and Backspace are in [Hardware keyboard](./hardware-keyboard.md); what `Trash.md` gains is in [Delete a task and Undo](../delete-task.md).

## Sub-features

- `delete-button` — a tap on `Move to Trash: <title>` moves the task to `Trash.md` and shows the toast. Covered by: desktop-app.test.mjs "Backspace and the row's Move to Trash button delete a task of Tasks.md"

  ```sh
  control-mobile tap --role button --name "Move to Trash: Water plants"
  control-mobile wait --role button --name "Undo"
  control-mobile wait --role switch --name "Complete: Water plants" --gone
  control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a checklist item the app leaves alone\n- [x] Done already\n')
  control-mobile file --trash | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(sed -E 's/ \^[a-z0-9]{6}$//' .verify/mobile/Trash.md; printf -- "- [ ] Water plants from:Inbox.md deleted:$D\n")
  ```

- `delete-undo` — `Undo` moves the lines back where they were; the task keeps its new id. Covered by: desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md with from, deleted and an id, and Undo puts them back where they were"

  ```sh
  control-mobile tap --role button --name "Move to Trash: Call mum"
  control-mobile tap --role button --name "Undo" --quick
  control-mobile wait --role switch --name "Complete: Call mum"
  control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/mobile/Inbox.md
  control-mobile file --trash | cmp - .verify/mobile/Trash.md
  ```

## Gotchas

- A failed tap on `Undo` is judged by "Timing" in `verify-mobile`. The delete was saved, so run `cleanup`, `launch` and the recipe again.
