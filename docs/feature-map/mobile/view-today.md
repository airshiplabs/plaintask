# Plan a task for today

The card's `Today` button plans a task for today and takes the plan away. It does what the `T` key does on a focused row: on an Inbox task it moves the task's lines to `Tasks.md` with `when:<today>`, and on a task that is planned for today it removes the `when`. The button is pressed while the task is planned for today. The tabs of the phone layout and the sidebar items carry the Inbox and Today counts. Which tasks Today lists, and every case of the key, are in [View Today](../view-today.md).

## Use cases

- As a person who goes through the Inbox on my phone, I open a task and tap `Today`.
- As a person who will not get to a task, I open it in Today and tap `Today` again.

## Sub-features

- `today-sidebar-count`: the `Inbox` and `Today` tabs, and the same sidebar items, end with the count of their open tasks, blank at zero.
- `today-move-from-inbox`: `Today` on an Inbox task's card moves its lines to the end of `Tasks.md` with `when:<today>` and an id. The row leaves the Inbox, the toast reads `Moved to Today: <title>`, and `Undo` moves the lines back.
- `today-plan-key`: `Today` on the card of a task planned for today is pressed. A tap removes the `when`: the task goes to Anytime and the toast reads `Moved to Anytime: <title>`, with `Undo`.

## How to get to it (user POV)

- Both layouts: tap the row's title to open its card, then tap `Today`.
- Hardware keyboard: `T` on a focused row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen and no toast showing. `D="$(date +%F)"`. The recipes run in this order.

- **`today-sidebar-count`.** Action: launch. Result: the tab bar, or the sidebar, reads `Inbox 3` and `Today 1`. Run `control-mobile snapshot`. It holds `button "Inbox 3"` and `button "Today 1"`, and `button "Upcoming"` with no count. After `today-move-from-inbox` it holds `button "Inbox 2"` and `button "Today 2"`.
- **`today-move-from-inbox`.** Action: tap the title `Water plants`, tap `Today`, tap `Undo` within 5 s; then tap the title and `Today` again and leave the toast. Result: after `Undo` the row is back and the three files are the baseline files, but for an id at the end of the `Water plants` line. After the second tap the row leaves, and a toast reads `Moved to Today: Water plants`. File: `Inbox.md` is the baseline file without the `Water plants` line, and `Tasks.md` is the baseline file followed by `- [ ] Water plants when:<today> ^<id>`. Handle: `--role switch --name "Today: Water plants"`, value `0`. Run `control-mobile tap --role button --name "Water plants"`, `control-mobile wait --role switch --name "Today: Water plants"`, `control-mobile tap --role switch --name "Today: Water plants"` and, as the next command, `control-mobile tap --role button --name "Undo"`. Run `control-mobile wait --role button --name "Undo" --gone` and `control-mobile wait --role button --name "Water plants"`, then the three `cmp`s against the baseline files with the id stripped. Run the two taps again, then `control-mobile wait --role staticText --name "Moved to Today: Water plants"` and `control-mobile wait --role switch --name "Complete: Water plants" --gone`. Run `control-mobile file | cmp - <(grep -v 'Water plants' .verify/mobile/Inbox.md)` and `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(cat .verify/mobile/Tasks.md; printf -- "- [ ] Water plants when:$D\n")`. Each prints nothing and exits 0.
- **`today-plan-key`.** Action: show Today, tap the title `Water plants`, tap `Today`. Result: the button's value is `1` before the tap. After it the row leaves Today and a toast reads `Moved to Anytime: Water plants`. File: the last line of `Tasks.md` is `- [ ] Water plants ^<id>`. Run `control-mobile tap --role button --contains "Today"`, `control-mobile wait --role button --name "Water plants"`, `control-mobile tap --role button --name "Water plants"` and `control-mobile wait --role switch --name "Today: Water plants"`. `control-mobile snapshot` holds `switch "Today: Water plants" [value="1"]`. Run `control-mobile tap --role switch --name "Today: Water plants"`, `control-mobile wait --role staticText --name "Moved to Anytime: Water plants"` and `control-mobile wait --role switch --name "Complete: Water plants" --gone`. Run `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(cat .verify/mobile/Tasks.md; printf -- '- [ ] Water plants\n')`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all three in one run, in the order above:

