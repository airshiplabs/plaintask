# View the lists

The app shows one of five lists: Inbox, Today, Upcoming, Anytime and Trash. In the phone layout three of them are tabs and the other two are behind the Browse tab; in the sidebar layout all five are sidebar items. Which task is in which list is the same as on the desktop: see [View the Inbox](../view-inbox.md), [View Today](../view-today.md), [View Upcoming](../view-upcoming.md), [View Anytime](../view-anytime.md) and [View Trash and restore](../view-trash.md).

## Use cases

- As a person with my phone in my hand, I tap a tab to read what is open, what is for today and what is coming.
- As a person who wants a list that is not a tab, I tap Browse and pick Anytime or Trash.

## Sub-features

- `lists-inbox`: the app opens on Inbox, with the open tasks of `Inbox.md` in file order.
- `lists-today`: Today shows the tasks of `Tasks.md` planned for today or earlier.
- `lists-upcoming`: Upcoming shows the tasks planned for a later day.
- `lists-anytime`: Anytime shows the tasks with no day. In the phone layout it opens from Browse and has `Back to Browse` over its title.
- `lists-trash`: Trash shows every task of `Trash.md`, each with `Restore: <title>`. In the phone layout it opens from Browse.
- `lists-no-write`: changing lists writes nothing.

## How to get to it (user POV)

- Phone layout: tap a tab, `Inbox`, `Today` or `Upcoming`. For Anytime and Trash, tap the tab `Browse`, then the item.
- Sidebar layout: tap a sidebar item.
- Hardware keyboard: Command-`1` to Command-`5`. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder.

- **`lists-inbox`.** Action: launch. Result: three rows in the order `Buy milk`, `Call mum`, `Water plants`; the ticked task `Done already` has no row. File: unchanged. Handle: switch `Complete: <title>`. Run `control-mobile wait --role switch --name "Complete: Buy milk"`, the same for `Call mum` and `Water plants`, then `control-mobile wait --role switch --name "Complete: Done already" --gone --timeout 500`. Each prints `found after <n> ms: switch "Complete: <title>"`; the last prints `gone after <n> ms: switch "Complete: Done already"`. `control-mobile snapshot --save inbox` prints the tree with the three switches in that order.
- **`lists-today`.** Action: tap `Today`. Result: one row, `Pay rent`. Handle: `--role button --contains "Today"` in both layouts: the tab and the sidebar item are named `Today 1`. Run `control-mobile tap` with that target. It prints `tapped button with "Today" in its name at <frame>`. Run `control-mobile wait --role switch --name "Complete: Pay rent"`. It prints `found`.
- **`lists-upcoming`.** Action: tap `Upcoming`. Result: one row, `Book flights`. Run `control-mobile tap --role button --name "Upcoming"`, then `control-mobile wait --role switch --name "Complete: Book flights"`. It prints `found`.
- **`lists-anytime`.** Action: phone layout, tap `Browse`, then `Anytime`; sidebar layout, tap `Anytime`. Result: one row, `Paint the fence`. Run, in the phone layout, `control-mobile tap --role button --name "Browse"`, `control-mobile wait --role button --name "Anytime"` and `control-mobile tap --role button --name "Anytime"`; in the sidebar layout the last of the three alone. Then `control-mobile wait --role switch --name "Complete: Paint the fence"`. It prints `found`.
- **`lists-trash`.** Action: phone layout, tap `Browse`, then `Trash`; sidebar layout, tap `Trash`. Result: two rows with the buttons `Restore: Rake the leaves` and `Restore: Old rope`, and the button `Empty Trash`. Run the taps as for `lists-anytime` with `"Trash"`, then `control-mobile wait --role button --name "Restore: Rake the leaves"` and `control-mobile wait --role button --name "Restore: Old rope"`. Each prints `found`.
- **`lists-no-write`.** After the five lists, run `control-mobile file | cmp - .verify/mobile/Inbox.md`, `control-mobile file --tasks | cmp - .verify/mobile/Tasks.md` and `control-mobile file --trash | cmp - .verify/mobile/Trash.md`. Each prints nothing and exits 0.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all six in one run:

