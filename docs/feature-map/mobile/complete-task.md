# Complete a task and Undo

A tap on a row's checkbox ticks the task: the row folds away after about a second, the file gets `[x]` and `done:<today>`, and a toast offers Undo for 5 s. What is written, and the cases of repeated ticks, long titles and failed saves, are in [Complete a task and Undo](../complete-task.md).

## Use cases

- As a person who has done a task, I tap its checkbox.
- As a person who ticked the wrong row, I tap Undo before the toast goes.

## Sub-features

- `complete-undo`: `Undo` on the toast puts the line back as it was and the row stays.
- `complete-tap`: a tap on the checkbox writes `- [x] <title> done:<today>` in place and shows the toast `Completed: <title>`; the row folds away.

## How to get to it (user POV)

- Both layouts: tap the checkbox at the left of the row. Only the box is the target: a tap elsewhere on the row opens the task's card and ticks nothing. The card has the same checkbox.
- Hardware keyboard: Space on the focused row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen. `D="$(date +%F)"`.

- **`complete-undo`.** Action: tap the checkbox of `Buy milk`, then tap `Undo` within 5 s. Result: the toast goes and the row `Buy milk` is still first. File: `Inbox.md` is byte for byte the baseline file. Handle: `--role switch --name "Complete: Buy milk"`; `--role button --name "Undo"`. Run `control-mobile tap --role switch --name "Complete: Buy milk"`. It prints `tapped switch "Complete: Buy milk" at <frame>`. Run, as the next command, `control-mobile tap --role button --name "Undo" --quick`, then `control-mobile wait --role button --name "Undo" --gone` and `control-mobile wait --role switch --name "Complete: Buy milk"`. They print `tapped button "Undo" as soon as it was there, and Inbox.md was written <n> ms after the touch began`, `gone` and `found`. Run `control-mobile file | cmp - .verify/mobile/Inbox.md`. It prints nothing and exits 0.
- **`complete-tap`.** Action: tap the checkbox of `Buy milk` and leave the toast. Result: a toast reads `Completed: Buy milk` and holds the button `Undo`; the row folds away. File: `Inbox.md` is the baseline file with the first task line `- [x] Buy milk done:<today>`. Run `control-mobile tap --role switch --name "Complete: Buy milk"`, then `control-mobile wait --role button --name "Undo"`. It prints `found`. Run `control-mobile file | cmp - <(printf -- "# Inbox\n\n- [x] Buy milk done:$D\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n")`. It prints nothing and exits 0. Run `control-mobile wait --role switch --name "Complete: Buy milk" --gone`. It prints `gone`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), both in one run, in the order above, with `Undo` tapped without `--quick`:

- `complete-undo`: `tapped switch "Complete: Buy milk" at 24,167 22 x 22`, `tapped button "Undo" at 243,709 53 x 27`, `gone after 37 ms: button "Undo"`, `found after 49 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0.
- `complete-tap`: `tapped switch "Complete: Buy milk" at 24,167 22 x 22`, `found after 32 ms: button "Undo"`, the `cmp` with `- [x] Buy milk done:2026-12-03` exited 0, and `gone after 41 ms: switch "Complete: Buy milk"`.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), both in one run, with `Undo` tapped without `--quick`:

- `complete-undo`: `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `tapped button "Undo" at 558,1321 53 x 26`, `gone after 34 ms: button "Undo"`, `found after 27 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0.
- `complete-tap`: `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `found after 28 ms: button "Undo"`, the `cmp` with `- [x] Buy milk done:2026-12-03` exited 0, and `gone after 33 ms: switch "Complete: Buy milk"`.

`complete-undo` with `tap --quick`, 2026-12-03, in later runs on newly created simulators:

- iphone: `tapped switch "Complete: Buy milk" at 24,167 22 x 22`, `tapped button "Undo" as soon as it was there`, `gone after 83 ms: button "Undo"`, `found after 35 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0. The `Undo` line of the transcript is 2.2 s after the tick's.
- ipad, three times in one run: `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `tapped button "Undo" as soon as it was there`, `gone after 41 ms: button "Undo"`, `found after 20 ms: switch "Complete: Buy milk"`, and the `cmp` exited 0 each time. The `Undo` line is 2.7, 2.6 and 2.2 s after the tick's. Twice in the same run without `--quick` it passed too, 3.3 and 3.0 s after the tick.

`complete-undo` with the landing check of `tap --quick`, on ipad, 2026-12-04 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points): `tapped switch "Complete: Buy milk" at 244,111 22 x 23`, `tapped button "Undo" as soon as it was there, and Inbox.md was written 142 ms after the touch began`, `gone after 24 ms: button "Undo"`, `found after 24 ms: switch "Complete: Buy milk"`, and the `cmp` against the baseline `Inbox.md` exited 0. In the same simulator's window at 375 points wide, with the phone layout: `tapped switch "Complete: Buy milk" at 353,137 22 x 22`, `tapped button "Undo" as soon as it was there, and Inbox.md was written 156 ms after the touch began`, and `Inbox.md` was byte for byte what it was before the tick.

Missed on ipad, 2026-12-04, on purpose, with `sleep 3.55` and `sleep 3.58` between the tick and the tap on `Undo`: `tapped switch "Complete: Water plants" at 244,207 22 x 23`, then `the tap on button "Undo" did not land: no file of the task folder was written in the 3000 ms after it. The touch was sent 5131 to 5487 ms after the last write to the task folder, and the target has gone from the screen.`, exit 1; and the same for `Buy milk` with `5105 to 5457 ms`, exit 1. `Inbox.md` held the tick both times. The touch came after the toast's 5 s: a miss by the harness. With `sleep 3.6` and `sleep 3.7` the tap exited 2 with `no matches found`.

Missed on ipad, 2026-12-03, in another session, on a Mac that ran other simulators, without `--quick`: the tick's line is at 23:09:22.654, and `control-mobile tap --role button --name "Undo"` returned at 23:09:44.860 with `button "Undo" is not hittable: it is covered or off the screen, so a tap would not reach it`, exit 1. The toast had gone 17 s before. The next run on the same simulator passed three times of three. The cause is the time the harness took for one command, not the app.

## Gotchas

- The checkbox is 22 points square in a 48 point row. `tap` hits its centre; a person's finger has to find it.
- The ticked row stays for about 1 s with its switch still named `Complete: <title>`, so `wait --gone` on the switch right after the tap can pass late. Wait for `Undo`, which shows at once.
- The toast stays 5 s and one command takes 1 to 3 s. Make the tap on `Undo` the next command after the tick, with no `file`, `snapshot` or `screenshot` between them, and give it `--quick`.
- When the tap on `Undo` exits 1 with `no element matches button "Undo"` or `is not hittable`, or exits 2 with `no matches found`, the toast went before the tap came. The same holds when it exits 1 with `did not land` and the second time in that line is 4500 ms or more. The tick was saved: `Inbox.md` holds `- [x] Buy milk done:<today>`, as after `complete-tap`. Run `cleanup`, `launch` again and run the recipe again. Report the miss with the two transcript lines.
- It is a fault of Undo when the tap exits 1 with `did not land` and the second time in that line is under 4500 ms, or when the tap exits 0 and `Inbox.md` is not the baseline file.
