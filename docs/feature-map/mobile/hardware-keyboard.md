# Hardware keyboard

With a keyboard attached to an iPad, the page takes the desktop app's keys: one key opens the new-task form, others move between rows, tick, rename, plan, repeat and delete the focused task, and Command with a number shows a list. What each key does is in [Keyboard navigation](../keyboard-navigation.md), [Keyboard shortcuts list](../keyboard-shortcuts-help.md) and the desktop file of each feature. The simulator tier sends a key only while a text field of the page has the keyboard, so it proves the keys of the new-task field. The keys the page takes with no field focused have a page-tier check or none.

## Use cases

- As a person with a keyboard on my iPad, I add, tick and move between tasks without touching the screen.

## Sub-features

- `keys-type-return`: with the new-task field focused, typed text goes into the field and Return adds the task.
- `keys-field-edit`: with the new-task field focused, Backspace deletes the character before the caret and the Left arrow moves the caret.
- `keys-list-from-field`: with the new-task field focused, Command-`1` to Command-`5` show Inbox, Today, Upcoming, Anytime and Trash.
- `keys-list`: Command-`1` to Command-`5` with no field focused.
- `keys-new-task`: `N` opens the new-task form.
- `keys-shortcuts-list`: `?` opens the keyboard shortcuts list.
- `keys-row`: with a row focused, `J` and `K` move to the next and the previous row, Space ticks the task, Return opens its title for renaming, `T` plans it for today, `R` opens the repeat form, and Delete or Backspace moves it to Trash.
- `keys-escape`: Escape closes the new-task form.

## How to get to it (user POV)

- Attach a keyboard to the iPad, open the app and press the key. `T` and `R` have no touch entry point in the app.
- In the simulator tier: `control-mobile type <text>` and `control-mobile press <key> [--mod meta]`.

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder with `--device ipad`, with Inbox on screen. A `press` that prints `pressed <key> on the hardware keyboard` and exits 0 sent the key; it does not say the app acted. The `wait`, the `snapshot` or the `cmp` after it is the check.

