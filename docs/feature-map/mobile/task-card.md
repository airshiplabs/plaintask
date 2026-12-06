# Open a task's card

A tap on a task row opens the task's card in place of the row: the title in a text field, a chip for each of the task's plan, due day and repeat, and an icon for each it has not. A tap outside the card, or Return in the title field, saves and closes it. What a rename, a day and a repeat write is the same as on the desktop: see [Rename a task](../rename-task.md), [Set a task's dates](../set-dates.md) and [Repeat a task](../repeat-task.md).

## Use cases

- As a person with my phone in my hand, I tap a task to fix its title or add a tag.
- As a person planning my day, I tap a task, tap When and pick Today, or tap the × on its day to take the plan off.
- As a person on an iPad, I make a task repeat from its card.

## Sub-features

- `card-open-tap`: a tap on a row's title opens its card with the title field focused; a tap outside it closes it and writes nothing.
- `card-rename`: text typed in the title field is saved on a tap outside or on Return; a `#tag` typed there is written as a tag.
- `card-pick-day`: the When icon opens a day picker; `Today` moves the task from Inbox to Today and the toast's `Undo` puts it back.
- `card-clear`: the × on the When chip, `Remove plan`, moves a task planned for today to Anytime.
- `card-repeat`: the Repeat icon opens the Repeat dialog; `OK` writes `repeat:weekly`, and the chip's × `Stop repeating` removes it.
- `card-targets`: each chip, × and icon in the card is 48 points tall, and each × and icon 48 points wide.
- `card-no-trash`: a tap on a Trash row opens no card.

## How to get to it (user POV)

- Both layouts: tap the task's title in its row.
- Hardware keyboard: Return on the selected row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen. `D="$(date +%F)"`. Each step starts with the card closed.

- **`card-open-tap`.** Action: tap `Buy milk`, then the list heading `Inbox`. Result: the card opens with the field `Rename: Buy milk` focused and the icons `When`, `Due day` and `Repeat`; then it closes. File: unchanged. Handle: `--role staticText --name "Buy milk"`; `--role textField --name "Rename: Buy milk"`; `--role staticText --name "Inbox"`. Run `control-mobile tap --role staticText --name "Buy milk"`, then `control-mobile wait --role textField --name "Rename: Buy milk"`. It prints `found`. Run `control-mobile tap --role staticText --name "Inbox"` and `control-mobile wait --role textField --name "Rename: Buy milk" --gone`. It prints `gone`. Run `control-mobile file | cmp - .verify/mobile/Inbox.md`, the same with `--tasks` and `Tasks.md`, and with `--trash` and `Trash.md`. Each prints nothing and exits 0.
- **`card-rename`.** Action: tap `Call mum`, type `Call mum #phone`, tap `Inbox`; then open it again, type `Call mum` in place of the title and press Return. Result: the card closes each time. File: `Inbox.md` has `- [ ] Call mum #phone`, then the baseline file again. Run `control-mobile tap --role staticText --name "Call mum"`, `control-mobile wait --role textField --name "Rename: Call mum"`, `control-mobile type "Call mum #phone"` and `control-mobile tap --role staticText --name "Inbox"`. Run `control-mobile file | cmp - <(sed 's/^- \[ \] Call mum$/- [ ] Call mum #phone/' .verify/mobile/Inbox.md)`. It prints nothing and exits 0. Open the card again: `snapshot` shows `textField "Rename: Call mum" [value="Call mum #phone", focused]`. Run `control-mobile type "Call mum"`, `control-mobile press Enter` and `control-mobile wait --role textField --name "Rename: Call mum" --gone`, then `control-mobile file | cmp - .verify/mobile/Inbox.md`. It prints nothing and exits 0.
- **`card-pick-day`.** Action: tap `Water plants`, tap `When`, tap `Today`, then tap `Undo` on the toast; then the same without `Undo`. Result: with `Undo` the row stays; without it the row leaves Inbox. File: with `Undo` both files are the baseline; without it `Inbox.md` loses `Water plants` and `Tasks.md` ends with `- [ ] Water plants when:<today> ^<id>`. Handle: `--role button --name "When"`; the picker's `--role switch --name "Today"`. Run `control-mobile tap --role staticText --name "Water plants"`, `control-mobile wait --role textField --name "Rename: Water plants"`, `control-mobile tap --role button --name "When"`, `control-mobile wait --role switch --name "Today"`, `control-mobile tap --role switch --name "Today"`, and as the next command `control-mobile tap --role button --name "Undo" --quick`. Then `control-mobile wait --role switch --name "Complete: Water plants"`, `control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/mobile/Inbox.md` and `control-mobile file --tasks | cmp - .verify/mobile/Tasks.md`. Each `cmp` prints nothing and exits 0. Again without `Undo`: `control-mobile wait --role switch --name "Complete: Water plants" --gone`, then `control-mobile file | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n')` and `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(cat .verify/mobile/Tasks.md; printf -- "- [ ] Water plants when:$D\n")`. Each prints nothing and exits 0.
- **`card-clear`.** Action: after `card-pick-day`, tap the tab or item `Today`, tap `Pay rent`, tap the × on its `When: Today` chip. Result: the row leaves Today; the toast reads `Moved to Anytime: Pay rent`. File: `Tasks.md` has `- [ ] Pay rent` with no `when:`. Handle: `--role button --name "When: Today"`; `--role button --name "Remove plan"`. Run `control-mobile tap --role button --contains "Today"`, `control-mobile tap --role staticText --name "Pay rent"`, `control-mobile wait --role textField --name "Rename: Pay rent"`, `control-mobile tap --role button --name "Remove plan"` and `control-mobile wait --role switch --name "Complete: Pay rent" --gone`. Run `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf -- '- [ ] Pay rent\n'; sed -n 2,3p .verify/mobile/Tasks.md; printf -- "- [ ] Water plants when:$D\n")`. It prints nothing and exits 0.
- **`card-repeat`.** Action: tap `Call mum`, tap `Repeat`, tap `OK` in the dialog; open the card again and tap the × `Stop repeating`. Result: the card shows the chip `Repeat: Weekly`; then the chip goes. File: `Inbox.md` has `- [ ] Call mum repeat:weekly`, then the baseline file again. Handle: `--role button --name "Repeat"`; `--role button --name "OK"`; `--role button --name "Stop repeating"`. Run `control-mobile tap --role staticText --name "Call mum"`, `control-mobile wait --role textField --name "Rename: Call mum"`, `control-mobile tap --role button --name "Repeat"`, `control-mobile wait --role button --name "OK"`, `control-mobile tap --role button --name "OK"` twice (see Gotchas) and `control-mobile wait --role button --name "OK" --gone`. Run `control-mobile file | cmp - <(sed 's/^- \[ \] Call mum$/- [ ] Call mum repeat:weekly/' .verify/mobile/Inbox.md)`. It prints nothing and exits 0. Open the card again, run `control-mobile tap --role button --name "Stop repeating"`, `control-mobile wait --role button --name "Stop repeating" --gone` and `control-mobile file | cmp - .verify/mobile/Inbox.md`. It prints nothing and exits 0.
- **`card-targets`.** Action: open a card. Result: in `snapshot`, each `When`, `Due day`, `Repeat`, chip and × button is 48 points tall, and each icon and × 48 points wide. Run `control-mobile snapshot --save card` and read the frames.
- **`card-no-trash`.** Action: open Trash, tap `Old rope`. Result: no title field; `Restore: Old rope` keeps the focus. Run the taps of `lists-trash` in [View the lists](./view-lists.md), then `control-mobile tap --role staticText --name "Old rope"` and `control-mobile wait --role textField --contains "Rename" --gone --timeout 2000`. It prints `gone`.

Proved on iphone, 2026-12-06 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points, light, keyboard hidden), one run in the order above:

- `control-mobile doctor` printed `healthy`. The tabs read `button "Inbox 3" (0,791 101 x 49)` and `button "Today 1" (100,791 102 x 49)`.
- `card-open-tap`: `tapped staticText "Buy milk" at 58,168 55 x 19`, `found after 103 ms: textField "Rename: Buy milk"`, then `tapped staticText "Inbox" at 16,108 79 x 40`, `gone after 31 ms: textField "Rename: Buy milk"`, and the three `cmp` exited 0.
- `card-rename`: `typed "Call mum #phone" on the hardware keyboard`, `tapped staticText "Inbox" at 16,108 79 x 40`, the `cmp` with `#phone` exited 0, the reopened card held `textField "Rename: Call mum" [value="Call mum #phone", focused] (58,224 308 x 20)`, then `pressed Enter on the hardware keyboard`, `gone after 27 ms: textField "Rename: Call mum"`, and the `cmp` against the baseline exited 0.
- `card-pick-day`: `tapped button "When" at 214,300 48 x 48`, `found after 38 ms: switch "Today"`, `tapped switch "Today" at 151,385 234 x 32`, `tapped button "Undo" as soon as it was there, and Inbox.md was written 131 ms after the touch began`, `found after 24 ms: switch "Complete: Water plants"`, and both `cmp` exited 0. Without `Undo`: `gone after 16 ms: switch "Complete: Water plants"`, and both `cmp` exited 0.
- `card-clear`: `tapped button with "Today" in its name at 100,791 102 x 49`, the card held `button "When: Today" (58,204 72 x 48)` and `button "Remove plan" (129,204 49 x 48)`, `tapped button "Remove plan" at 129,204 49 x 48`, `gone after 14 ms: switch "Complete: Pay rent"`, the `cmp` exited 0, the toast read `Moved to Anytime: Pay rent`, and the tabs `Inbox 2` and `Today 1`.
- `card-targets`: the card of `Buy milk` held `button "When" (214,204 48 x 48)`, `button "Due day" (266,204 48 x 48)` and `button "Repeat" (318,204 48 x 48)`; the card of `Pay rent` the chip and × above.
- `card-no-trash`: `tapped staticText "Old rope" at 58,302 56 x 19`, `gone after 21 ms: textField with "Rename" in its name`, and the tree held `button "Restore: Old rope" [focused] (295,300 83 x 24)`.

