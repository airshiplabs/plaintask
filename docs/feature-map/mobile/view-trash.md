# View Trash, restore and empty it

Trash lists every task of `Trash.md`. Each row has a Restore button that moves the task back to the file it came from, and Empty Trash deletes them all for good after one question. The day headings, the order and the cases of each file a task can return to are in [View Trash and restore](../view-trash.md).

## Use cases

- As a person who deleted a task by mistake yesterday, I open Trash and tap Restore on its row.
- As a person who wants the deleted tasks gone, I tap Empty Trash and confirm.

## Sub-features

- `trash-restore`: `Restore: <title>` moves the task's lines to the end of the file named in its `from:` field, without the `from:` and `deleted:` fields and with its id kept.
- `trash-empty-ask`: `Empty Trash` asks `Delete <n> tasks forever?` (`Delete 1 task forever?` for one) with `Cancel` and `Delete forever`.
- `trash-empty-forever`: `Delete forever` leaves `Trash.md` as its heading and a blank line, and the list shows `Trash is empty`.

## How to get to it (user POV)

- Phone layout: tap the tab `Browse`, then `Trash`. `Empty Trash` is under the large title.
- Sidebar layout: tap `Trash` in the sidebar. `Empty Trash` is in the header.
- Hardware keyboard: Command-`5`. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Trash on screen (see `lists-trash` in [View the lists](./view-lists.md)).

- **`trash-restore`.** Action: tap `Restore: Rake the leaves`. Result: the row leaves and `Old rope` stays. File: `Inbox.md` gains `- [ ] Rake the leaves ^k3x9ab` as its last line; `Trash.md` is its heading, a blank line and the `Old rope` line. Handle: `--role button --name "Restore: Rake the leaves"`. Run `control-mobile tap --role button --name "Restore: Rake the leaves"`. It prints `tapped button "Restore: Rake the leaves" at <frame>`. Run `control-mobile wait --role button --name "Restore: Rake the leaves" --gone`. It prints `gone`. Run `control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Rake the leaves ^k3x9ab\n')` and `control-mobile file --trash | cmp - <(printf -- "# Trash\n\n- [ ] Old rope from:Tasks.md deleted:2026-11-30 ^ghi789\n")`. Each prints nothing and exits 0.
- **`trash-empty-ask`.** Precondition: `trash-restore` done, so Trash holds one task. Action: tap `Empty Trash`. Result: the question `Delete 1 task forever?` with the buttons `Cancel` and `Delete forever`. File: unchanged. Handle: `--role button --name "Empty Trash"`; `--role staticText --name "Delete 1 task forever?"`. Run `control-mobile tap --role button --name "Empty Trash"`, then `control-mobile wait --role staticText --name "Delete 1 task forever?"`. It prints `found`. Run the `cmp` of `Trash.md` from `trash-restore` again. It prints nothing and exits 0.
- **`trash-empty-forever`.** Action: tap `Delete forever`. Result: the list shows `Trash is empty` and `Empty Trash` is gone. File: `Trash.md` is `# Trash`, a blank line and nothing else; `Tasks.md` is unchanged. Handle: `--role button --name "Delete forever"`; `--role staticText --name "Trash is empty"`. Run `control-mobile tap --role button --name "Delete forever"`, then `control-mobile wait --role staticText --name "Trash is empty"`. It prints `found`. Run `control-mobile file --trash | cmp - <(printf -- "# Trash\n\n")` and `control-mobile file --tasks | cmp - .verify/mobile/Tasks.md`. Each prints nothing and exits 0.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all three in one run:

- Trash opened with `tapped button "Browse" at 301,791 102 x 49`, `found after 34 ms: button "Trash"`, `tapped button "Trash" at 12,203 378 x 48` and `found after 35 ms: button "Restore: Rake the leaves"`.
- `trash-restore`: `tapped button "Restore: Rake the leaves" at 295,252 83 x 24`, `gone after 36 ms: button "Restore: Rake the leaves"`, and the two `cmp`s exited 0.
- `trash-empty-ask`: `tapped button "Empty Trash" at 16,161 107 x 34`, `found after 45 ms: staticText "Delete 1 task forever?"`, and the `cmp` of `Trash.md` exited 0.
- `trash-empty-forever`: `tapped button "Delete forever" at 268,153 118 x 34`, `found after 58 ms: staticText "Trash is empty"`, and the two `cmp`s exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), all three in one run:

- Trash opened with `tapped button "Trash" at 8,272 203 x 48` and `found after 34 ms: button "Restore: Rake the leaves"`.
- `trash-restore`: `tapped button "Restore: Rake the leaves" at 925,149 83 x 23`, `gone after 19 ms: button "Restore: Rake the leaves"`, and the two `cmp`s exited 0.
- `trash-empty-ask`: `tapped button "Empty Trash" at 901,56 107 x 33`, `found after 18 ms: staticText "Delete 1 task forever?"`, and the `cmp` of `Trash.md` exited 0.
- `trash-empty-forever`: `tapped button "Delete forever" at 890,57 119 x 34`, `found after 31 ms: staticText "Trash is empty"`, and the two `cmp`s exited 0.

Apple's audit of the Trash screen with its two rows has three issues on both classes: see the failing bullet in [View the lists](./view-lists.md).

## Gotchas

- A restored task keeps its id, so the expected line ends with ` ^k3x9ab`.
- The MCP server has no tool that empties the Trash. This recipe is the app's path; the CLI's is `plaintask trash empty`.
- `Delete forever` cannot be undone and shows no toast.
