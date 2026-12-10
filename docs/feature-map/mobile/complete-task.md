# Complete a task and Undo

A tap on a row's checkbox ticks the task: the file gets `- [x] <title> done:<today>` at once, the toast `Completed: <title>` offers `Undo` for 5 s, and the row folds away after about 1 s. Only the box ticks: a tap on the title opens the task's card ([Open a task's card](../task-card.md), `card-open-tap`). Space on a focused row is in [Hardware keyboard](./hardware-keyboard.md); what is written is in [Complete a task and Undo](../complete-task.md).

## Sub-features

- `complete-tap` — a tap on the checkbox writes the tick in place, shows the toast and folds the row. Covered by: desktop-app.test.mjs "ticking a task changes one character of the file at once"; mobile-app.test.mjs "a tap on a task opens its card with nothing focused, a tap elsewhere closes it, and a tap on a checkbox still completes its task"

  ```sh
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile wait --role button --name "Undo"
  control-mobile file | cmp - <(printf -- "# Inbox\n\n- [x] Buy milk done:$D\n- [ ] Call mum\n  - [ ] a checklist item the app leaves alone\n- [x] Done already\n- [ ] Water plants\n")
  control-mobile wait --role switch --name "Complete: Buy milk" --gone
  ```

- `complete-undo` — `Undo` puts the line back byte for byte and the row stays. Covered by: desktop-app.test.mjs "Undo puts the task back in its place and restores the file exactly"

  ```sh
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile tap --role button --name "Undo" --quick
  control-mobile wait --role switch --name "Complete: Buy milk"
  control-mobile file | cmp - .verify/mobile/Inbox.md
  ```

## Gotchas

- The ticked row stays about 1 s with its switch still named `Complete: <title>`, so a `wait --gone` on it right after the tap passes late. Wait for `Undo`, which shows at once.
- A failed tap on `Undo` is judged by "Timing" in `verify-mobile`: most are the harness missing the 5 s toast. The tick was saved, so run `cleanup`, `launch` and the recipe again.
