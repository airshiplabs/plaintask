# Add a task

A tap opens the new-task form, the person types a title, and Add task or Return writes the task to the end of the list's file. In the phone layout the form is a sheet that sits above the on-screen keyboard; in the sidebar layout it is the desktop's form under the header. What is saved, and the cases of a blank title, fields in a title and a failed save, are in [Add a task](../add-task.md).

## Use cases

- As a person who thinks of a task while out, I tap +, type it and tap Add task.

## Sub-features

- `add-open`: the + button (phone layout) or `New task` in the header (sidebar layout) opens the form with the keyboard in the field `Task`.
- `add-save-button`: `Add task` appends `- [ ] <title>` to the list's file, closes the form and shows the new row.
- `add-save-return`: Return in the field does the same.
- `add-not-in-browse`: Browse and Trash have no + button.

## How to get to it (user POV)

- Phone layout: tap the + button over the tab bar, named `New task`.
- Sidebar layout: tap `New task` in the header.
- Hardware keyboard: `N`. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen.

- **`add-open`.** Action: tap `New task`. Result: the field `Task` shows, with the placeholder `e.g. Call the tiler`, and has the keyboard. The on-screen keyboard is up on a simulator that shows it: see "The on-screen keyboard" in `verify-mobile`. File: unchanged. Handle: `--role button --contains "New task"` matches the button in both layouts; `--role textField --name "Task"`. Run `control-mobile tap --role button --contains "New task"`. It prints `tapped button with "New task" in its name at <frame>`. Run `control-mobile wait --role textField --name "Task"`. It prints `found after <n> ms: textField "Task"`.
- **`add-save-button`.** Action: type `Order floor tiles`, tap `Add task`. Result: the form closes and a fourth row, `Order floor tiles`, shows. File: `Inbox.md` is the baseline file with `- [ ] Order floor tiles` as a new last line; the other two files are unchanged. Handle: button `Add task`. Run `control-mobile type "Order floor tiles"`. It prints `typed "Order floor tiles" on the hardware keyboard`. Run `control-mobile tap --role button --name "Add task"`, `control-mobile wait --role textField --name "Task" --gone` and `control-mobile wait --role switch --name "Complete: Order floor tiles"`. They print `tapped`, `gone` and `found`. Run `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n')`. It prints nothing and exits 0.
- **`add-save-return`.** Action: with the title typed, press Return. Result and file: as `add-save-button`. Run `control-mobile type $'\n'` in place of the tap on `Add task`: it is Return on a hardware keyboard. In the phone layout with the on-screen keyboard up, `control-mobile tap --role button --name "return"` taps the on-screen key, which is a person's path on a phone. It prints `tapped button "return" at <frame>`.
- **`add-not-in-browse`.** Page tier only: `control-desktop launch --app mobile`, `control-desktop click --role button --name "Browse"`, then `control-desktop wait --role button --name "New task" --gone --timeout 500`. On 2026-12-03 they printed `tapped button "Browse" at 352,816` and `gone after 1 ms: button "New task"`; after `control-desktop click --role button --name "Trash"` (`tapped button "Trash" at 201,227`) the same `wait` printed `gone after 1 ms: button "New task"`. It does not show the app in WKWebView.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points, on-screen keyboard shown), in three runs from the baseline folder:

- `add-open`: `tapped button with "New task" in its name at 326,708 56 x 57`, then `found after 76 ms: textField "Task"`. After the title was typed, `control-mobile snapshot` held `textField "Task" [value="Order floor tiles", placeholder="e.g. Call the tiler", focused] (16,352 370 x 39)`, `button "Add task" (303,429 83 x 33)` and `keyboard (0,590 402 x 226)`.
- `add-save-button`, the first add of a run: `typed "Order floor tiles" on the hardware keyboard`, `tapped button "Add task" at 303,429 83 x 33`, `gone after 50 ms: textField "Task"`, `found after 56 ms: switch "Complete: Order floor tiles"`. The `cmp` of `Inbox.md` and those of `Tasks.md` and `Trash.md` against the baseline files printed nothing and exited 0.
- `add-save-return` with the hardware key: `typed "Order floor tiles" on the hardware keyboard`, `typed "\n" on the hardware keyboard`, `gone after 29 ms: textField "Task"`, `found after 31 ms: switch "Complete: Order floor tiles"`, and the three `cmp`s exited 0.
- `add-save-return` with the on-screen key: `tapped button "return" at 301,759 99 x 54`, `gone after 16 ms: textField "Task"`, `found after 16 ms: switch "Complete: Order floor tiles"`, and the `cmp` exited 0. In the same run a second task was added with the button: `tapped button with "New task" in its name at 324,706 60 x 60`, `typed "Seal the grout" on the hardware keyboard`, `tapped button "Add task" at 303,429 83 x 33`, `gone after 29 ms: textField "Task"`, `found after 25 ms: switch "Complete: Seal the grout"`, and `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n- [ ] Seal the grout\n')` exited 0.

