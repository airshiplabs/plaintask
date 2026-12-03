# Complete a task and Undo

A tap on a row's checkbox ticks the task: the row folds away after about a second, the file gets `[x]` and `done:<today>`, and a toast offers Undo for 5 s. What is written, and the cases of repeated ticks, long titles and failed saves, are in [Complete a task and Undo](../complete-task.md).

## Use cases

- As a person who has done a task, I tap its checkbox.
- As a person who ticked the wrong row, I tap Undo before the toast goes.

## Sub-features

- `complete-undo`: `Undo` on the toast puts the line back as it was and the row stays.
- `complete-tap`: a tap on the checkbox writes `- [x] <title> done:<today>` in place and shows the toast `Completed: <title>`; the row folds away.

## How to get to it (user POV)

- Both layouts: tap the checkbox at the left of the row. Only the box is the target: a tap elsewhere on the row moves the keyboard to its checkbox and ticks nothing.
- Hardware keyboard: Space on the focused row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen. `D="$(date +%F)"`.

- **`complete-undo`.** Action: tap the checkbox of `Buy milk`, then tap `Undo` within 5 s. Result: the toast goes and the row `Buy milk` is still first. File: `Inbox.md` is byte for byte the baseline file. Handle: `--role switch --name "Complete: Buy milk"`; `--role button --name "Undo"`. Run `control-mobile tap --role switch --name "Complete: Buy milk"`. It prints `tapped switch "Complete: Buy milk" at <frame>`. Run, as the next command, `control-mobile tap --role button --name "Undo"`, then `control-mobile wait --role button --name "Undo" --gone` and `control-mobile wait --role switch --name "Complete: Buy milk"`. They print `tapped`, `gone` and `found`. Run `control-mobile file | cmp - .verify/mobile/Inbox.md`. It prints nothing and exits 0.
- **`complete-tap`.** Action: tap the checkbox of `Buy milk` and leave the toast. Result: a toast reads `Completed: Buy milk` and holds the button `Undo`; the row folds away. File: `Inbox.md` is the baseline file with the first task line `- [x] Buy milk done:<today>`. Run `control-mobile tap --role switch --name "Complete: Buy milk"`, then `control-mobile wait --role button --name "Undo"`. It prints `found`. Run `control-mobile file | cmp - <(printf -- "# Inbox\n\n- [x] Buy milk done:$D\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n")`. It prints nothing and exits 0. Run `control-mobile wait --role switch --name "Complete: Buy milk" --gone`. It prints `gone`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), both in one run, in the order above:

- `complete-undo`: `tapped switch "Complete: Buy milk" at 24,167 22 x 22`, `tapped button "Undo" at 243,709 53 x 27`, `gone after 37 ms: button "Undo"`, `found after 49 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0.
- `complete-tap`: `tapped switch "Complete: Buy milk" at 24,167 22 x 22`, `found after 32 ms: button "Undo"`, the `cmp` with `- [x] Buy milk done:2026-12-03` exited 0, and `gone after 41 ms: switch "Complete: Buy milk"`.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), both in one run:

- `complete-undo`: `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `tapped button "Undo" at 558,1321 53 x 26`, `gone after 34 ms: button "Undo"`, `found after 27 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0.
- `complete-tap`: `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `found after 28 ms: button "Undo"`, the `cmp` with `- [x] Buy milk done:2026-12-03` exited 0, and `gone after 33 ms: switch "Complete: Buy milk"`.

## Gotchas

- The checkbox is 22 points square in a 48 point row. `tap` hits its centre; a person's finger has to find it.
- The ticked row stays for about 1 s with its switch still named `Complete: <title>`, so `wait --gone` on the switch right after the tap can pass late. Wait for `Undo`, which shows at once.
- The toast stays 5 s and one command takes 1 to 3 s. Make the tap on `Undo` the next command after the tick, with no `file`, `snapshot` or `screenshot` between them.
