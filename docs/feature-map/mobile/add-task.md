# Add a task

The + button over the tab bar (phone layout) or `New task` in the header (sidebar layout) opens the new-task form with the keyboard in the field `Task`. In the phone layout the form is a sheet above the on-screen keyboard. `Add task`, or Return, writes `- [ ] <title>` as the last line of the list's file. `N` on a hardware keyboard is in [Hardware keyboard](./hardware-keyboard.md); what is saved and refused is in [Add a task](../add-task.md).

## Sub-features

- `add-open` — `New task` opens the form with the keyboard in `Task`; `--contains "New task"` matches the button in both layouts. Covered by: mobile-app.test.mjs "the add button opens the form in a bottom sheet"

  ```sh
  control-mobile tap --role button --contains "New task"
  control-mobile wait --role textField --name "Task"
  ```

- `add-save-button` — `Add task` appends the line, closes the form and shows the row. Covered by: mobile-app.test.mjs "the add button opens the form in a bottom sheet, and Add task writes the task". After `add-open`:

  ```sh
  control-mobile type "Order floor tiles"
  control-mobile tap --role button --name "Add task"
  control-mobile wait --role textField --name "Task" --gone
  control-mobile wait --role switch --name "Complete: Order floor tiles"
  control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n')
  ```

- `add-save-return` — Return in the field does the same. Covered by: desktop-app.test.mjs "N opens the new-task form, Return adds the task". The recipe of `add-save-button` with `control-mobile press Enter` (a hardware Return) in place of the tap on `Add task`; in the phone layout with the on-screen keyboard up, also with `control-mobile tap --role button --name "return"`, the on-screen key a person taps.
- `add-when` — a `when` in the title puts the task in the view that day belongs to, and the toast `Moved to Upcoming · <day>: <title>` offers `Show`. Covered by: desktop-app.test.mjs "a task created with a when leaves for the list that day belongs to"

  ```sh
  control-mobile tap --role button --contains "New task"
  control-mobile wait --role textField --name "Task"
  control-mobile type "Renew passport when:tomorrow"
  control-mobile press Enter
  control-mobile wait --role button --name "Show"
  control-mobile file | cmp - .verify/mobile/Inbox.md
  control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(cat .verify/mobile/Tasks.md; printf -- "- [ ] Renew passport when:$(date -v+1d +%F)\n")
  ```

- `add-refuse` — a title made only of `when:` tokens is refused with `Give the task a name first.`, the form stays and nothing is written. Covered by: mobile-app.test.mjs "a title made only of when: tokens is refused"

  ```sh
  control-mobile tap --role button --contains "New task"
  control-mobile wait --role textField --name "Task"
  control-mobile type "when:tomorrow when:today"
  control-mobile press Enter
  control-mobile wait --role staticText --name "Give the task a name first."
  control-mobile file | cmp - .verify/mobile/Inbox.md
  control-mobile file --tasks | cmp - .verify/mobile/Tasks.md
  ```

- `add-not-in-browse` — Browse and Trash have no + button. Covered by: mobile-app.test.mjs "Browse opens Anytime and Trash, each with a back button to Browse"

## Gotchas

- `type` needs the keyboard in a field: wait for `Task` first. With none it exits 2 with `Neither element nor any descendant has keyboard focus`, and the run stays healthy.
- In the phone layout a long toast covers the + button for its 5 s: wait for `Undo` to go before a tap on `New task`.
- Where the sheet sits depends on the simulator's on-screen keyboard setting: see "The on-screen keyboard" in `verify-mobile`.
- `add-save-button` on `--device iphone` with a hardware keyboard: iOS's form bar covered `Cancel` and `Add task`, so the tap went to the bar and the form stayed open. The form now stays above that bar (`plaintask:keyboard` in `apps/mobile/README.md`); the recipe passes on `--device iphone`.
