# Open a task's card

A tap on a row's title opens the task's card in the row's place, and the rows under it move down. The card is where a person renames, plans, repeats and deletes a task by touch. One card is open at a time. A tap outside the card closes it. The desktop app has no card: there the same actions are keys on a focused row.

## Use cases

- As a person with my phone in my hand, I tap a task to change it.
- As a person who opened the wrong task, I tap another one, or tap outside the card.

## Sub-features

- `card-open`: a tap on a row's title opens the card. It holds the checkbox `Complete: <title>`, the field `Rename: <title>`, the task's tags and dates, and the buttons `Today: <title>`, `Repeat: <title>` and `Move to Trash: <title>`. The keyboard goes to the checkbox, not into the field, so the on-screen keyboard stays down. Nothing is written.
- `card-close-outside`: a tap outside the card closes it and the row shows again. Nothing is written when the title was not changed.
- `card-one-at-a-time`: a tap on another row's title closes the open card and opens that row's.
- `card-trash-row`: a Trash row has no card. Its title is text and it keeps `Restore: <title>`.

## How to get to it (user POV)

- Both layouts: tap the title of a row in Inbox, Today, Upcoming or Anytime. The whole row to the right of the checkbox takes the tap.
- Hardware keyboard: Return on a focused row opens its card with the keyboard in the title field, and Escape closes the card. The other row keys act on the focused row: see [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen and no toast showing.

- **`card-open`.** Action: tap the title `Buy milk`. Result: the card shows in the first row's place, with the keyboard on its checkbox and no on-screen keyboard. File: the three files are unchanged. Handle: `--role button --name "Buy milk"`; `--role textView --name "Rename: Buy milk"`. Run `control-mobile tap --role button --name "Buy milk"`, then `control-mobile wait --role textView --name "Rename: Buy milk"`. They print `tapped button "Buy milk" at <frame>` and `found`. `control-mobile snapshot` holds `switch "Complete: Buy milk" [value="0", focused]`, `textView "Rename: Buy milk" [value="Buy milk"]`, `switch "Today: Buy milk" [value="0"]`, `button "Repeat: Buy milk"` and `button "Move to Trash: Buy milk"`, and no line that starts with `keyboard`. Run the three `cmp`s of "Proof rules" against the baseline files. Each prints nothing and exits 0.
- **`card-close-outside`.** Action: with the card of `Buy milk` open, tap the list's heading `Inbox`. Result: the card closes and the row `Buy milk` shows. File: unchanged. Handle: `--role staticText --name "Inbox"` in both layouts. Run `control-mobile tap` with that target, then `control-mobile wait --role button --name "Buy milk"` and `control-mobile wait --role textView --name "Rename: Buy milk" --gone`. They print `tapped`, `found` and `gone`.
- **`card-one-at-a-time`.** Action: tap the title `Buy milk`, then the title `Water plants`. Result: the card of `Water plants` is open and `Buy milk` is a row again. File: unchanged. Run `control-mobile tap --role button --name "Buy milk"`, `control-mobile wait --role textView --name "Rename: Buy milk"`, `control-mobile tap --role button --name "Water plants"`, `control-mobile wait --role textView --name "Rename: Water plants"` and `control-mobile wait --role textView --name "Rename: Buy milk" --gone`. The last two print `found` and `gone`.
- **`card-trash-row`.** Action: show Trash. Result: the title of `Old rope` is a `staticText`, not a button. Run the taps of `lists-trash` in [View the lists](./view-lists.md), then `control-mobile wait --role button --name "Restore: Old rope"` and `control-mobile wait --role button --name "Old rope" --gone --timeout 500`. They print `found` and `gone`.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all four in one run, in the order above:

- `card-open`: `tapped button "Buy milk" at 58,168 308 x 20`, `found after 28 ms: textView "Rename: Buy milk"`, and the snapshot held `switch "Complete: Buy milk" [value="0", focused] (24,167 22 x 22)`, `textView "Rename: Buy milk" [value="Buy milk"] (58,168 308 x 20)`, `switch "Today: Buy milk" [value="0"] (58,201 86 x 48)`, `button "Repeat: Buy milk" (151,201 93 x 48)`, `button "Move to Trash: Buy milk" (330,201 48 x 48)` and no `keyboard` line. The rows under it read `button "Call mum" (58,276 308 x 20)` and `button "Water plants" (58,324 308 x 20)`. `control-mobile audit` printed `0 issue(s) from Apple's accessibility audit`. The three `cmp`s exited 0.
- `card-close-outside`: `tapped staticText "Inbox" at 16,108 79 x 40`, `found after 18 ms: button "Buy milk"`, `gone after 15 ms: textView "Rename: Buy milk"`.
- `card-one-at-a-time`: `tapped button "Water plants" at 58,324 308 x 20`, `found after 26 ms: textView "Rename: Water plants"`, `gone after 22 ms: textView "Rename: Buy milk"`, and the three `cmp`s exited 0.
- `card-trash-row`: `found after 16 ms: button "Restore: Old rope"`, `gone after 15 ms: button "Old rope"`, and the snapshot held `staticText "Old rope" (58,302 56 x 19)`.

Proved on iphone, 2026-12-04 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), the card's actions unfold and its checkbox says it is open:

