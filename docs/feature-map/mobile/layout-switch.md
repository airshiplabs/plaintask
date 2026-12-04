# Turn, fold or resize: the layout switch

The page changes between the phone layout and the sidebar layout when the window's width crosses 600 points: an iPhone turned on its side, an iPhone Duo folded or unfolded, an iPad window dragged narrower or wider. The switch keeps what a person was doing. The desktop app has no such switch, so this file has no desktop file of the same name.

## Use cases

- As a person typing a title on a closed iPhone Duo, I unfold it and go on typing in the same form.
- As a person reading Today on an iPhone, I turn it on its side and still read Today.
- As a person who was asked "Delete 2 tasks forever?", I turn the phone and the question is still there, with nothing deleted.

## Sub-features

- `switch-list`: the open list stays open, Anytime and Trash reached through Browse too.
- `switch-highlight`: in the sidebar layout the highlight sits on the open list right after the switch.
- `switch-browse`: from the Browse screen, the sidebar layout shows the list that was open before Browse, with every row.
- `switch-new-task`: a half-typed title stays in the open new-task form with its caret. The form moves between the sheet and the list.
- `switch-trash-question`: the question Empty Trash asks stays, with the keyboard on `Cancel`.
- `switch-wrapped-title`: a row is as high as its title's lines at the new width.
- `switch-row-and-scroll`: the selected row and the place the list is scrolled to stay.
- `switch-rename`: a half-typed new name for a task stays in its field, unsaved.
- `switch-repeat`: an open Repeat dialog keeps its task and its choices.
- `switch-shortcuts`: the open keyboard shortcuts dialog keeps its search.
- `switch-no-write`: a switch writes nothing.
- `duo-closed`: the closed iPhone Duo shows the phone layout over the whole outer screen, with the tabs, the + button and the new-task form left of the strip that holds its clock.
- `duo-fold`: half open and open show the sidebar layout over the whole inner screen; folding and unfolding keeps the state above.

## How to get to it (user POV)

- iPhone: turn it on its side (874 x 402 points, the sidebar layout) and upright again (402 x 874, the phone layout).
- iPhone Duo: unfold it (951 x 669 points, the sidebar layout) and fold it (466 x 678, the phone layout).
- iPad: drag the window's resize handle until the window is under 600 points wide, and back.
- Hardware keyboard: none. No key switches the layout.

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder. For `switch-wrapped-title`, launch with `--inbox` on a copy of the baseline `Inbox.md` that has the line `- [ ] Order floor tiles for the hallway and the downstairs bathroom before the sale ends on Friday` after `Buy milk`. A simulator that `launch` has just created shows the on-screen keyboard's first-use card over the keys the first time a field takes the keyboard: tap `--role button --name "Continue"` before the first `press`.

The iPhone steps below turn the device with `control-mobile rotate landscapeLeft` and `control-mobile rotate portrait`. `rotate` prints `rotated to landscapeLeft; window 0,0 874 x 402 points` and `rotated to portrait; window 0,0 402 x 874 points`. After each turn, wait for a control only the new layout has: `control-mobile wait --role button --contains "Inbox"` for the sidebar layout, `control-mobile wait --role button --name "Browse"` for the phone layout.