- `today-sidebar-count`: the snapshot held `button "Inbox 3" (0,791 101 x 49)`, `button "Today 1" (100,791 102 x 49)`, `button "Upcoming" (201,791 101 x 49)` and `button "Browse" (301,791 102 x 49)`. After `today-move-from-inbox` it held `button "Inbox 2"` and `button "Today 2"`, and after `today-plan-key` `button "Today 1"`.
- `today-move-from-inbox`: `tapped button "Water plants" at 58,264 308 x 20`, `found after 18 ms: switch "Today: Water plants"`, the snapshot held `switch "Today: Water plants" [value="0"] (58,297 86 x 48)`, `tapped switch "Today: Water plants" at 58,297 86 x 48`, `tapped button "Undo" at 269,709 54 x 27`, `gone after 23 ms: button "Undo"`, `found after 23 ms: button "Water plants"`, and the three `cmp`s exited 0. Then the two taps again, `found after 13 ms: staticText "Moved to Today: Water plants"`, `gone after 12 ms: switch "Complete: Water plants"`, and the three `cmp`s exited 0.
- `today-plan-key`: `tapped button with "Today" in its name at 100,791 102 x 49`, `tapped button "Water plants" at 58,216 308 x 20`, the snapshot held `switch "Today: Water plants" [value="1"] (58,249 86 x 48)`, `tapped switch "Today: Water plants" at 58,249 86 x 48`, `found after 12 ms: staticText "Moved to Anytime: Water plants"`, `gone after 12 ms: switch "Complete: Water plants"`, and the `cmp`s of `Inbox.md` and `Tasks.md` exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 11-inch (M5), iOS 27.2, window 834 x 1210 points), all three in one run:

- `today-sidebar-count`: the snapshot held `button "Inbox 3" (8,76 203 x 48)`, `button "Today 1" (8,125 203 x 48)` and `button "Upcoming" (8,174 203 x 48)`. After `today-move-from-inbox` it held `button "Inbox 2"` and `button "Today 2"`, and after `today-plan-key` `button "Today 1"`.
- `today-move-from-inbox`: `tapped button "Water plants" at 278,208 520 x 20`, the snapshot held `switch "Today: Water plants" [value="0"] (278,241 86 x 49)`, `tapped switch "Today: Water plants" at 278,241 86 x 49`, `tapped button "Undo" at 485,1155 54 x 26`, `gone after 20 ms: button "Undo"`, `found after 61 ms: button "Water plants"`, and the three `cmp`s exited 0. Then the two taps again, `found after 24 ms: staticText "Moved to Today: Water plants"`, `gone after 43 ms: switch "Complete: Water plants"`, and the three `cmp`s exited 0.
- `today-plan-key`: `tapped button with "Today" in its name at 8,125 203 x 48`, the snapshot held `switch "Today: Water plants" [value="1"] (278,193 86 x 49)`, `tapped switch "Today: Water plants" at 278,193 86 x 49`, `found after 18 ms: staticText "Moved to Anytime: Water plants"`, `gone after 28 ms: switch "Complete: Water plants"`, and the two `cmp`s exited 0.

Not proved on a simulator: `Today` on a task that is in Today by its `due` date alone, and on a task of Upcoming or Anytime. `tests/mobile-app.test.mjs` plans a task from Anytime on the page tier.

## Gotchas

- `--role button --contains "Today"` is the tab or the sidebar item. The card's `Today` button is a `switch`.
- In the phone layout the tab's name changes with its count: `Today 1`, `Today 2`, `Today`. Target it with `--contains`.
- The moved task gets an id, and `Undo` keeps it. Compare with the id stripped.
