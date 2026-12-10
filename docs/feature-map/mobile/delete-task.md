# Delete a task and Undo

A row shows no trash button. A swipe left on a row, past about a third of its width, or a tap on `Move to Trash` at the end of the task's open card, moves the task's line and its indented lines to the end of `Trash.md` with `from:<file>`, `deleted:<today>` and an id, and the toast `Moved to Trash: <title>` offers `Undo` for 5 s. A shorter swipe slides the row back and deletes nothing. Delete and Backspace are in [Hardware keyboard](./hardware-keyboard.md); what `Trash.md` gains is in [Delete a task and Undo](../delete-task.md).

## Sub-features

- `delete-swipe` — a swipe left past about a third of the row moves the task to `Trash.md` and shows the toast; a red backing with the trash icon shows behind the row while it moves. Covered by: mobile-app.test.mjs "by touch, a row shows no trash button, and a swipe left moves the task to Trash.md, and Undo brings it back"; mobile-app.test.mjs "by touch, a short swipe left puts the row back and deletes nothing". `control-mobile` has no swipe, so the simulator recipe is `delete-button`.
- `delete-button` — a tap on the card's `Move to Trash` moves the task to `Trash.md` and shows the toast. Covered by: mobile-app.test.mjs "by touch, the card's Move to Trash button moves the task to Trash.md"

  ```sh
  control-mobile tap --role staticText --name "Water plants"
  control-mobile tap --role button --name "Move to Trash"
  control-mobile wait --role button --name "Undo"
  control-mobile wait --role switch --name "Complete: Water plants" --gone
  control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a checklist item the app leaves alone\n- [x] Done already\n')
  control-mobile file --trash | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(sed -E 's/ \^[a-z0-9]{6}$//' .verify/mobile/Trash.md; printf -- "- [ ] Water plants from:Inbox.md deleted:$D\n")
  ```

- `delete-undo` — `Undo` moves the lines back where they were; the task keeps its new id. Covered by: mobile-app.test.mjs "by touch, a row shows no trash button, and a swipe left moves the task to Trash.md, and Undo brings it back"

  ```sh
  control-mobile tap --role staticText --name "Call mum"
  control-mobile tap --role button --name "Move to Trash"
  control-mobile tap --role button --name "Undo" --quick
  control-mobile wait --role switch --name "Complete: Call mum"
  control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/mobile/Inbox.md
  control-mobile file --trash | cmp - .verify/mobile/Trash.md
  ```

## Gotchas

- A failed tap on `Undo` is judged by "Timing" in `verify-mobile`. The delete was saved, so run `cleanup`, `launch` and the recipe again.
