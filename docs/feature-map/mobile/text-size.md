# Text size

Every text in the app follows the iOS text size setting (Dynamic Type), from `extra-small` to `accessibility-extra-extra-extra-large`, and follows a change made while the app is in front. At a size where a line of text or a row of controls cannot fit, it wraps or stacks; no text is cut, capped or shrunk, and no screen scrolls sideways. The desktop app has no such setting, so there is no desktop file of this name.

## Use cases

- As a person who reads with a larger text size, I see every label whole and reach every control.
- As a person who changes the text size in Settings or Control Centre, I come back to the app and its text has the new size.

## Sub-features

- `text-size-root`: the page's root font size is 16 px times the system's body text size over 17 px: `13.176471px` at `extra-small`, `16px` at `large` (the iOS default) and `49.882355px` at `accessibility-extra-extra-extra-large`.
- `text-size-live`: a change of the setting while the app is in front changes the page with no relaunch. Every text has its new size in the same step, with Reduce Motion on or off. On an iPad the header's button (`New task`, `Empty Trash`) stays as wide as its label.
- `text-size-fit`: at the largest size the page is as wide as the window. In the phone layout the four tabs stand in two rows of two, a Trash row has `Restore: <title>` under its title, and `Cancel` and `Delete forever` stand under the question. A tag wider than its column wraps inside its pill, clear of the row's dates. A word of a row's date wider than the dates' column breaks inside the word, so the row stays as wide as the list.
- `text-size-menus`: a menu in the Repeat dialog whose choice is wider than the menu grows by a line and shows the choice whole (`after completion`). A word wider than the menu breaks inside the word (`Wednesday`, `September`).
- `text-size-dates`: the date field of `Ends: on date` in the Repeat dialog is at least 48 points tall. A date, or the empty field's `mm/dd/yyyy`, wider than the field wraps at its separators (`09/30/` and `2031`) and stays inside its panel.
- `text-size-hints`: a field's hint (`e.g. Call the tiler` in the new-task form, `e.g. today` over the keyboard shortcuts) is drawn in the field while it fits on one line there. Once it is wider than the field it stands under the field, where it wraps.
- `text-size-dialog-buttons`: the Repeat dialog's buttons stay at its bottom edge while its lines scroll, in a window at least 16 rem tall (`size-pinned-min`). In a shorter window, such as 568 points at the two largest sizes, they scroll with the lines and cover none.
- `text-size-list-room`: in any window the title and its controls stay in place over the list while the list keeps 6 rem of height (96 points at the default size), or its own height when it is shorter. With less room they scroll away with the list.
- `text-size-touch-targets`: on a touch screen each control takes a touch on at least 48 by 48 points at every text size.

## How to get to it (user POV)

- Settings, Accessibility, Display & Text Size, Larger Text; or Settings, Display & Brightness, Text Size; or the Text Size control in Control Centre.
- In a run: `--text-size <size>` on `launch`, or `control-mobile setting text-size <size>` while the app is in front.

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder with `--text-size accessibility-extra-extra-extra-large` added to `launch`.