Proved on ipad, 2026-12-06 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points, dark), `card-repeat`:

- The sidebar read `button "Inbox 3" (8,76 203 x 48)` and `button "Today 1" (8,125 203 x 48)`.
- `tapped staticText "Call mum" at 278,161 61 x 19`, `found after 69 ms: textField "Rename: Call mum"`, `tapped button "Repeat" at 948,196 48 x 49`, `found after 46 ms: button "OK"`, `tapped button "OK" at 707,433 64 x 36` twice, `gone after 20 ms: button "OK"`, and the `cmp` with `repeat:weekly` exited 0.
- The reopened card held `button "Repeat: Weekly" (278,196 80 x 49)`, `button "Stop repeating" (357,196 49 x 49)`, `button "When" (896,196 48 x 49)` and `button "Due day" (948,196 48 x 49)`. `tapped button "Stop repeating" at 357,196 49 x 49`, `gone after 22 ms: button "Stop repeating"`, and the `cmp` against the baseline exited 0.

Failing on iphone, 2026-12-06, `card-repeat`. After `tapped button "Repeat" at 318,204 48 x 48` and `found after 41 ms: button "OK"`, the tree held `other "Repeat, web dialog" (32,96 338 x 402)` and `button "OK" (393,437 64 x 36)`: the button is past the right edge of the 402-point screen. `tapped button "OK" at 393,437 64 x 36` wrote nothing: `Inbox.md` stayed the baseline file and the dialog stayed open. Cause: the Repeat dialog is wider than the phone screen. The phone layout of that dialog belongs to the iPad and phone slice (pull request #118).

Failing on iphone and on ipad, 2026-12-06, Apple's audit of an open card. It is not a step of a sub-feature above. `control-mobile audit --save card-open` exited 1 and printed `Hit area is too small` for the titles of the closed rows (`staticText "Call mum"` and `staticText "Water plants"` on iphone, `staticText "Water plants"` on ipad). Cause: a row's title text is 19 points tall; the row around it is 48.

## Gotchas

- The card's field takes the keyboard on open. With the on-screen keyboard hidden, the simulator shows its `keyboard` element below the window (`(0,918 402 x 226)` on iphone).
- `Today` in the When picker is a `switch`, not a button.
- After a rename to `Call mum #phone`, `wait --role staticText --name "phone"` finds nothing after 10 s: check the file, not the tree.
- The Repeat dialog opens with its menu open. The first tap on `OK` only closes the menu; tap `OK` again.
- A tap on the list heading closes the card and does nothing else, so the recipes use it as the tap outside.