- **`keys-type-return`.** Action: tap `New task`, type `Order floor tiles`, press Return. Result: the form closes and the row shows. File: `Inbox.md` gains `- [ ] Order floor tiles` as its last line. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile type "Order floor tiles"`, `control-mobile press Enter` and `control-mobile wait --role switch --name "Complete: Order floor tiles"`. Run `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n')`. It prints nothing and exits 0. `control-mobile type $'\n'` is the same key as `press Enter`.
- **`keys-field-edit`.** Action: tap `New task`, type `Abcd`, press Backspace, press the Left arrow, type `X`. Result: the field holds `Abc`, then `AbXc`. File: unchanged. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile type "Abcd"`, `control-mobile press Backspace` and `control-mobile snapshot`: the tree holds `textField "Task" [value="Abc", ...]`. Run `control-mobile press ArrowLeft`, `control-mobile type "X"` and `control-mobile snapshot`: the tree holds `value="AbXc"`.
- **`keys-list-from-field`.** Action: give the new-task field the keyboard, then press Command with a number. Result: the list of that number shows and the form closes. File: unchanged. Before each key run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"` and `control-mobile tap --role textField --name "Task"`: the first opens the form when it is closed, and the last gives the field the keyboard when the form was left open. `control-mobile snapshot` then holds `textField "Task" [..., focused]`. Run `control-mobile press 3 --mod meta` and `control-mobile wait --role switch --name "Complete: Book flights"`. The same with `4` and `Complete: Paint the fence`, with `1` and `Complete: Buy milk`, and last with `5` and `--role button --name "Restore: Old rope"`: Trash has no `New task` button.
- **`keys-list`.** Action: with no field focused, press Command-`2`. Result: Today shows. Page tier only: `control-desktop press 2 --mod meta`, then `control-desktop wait --role heading --name "Today"`.
- **`keys-new-task`.** Action: with Inbox on screen and no field focused, press `N`. Result: the field `Task` shows. Page tier only: `control-desktop press n`, then `control-desktop wait --role textbox --name "Task"`.
- **`keys-shortcuts-list`.** Action: press `?`. Result: the list headed `Keyboard shortcuts` shows. Command: TBD.
- **`keys-row`.** Action: tap the title `Call mum`, which puts the focus ring on its checkbox, then press a key. Result and file: as the desktop file of each key says. Page tier only, for Space: `control-desktop press j`, `control-desktop press Space`, then `control-desktop wait --role button --name "Undo"`. For `K`, `T`, `R`, Return, Backspace and Delete: Command: TBD.
- **`keys-escape`.** Action: tap `New task`, press Escape. Result: the form closes. File: unchanged. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile press Escape` and `control-mobile wait --role textField --name "Task" --gone --timeout 2000`. It prints `gone after <n> ms: textField "Task"`.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, Xcode 27.2, window 1032 x 1376 points), in one run:

- `keys-field-edit`: `tapped button "New task N" at 877,56 131 x 33`, `found after 1190 ms: textField "Task"`, `typed "Abcd" on the hardware keyboard`, `pressed Backspace on the hardware keyboard`, and the snapshot held `textField "Task" [value="Abc", placeholder="e.g. Call the tiler", focused] (244,140 764 x 38)`. Then `pressed ArrowLeft on the hardware keyboard`, `typed "X" on the hardware keyboard`, and the snapshot held `value="AbXc"`.
- `keys-escape`, from that field: `pressed Escape on the hardware keyboard`, then `gone after 36 ms: textField "Task"`. The `cmp` of each of the three files against its baseline file printed nothing and exited 0.
- `keys-type-return`: `tapped button "New task N" at 877,56 131 x 33`, `found after 74 ms: textField "Task"`, `typed "Order floor tiles" on the hardware keyboard`, `pressed Enter on the hardware keyboard`, `gone after 57 ms: textField "Task"`, `found after 53 ms: switch "Complete: Order floor tiles"`, and the three `cmp`s exited 0. It is also proved on iphone: see `add-save-return` in [Add a task](./add-task.md).
- `keys-list-from-field`: before each key, `tapped button "New task N" at 877,56 131 x 33`, `found after <n> ms: textField "Task"`, `tapped textField "Task" at 244,140 764 x 38`, and the snapshot held `textField "Task" [value="e.g. Call the tiler", placeholder="e.g. Call the tiler", focused]`. Then `pressed meta+3 on the hardware keyboard` and `found after 38 ms: switch "Complete: Book flights"`; `pressed meta+4` and `found after 64 ms: switch "Complete: Paint the fence"`; `pressed meta+4` again, which left the form open with the keyboard out of the field; `pressed meta+1` and `found after 52 ms: switch "Complete: Buy milk"`; `pressed meta+5` and `found after 58 ms: button "Restore: Old rope"`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), in one run, for `keys-field-edit` and `keys-escape`: `typed "Abcd" on the hardware keyboard`, `pressed Backspace on the hardware keyboard`, and the snapshot held `textField "Task" [value="Abc", placeholder="e.g. Call the tiler", focused] (16,352 370 x 39)`; `pressed Escape on the hardware keyboard`, then `gone after 51 ms: textField "Task"`.

Not driven on the simulator tier: `keys-list`, `keys-new-task`, `keys-shortcuts-list` and `keys-row`. On ipad, 2026-12-03, in the run above, no text field had the keyboard, so the driver sent no key:

- From Inbox, `control-mobile press 2 --mod meta`, `control-mobile press n` and `control-mobile press "?"` each printed `nothing in the app has the keyboard, and XCUITest sends a key only to an element that has it. Tap a text field first.` and exited 1.
- `control-mobile tap --role staticText --name "Call mum"` printed `tapped staticText "Call mum" at 278,161 61 x 19` and the snapshot held `switch "Complete: Call mum" [value="0", focused] (244,159 22 x 23)`. `control-mobile press j`, `k`, `t`, `r`, `Enter`, `Space`, `Backspace`, `Delete` and `ArrowDown` each printed the same line and exited 1. The tree saved after them was the same as the tree saved before them, and the three files were byte for byte what they were.
- With the new-task field focused, `control-mobile press Delete` printed `the driver cannot send "Delete". It sends one character, or one of: ArrowDown ArrowLeft ArrowRight ArrowUp Backspace Enter Escape Space Tab` and exited 1, and `control-mobile press Backspace --mod meta` printed `the driver cannot send Backspace with a modifier: XCUITest then sends the modifier alone. Send Backspace with no --mod.` and exited 1.

Why the driver refuses, from runs of the same day: sent with XCUITest's `typeKey` while no text field had the keyboard, `2` with Command, `n`, `?`, `j`, `k`, `t` and `r` changed nothing on screen or in the files, and a `keydown` listener added to the page with `control-mobile page` recorded no event. Sent with `typeKey` while the field had it, Backspace, Return and Escape changed nothing, and the listener recorded no event for Delete, Home or End, and only `Shift` for Backspace, Return, Escape and Tab with Shift. The simulators were booted without the Simulator app's window. Whether a keyboard attached to a real iPad sends a key to the page with no field focused is not known: no device was used.

Page tier only, 2026-12-03, for `keys-new-task`, `keys-escape`, `keys-list` and Space of `keys-row`: on a run launched with `control-desktop launch --app mobile --viewport 1032x1376 --insets 32,0,20,0` on the baseline `Inbox.md`, `control-desktop press n` then `control-desktop wait --role textbox --name "Task"` printed `found after 129 ms: textbox "Task"`; `control-desktop press Escape` then the same `wait` with `--gone` printed `gone after 2 ms: textbox "Task"`; `control-desktop press 2 --mod meta` then `control-desktop wait --role heading --name "Today"` printed `found after 18 ms: heading "Today"`; `control-desktop press 1 --mod meta`, `control-desktop press j` and `control-desktop press Space` printed `pressed Space with the keyboard in checkbox "Complete: Buy milk"`, then `control-desktop wait --role button --name "Undo"` printed `found after 9 ms: button "Undo"` and `control-desktop file` showed `- [x] Buy milk done:2026-12-03`. It does not show iOS delivering a key to WKWebView.

## Gotchas

- `press` exits 0 when the key was sent and the app does nothing with it. Never read `pressed` as proof.
- The simulator tier sends a key only while a text field of the page has the keyboard. Return, Escape and Command with the number of another list close the new-task form, so the key after them has no field.
- Command with the number of the list on screen takes the keyboard out of the field and leaves the form open. A tap on `New task N` then does not give it back: tap the field.
- A page-tier pass of a key shows the page's key handling in Chrome. It does not show that iOS delivers the key to the page.
- `type` with no field focused exits 2 with `Failed to synthesize event: Neither element nor any descendant has keyboard focus`.