- **`text-size-root`.** Action: launch at the largest size. Result: the root font size is `49.882355px`. File: unchanged. Run `control-mobile page 'getComputedStyle(document.documentElement).fontSize + " " + innerWidth + " " + document.documentElement.scrollWidth'`. It prints the root size, the window's width and the page's width.
- **`text-size-live`.** Action: change the text size while the app is in front. Result: the root font size changes with no relaunch. Run `control-mobile setting text-size large`, then `control-mobile page 'getComputedStyle(document.documentElement).fontSize'`. It prints `16px`. The same with `extra-small` prints `13.176471px`, with `accessibility-medium` `26.352942px` and with `accessibility-extra-extra-extra-large` `49.882355px`. On an iPad, `control-mobile page '(b => b.style.width + " " + b.getBoundingClientRect().width)(document.querySelector("[data-head] .pt-view-h > .pt-btn"))'` after each change prints the button's pinned width and its drawn width: the two match, and the label is one line.
- **`text-size-fit`.** Action: at the largest size, open Inbox, Today, Browse, Trash, the Trash question, the new-task sheet and a toast with Undo. Result: the two widths printed by the command of `text-size-root` are equal; `control-mobile snapshot` shows the tabs in two rows and, in Trash, each `Restore: <title>` under its title. Handles: as in [View the lists](./view-lists.md) and [View Trash, restore and empty it](./view-trash.md). Save `control-mobile screenshot <name>` of each screen and read every picture: a script cannot see a cut letter.
- **`text-size-list-room`.** Action: at the largest size on a closed iPhone Duo, open Trash and tap `Empty Trash`. Result: the list under the question is at least 6 rem tall and the screen scrolls as one. Run `control-mobile page '(()=>{const m=document.querySelector(".app__main"),s=document.querySelector(".app__scroll");return [s.clientHeight,m.scrollHeight,m.clientHeight].join(" ")})()'`. It prints the list's height, the height of what the screen holds and the height it shows.
- **`text-size-touch-targets`.** Page tier only: `node --test tests/mobile-text-size.test.mjs`. It opens every screen, the Repeat dialog of a task that repeats and of one that does not and the keyboard shortcuts dialog included, at each of the 12 text sizes in windows of 320 x 568, 393 x 852, 852 x 393 (an iPhone on its side), 466 x 678 and 834 x 1194, with the date field of `Ends: on date` empty and holding a date, and fails on a sideways scroll, cut text, text drawn over text, a menu choice or a hint drawn wider than its field, a date kept on one line wider than its field, a field wider than the line that holds it, or a control that takes touches on less than 48 by 48 px. It does not show WKWebView.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), light appearance:

- `text-size-root`: `control-mobile page 'getComputedStyle(document.documentElement).fontSize + " " + getComputedStyle(document.querySelector(".app__system-text")).fontSize + " " + innerWidth + " " + document.documentElement.scrollWidth'` printed `49.882355px 53px 402 402`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `13.176471px`; after `accessibility-medium`, `26.352942px`; after `accessibility-extra-extra-extra-large`, `49.882355px`. No `relaunch` ran between them.
- `text-size-fit`: the snapshot of Inbox held `button "Inbox" [selected] (0,680 201 x 81)`, `button "Today" (201,680 201 x 81)`, `button "Upcoming" (0,760 201 x 80)` and `button "Browse" (201,760 201 x 80)`. The snapshot of Trash held `staticText "Rake the leaves" (58,439 289 x 54)` and `button "Restore: Rake the leaves" (210,508 169 x 65)`. The screenshots of Inbox, Today, Browse, Trash, the Trash question, the sheet, the toast, the Repeat dialog and the keyboard shortcuts dialog were read: no text is cut and none overlaps. The Repeat dialog and the shortcuts dialog have no touch entry point; `control-mobile page` opened them.
- In the Repeat dialog with `Ends` set to `on date`, the date field was 34 points wider than its panel and the panel scrolled to it. WKWebView gives a date field a least width that grows with the text size and that the page cannot lower. The date is whole.

Proved on iphone, 2026-12-04 (iPhone 18 Pro, window 402 x 874 points), light appearance, at each of the 12 text sizes:

- `text-size-root`: the root font size and a task title's size were `13.176471px` and `11.529412px` at `extra-small`, `14.117647px` and `12.352942px` at `small`, `15.058824px` and `13.176471px` at `medium`, `16px` and `14px` at `large`, `17.882353px` and `15.647058px` at `extra-large`, `19.764706px` and `17.294117px` at `extra-extra-large`, `21.647058px` and `18.941175px` at `extra-extra-extra-large`, `26.352942px` and `23.058825px` at `accessibility-medium`, `31.058823px` and `27.17647px` at `accessibility-large`, `37.64706px` and `32.941177px` at `accessibility-extra-large`, a root of `44.2px` at `accessibility-extra-extra-large`, and `49.882355px` and `43.64706px` at the largest. The page was 402 wide at each.
- `text-size-fit`: the checks of `tests/fit.mjs`, run in the page by `control-mobile page`, found nothing on Inbox, Browse, the new-task sheet, the Repeat dialog (`after completion`, and `yearly` with `Wednesday`, `September` and `on date`) and the keyboard shortcuts dialog at any size. On the Trash question at the three sizes under the largest they read the title `Trash` 1.0 to 1.3 points over `Delete 2 tasks forever?`: the two line boxes touch and the screenshots show no letter over another. The screenshots of the six screens at each size were read, and the toast at four sizes: no text is cut and none overlaps.
- `text-size-menus`: the menu showing `after completion` was 288 x 140 points on two lines at the largest size, 288 x 126 at `accessibility-extra-extra-large`, and one line from `accessibility-extra-large` down. `Wednesday` breaks as `Wednesda` and `y` at the largest size only.
- `text-size-hints`: `e.g. Call the tiler` fits in its field at every size in this window. With the hint set to a longer text by `control-mobile page` at `accessibility-large`, the label had `data-hint-under` and the hint stood under the field on two lines; at `extra-small` it was back in the field.
- `text-size-dialog-buttons`: at the largest size the window is 17.5 rem tall and the buttons stayed at the dialog's bottom edge. A window under 16 rem tall does not occur on this simulator: not seen in WKWebView.
- The date field of `on date` was 18 points wider than its panel at the largest size and under 48 points tall from `extra-large` down. Fixed: see 2026-12-05.
- With a hardware keyboard attached, iOS draws a bar over the bottom of the window while a field has focus. It covers the bottom of the sheet's buttons and of the keyboard shortcuts dialog, and `visualViewport` reports the full 874 points.

Proved on iphone, 2026-12-05 (iPhone 18 Pro, window 402 x 874 points), light appearance, at each of the 12 text sizes:

- `text-size-dates`: with the Repeat dialog set to `yearly` and `Ends` to `on date`, `control-mobile page` read the date field's box and ran the checks of `tests/fit.mjs`, with the field empty and holding `2031-09-30`. The field was 48 points tall from `extra-small` to `extra-extra-extra-large`, then 50, 56, 64 and 72; at the largest size 79 empty and 140 with the date, which stood as `Sep 30,` over `2031`. Its right edge was at 329 or less in a panel whose content ends at 329. The checks found nothing at any size. WKWebView draws an empty date field with no text.
- `text-size-fit`: from `medium` to `accessibility-medium` the checks found nothing on Inbox, Browse, the Trash question, the new-task sheet and the Repeat dialog holding a date. The toast was captured at each of the 12 sizes and its `Undo` wrote `Inbox.md` 122 to 247 ms after the touch.
- The keyboard shortcuts dialog puts the focus in its search field. From `extra-large` down the field's text is under 16 points and iOS zooms the page in: `innerWidth` read 393 after the dialog at `extra-large`, 352 at `large` and 331 at `medium`, and stayed so after it closed. From `extra-extra-large` up the checks found nothing. Open it last, or relaunch after it.

Proved on duo, 2026-12-03 (iPhone Duo, closed, iOS 27.2, window 466 x 678 points), light appearance:

- `text-size-root`: the `page` command printed `49.882355px 466 466`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `getComputedStyle(document.documentElement).fontSize + " " + document.documentElement.scrollWidth` printed `13.176471px 466`.
- `text-size-fit`: `tapped button "Today" at 233,484 233 x 81` and `tapped button "Browse" at 233,564 233 x 80` show the tabs in two rows. The screenshots of the same nine screens were read: no text is cut and none overlaps. With the on-screen keyboard up the sheet is 306 points tall and holds 409 points: `Cancel` and `Add task` come into view when the sheet is scrolled.
- `text-size-list-room`: in Trash with the question open the area under the tab bar's top is 477 points tall and the title, the question and its two buttons take 489. The list kept 299 points and the title scrolled away with it: `control-mobile page` printed a list of `299` in a page of `788` in `477`. After the list was scrolled, `tapped button "Restore: Rake the leaves" at 190,247 169 x 64` and `Inbox.md` gained `- [ ] Rake the leaves ^k3x9ab`. On Inbox, whose three rows fit, nothing scrolls: `477` in `477`.

