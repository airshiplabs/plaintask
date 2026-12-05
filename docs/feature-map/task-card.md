# Open a task's card

A person opens a task's card in its row, by Return on the focused row, a double-click on the title, or a tap on the task on a phone. The title becomes the rename field ([Rename a task](./rename-task.md)). Under it the card shows one line each for the task's plan, its due day and how it repeats. The plan line has a button that does what `T` does, the due line has `Dates…`, which opens the Dates dialog a right-click opens, and the repeat line has `Repeat…`, which opens the Repeat dialog that `R` opens. The row's own tags, repeat label and dates are hidden while the card is open. Return or the keyboard leaving the card saves a changed title; Escape keeps the old one. A card button saves a changed title first, then acts on the task.

The card edits nothing the CLI and the MCP server cannot: `plaintask rename`, `plan`, `unplan`, `when`, `due` and `repeat`, and `change_task`. `plaintask list` and `list_tasks` show the fields the card shows.

## Use cases

- As a person who sees a task in a list, I open it to see its plan, due day and repeat in one place, and change them.
- As a person on a phone, I tap a task to rename it, plan it, set its when and due days or make it repeat, with no keyboard shortcut or right-click.

## Sub-features

- `card-open-return` opens the card on Return on a focused row. The title field has the keyboard, all selected.
- `card-open-double-click` opens the card on a double-click on a title.
- `card-open-tap` opens the card on a tap on a task in the mobile app. A tap on the checkbox still completes the task.
- `card-lines` shows the plan (`No day planned`, or the `when` as the row words it), the due day (`No due day`, or the day as the row words it, `warn` when due soon) and the repeat (`Doesn't repeat`, or the repeat label).
- `card-plan-button` reads `Move to Today` in the Inbox, `Remove plan` on a task planned for today or earlier, and `Plan for today` otherwise. It does what `T` does, with the same toast and Undo.
- `card-dates-button` opens the Dates dialog ([Set a task's dates](./set-dates.md)) headed with the task's title.
- `card-repeat-button` opens the Repeat dialog headed with the task's title.
- `card-button-saves-title` saves a changed title before the button acts. A blank title keeps the card open, marked invalid, and the button does nothing.
- `card-close-escape` closes the card on Escape from the field or a button. Nothing is written.
- `card-close-outside` closes the card when the keyboard or a click leaves it, saving a changed title.
- `card-no-trash` does not open in Trash.

## How to get to it (user POV)

- Move the keyboard to a row with `j`, `k` or the arrow keys, then press Return.
- Double-click a task's title with the mouse.
- On a phone, tap the task anywhere but its checkbox or its Move to Trash button.

## Driving it with control-desktop

Preconditions: the run was launched with the seed `Inbox.md` (`Buy milk`, `Call the tiler`). Every proof is from the page tier.

- **`card-open-return`, `card-lines`.** Run `control-desktop press j`, then `control-desktop press Enter`. Run `control-desktop snapshot`. It shows `textbox "Rename: Buy milk" [value="Buy milk", focused]`, then `group "Details"` with `text "No day planned"`, `button "Move to Today"`, `text "No due day"`, `button "Dates…"`, `text "Doesn't repeat"` and `button "Repeat…"`, and `write_inbox 0`. Checked in the page tier on 2026-12-04.
- **`card-repeat-button`.** With the card open on `Buy milk`, run `control-desktop click --role button --name "Repeat…"`. Run `control-desktop snapshot`. It shows `dialog "Repeat"` with `heading "Buy milk"`, `focus: combobox "Repeat"` and `write_inbox 0`. Run `control-desktop press Escape`. The keyboard is on `checkbox "Complete: Buy milk"`. Checked in the page tier on 2026-12-04.
- **`card-button-saves-title`, `card-plan-button`.** With the card open on `Buy milk`, run `control-desktop fill --role textbox --name "Rename: Buy milk" --value "Buy oat milk"`, then `control-desktop click --role button --name "Move to Today"`. Run `control-desktop wait --text "Moved to Today: Buy oat milk"`. It prints `found`. `Inbox.md` no longer holds the task, and `Tasks.md` ends with `- [ ] Buy oat milk when:<today> ^<id>`. The snapshot shows `write_inbox 2` (the rename, then the move) and `write_tasks 1`. Checked in the page tier on 2026-12-04.
- **`card-open-tap`.** Not drivable with control-desktop, which serves the desktop page. `tests/mobile-app.test.mjs` taps a task at an iPhone's width and checks that the card opens, that a tap elsewhere closes it, that a tap on a checkbox completes its task, and that a tap on `Dates…` opens the Dates dialog.

## Gotchas

- A click outside the open card only closes it. Closing makes the row shorter, so a click on a row below lands elsewhere and does not tick it. Click again.
- WebKit gives a clicked button no focus, so the card keeps the keyboard in the title field while a card button is pressed.
- The card's buttons show no key hints. `T` and `R` on a focused row do the same, and `?` lists them.
