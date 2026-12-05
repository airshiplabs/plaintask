# Open a task's card

A person opens a task's card in its row, by Return on the focused row, a double-click on the title, or a tap on the task on a phone. The title becomes the rename field ([Rename a task](./rename-task.md)). Under it the card shows a chip for each of the task's plan (`when`), due day and repeat that it has, and at the end an icon for each it has not. A chip or icon for When or Due opens a day picker: `Today`, then a month of days. A day picked there writes the field ([Set a task's dates](./set-dates.md)). `When…` and `Due…` in a row's [menu](./task-menu.md) open the card with that picker open. A chip or icon for Repeat opens the Repeat dialog that `R` opens. A chip's × removes its field. The row's own tags, repeat label and dates are hidden while the card is open. Return or the keyboard leaving the card saves a changed title; Escape keeps the old one. A day, an × or Repeat saves a changed title first, then acts on the task.

The card edits nothing the CLI and the MCP server cannot: `plaintask rename`, `when`, `due` and `repeat`, and `change_task`. `plaintask list` and `list_tasks` show the fields the card shows.

## Use cases

- As a person who sees a task in a list, I open it to see its plan, due day and repeat in one place, and change them.
- As a person on a phone, I tap a task to rename it, set its when and due days or make it repeat, with no keyboard shortcut or right-click.

## Sub-features

- `card-open-return` opens the card on Return on a focused row. The title field has the keyboard, all selected.
- `card-open-double-click` opens the card on a double-click on a title.
- `card-open-tap` opens the card on a tap on a task in the mobile app. A tap on the checkbox still completes the task.
- `card-chips` shows a chip for each field the task has: the `when` as the row words it (`When: Tomorrow`), the due day as the row words it (`Due soon · Tomorrow`, `warn` when due soon) and the repeat (`Repeat: Every 2 weeks`). Each chip's × (`Remove plan`, `Remove due day`, `Stop repeating`) shows on hover or focus, and always on a touch screen.
- `card-tools` shows an icon at the card's end for each field the task has not: `When`, `Due day`, `Repeat`.
- `card-picker` opens from a When or Due chip or icon, under it, over the page. It reads `When` or `Due`, then `Today`, then the month of the task's day, or of today. The keyboard starts on the task's day, or today. The arrow keys move a day or a week, PageUp and PageDown a month; the arrows beside the month name step it. Escape closes the picker and puts the keyboard back on its chip or icon. A press outside it closes it; the card stays open when the press is on the card. The page's own keys do nothing while it has the keyboard.
- `card-pick-day` writes the picked day as `when:<day>` or `due:<day>`, with a toast and Undo ([Set a task's dates](./set-dates.md)). `Today` on an Inbox task moves it to Today, as `T` does. Picking the day the task already has writes nothing.
- `card-clear` the × removes the field, with a toast and Undo.
- `card-repeat` opens the Repeat dialog headed with the task's title.
- `card-acts-saves-title` saves a changed title before a day, an × or Repeat acts. A blank title keeps the card open, marked invalid, and nothing else happens.
- `card-close-escape` closes the card on Escape from the field or a chip. Nothing is written.
- `card-close-outside` closes the card when the keyboard or a click leaves it, the picker included, saving a changed title.
- `card-no-trash` does not open in Trash.

## How to get to it (user POV)

- Move the keyboard to a row with `j`, `k` or the arrow keys, then press Return.
- Double-click a task's title with the mouse.
- On a phone, tap the task anywhere but its checkbox or its Move to Trash button.

## Driving it with control-desktop

Preconditions: the run was launched with the seed `Inbox.md` (`Buy milk`, `Call the tiler`). Every proof is from the page tier, checked on 2026-12-05.

- **`card-open-return`, `card-tools`.** Run `control-desktop press j`, then `control-desktop press Enter`. Run `control-desktop snapshot`. It shows `focus: textbox "Rename: Buy milk"`, then `group "Details"` with `button "When"`, `button "Due day"` and `button "Repeat"`, and `write_inbox 0`.
- **`card-acts-saves-title`, `card-picker`, `card-pick-day`.** With the card open on `Buy milk`, run `control-desktop fill --role textbox --name "Rename: Buy milk" --value "Buy oat milk"`, then `control-desktop click --role button --name "When"`. The snapshot shows `focus: button "<today in full, such as Saturday 5 December 2026>"` in `group "When"`, with `button "Today"`, `button "Previous month"` and the month's name. Run `control-desktop click --role button --name "Today" --nth 2` (the first is the sidebar's), then `control-desktop wait --text "Moved to Today: Buy oat milk"`. It prints `found`. `control-desktop file --tasks` prints `- [ ] Buy oat milk when:<today> ^<id>`, and the snapshot shows `write_inbox 2` (the rename, then the move) and `write_tasks 1`.
- **`card-chips`, `card-clear`.** Run `control-desktop click --role button --name "Inbox 1"`, `control-desktop press j`, `control-desktop press Enter`, `control-desktop click --role button --name "Due day"`, `control-desktop press ArrowRight`, `control-desktop press Enter`. The toast reads `Due <tomorrow's short date>: Call the tiler`, and `control-desktop file` shows `- [ ] Call the tiler due:<tomorrow>`. Run `control-desktop press Enter`. The snapshot's `group "Details"` shows `button "Due soon · Tomorrow"`, `button "Remove due day"`, `button "When"` and `button "Repeat"`. Run `control-desktop click --role button --name "Remove due day"`. The toast reads `Due date removed: Call the tiler`, and the line is `- [ ] Call the tiler` again.
- **`card-repeat`.** With the card open on `Call the tiler`, run `control-desktop click --role button --name "Repeat"`. The snapshot shows `dialog "Repeat"` with `heading "Call the tiler"` and `focus: combobox "Repeat"`. Run `control-desktop press Escape`. The keyboard is on `checkbox "Complete: Call the tiler"`.
- **`card-open-tap`.** Not drivable with control-desktop, which serves the desktop page. `tests/mobile-app.test.mjs` taps a task at an iPhone's width and checks that the card opens, that a tap elsewhere closes it, that a tap on a checkbox completes its task, and that the When icon opens a picker that fits the screen, whose `Today` moves the task to Today.

## Gotchas

- A click outside the open card only closes it. Closing makes the row shorter, so a click on a row below lands elsewhere and does not tick it. Click again.
- WebKit gives a clicked button no focus, so the card and the picker keep the keyboard where it was while one of their buttons is pressed.
- The chips and the picker are the design system's `Chip` and `DayPicker` (`packages/design-system/components`); the app draws them with `Plaintask.Chip` and `Plaintask.DayPicker`.
- The picker is drawn over the page, not inside the row, because the row's fold wrapper clips what overflows it. It closes when the page scrolls or the window resizes.
- The card shows no key hints. `T` and `R` on a focused row plan the task for today and open the Repeat dialog, and `?` lists them.