- `card-unfold`: before the tap, `control-mobile page` added a `transitionrun` listener on `.pt-card__more` and a `requestAnimationFrame` sampler. After `tapped button "Call mum" at 58,216 308 x 20` and `found after 33 ms: textView "Rename: Call mum"`, the listener held `["grid-template-rows 0px","opacity 0px"]`, and the sampler read the actions' height and the next row's top as `0, 264` then `41, 305`, `54, 318`, `56, 320`, `57, 321`, `58, 322`, `59, 323` and `60, 324` over 289 ms: the row `Water plants` slid down with them. `control-mobile page` read one element with `aria-expanded="true"` (the card's checkbox) and a tap highlight of `rgba(0, 0, 0, 0)` on the row's title button. The snapshot does not print an expanded state for any element, the row's buttons included. `control-mobile audit` printed `0 issue(s) from Apple's accessibility audit` in light and in dark, and the three `cmp`s exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 11-inch (M5), iOS 27.2, window 834 x 1210 points), all four in one run:

- `card-open`: `tapped button "Buy milk" at 278,112 520 x 20`, `found after 30 ms: textView "Rename: Buy milk"`, and the snapshot held `switch "Complete: Buy milk" [value="0", focused] (244,111 22 x 23)`, `textView "Rename: Buy milk" [value="Buy milk"] (278,112 520 x 20)`, `switch "Today: Buy milk" [value="0"] (278,145 86 x 49)`, `button "Repeat: Buy milk" (371,145 94 x 49)`, `button "Move to Trash: Buy milk" (762,145 48 x 49)` and no `keyboard` line. `control-mobile audit` printed `0 issue(s) from Apple's accessibility audit`. The three `cmp`s exited 0.
- `card-close-outside`: `tapped staticText "Inbox" at 244,54 73 x 38`, `found after 25 ms: button "Buy milk"`, `gone after 25 ms: textView "Rename: Buy milk"`.
- `card-one-at-a-time`: `tapped button "Water plants" at 278,268 520 x 20`, `found after 52 ms: textView "Rename: Water plants"`, `gone after 34 ms: textView "Rename: Buy milk"`, and the three `cmp`s exited 0.
- `card-trash-row`: `found after 19 ms: button "Restore: Old rope"`, `gone after 21 ms: button "Old rope"`, and the snapshot held `staticText "Old rope" (278,198 56 x 19)`.

## Gotchas

- The title is a button, so `--role staticText --name "<title>"` no longer finds a row outside Trash.
- A `wait` for `switch "Complete: <title>"` is true for a row and for its card. Wait for the `textView` to know the card is open.
- `tap` hits the centre of the title's text. The row takes a tap anywhere to the right of the checkbox: the first card test of `tests/mobile-app.test.mjs` taps the row's bottom right corner.
- The list's heading is the one `staticText` named `Inbox`: the tab and the sidebar item are buttons named `Inbox 3`.
