# Delete a task and Undo

A tap on a row's Move to Trash button moves the task's lines out of the list's file and into `Trash.md`, and a toast offers Undo for 5 s. On a touch screen the button always shows. The lines `Trash.md` gains, and the cases of a task of `Tasks.md`, a repeating task and a failed save, are in [Delete a task and Undo](../delete-task.md).

## Use cases

- As a person who no longer needs a task, I tap its Move to Trash button.
- As a person who deleted the wrong one, I tap Undo before the toast goes, or restore it from Trash later.

## Sub-features

- `delete-undo`: `Undo` on the toast moves the lines back to where they were. The task keeps its new id.
- `delete-button`: a tap on `Move to Trash: <title>` moves the task's line and its indented lines to the end of `Trash.md`, with `from:<file>`, `deleted:<today>` and an id, and shows the toast `Moved to Trash: <title>`.

## How to get to it (user POV)

- Both layouts: tap the button at the right of the row.
- Hardware keyboard: Delete or Backspace on the focused row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen and no toast showing. `D="$(date +%F)"`.

- **`delete-undo`.** Action: tap `Move to Trash: Call mum`, then tap `Undo` within 5 s. Result: three rows in the order `Buy milk`, `Call mum`, `Water plants`. File: `Inbox.md` is the baseline file with ` ^<id>` at the end of the `Call mum` line; `Trash.md` is byte for byte the baseline `Trash.md`. Handle: `--role button --name "Move to Trash: Call mum"`; `--role button --name "Undo"`. Run `control-mobile tap --role button --name "Move to Trash: Call mum"`. It prints `tapped button "Move to Trash: Call mum" at <frame>`. Run, as the next command, `control-mobile tap --role button --name "Undo" --quick`, then `control-mobile wait --role button --name "Undo" --gone` and `control-mobile wait --role switch --name "Complete: Call mum"`. They print `tapped button "Undo" as soon as it was there, and Inbox.md was written <n> ms after the touch began`, `gone` and `found`. Run `control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/mobile/Inbox.md` and `control-mobile file --trash | cmp - .verify/mobile/Trash.md`. Each prints nothing and exits 0.
- **`delete-button`.** Action: tap `Move to Trash: Water plants` and leave the toast. Result: the row leaves and a toast reads `Moved to Trash: Water plants` with the button `Undo`. File: `Inbox.md` is the baseline file without the `Water plants` line; `Trash.md` is the baseline `Trash.md` followed by `- [ ] Water plants from:Inbox.md deleted:<today> ^<id>`. Run `control-mobile tap --role button --name "Move to Trash: Water plants"`, then `control-mobile wait --role button --name "Undo"` and `control-mobile wait --role switch --name "Complete: Water plants" --gone`. They print `tapped`, `found` and `gone`. Run `control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n')` and `control-mobile file --trash | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(sed -E 's/ \^[a-z0-9]{6}$//' .verify/mobile/Trash.md; printf -- "- [ ] Water plants from:Inbox.md deleted:$D\n")`. Each prints nothing and exits 0. The first `sed` is there because `Call mum` got an id in `delete-undo`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), both in one run, in the order above, with `Undo` tapped without `--quick`:

- `delete-undo`: `tapped button "Move to Trash: Call mum" at 354,213 24 x 24`, `tapped button "Undo" at 258,709 54 x 27`, `gone after 32 ms: button "Undo"`, `found after 46 ms: switch "Complete: Call mum"`, and the two `cmp`s exited 0.
- `delete-button`: `tapped button "Move to Trash: Water plants" at 354,261 24 x 24`, `found after 27 ms: button "Undo"`, `gone after 15 ms: switch "Complete: Water plants"`, and the two `cmp`s exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), both in one run, with `Undo` tapped without `--quick`:

- `delete-undo`: `tapped button "Move to Trash: Call mum" at 984,157 24 x 25`, `tapped button "Undo" at 573,1321 54 x 26`, `gone after 38 ms: button "Undo"`, `found after 36 ms: switch "Complete: Call mum"`, and the two `cmp`s exited 0.
- `delete-button`: `tapped button "Move to Trash: Water plants" at 984,205 24 x 25`, `found after 32 ms: button "Undo"`, `gone after 54 ms: switch "Complete: Water plants"`, and the two `cmp`s exited 0.

`delete-undo` with `tap --quick`, 2026-12-03, in later runs on newly created simulators:

- iphone: `tapped button "Move to Trash: Call mum" at 354,213 24 x 24`, `tapped button "Undo" as soon as it was there`, `gone after 44 ms: button "Undo"`, `found after 42 ms: switch "Complete: Call mum"`, and the two `cmp`s exited 0. The `Undo` line of the transcript is 2.4 s after the delete's.
- ipad: `tapped button "Move to Trash: Call mum" at 984,157 24 x 25`, `tapped button "Undo" as soon as it was there`, `gone after 23 ms: button "Undo"`, `found after 34 ms: switch "Complete: Call mum"`, and the two `cmp`s exited 0. The `Undo` line is 2.0 s after the delete's. `delete-button` then passed in the same run: `tapped button "Move to Trash: Water plants" at 984,205 24 x 25`, `found after 14 ms: button "Undo"`, `gone after 21 ms: switch "Complete: Water plants"`, and the two `cmp`s exited 0.

`delete-undo` with the landing check of `tap --quick`, on ipad, 2026-12-04 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points): `tapped button "Move to Trash: Call mum" at 984,157 24 x 25`, `tapped button "Undo" as soon as it was there, and Inbox.md was written 146 ms after the touch began`, `gone after 24 ms: button "Undo"`, `found after 25 ms: switch "Complete: Call mum"`, and the two `cmp`s exited 0.

Missed on ipad, 2026-12-03, in another session, on a Mac that ran other simulators, without `--quick`: the delete's line is at 23:10:27.030, and `control-mobile tap --role button --name "Undo"` returned at 23:10:41.833 with `Failed to no matches found for first query match sequence`, exit 2. The toast had gone 10 s before. The next run on the same simulator passed. The cause is the time the harness took for one command, not the app.

Not proved on a simulator: the lines `Trash.md` gains for a task with an indented line under it. The run deleted `Call mum`, which has one, and undid it.

## Gotchas

- A deleted task gets a random id and Undo keeps it, so `Inbox.md` after Undo is not byte for byte the baseline file. Compare with the id stripped.
- The button is 24 points square. `tap` hits its centre.
- With two toasts on screen `--role button --name "Undo"` matches two buttons and `tap` fails. Wait for the first toast to go.
- Make the tap on `Undo` the next command after the tap that deletes, and give it `--quick`: the toast stays 5 s and one command takes 1 to 3 s.
- When the tap on `Undo` exits 1 with `no element matches button "Undo"` or `is not hittable`, or exits 2 with `no matches found`, the toast went before the tap came. The same holds when it exits 1 with `did not land` and the second time in that line is 4500 ms or more: [Complete a task and Undo](./complete-task.md) has two such lines. The delete was saved: the task is in `Trash.md`, as after `delete-button`. Run `cleanup`, `launch` again and run the recipe again. Report the miss with the two transcript lines.
- It is a fault of Undo when the tap exits 1 with `did not land` and the second time in that line is under 4500 ms, or when the tap exits 0 and the files are not what the recipe says.