Proved on duo, 2026-12-05 (iPhone Duo, closed, window 466 x 678 points), light appearance, at each of the 12 text sizes:

- `text-size-fit`: the checks of `tests/fit.mjs`, run in the page by `control-mobile page`, found nothing on Inbox, Browse, the new-task sheet and the Repeat dialog set to `yearly` and `on date` with `2031-09-30` at any size; at `extra-small` the page did not answer for Browse and the Trash question. On the Trash question at the three largest sizes they read the title `Trash` 1.0 to 1.3 points over `Delete 2 tasks forever?`, as on the iPhone. The toast was captured at each size from `small` up and its `Undo` wrote `Inbox.md`.
- `text-size-dates`: the date field was 48 points tall from `extra-small` to `extra-extra-extra-large`, then 56, 64, 72 and 79 from `accessibility-large`; its box was inside the panel, 57 to 409, at each size.
- The keyboard shortcuts dialog puts the focus in its search field. This simulator shows the on-screen keyboard, and with the field's text under 16 points iOS zooms the page in: `innerWidth` read 455 at `extra-large` and 336 at `extra-small`, and stayed so after the dialog closed. Open it last, or relaunch after it.

Proved on ipad, 2026-12-05 (iPad Pro 13-inch (M5), window 1032 x 1376 points), light appearance, at each of the 12 text sizes:

- `text-size-fit`: the checks of `tests/fit.mjs` found nothing on Inbox, the Trash question, the new-task form, the Repeat dialog set to `yearly` and `on date` with `2031-09-30`, and the keyboard shortcuts dialog at any size. The toast was captured at each size and its `Undo` wrote `Inbox.md`.
- `text-size-dates`: the date field was 48 points tall from `extra-small` to `extra-extra-extra-large`, then 50, 56, 64, 72 and 79; its box was inside the panel, 261 to 771, at each size.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), light appearance:

- `text-size-root`: the `page` command printed `49.882355px 1032 1032`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `getComputedStyle(document.documentElement).fontSize + " " + document.documentElement.scrollWidth` printed `13.176471px 1032`; after `accessibility-medium`, `26.352942px`.
- `text-size-fit`: the snapshot of Inbox held `other "Lists, navigation" (0,32 283 x 1324)`, `button "Inbox 3" (8,76 266 x 73)` and `button "Upcoming" (8,224 266 x 74)`; at `large` the tap on Inbox printed a frame of `203 x 48`. The sidebar grows with the text and `Upcoming` is whole. The mark of the shown list was at the top and height of its item at each size: `[76,73,76,73]` on Inbox and `[150,73,150,73]` on Today at the largest size, `[272,48,272,48]` on Trash at `large`. The screenshots of Inbox, Today, Trash, the Trash question, the new-task form, the toast, the Repeat dialog (weekly and yearly) and the keyboard shortcuts dialog were read: no text is cut and none overlaps. In the weekly Repeat dialog `Sat` and `Sun` wrap under `Mon`: `Mon:341,412` and `Sat:341,475`.

## Gotchas

- `launch --text-size` sets the simulator's setting, and it stays set after the run: the next run on that simulator starts at it unless its `launch` names a size.
- The page tier's `--text-size` is a stand-in: it gives the page the body size that iOS publishes for that setting. Five sizes were measured in the app: see `setting text-size` in `verify-mobile`.
- At the largest size on a closed iPhone Duo the tab bar takes 202 of 678 points, and Trash's title, back button and `Empty Trash` take most of the rest: scroll to reach a row. `control-mobile tap` does not scroll.
- `control-mobile tap` on a control that the on-screen keyboard covers lands on the keyboard. Scroll the sheet first, or tap `Done` over the keyboard.
