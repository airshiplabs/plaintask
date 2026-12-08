# Hardware keyboard

With a keyboard attached to an iPad the page takes the desktop app's keys: `N` opens the new-task form, `?` the shortcuts list, the row keys move between rows and tick, rename, plan, repeat and delete the focused task, and Command-1 to Command-5 show a list. What each key does is in [Keyboard navigation](../keyboard-navigation.md), [Keyboard shortcuts list](../keyboard-shortcuts-help.md) and the desktop file of each feature. On a simulator `control-mobile type` and `press` send keys only while a text field has the keyboard; the keys the page takes with no field focused are sent with the simulator tool, as "Keys with no field focused" in `verify-mobile` says. Command with a number with no field focused cannot be sent by either. The recipes run on `--device ipad`.

## Sub-features

- `keys-type-return` — with the new-task field focused, typed text goes into the field and Return adds the task. Covered by: desktop-app.test.mjs "N opens the new-task form, Return adds the task". Simulator: `add-save-return` in [Add a task](./add-task.md), with `--role button --name "New task N"`.
- `keys-field-edit` — in the new-task field, Backspace deletes the character before the caret and the Left arrow moves the caret. No test:

  ```sh
  control-mobile tap --role button --name "New task N"
  control-mobile wait --role textField --name "Task"
  control-mobile type "Abcd"
  control-mobile press Backspace
  control-mobile snapshot | grep -F 'textField "Task" [value="Abc"'
  control-mobile press ArrowLeft
  control-mobile type "X"
  control-mobile snapshot | grep -F 'textField "Task" [value="AbXc"'
  ```

- `keys-escape` — Escape closes the new-task form. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding"

  ```sh
  control-mobile tap --role button --name "New task N"
  control-mobile wait --role textField --name "Task"
  control-mobile press Escape
  control-mobile wait --role textField --name "Task" --gone --timeout 2000
  ```

- `keys-list-from-field` — with the new-task field focused, Command-`1` to Command-`5` show Inbox, Today, Upcoming, Anytime and Trash and close the form. Covered by: desktop-app.test.mjs "Command-2 with the new-task form open closes the form". Run this for `3` and `Complete: Book flights`, `4` and `Complete: Paint the fence`, `1` and `Complete: Buy milk`, then `5` with `wait --role button --name "Restore: Old rope"`. The second tap gives the field the keyboard when the form was left open:

  ```sh
  control-mobile tap --role button --name "New task N"
  control-mobile wait --role textField --name "Task"
  control-mobile tap --role textField --name "Task"
  control-mobile press 3 --mod meta
  control-mobile wait --role switch --name "Complete: Book flights"
  ```

- `keys-list` — Command-`1` to Command-`5` with no field focused. Covered by: desktop-app.test.mjs "Command-1 to Command-5 show the Inbox, Today, Upcoming, Anytime and Trash". No simulator recipe: neither `control-mobile` nor the simulator tool sends it.
- `keys-new-task` — `N` opens the new-task form. Covered by: desktop-app.test.mjs "N opens the new-task form". Simulator tool: `text` `n`, then `control-mobile wait --role textField --name "Task"`. `text` with a title and `press_key` `return` add it, as `add-save-return` checks.
- `keys-shortcuts-list` — `?` opens the keyboard shortcuts list with the keyboard in its search field. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them, and Escape closes them". Simulator tool: `text` `?`, then `control-mobile wait --role textField --name "Search shortcuts"`; `control-mobile press Escape` and the same `wait` with `--gone --timeout 2000` close it.
- `keys-row` — with a row focused, `J`/`K` and the Down/Up arrows move between rows, Space ticks, Return opens the title for renaming, `T` plans for today, `R` opens the repeat form, and Delete or Backspace moves the task to Trash. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows, Space ticks"; desktop-app.test.mjs "Return on a focused row edits its title in place"; desktop-app.test.mjs "T on an Inbox row moves its lines to the end of Tasks.md"; desktop-app.test.mjs "R on a row opens the repeat dialog"; desktop-app.test.mjs "Delete on a row moves its lines to the end of Trash.md"; desktop-app.test.mjs "Backspace and the row's Move to Trash button delete a task of Tasks.md". Simulator tool, one key per call, each checked with `control-mobile snapshot` and the file compares:
  - `text` `j` with nothing focused: `switch "Complete: Buy milk" [value="0", focused]`. `j` again or `press_key` `down` moves `focused` to `Call mum`; `k` or `up` moves it back.
  - `press_key` `return`: `textField "Rename: <title>" [value="<title>", focused]`. `text` with a new title and `press_key` `return` write it to the task's line.
  - `text` `r`: the Repeat form opens with no menu open: `snapshot` has no `[selected]` button. `control-mobile tap --role button --name "Cancel"`; the files are unchanged.
  - `text` `t`: the toast `Moved to Today: <title>`; the lines leave `Inbox.md`, and `Tasks.md` gains `- [ ] <title> when:<today> ^<id>` with the task's indented lines. The keyboard moves to the next row.
  - `text` with a space: `[value="1"]`, the toast `Completed: <title>`, and the line is `- [x] <title> done:<today>`.
  - `press_key` `delete` (the page gets Backspace) or `forward_delete`: the toast `Moved to Trash: <title>`, and `Trash.md` gains `- [ ] <title> from:Inbox.md deleted:<today> ^<id>`.

