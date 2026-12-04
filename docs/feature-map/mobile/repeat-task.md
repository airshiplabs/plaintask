# Repeat a task

The card's `Repeat` button opens the Repeat dialog, which the `R` key opens on the desktop. The dialog's heading is the task's title. `OK` writes the task's `repeat` field and `Don't repeat` removes it. On the card of a task that repeats, the button's text is the rule, such as `Daily`, as the row shows it. Under 600 points of width the dialog's labels sit over their fields. Every rule the dialog writes, and what a tick writes, is in [Repeat a task](../repeat-task.md).

## Use cases

- As a person with a chore that comes back, I open the task, tap `Repeat` and pick how often.
- As a person with a course that ends, I pick the last day or the number of times.
- As a person whose chore is over, I tap `Repeat`, then `Don't repeat`.

## Sub-features

- `repeat-open`: `Repeat` on a card opens the dialog headed with the task's title. The keyboard is on the heading, so no menu opens by itself and the on-screen keyboard stays down.
- `repeat-schedule`: the menu `Repeat` set to `daily` and `OK` write `repeat:daily`.
- `repeat-ends`: the menu `Ends` set to `on date` with a day in `Last day` writes `repeat:daily/until-<day>`; set to `after` with `3` in `Times` it writes `repeat:daily/3x`; set to `never` it writes `repeat:daily`.
- `repeat-saved`: `OK` closes the dialog, leaves the card open and shows a toast such as `Repeats daily: <title>` with `Undo`.
- `repeat-row`: the row of a task that repeats shows the rule under its title, such as `Daily`, and the card's `Repeat` button shows it too.
- `repeat-complete`: a tick on a repeating task closes its line without `repeat` and writes the next open copy under it.
- `repeat-remove`: `Don't repeat` removes the field, and the toast reads `Stopped repeating: <title>`.

## How to get to it (user POV)

- Both layouts: tap the row's title to open its card, then tap `Repeat`.
- Hardware keyboard: `R` on a focused row. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with no toast showing. `D="$(date +%F)"; T="$(date -v+1d +%F)"; U="$(date -v+7d +%F)"`. The recipes run in this order on `Pay rent`, which is in Today. `Tasks.md` is compared with `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(sed "1s/.*/<first line>/" .verify/mobile/Tasks.md)`, with the first line each recipe gives.