- **`switch-list`.** Action: open Today, turn, turn back; then Browse, Anytime, turn, turn back. Result: the heading and the row stay; upright again, Anytime has `Back to Browse` over its title. Files: unchanged. Run `control-mobile tap --role button --name "Today"`, `control-mobile wait --role switch --name "Complete: Pay rent"`, `control-mobile rotate landscapeLeft`, `control-mobile wait --role button --contains "Today"`, `control-mobile wait --role staticText --name "Today"`, `control-mobile wait --role switch --name "Complete: Pay rent"`, `control-mobile rotate portrait`, `control-mobile wait --role button --name "Browse"` and the same two `wait`s. Then `control-mobile tap --role button --name "Browse"`, `control-mobile wait --role button --name "Anytime"`, `control-mobile tap --role button --name "Anytime"`, `control-mobile rotate landscapeLeft`, `control-mobile wait --role switch --name "Complete: Paint the fence"`, `control-mobile rotate portrait`, `control-mobile wait --role button --name "Back to Browse"` and `control-mobile wait --role switch --name "Complete: Paint the fence"`. Each `wait` prints `found`.
- **`switch-highlight`.** Action: turn the iPhone on its side from any list. Result: the sidebar item of the open list has the highlight's ground behind it, as high as the item. Run `control-mobile rotate landscapeLeft`, then `control-mobile screenshot <name>` and read the picture: the simulator tier's tree does not hold the highlight. The page tier measures it.
- **`switch-browse`.** Action: from Inbox tap `Browse`, then turn. Result: the heading `Inbox` and every row of the Inbox. Run `control-mobile tap --role button --name "Browse"`, `control-mobile wait --role staticText --name "Browse"`, `control-mobile rotate landscapeLeft`, `control-mobile wait --role button --contains "Inbox"`, then `control-mobile wait --role switch --name "Complete: <title>"` for each row. Each prints `found`. Upright again the page shows the Inbox, not the Browse screen.
- **`switch-new-task`.** Action: tap `New task`, type a title, move the caret, turn, type a letter, turn back, type a letter. Result: the field keeps the text and the keyboard after each turn, and each letter lands at the caret; in the sidebar layout the field is in the list, in the phone layout in the sheet. Files: unchanged until Return. Run `control-mobile tap --role button --name "New task"`, `control-mobile wait --role textField --name "Task"`, `control-mobile type "Call the ti"`, `control-mobile press ArrowLeft` twice, `control-mobile rotate landscapeLeft`, `control-mobile wait --role textField --name "Task"`, `control-mobile type "X"`, `control-mobile rotate portrait`, `control-mobile wait --role button --name "Browse" --gone --timeout 3000` (the open sheet hides the tabs from the tree), `control-mobile type "Y"`. After each step read the field: `control-mobile page '(f => JSON.stringify({value: f.value, caret: [f.selectionStart, f.selectionEnd], focused: document.activeElement === f, in: f.closest("[data-sheet]") ? "sheet" : "list"}))(document.querySelector("#composer-title"))'`. Then `control-mobile file | cmp - <the launch file>` exits 0, and `control-mobile press Enter` adds the task. The other direction starts turned: `control-mobile tap --role button --name "New task N"`, type, `control-mobile rotate portrait`, read the field, `control-mobile rotate landscapeLeft`, read the field.
- **`switch-trash-question`.** Action: Browse, Trash, `Empty Trash`, turn, turn back. Result: `Delete 2 tasks forever?` with `Cancel` and `Delete forever` in both layouts; `Trash.md` unchanged. Run `control-mobile tap --role button --name "Empty Trash"`, `control-mobile wait --role staticText --name "Delete 2 tasks forever?"`, `control-mobile rotate landscapeLeft`, the same `wait`, `control-mobile wait --role button --name "Delete forever"`, `control-mobile rotate portrait`, the same two `wait`s, then `control-mobile file --trash | cmp - .verify/mobile/Trash.md`. `control-mobile snapshot` marks `button "Cancel"` as `[focused]`.
- **`switch-wrapped-title`.** Action: turn with a title that wraps. Result: the rows under the long title sit right under its last line in each layout. Run `control-mobile snapshot` before the turn, after it and upright again, and compare the `y` of the switches.
- **`switch-row-and-scroll`**, **`switch-rename`**, **`switch-repeat`**, **`switch-shortcuts`.** Page tier only. On touch nothing selects a row, renames a task by a tap, opens Repeat or opens the shortcuts list, and the simulator tier cannot send a key while no text field has the keyboard.
- **`switch-no-write`.** After the steps above and before `Enter`, `control-mobile file | cmp - <the launch file>`, `control-mobile file --tasks | cmp - .verify/mobile/Tasks.md` and `control-mobile file --trash | cmp - .verify/mobile/Trash.md` print nothing and exit 0.
- **`duo-closed`.** Action: launch with `--device duo`. Result: the phone layout over the outer screen, 466 x 678 points. Run `control-mobile snapshot`: `window: 0,0 466 x 678 points`, `other "main"` 382 points wide, the four tabs between x 0 and x 383, and `button "New task"` ending at x 362. Run `control-mobile screenshot <name> --screen 0`: the clock sits in a strip right of x 382, and nothing of the page but the tab bar's ground is in that strip. Tap `New task`: `other "form"` is 350 points wide from x 16.
- **`duo-fold`.** Needs the simulator tool for the hinge: `verify-mobile`, "The iPhone Duo's hinge". Action: with a piece of state above in play, call the tool with `action: "set_posture"`, `device: "<prefix>-duo"` and `state: "open"`, `"half_open"` or `"closed"`, then run the same `wait`, `snapshot`, `page` and `file` checks as the iPhone steps, with `control-mobile screenshot <name> --screen 1` for the inner screen and `--screen 0` for the outer one. Command: TBD for every posture but closed.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, 402 x 874 points upright and 874 x 402 on its side), in one run launched with the wrapping title in `Inbox.md`:

- `control-mobile launch --device iphone --inbox <the file> --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md` ended with `ready: the app launched and its page drew`.
- `switch-list`: `tapped button "Today" at 100,791 102 x 49`; on its side `found after 20 ms: button with "Today" in its name`, `found after 25 ms: staticText "Today"`, `found after 28 ms: switch "Complete: Pay rent"`; upright `found after 23 ms: button "Browse"`, `found after 17 ms: staticText "Today"`, `found after 18 ms: switch "Complete: Pay rent"`. Anytime: `tapped button "Anytime" at 12,154 378 x 48`; on its side `found after 14 ms: staticText "Anytime"` and `found after 16 ms: switch "Complete: Paint the fence"`; upright `found after 15 ms: button "Back to Browse"` and `found after 20 ms: switch "Complete: Paint the fence"`. Trash stayed open through both turns in the `switch-trash-question` run.
- `switch-highlight`: read from three pictures taken on its side. The highlight's ground was behind `Inbox 4`, behind `Today 1` and behind `Trash`, each as high as its item.
- `switch-browse`: `found after 21 ms: staticText "Browse"`; on its side `found after 39 ms: button with "Inbox" in its name`, `found after 26 ms: switch "Complete: Buy milk"`, `found after 27 ms: switch "Complete: Call mum"`, `found after 26 ms: switch "Complete: Water plants"`, and the snapshot held all four rows.
- `switch-new-task`, from the sheet: after the two `press ArrowLeft` the field read `{"value":"Call the ti","caret":[9,9],"focused":true,"in":"sheet"}`; on its side `{"value":"Call the ti","caret":[9,9],"focused":true,"in":"list"}`; after `type "X"` `{"value":"Call the Xti","caret":[10,10],"focused":true,"in":"list"}`; upright `gone after 42 ms: button "Browse"` and `{"value":"Call the Xti","caret":[10,10],"focused":true,"in":"sheet"}`; after `type "Y"` `{"value":"Call the XYti","caret":[11,11],"focused":true,"in":"sheet"}`. The `cmp` against the file as it was before the form opened exited 0, and `press Enter` added the line `- [ ] Call the XYti`. From the form on its side: `{"value":"Seal the gr","caret":[11,11],"focused":true,"in":"list"}`, upright `"in":"sheet"` with the same value, caret and focus, on its side again `"in":"list"` with the same; `press Escape` printed `gone after 27 ms: textField "Task"` and the `cmp` exited 0.
- `switch-trash-question`: `tapped button "Empty Trash" at 16,161 107 x 34`, `found after 14 ms: staticText "Delete 2 tasks forever?"`; on its side `found after 12 ms: staticText "Delete 2 tasks forever?"`, `found after 19 ms: button "Delete forever"`, `found after 13 ms: button "Restore: Rake the leaves"`, and the snapshot held `button "Cancel" [focused] (655,87 70 x 34)`; upright `found after 13 ms` and `found after 20 ms` for the same two. `control-mobile file --trash | cmp - .verify/mobile/Trash.md` exited 0.
- `switch-wrapped-title`: upright the four switches were at y 167, 215, 300 and 348, with the title three lines high (58 points); on its side at y 141, 189, 255 and 303, the title two lines high (38 points); upright again at 167, 215, 300 and 348.
- `switch-no-write`: the `cmp` commands above exited 0.

Proved on duo, 2026-12-03 (iPhone Duo, iOS 27.2, closed, 466 x 678 points):

- `duo-closed`: `control-mobile launch --device duo` on the baseline folder printed `window: 0,0 466 x 678 points` and ended with `ready: the app launched and its page drew`. The snapshot held `other "main" (0,0 382 x 589)`, `button "New task" (306,512 56 x 57)`, `other "Tabs, navigation" (0,588 466 x 90)` and the tabs `button "Inbox" (0,595 96 x 49)`, `button "Today" (95,595 97 x 49)`, `button "Upcoming" (191,595 96 x 49)`, `button "Browse" (286,595 97 x 49)`. After `tapped button "New task" at 306,512 56 x 57` and `typed "Call the ti" on the hardware keyboard` it held `other "New task, web dialog" (0,98 466 x 209)`, `other "form" (16,158 350 x 132)` and `textField "Task" [value="Call the ti", placeholder="e.g. Call the tiler", focused] (16,180 350 x 39)`. The pictures of screen 0, in light and in dark, showed the page over the whole screen and the clock in its strip over the tab bar's ground and the sheet's ground only.