- `keys-narrow-window` — in a window under 600 points wide the keys act on the phone layout: `N` opens the sheet, and Command-`4` and Command-`5` show Anytime and Trash with `‹ Browse` over the title; from Browse, where the + button is hidden, `N` opens nothing. Covered by: mobile-windows.test.mjs "in a narrow window the hardware keys act on the phone layout"; mobile-windows.test.mjs "in a narrow window N adds nothing from Browse". Simulator tool, in `window-stage-smallest` of [iPad window sizes](./ipad-windows.md): `text` `n`, then `control-mobile wait --role textField --name "Task"`.
- `keys-row-narrow-window` — the row keys write the same bytes in the narrowest window as in a full-screen one. Covered by: mobile-windows.test.mjs "the row keys write the same bytes in the narrowest window and in a full-screen one". Simulator tool: the `keys-row` recipe in the 375 point window of `window-narrowest`.
- `keys-repeat-dialog` — `R` opens the Repeat form with the keyboard on the dialog, not on a menu, since iOS opens a menu that takes the keyboard; Tab moves it to the `Repeat` menu and Escape gives it back to the row. Covered by: mobile-windows.test.mjs "R opens the Repeat dialog with the keyboard on the dialog".
- `keys-repeat-form` — in the Repeat form Tab and Shift-Tab reach every control, the weekday buttons and `Cancel` and `OK` too; from the dialog, a button or a menu they give a menu or the last day the keyboard without opening iOS's menu or day picker; Up and Down move a menu one choice or the last day one day, Space presses a weekday, Return applies the form from anything but a button, and Escape closes it. Covered by: mobile-windows.test.mjs "with a hardware keyboard and no menu, Tab reaches every control of the Repeat form"; mobile-windows.test.mjs "with a hardware keyboard and no menu, the arrow keys set the day rule and the last day"; mobile-windows.test.mjs "with a hardware keyboard, Escape from a menu of the Repeat form closes it". Simulator, after `text` `r` of `keys-row` on `Buy milk`; `control-mobile press` sends a key only from a text field, and the simulator tool sends no Tab:

  ```sh
  control-mobile tap --role textField --name "Count"
  control-mobile press Tab
  control-mobile page "document.activeElement.getAttribute('aria-label')"
  ```

  It prints `"Monday"`. Then the tool's `set_keyboard` `hide` and `text` with a space: the `Mon` button is pressed. `control-mobile tap --role textField --name "Count"` and `press Enter`: the form closes and the line is `- [ ] Buy milk repeat:weekly@mon`.

## Gotchas

- A `press` that prints `pressed`, and a tool call that answers `Typed` or `Pressed`, sent the key; they do not say the page acted. The check after it is the proof.
- Command with the number of the list on screen takes the keyboard out of the field and leaves the form open. A tap on `New task N` then does not give it back: tap the field.
- Some Command presses from the field do not reach the page: the `wait` after it exits 1 with the form still open. Tap the field, press again, and report the miss.
- After `press 5 --mod meta` the sidebar can keep showing `⌘1` to `⌘5` in place of the counts, so `button "Inbox 3"` reads `button "Inbox"`. `--contains "Inbox"` matches both. A key with no Command typed into the field brings the counts back. Whether a real keyboard does this is not known.
- A page test of a key shows the page's key handling in Chrome, not that iOS delivers the key to WKWebView.
- Tab from `Count` to a menu opens iOS's menu, also when the page moves the focus in a timer after the key: `Ends` in a daily rule, `Unit` in an after-completion rule. In the open menu the simulator tool's Down, Space and Return and XCUITest's Escape, Space and Tab neither reached the page nor closed the menu; XCUITest's Down and Return reached the page in 1 of 2 tries, with the menu still open. A tap outside closes it. The page tests' iOS stand-in records it as `focus on <menu>`.