- **`repeat-open`.** Action: show Today, tap the title `Pay rent`, tap `Repeat`. Result: the dialog shows with the heading `Pay rent`, the menu `Repeat` on `weekly` and the menu `Ends` on `never`. File: unchanged. Handle: `--role button --name "Repeat: Pay rent"`. Run `control-mobile tap --role button --contains "Today"`, `control-mobile wait --role button --name "Pay rent"`, `control-mobile tap --role button --name "Pay rent"`, `control-mobile wait --role button --name "Repeat: Pay rent"`, `control-mobile tap --role button --name "Repeat: Pay rent"` and `control-mobile wait --role button --name "OK"`. `control-mobile snapshot` holds `staticText "Pay rent" [focused]`, `other "Repeat" [value="weekly"]` and `other "Ends" [value="never"]`, and no `button "daily"`: the menu is closed.
- **`repeat-ends`, on a day, with `repeat-schedule` and `repeat-saved`.** Action: tap the menu `Ends` and `on date`, tap `Last day`, tap the day seven days from today, tap outside the date picker, tap the menu `Repeat` and `daily`, tap `OK`. Result: the dialog closes, the card stays open and a toast reads `Repeats daily until <day>: Pay rent`. File: the first line of `Tasks.md` is `- [ ] Pay rent when:<today> repeat:daily/until-<day>`. Run `control-mobile tap --role other --name "Ends" --nth 2`, `control-mobile tap --role button --name "on date"`, `control-mobile tap --role any --name "Last day"`, `control-mobile tap --role button --name "$(date -v+7d '+%A, %B %-d')"`, `control-mobile tap --id PopoverDismissRegion`, `control-mobile tap --role other --name "Repeat" --nth 2`, `control-mobile tap --role button --name "daily"` and `control-mobile tap --role button --name "OK"`. Run `control-mobile wait --role staticText --contains "Repeats daily until"`, then the `cmp` with the first line `- [ ] Pay rent when:$D repeat:daily\/until-$U`. Wait for the toast to go: `control-mobile wait --role button --name "Undo" --gone`.
- **`repeat-ends`, after a number of times.** Action: tap `Repeat` on the open card, tap the menu `Ends` and `after`, tap the field `Times`, type `3`, tap `OK`. Result: a toast reads `Repeats daily, 3 times left: Pay rent`. File: the first line is `- [ ] Pay rent when:<today> repeat:daily/3x`. Run `control-mobile tap --role button --name "Repeat: Pay rent"`, `control-mobile wait --role button --name "OK"`, `control-mobile tap --role other --name "Ends" --nth 2`, `control-mobile tap --role button --name "after"`, `control-mobile tap --role textField --name "Times"`, `control-mobile type "3"`, `control-mobile tap --role button --name "OK"` and `control-mobile wait --role staticText --name "Repeats daily, 3 times left: Pay rent"`. Run the `cmp` with `- [ ] Pay rent when:$D repeat:daily\/3x`.
- **`repeat-ends`, the end removed.** Action: tap `Repeat`, tap the menu `Ends` and `never`, tap `OK`. Result: a toast reads `Repeats daily: Pay rent`. File: the first line is `- [ ] Pay rent when:<today> repeat:daily`. Run the first two commands of the recipe above, `control-mobile tap --role other --name "Ends" --nth 2`, `control-mobile tap --role button --name "never"`, `control-mobile tap --role button --name "OK"` and `control-mobile wait --role staticText --name "Repeats daily: Pay rent"`. Run the `cmp` with `- [ ] Pay rent when:$D repeat:daily`.
- **`repeat-row`.** Action: tap the list's heading `Today` to close the card. Result: the row shows `Daily` under its title. Run the tap of `card-close-outside` in [Open a task's card](./task-card.md) with `"Today"`, then `control-mobile wait --role button --name "Pay rent"`. `control-mobile snapshot` holds `staticText "Daily"` under `button "Pay rent"`.
- **`repeat-complete`.** Action: tap the checkbox of `Pay rent`. Result: a toast reads `Completed: Pay rent`, the row folds away and the `Today` tab loses its count. File: `Tasks.md` starts with `- [x] Pay rent when:<today> done:<today>` and `- [ ] Pay rent when:<tomorrow> repeat:daily ^<id>`, then the other two baseline lines. Run `control-mobile tap --role switch --name "Complete: Pay rent"` and `control-mobile wait --role staticText --name "Completed: Pay rent"`. Run `control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf -- "- [x] Pay rent when:$D done:$D\n- [ ] Pay rent when:$T repeat:daily\n- [ ] Book flights when:$T\n- [ ] Paint the fence\n")`.
- **`repeat-remove`.** Action: show Upcoming, tap the title `Pay rent`, tap `Repeat`, tap `Don't repeat`. Result: a toast reads `Stopped repeating: Pay rent`. File: the second line of `Tasks.md` is `- [ ] Pay rent when:<tomorrow> ^<id>`. Run `control-mobile tap --role button --name "Upcoming"`, `control-mobile wait --role button --name "Pay rent"`, `control-mobile tap --role button --name "Pay rent"`, `control-mobile tap --role button --name "Repeat: Pay rent"`, `control-mobile wait --role button --name "Don't repeat"`, `control-mobile tap --role button --name "Don't repeat"` and `control-mobile wait --role staticText --name "Stopped repeating: Pay rent"`. Run the `cmp` of `repeat-complete` without ` repeat:daily`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all in one run, in the order above. The day seven days on was Thursday 10 December:

- `repeat-open`: `tapped button "Repeat: Pay rent" at 151,201 93 x 48`, `found after 34 ms: button "OK"`, and the snapshot held `staticText "Pay rent" [focused] (33,114 66 x 22)`, `other "Repeat" [value="weekly"] (113,153 192 x 36)` and `other "Ends" [value="never"] (45,387 112 x 37)`, and no `button "daily"`.
- `repeat-ends` on a day: `tapped other "Ends" at 45,387 112 x 37`, `tapped button "on date" at 8,440 250 x 42`, `tapped any "Last day" at 165,387 152 x 37`, `tapped button "Thursday, December 10" at 225,366 48 x 50`, `tapped the element with the identifier "PopoverDismissRegion" at 0,0 402 x 874`, `tapped other "Repeat" at 113,153 192 x 36`, `tapped button "daily" at 84,206 250 x 42`. The snapshot held `other "Repeat" [value="daily"]`, `other "Ends" [value="on date"]` and `other "Last day" [value="Dec 10, 2026"]`. `tapped button "OK" at 305,444 64 x 37`, `found after 26 ms: staticText with "Repeats daily until" in its name`, the toast read `Repeats daily until 10 Dec 2026: Pay rent`, the card's button was `button "Repeat: Pay rent" (151,201 171 x 48)`, and the `cmp` exited 0.
- `repeat-ends` after a number of times: `tapped button "after" at 8,415 250 x 42`, `tapped textField "Times" at 165,320 64 x 37`, `typed "3" on the hardware keyboard`, the snapshot held `textField "Times" [value="3", focused]`, `found after 24 ms: staticText "Repeats daily, 3 times left: Pay rent"`, and the `cmp` exited 0.
- `repeat-ends`, the end removed: `tapped button "never" at 8,331 250 x 42`, `found after 24 ms: staticText "Repeats daily: Pay rent"`, and the `cmp` exited 0.
- `repeat-row`: `tapped staticText "Today" at 16,89 87 x 40`, and the snapshot held `button "Pay rent" (58,168 308 x 20)` and `staticText "Daily" [value=" Daily"] (70,190 33 x 17)`.
- `repeat-complete`: `tapped switch "Complete: Pay rent" at 24,167 22 x 22`, `found after 14 ms: staticText "Completed: Pay rent"`, the snapshot held `button "Today" (100,791 102 x 49)`, and the `cmp` exited 0.
- `repeat-remove`: `tapped button "Upcoming" at 201,791 101 x 49`, the snapshot held `staticText "Daily"` under `button "Pay rent"`, `tapped button "Repeat: Pay rent" at 151,201 80 x 48`, `tapped button "Don't repeat" at 33,444 107 x 37`, `found after 30 ms: staticText "Stopped repeating: Pay rent"`, and the `cmp`s of the three files exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 11-inch (M5), iOS 27.2, window 834 x 1210 points), all in one run:

- `repeat-open`: `tapped button "Repeat: Pay rent" at 371,145 94 x 49`, `found after 18 ms: button "OK"`, and the snapshot held `staticText "Pay rent" [focused] (162,122 66 x 22)`, `other "Repeat" [value="weekly"] (242,161 192 x 36)` and `other "Ends" [value="never"] (242,321 112 x 36)`.
- `repeat-ends` on a day: `tapped other "Ends" at 242,321 112 x 36`, `tapped button "on date" at 186,368 224 x 38`, `tapped any "Last day" at 362,321 152 x 36`, `tapped button "Thursday, December 10" at 210,271 48 x 50`, `tapped the element with the identifier "PopoverDismissRegion" at 0,0 834 x 1210`, `tapped other "Repeat" at 242,161 192 x 36`, `tapped button "daily" at 226,208 224 x 38`, `tapped button "OK" at 608,385 64 x 36`, `found after 14 ms: staticText with "Repeats daily until" in its name`, and the `cmp` exited 0.
- `repeat-ends` after a number of times: `tapped button "after" at 186,358 224 x 38`, `tapped textField "Times" at 362,273 64 x 36`, `typed "3" on the hardware keyboard`, `found after 25 ms: staticText "Repeats daily, 3 times left: Pay rent"`, and the `cmp` exited 0.
- `repeat-ends`, the end removed: `tapped button "never" at 186,282 224 x 38`, `found after 14 ms: staticText "Repeats daily: Pay rent"`, and the `cmp` exited 0.
- `repeat-row`: `tapped staticText "Today" at 244,54 81 x 38`, and the snapshot held `staticText "Daily" [value=" Daily"] (290,134 33 x 17)`.
- `repeat-complete`: `tapped switch "Complete: Pay rent" at 244,111 22 x 23`, `found after 14 ms: staticText "Completed: Pay rent"`, the snapshot held `button "Today" (8,125 203 x 48)`, and the `cmp` exited 0.
- `repeat-remove`: `tapped button "Repeat: Pay rent" at 371,145 80 x 49`, `tapped button "Don't repeat" at 162,385 107 x 36`, `found after 15 ms: staticText "Stopped repeating: Pay rent"`, and the `cmp`s of the three files exited 0.

Not proved on a simulator: `after completion`, the named days of a weekly, monthly or yearly rule, `Cancel`, and `Undo` on each toast. `tests/mobile-app.test.mjs` drives `Cancel` and the rules above on the page tier; the desktop file has the rest.

## Gotchas

- The dialog's two menus are native menus. Each has a label with the same name, so `--role other --name "Repeat"` matches two: the menu is `--nth 2`. An open menu's items are buttons named `daily`, `on date` and so on.
- `Last day` opens the system date picker. Its days are buttons named as `Thursday, December 10`. Tap `--id PopoverDismissRegion` to close it.
- A wait for `button "Undo"` right after `OK` can find the toast of the step before. Wait for the toast's own text.
- With the field `Times` focused the on-screen keyboard covers part of the dialog in the phone layout. `OK` stays on screen.
- After `OK` the card is still open: the next `Repeat: <title>` tap needs no tap on the row.
