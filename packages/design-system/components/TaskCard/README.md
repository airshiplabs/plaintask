# TaskCard
A task row opened in place on mobile (iOS and Android, phone and tablet): the touch way to rename a task, plan it for today, make it repeat and move it to Trash.

- A row drawn with `TaskRow(task, { expands: true })` has its title in a button named by the title, with `aria-expanded="false"`; the button's hit area is the row from the title's left edge to the row's right edge. Such a row has no "Move to Trash" button: that action lives in the card. A tap on the title area draws `TaskCard(task, opts)` in the row's place, then `Plaintask.openCard(card)` unfolds the actions over `--d-3` on `--ease-out`, so the rows under it slide down and the title does not move.
- The card holds the row's checkbox, the title as a field named `Rename: <title>`, the tags and dates as the row shows them, and one line of actions. Pass `field`: the text the field opens with, the title then each tag with its `#`.
- Actions, each named `<Action>: <title>`: Today (`aria-pressed`, set `today: true` while the task is planned for today; pressed it fills `accent` with `on-accent`), Repeat (reads "Repeat", or the task's repeat label when it has one, which is also the button's `title`), and Move to Trash (icon only, at the right edge). On touch screens each is at least `size-target` tall.
- Opening a card gives no field the keyboard: it comes up when the person taps the title field. Return in the field saves and closes the card; Escape closes it without saving; a tap outside the card saves and closes it.
- One card at a time. `Plaintask.closeCard(card, done)` folds the actions away, then calls `done`: draw the row again there.
- The card sits on `surface` with a `line` hairline, `shadow-1` and `radius-lg`. It keeps the row's padding, so opening and closing moves nothing but the rows below.
- Trash rows do not open: they keep Restore.