Failing on iphone, 2026-12-03, `add-save-button` on the open that follows an add by `type $'\n'`:

- After the `add-save-return` run with the hardware key above, `control-mobile tap --role button --contains "New task"`, `control-mobile wait --role textField --name "Task"` and `control-mobile type "Seal the grout"` passed. `control-mobile tap --role button --name "Add task"` printed `tapped button "Add task" at 303,573 83 x 33` and exited 0.
- `control-mobile wait --role textField --name "Task" --gone --timeout 3000` printed `textField "Task" was still there after 3000 ms` and exited 1. `control-mobile wait --role switch --name "Complete: Seal the grout" --timeout 3000` printed `switch "Complete: Seal the grout" did not appear after 3000 ms`. `Inbox.md` did not gain the line.
- Cause, as far as it is known: the button is drawn from y 573 to 606 and the on-screen keyboard starts at y 590, so the touch at the button's centre lands on the keyboard and types a letter. `control-mobile page 'JSON.stringify({scrollY, viewportTop: visualViewport.offsetTop, viewportHeight: visualViewport.height, innerHeight, keyboard: getComputedStyle(document.documentElement).getPropertyValue("--keyboard")})'` printed `{"scrollY":234,"viewportTop":234,"viewportHeight":478,"innerHeight":640,"keyboard":"0px"}`. On the open that follows an add by the on-screen `return` key it printed `{"scrollY":0,"viewportTop":0,"viewportHeight":478,"innerHeight":874,"keyboard":"396px"}` and `Add task` was at `303,429`. Whether a keyboard attached to a real iPhone leaves the page in this state is not known.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), in one run:

- `add-open`: `tapped button with "New task" in its name at 877,56 131 x 33`, then `found after 242 ms: textField "Task"`.
- `add-save-return`: `typed "Order floor tiles" on the hardware keyboard`, `typed "\n" on the hardware keyboard`, `gone after 54 ms: textField "Task"`, `found after 31 ms: switch "Complete: Order floor tiles"`, and the three `cmp`s exited 0.
- `add-save-button`, for a second task: `tapped button with "New task" in its name at 877,56 131 x 33`, `found after 60 ms: textField "Task"`, `typed "Seal the grout" on the hardware keyboard`, `tapped button "Add task" at 925,216 83 x 34`, `gone after 93 ms: textField "Task"`, `found after 55 ms: switch "Complete: Seal the grout"`, and `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Order floor tiles\n- [ ] Seal the grout\n')` exited 0.

## Gotchas

- `type` needs the keyboard in a field: wait for the field `Task` first. A `type` sent with no field focused exits 2 with `Failed to synthesize event: Neither element nor any descendant has keyboard focus`; the run stays healthy.
- In the phone layout, after an add by `type $'\n'`, relaunch before the next `New task`, or add with the on-screen `return` key or `Add task`: see the failing bullet above.
- `type` is a hardware keyboard to iOS. Set the simulator to show the on-screen keyboard before a phone-layout run, or the sheet is drawn at the bottom of the screen: see "The on-screen keyboard" in `verify-mobile`.
- The simulator's field capitalises a first letter typed as lower case. Type the title with a capital first letter, as the recipes do.
- In the phone layout a long toast covers the + button for its 5 s (seen on the page tier at 402 px wide). Wait for `Undo` to go before a tap on `New task`.