- `control-mobile launch --device iphone --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md` ended with `ready: the app launched and its page drew`, and `control-mobile doctor` with `healthy`.
- `lists-inbox`: the four `wait`s printed `found after 100 ms: switch "Complete: Buy milk"`, `found after 27 ms: switch "Complete: Call mum"`, `found after 39 ms: switch "Complete: Water plants"` and `gone after 25 ms: switch "Complete: Done already"`.
- `lists-today`: the tap printed `tapped button "Today" at 100,791 102 x 49` and the `wait` `found after 51 ms: switch "Complete: Pay rent"`.
- `lists-upcoming`: `tapped button "Upcoming" at 201,791 101 x 49`, then `found after 41 ms: switch "Complete: Book flights"`.
- `lists-anytime`: `tapped button "Browse" at 301,791 102 x 49`, `found after 39 ms: button "Anytime"`, `tapped button "Anytime" at 12,154 378 x 48`, then `found after 24 ms: switch "Complete: Paint the fence"`.
- `lists-trash`: `tapped button "Browse" at 301,791 102 x 49`, `found after 22 ms: button "Trash"`, `tapped button "Trash" at 12,203 378 x 48`, then `found after 46 ms: button "Restore: Rake the leaves"` and `found after 38 ms: button "Restore: Old rope"`.
- `lists-no-write`: the three `cmp` commands printed nothing and exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), all six in one run:

- `control-mobile launch --device ipad --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md` ended with `ready: the app launched and its page drew`, and `control-mobile doctor` with `healthy`.
- `lists-inbox`: `found after 58 ms: switch "Complete: Buy milk"`, `found after 31 ms: switch "Complete: Call mum"`, `found after 19 ms: switch "Complete: Water plants"` and `gone after 83 ms: switch "Complete: Done already"`.
- `lists-today`: `tapped button with "Today" in its name at 8,125 203 x 48`, then `found after 30 ms: switch "Complete: Pay rent"`.
- `lists-upcoming`: `tapped button "Upcoming" at 8,174 203 x 48`, then `found after 35 ms: switch "Complete: Book flights"`.
- `lists-anytime`: `tapped button "Anytime" at 8,223 203 x 48`, then `found after 30 ms: switch "Complete: Paint the fence"`.
- `lists-trash`: `tapped button "Trash" at 8,272 203 x 48`, then `found after 135 ms: button "Restore: Rake the leaves"` and `found after 109 ms: button "Restore: Old rope"`.
- `lists-no-write`: the three `cmp` commands printed nothing and exited 0.

Proved on iphone and on ipad, 2026-12-06, the counts on `Inbox` and `Today` (same devices; the app built from the branch of pull request #115):

- iphone: `control-mobile snapshot --save tabs` held `button "Inbox 3" (0,791 101 x 49)` and `button "Today 1" (100,791 102 x 49)`. `lists-today` printed `tapped button with "Today" in its name at 100,791 102 x 49`, then `found after 14 ms: staticText "Pay rent"`. After `Water plants` moved to Today and `Pay rent` to Anytime, the tabs read `Inbox 2` and `Today 1`.
- ipad: the sidebar held `button "Inbox 3" (8,76 203 x 48)` and `button "Today 1" (8,125 203 x 48)`.

Failing on iphone and on ipad, 2026-12-03, Apple's audit of the Trash screen. It is not a step of a sub-feature above. After `lists-trash`, `control-mobile audit --save trash` exited 1 and printed:

```
3 issue(s) from Apple's accessibility audit
  Hit area is too small: staticText "Mon 30 Nov"
  Hit area is too small: staticText "Rake the leaves"
  Hit area is too small: staticText "Old rope"
```

Cause: not looked into. The three are the day heading and the two titles of the Trash rows.

## Gotchas

- In the phone layout the tab `Browse` and the Browse screen's items are all buttons. `Trash` is on screen only after `Browse` is tapped: wait for it before the tap.
- From Anytime or Trash in the phone layout, the tab `Browse` goes back to the Browse screen, and so does `Back to Browse`.
- In the sidebar layout the names of `Inbox` and `Today` end with their counts. Target them with `--contains`.
- A task's title is also a `staticText`. Wait for the switch, which only a row has.