Failing on duo, 2026-12-03, `duo-fold`: not run. The simulator tool answered `The user did not respond to the access request for "pt95-duo-duo (iOS 27.2)"` to `set_posture` and to `posture` four times in 46 minutes, so the hinge did not move. Cause: the tool asks a person for access to each new simulator, and nobody answered.

Failing on duo, 2026-12-04, `duo-fold`: not run. The simulator tool answered `The user did not respond to the access request for "pt95-duof-duo (iOS 27.2)"` at 10:31, and at 10:42 `The user has not granted Claude access`.

Failing on duo, 2026-12-03, a turn of the closed Duo: `control-mobile rotate landscapeLeft` printed `rotated to landscapeLeft; window 0,0 466 x 678 points`, and the snapshot and the picture were the upright ones. Cause: not known. The simulator tool's `rotate` was not tried, for the reason above.

Page tier only, `switch-row-and-scroll`, `switch-rename`, `switch-repeat`, `switch-shortcuts`, and every sub-feature above at the Duo's two sizes (466 x 678 and 951 x 669 px) and the iPhone's (402 x 874 and 874 x 402 px): `control-desktop` has no command that changes the size of an open page, so the checks are the tests of `tests/mobile-app.test.mjs`, which resize the page in headless Chrome. Run `node --experimental-strip-types --test tests/mobile-app.test.mjs`. On 2026-12-04, under Node 24, it printed `ℹ tests 24`, `ℹ pass 24`, `ℹ fail 0`, with these among them:

- `a half-typed title typed in the sheet stays in the open form, with its caret, when the screen unfolds and folds again`
- `a half-typed title typed in the sidebar layout stays in the open form, with its caret, when the screen folds and unfolds again`
- `the sidebar highlights the open list after the screen unfolds`
- `unfolding from the Browse screen shows every row of the list that was open before it`
- `the open list stays open through an unfold and a fold, Anytime and Trash from Browse too`
- `a title that wraps on the closed screen gives its lines back when the screen unfolds and takes them again when it folds, and a row still folds away over time`
- `the selected row and the place the list is scrolled to stay through an unfold, a fold and a turn on its side`
- `a list scrolled to its end stays at its end through an unfold, a fold and a turn on its side`
- `a list scrolled to its end in the same frame its height changed stays at its end through a fold and an unfold`
- `a half-typed new name for a task stays in its field, unsaved, through an unfold and a fold`
- `the question Empty Trash asks stays, with the keyboard on Cancel, through an unfold and a fold`
- `an open Repeat dialog keeps its task and its choices through an unfold and a fold`
- `the open keyboard shortcuts dialog keeps its search through an unfold and a fold`
- `the closed iPhone Duo keeps a strip at its right for the clock: the tabs, the add button and the new-task form stay clear of it`

The page tier does not show WKWebView, the hinge or the on-screen keyboard. In Chrome a `1fr` row follows its title's lines with or without the app's rule for it, so test 13 passes there either way; the iPhone run above is the check of that rule.

## Gotchas

- The picture of a turned iPhone comes out upright, 1206 x 2622 pixels, with the page on its side. Turn it a quarter turn to the left to read it (`sips -r 270 <file> --out <copy>`).
- `setting appearance dark` changes the colours over about half a second. A `screenshot` in the next command catches the page between the two: run a `wait` first.
- On its side, an iPhone's on-screen keyboard and its bar leave 120 points of the screen. Right after a turn the new-task field can be under the bar; the first typed key scrolls it clear. Focusing the field without `preventScroll` does not help: on 2026-12-04 the field read `rect [170, 208]` with `visualViewport` 110 points high and the list at `scrollTop` 0. Read the field with `page`, not from a picture.
- After `press ArrowLeft` in the sheet, in two of two runs the snapshot held the sheet 94 points lower, with `Cancel` and `Add task` under the keyboard's bar, until the next turn. Six opens of the sheet with no arrow key did not show it. Cause: not known.
- A tap leaves the touch's point "hovered". After a turn the sidebar item now under that point shows the hover ground: in one picture `Today` had it while `Trash` was open. It is not the highlight.
- The Browse screen is not kept: after a turn to the sidebar layout and back, the list that was open before Browse shows.
- The closed Duo did not turn with `rotate`: see `Failing on duo`.
