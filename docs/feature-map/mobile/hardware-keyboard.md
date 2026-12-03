# Hardware keyboard

With a keyboard attached to an iPad, the page takes the desktop app's keys: one key opens the new-task form, others move between rows, tick, rename, plan, repeat and delete the focused task, and Command with a number shows a list. What each key does is in [Keyboard navigation](../keyboard-navigation.md), [Keyboard shortcuts list](../keyboard-shortcuts-help.md) and the desktop file of each feature. On the iPad simulator, on 2026-12-03, a key reached the page only while a text field in the page had the keyboard. Most recipes below are marked failing for that reason.

## Use cases

- As a person with a keyboard on my iPad, I add, tick and move between tasks without touching the screen.

## Sub-features

- `keys-type-return`: with the new-task field focused, typed text goes into the field and Return adds the task.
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

Preconditions: a run launched on the baseline folder with `--device ipad`, with Inbox on screen. Every `press` below printed `pressed <key> on the hardware keyboard` and exited 0, whether or not the app acted: the `wait` or the `cmp` after it is the check.

- **`keys-type-return`.** Action: tap `New task`, type `Order floor tiles`, press Return. Result: the form closes and the row shows. File: `Inbox.md` gains `- [ ] Order floor tiles` as its last line. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile type "Order floor tiles"`, `control-mobile type $'\n'` and `control-mobile wait --role switch --name "Complete: Order floor tiles"`. Run `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n')`. It prints nothing and exits 0.
- **`keys-list-from-field`.** Action: tap `New task` so the field has the keyboard, then press Command with a number. Result: the list of that number shows. File: unchanged. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile press 3 --mod meta` and `control-mobile wait --role switch --name "Complete: Book flights"`. The same with `4` and `Complete: Paint the fence`, with `1` and `Complete: Buy milk`, and with `5` and `--role button --name "Restore: Old rope"`.
- **`keys-list`.** Action: with no field focused, press Command-`2`. Result: Today shows. Run `control-mobile press 2 --mod meta`, then `control-mobile wait --role switch --name "Complete: Pay rent"`.
- **`keys-new-task`.** Action: with Inbox on screen and no field focused, press `N`. Result: the field `Task` shows. Run `control-mobile press n`, then `control-mobile wait --role textField --name "Task" --timeout 2000`.
- **`keys-shortcuts-list`.** Action: press `?`. Result: the list headed `Keyboard shortcuts` shows. Run `control-mobile press "?"`, then `control-mobile wait --role staticText --name "Keyboard shortcuts" --timeout 2000`.
- **`keys-row`.** Action: tap the title `Call mum`, which gives its checkbox the keyboard, then press a key. Result and file: as the desktop file of each key says. Run `control-mobile tap --role staticText --name "Call mum"` and `control-mobile snapshot --save keys-row-focused`: the tree holds `switch "Complete: Call mum" [value="0", focused]`. Run `control-mobile press j`, `k`, `t`, `r`, `Enter`, `Space`, `Backspace` and `Delete`, each as its own run from the baseline folder, with the check of the desktop file after it.
- **`keys-escape`.** Action: tap `New task`, press Escape. Result: the form closes. File: unchanged. Run `control-mobile tap --role button --name "New task N"`, `control-mobile wait --role textField --name "Task"`, `control-mobile press Escape` and `control-mobile wait --role textField --name "Task" --gone --timeout 2000`.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), in one run:

- `keys-type-return`: `tapped button "New task N" at 877,56 131 x 33`, `found after 74 ms: textField "Task"`, `typed "Order floor tiles" on the hardware keyboard`, `typed "\n" on the hardware keyboard`, `found after 26 ms: switch "Complete: Order floor tiles"`, and the `cmp` exited 0. It is also proved on iphone: see `add-save-return` in [Add a task](./add-task.md).
- `keys-list-from-field`: `pressed meta+3 on the hardware keyboard` then `found after 30 ms: switch "Complete: Book flights"`; `pressed meta+4` then `found after 53 ms: switch "Complete: Paint the fence"`; `pressed meta+1` then `found after 30 ms: switch "Complete: Buy milk"`; `pressed meta+5` then `found after 28 ms: button "Restore: Old rope"`. In an earlier run of the same day Command-`1` and Command-`5` did not change the list from the focused field.

Failing on ipad, 2026-12-03, in the same run. In each case the key did not reach the page:

- `keys-list`: after the Return of `keys-type-return`, with no field focused, `control-mobile press 2 --mod meta` printed `pressed meta+2 on the hardware keyboard`, and the `wait` printed `switch "Complete: Pay rent" did not appear after 10000 ms` and exited 1. Later in the run, from Inbox, the same pair printed `switch "Complete: Pay rent" did not appear after 2000 ms`.
- `keys-new-task`: `pressed n on the hardware keyboard`, then `textField "Task" did not appear after 2000 ms`, exit 1.
- `keys-shortcuts-list`: `pressed ? on the hardware keyboard`, then `staticText "Keyboard shortcuts" did not appear after 2000 ms`, exit 1.
- `keys-row`: with `switch "Complete: Call mum" [value="0", focused]` in the tree, `press j`, `k`, `t`, `r`, `Enter`, `Space`, `Backspace` and `Delete` were run one after the other, each printing `pressed`. The tree saved after them (`keys-after`) was the same as the tree saved before them (`keys-row-focused`), with the keyboard still on `Complete: Call mum`. `Inbox.md`, `Tasks.md` and `Trash.md` were byte for byte what they were before the eight keys.
- `keys-escape`: `pressed Escape on the hardware keyboard`, then `textField "Task" was still there after 2000 ms`, exit 1.

Cause, as far as it is known: in an earlier run of the same day a `keydown` listener added to the page with `control-mobile page` recorded no event for a key pressed while no text field had the keyboard, and recorded the keys pressed while the new-task field had it. The simulator tool's `press_key` gave the same result. The simulators were booted without the Simulator app's window. Whether a keyboard attached to a real iPad sends these keys to the page is not known: no device was used.

Page tier only, 2026-12-03, for `keys-new-task`, `keys-escape`, `keys-list` and Space of `keys-row`: on a run launched with `control-desktop launch --app mobile --viewport 1032x1376 --insets 32,0,20,0` on the baseline `Inbox.md`, `control-desktop press n` then `control-desktop wait --role textbox --name "Task"` printed `found after 129 ms: textbox "Task"`; `control-desktop press Escape` then the same `wait` with `--gone` printed `gone after 2 ms: textbox "Task"`; `control-desktop press 2 --mod meta` then `control-desktop wait --role heading --name "Today"` printed `found after 18 ms: heading "Today"`; `control-desktop press 1 --mod meta`, `control-desktop press j` and `control-desktop press Space` printed `pressed Space with the keyboard in checkbox "Complete: Buy milk"`, then `control-desktop wait --role button --name "Undo"` printed `found after 9 ms: button "Undo"` and `control-desktop file` showed `- [x] Buy milk done:2026-12-03`. It does not show iOS delivering a key to WKWebView.

## Gotchas

- `press` exits 0 when the app does nothing with the key. Never read `pressed` as proof.
- A key works here only while a text field of the page has the keyboard. Return in the new-task field closes the form, so the key after it has no field.
- A page-tier pass of a key shows the page's key handling in Chrome. It does not show that iOS delivers the key to the page.
- `type` with no field focused exits 2 with `Failed to synthesize event: Neither element nor any descendant has keyboard focus`.
