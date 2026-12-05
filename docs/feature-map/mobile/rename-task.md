# Rename a task

The card's title field renames the task. A tap on the field brings up the keyboard with the caret after the last character. Return saves and closes the card, a tap outside the card saves and closes it, and Escape on a hardware keyboard closes it with the old title. The field holds the title's words, then the task's tags, and a long title wraps in it. What a save writes, and the cases of a blank title, a task another editor removed and a failed save, are in [Rename a task](../rename-task.md).

## Use cases

- As a person who mistyped a task, I tap it, tap its title and fix it.
- As a person who filed a task under the wrong tag, I delete the tag from the title.

## Sub-features

- `rename-cancel-escape`: Escape closes the card, shows the old title and writes nothing.
- `rename-save-return`: Return saves the new title and closes the card. The row shows the new title and no toast shows.
- `rename-keeps-fields`: a tag typed after the title is written as a tag, and the field of the reopened card holds the words, then the tag.
- `rename-removes-tag`: a tag deleted from the field is removed from the line.
- `rename-save-blur`: a tap outside the card saves a changed title and closes the card.
- `rename-focus-ring`: while the title field has the keyboard a focus ring with rounded corners is round it, inside the card. The ring turns red after Return on a blank title.

## How to get to it (user POV)

- Both layouts: tap the row's title to open its card, then tap the title in the card. The on-screen keyboard comes up on the second tap, not the first.
- Hardware keyboard: Return on a focused row opens its card with the keyboard in the title field. See [Hardware keyboard](./hardware-keyboard.md).

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder, with Inbox on screen and no toast showing. The recipes run in this order, each on the files the one before left. `control-mobile type` adds to the text at the caret, which a tap on the field puts after the last character.

- **`rename-cancel-escape`.** Action: tap the title `Buy milk`, tap the field, type `Never `, press Escape. Result: the card closes and the row reads `Buy milk`. File: unchanged. Handle: `--role textView --name "Rename: Buy milk"`. Run `control-mobile tap --role button --name "Buy milk"` and `control-mobile tap --role textView --name "Rename: Buy milk"`. `control-mobile snapshot` then holds a line that starts with `keyboard` in the phone layout. Run `control-mobile type "Never "`, `control-mobile press Escape` and `control-mobile wait --role button --name "Buy milk"`. It prints `found`. Run `control-mobile file | cmp - .verify/mobile/Inbox.md`. It prints nothing and exits 0.
- **`rename-save-return`.** Action: open the card of `Buy milk`, tap the field, type ` and bread`, press Return. Result: the card closes and the row reads `Buy milk and bread`. File: `Inbox.md` is the baseline file with the line `- [ ] Buy milk and bread`. Run the two taps as above, then `control-mobile type " and bread"`, `control-mobile press Enter` and `control-mobile wait --role button --name "Buy milk and bread"`. It prints `found`. Run `control-mobile file | cmp - <(sed 's/Buy milk/Buy milk and bread/' .verify/mobile/Inbox.md)`. It prints nothing and exits 0.
- **`rename-keeps-fields`.** Action: open the card of `Buy milk and bread`, tap the field, type ` #errand`, press Return. Result: the row shows the tag `#errand` under the title, and the row's title is still `Buy milk and bread`. File: the line is `- [ ] Buy milk and bread #errand`. Run `control-mobile tap --role button --name "Buy milk and bread"`, `control-mobile tap --role textView --name "Rename: Buy milk and bread"`, `control-mobile type " #errand"`, `control-mobile press Enter` and `control-mobile wait --role staticText --name "#errand"`. It prints `found`. Run `control-mobile file | cmp - <(sed 's/Buy milk/Buy milk and bread #errand/' .verify/mobile/Inbox.md)`.
- **`rename-removes-tag`.** Action: open the card of `Buy milk and bread`, tap the field, press Backspace eight times, press Return. Result: the tag leaves the row. File: the line is `- [ ] Buy milk and bread` again. Run `control-mobile tap --role button --name "Buy milk and bread"`; `control-mobile snapshot` holds `textView "Rename: Buy milk and bread" [value="Buy milk and bread #errand"]`. Run `control-mobile tap --role textView --name "Rename: Buy milk and bread"`, `control-mobile press Backspace` eight times, `control-mobile press Enter` and `control-mobile wait --role staticText --name "#errand" --gone`. It prints `gone`. Run the `cmp` of `rename-save-return`.
- **`rename-save-blur`.** Action: open the card of `Call mum`, tap the field, type ` tonight`, tap the list's heading. Result: the card closes and the row reads `Call mum tonight`. File: the line is `- [ ] Call mum tonight` and the indented line under it stays. Run `control-mobile tap --role button --name "Call mum"`, `control-mobile tap --role textView --name "Rename: Call mum"`, `control-mobile type " tonight"`, the tap on the heading of `card-close-outside` in [Open a task's card](./task-card.md), and `control-mobile wait --role button --name "Call mum tonight"`. It prints `found`. Run `control-mobile file | cmp - <(sed -e 's/Buy milk/Buy milk and bread/' -e 's/Call mum/Call mum tonight/' .verify/mobile/Inbox.md)`.
- **`rename-focus-ring`.** Action: open the card of `Buy milk`, tap the field. Result: a ring 2 points wide in the accent colour is round the field, with rounded corners, 2 points off the text's box, clear of the checkbox and inside the card; the first letter of the title is whole. File: unchanged. Run `control-mobile tap --role button --name "Buy milk"`, `control-mobile wait --role textView --name "Rename: Buy milk"`, `control-mobile tap --role textView --name "Rename: Buy milk"` and `control-mobile screenshot ring`, and read the picture at full size. To read the styles, run ``control-mobile page '(g => { const s = getComputedStyle(g), f = getComputedStyle(g.querySelector("textarea")); return [s.outlineStyle, s.outlineWidth, s.outlineOffset, s.borderTopLeftRadius, f.outlineStyle].join(" "); })(document.querySelector(".pt-card__grow"))'``. It prints `"solid 2px 2px 6px none"`. Page tier, to the pixel: `inspect-ui-pixels` on a `launch --app mobile` run after the same two taps.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), all five in one run after the recipes of [Open a task's card](./task-card.md), in the order above:

- `rename-cancel-escape`: `tapped textView "Rename: Buy milk" at 58,168 308 x 20`, `typed "Never " on the hardware keyboard`, `pressed Escape on the hardware keyboard`, `found after 15 ms: button "Buy milk"`, and the `cmp` exited 0. The snapshot after the tap held `keyboard (0,918 402 x 226)`, under the window: this simulator had its on-screen keyboard hidden. In a run of the same day on a build without the last style change, the same tap gave `keyboard (0,590 402 x 226)` and the page was not zoomed: `control-mobile page 'document.documentElement.getBoundingClientRect().width + " of " + innerWidth + ", scale " + visualViewport.scale'` printed `402 of 402, scale 1`.
- `rename-save-return`: `typed " and bread" on the hardware keyboard`, `pressed Enter on the hardware keyboard`, `found after 16 ms: button "Buy milk and bread"`, and the `cmp` exited 0.
- `rename-keeps-fields`: `typed " #errand" on the hardware keyboard`, `found after 23 ms: staticText "#errand"`, and the `cmp` exited 0.
- `rename-removes-tag`: the snapshot held `textView "Rename: Buy milk and bread" [value="Buy milk and bread #errand"]`, and after eight `pressed Backspace on the hardware keyboard`, `[value="Buy milk and bread"]`. Then `gone after 21 ms: staticText "#errand"`, and the `cmp` exited 0.
- `rename-save-blur`: `typed " tonight" on the hardware keyboard`, `tapped staticText "Inbox" at 16,108 79 x 40`, `found after 26 ms: button "Call mum tonight"`, and the `cmp`s of the three files exited 0.

Proved on ipad, 2026-12-03 (iPad Pro 11-inch (M5), iOS 27.2, window 834 x 1210 points), all five in one run after the recipes of [Open a task's card](./task-card.md):

- `rename-cancel-escape`: `tapped textView "Rename: Buy milk" at 278,112 520 x 20`, and the snapshot held `keyboard (0,925 834 x 282)` and `button "Hide keyboard"`: the on-screen keyboard was up. `typed "Never " on the hardware keyboard`, `pressed Escape on the hardware keyboard`, `found after 33 ms: button "Buy milk"`, and the `cmp` exited 0.
- `rename-save-return`: `found after 25 ms: button "Buy milk and bread"`, and the `cmp` exited 0.
- `rename-keeps-fields`: `found after 330 ms: staticText "#errand"`, and the `cmp` exited 0.
- `rename-removes-tag`: the snapshot held `[value="Buy milk and bread #errand"]`, and after the eight Backspaces `[value="Buy milk and bread"]`. Then `gone after 27 ms: staticText "#errand"`, and the `cmp` exited 0.
- `rename-save-blur`: `tapped staticText "Inbox" at 244,54 73 x 38`, `found after 37 ms: button "Call mum tonight"`, and the `cmp`s of the three files exited 0.

Proved on iphone, 2026-12-04 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), `rename-focus-ring`, in light and in dark, on the titles `Buy milk`, `jog by the pier` and one of four lines: `tapped textView "Rename: Buy milk" at 58,168 308 x 20`, and each screenshot showed the ring with four rounded corners round the field and the first letter whole. After Return on a blank title the ring was red. The `page` call printed `label outline solid 2px rgb(31, 45, 230) offset 2px radius 6px | field outline none radius 0px`.

Proved on ipad, 2026-12-04 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), `rename-focus-ring`, the same titles in light and in dark: `tapped textView "Rename: Buy milk" at 278,112 718 x 20`, and each screenshot showed the same ring. The `page` call did not answer in two tries of 45 s, so the styles were not read on the iPad.

Not proved on a simulator: renaming a title that wraps, what a blank title writes, and the caret's place read from the page. `tests/mobile-app.test.mjs` checks each on the page tier.

## Gotchas

- `type` and `press` print `on the hardware keyboard`: the driver sends keys as an attached keyboard does. The on-screen keyboard is up while they run, and its keys are tappable with `--role key`.
- The field's name stays `Rename: <old title>` while a person types. Its value is the text.
- The field holds the tags after the words: eight Backspaces remove ` #errand`. Count the characters of the tag and its space.
- A `press Enter` with the field blank keeps the card open.
