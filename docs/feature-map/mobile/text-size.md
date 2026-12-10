# Text size

Every text in the app follows the iOS text size setting (Dynamic Type), from `extra-small` to `accessibility-extra-extra-extra-large`, and follows a change made while the app is in front. Where a line of text or a row of controls cannot fit, it wraps or stacks; no text is cut, capped or shrunk, and no screen scrolls sideways. Entry points: Settings, Accessibility, Display & Text Size, Larger Text; the Text Size control in Control Centre; in a run, `--text-size <size>` on `launch` or `control-mobile setting text-size <size>`. The desktop app has no such setting, so there is no desktop file of this name.

## Sub-features

- `text-size-root` — the root font size is 16 px times the system's body text size over 17 px (`13.176471px` at `extra-small`, `16px` at `large`, `49.882355px` at the largest), and returns to the app keep it. Covered by: mobile-text-size.test.mjs "at the system"

  ```sh
  control-mobile page 'getComputedStyle(document.documentElement).fontSize + " " + innerWidth + " " + document.documentElement.scrollWidth'
  ```

- `text-size-live` — a change while the app is in front changes the page with no relaunch, every text in the same step with Reduce Motion on. Covered by: mobile-text-size.test.mjs "a text size changed while the app is in front"; mobile-text-size.test.mjs "with Reduce Motion on"

  ```sh
  control-mobile setting text-size accessibility-extra-extra-extra-large
  control-mobile page 'getComputedStyle(document.documentElement).fontSize'
  ```

- `text-size-pinned-widths` — after a change the iPad header's button (`New task`, `Empty Trash`) and the chips of an open card stay as wide as their words, in whole pixels. Covered by: mobile-text-size.test.mjs "on an iPad the header button stays as wide"; mobile-text-size.test.mjs "on an iPhone with a task's card open, each chip stays as wide"

  ```sh
  control-mobile tap --role button --contains "Today"
  control-mobile tap --role staticText --name "Pay rent"
  control-mobile setting text-size accessibility-extra-extra-extra-large
  control-mobile page '[...document.querySelectorAll(".app__card .pt-chip")].map(c => [c.style.width, c.getBoundingClientRect().width])'
  ```

- `text-size-fit` — on every screen, at each of the 12 sizes, in windows of 320 x 568, 393 x 852, 852 x 393, 466 x 678 and 834 x 1194: no sideways scroll, no cut text, no text over text, and each control takes touches on 48 by 48 px (but for a task's card and its day picker). The tabs stand in two rows of two, then one column. Covered by: mobile-text-size.test.mjs "on an iPhone, as the text size goes through each of the 12 system sizes"; the same file's other `as the text size goes through` tests for the other windows

  ```sh
  control-mobile page "($(sed -n '/^export function fit/,/^}/p' tests/fit.mjs | sed 's/^export //'))({ target: 48 })"
  ```

- `text-size-list-names` — at each of the 12 sizes, with an Inbox of 128 and a Today of 37, every tab's and sidebar item's icon, name and count stays inside its item and the screen on all four edges and covers none of the others, and neither the page nor `main` is wider than the screen. Covered by: mobile-text-size.test.mjs "on an iPhone, at each of the 12 system text sizes, every tab and list name and count is whole" (and the closed Duo and on-its-side variants)
- `text-size-trash` — a Trash row puts `Restore: <title>` under its title once it needs more than half the row; its label stays one line. Covered by: mobile-text-size.test.mjs "in Trash on an iPhone, Restore is one whole line"
- `text-size-dates` — a word of a row's date wider than its column breaks inside the word, and the Repeat dialog's `on date` field wraps its date at its separators. Covered by: mobile-text-size.test.mjs "at the largest text size in a window 290 pt wide"; mobile-text-size.test.mjs "on an iPhone SE with Display Zoom, as the text size goes"
- `text-size-menus` — a Repeat menu grows by a line for a choice wider than it and breaks a word wider than it (`Wednesday`). Covered by: mobile-text-size.test.mjs "at the largest text size on a 320 pt phone, a Repeat menu grows"
- `text-size-hints` — a field's hint wider than its field stands under the field and wraps. Covered by: mobile-text-size.test.mjs "on a 320 pt phone the new-task field's hint"
- `text-size-dialog-buttons` — the Repeat dialog's buttons stay at its bottom edge in a window at least `size-pinned-min` tall and scroll with its lines in a shorter one. Covered by: mobile-text-size.test.mjs "the Repeat dialog's buttons stay at its bottom edge"
- `text-size-list-room` — the list keeps `size-list-min` or its own height; with less room the title scrolls away with it. Covered by: mobile-text-size.test.mjs "on a closed iPhone Duo the list keeps size-list-min"
- `text-size-toast` — a toast sits above the + button and covers neither it nor the tab bar. Covered by: mobile-text-size.test.mjs "on an iPhone at the text size" (the `a toast covers neither` tests)
- `text-size-shortcuts` — the shortcuts list goes from two columns to one, then puts each key above what it does. Covered by: mobile-text-size.test.mjs "on an iPhone at the text size" (the `a shortcut row` tests)
- `text-size-card` — a task's card and its day picker grow with the text; the picker stays inside the window and its safe areas, then scrolls. Covered by: mobile-text-size.test.mjs "on an iPhone, as the text size goes through each of the 12 system sizes" (the card and day picker screens)

## Gotchas

- The page tier's `--text-size` gives the page the body size iOS publishes for that setting. Five sizes were measured in the app: `extra-small` 13.18, `large` 16, `accessibility-medium` 26.35, `accessibility-extra-large` 37.65 and `accessibility-extra-extra-extra-large` 49.88 px of root.
- `launch --text-size` sets the simulator's setting, and it stays set: the next run on that simulator starts at it unless its `launch` names a size.
- An open day picker stays open through a text size change and moves to stay under its button, as through a turn.
- At the largest size on a closed iPhone Duo the tab bar takes 202 of 678 points: scroll to reach a row. `control-mobile tap` does not scroll.
- The keyboard shortcuts dialog focuses its search field. Below 16 points of text iOS zooms the page in, and it stays zoomed after the dialog closes: open it last, or relaunch after it.
- WKWebView gives a date field a least width that grows with the text size; Chrome does not. Check the `on date` field in the simulator.
- With a hardware keyboard attached, iOS draws a bar over the bottom of the window while a field has focus, and `visualViewport` reports the full height.
- A script cannot see a cut letter: read each screenshot.
