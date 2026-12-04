# Text size

Every text in the app follows the iOS text size setting (Dynamic Type), from `extra-small` to `accessibility-extra-extra-extra-large`, and follows a change made while the app is in front. At a size where a line of text or a row of controls cannot fit, it wraps or stacks; no text is cut, capped or shrunk, and no screen scrolls sideways. The desktop app has no such setting, so there is no desktop file of this name.

## Use cases

- As a person who reads with a larger text size, I see every label whole and reach every control.
- As a person who changes the text size in Settings or Control Centre, I come back to the app and its text has the new size.

## Sub-features

- `text-size-root`: the page's root font size is 16 px times the system's body text size over 17 px: `13.176471px` at `extra-small`, `16px` at `large` (the iOS default) and `49.882355px` at `accessibility-extra-extra-extra-large`.
- `text-size-live`: a change of the setting while the app is in front changes the page with no relaunch. On an iPad the header's button (`New task`, `Empty Trash`) stays as wide as its label.
- `text-size-fit`: at the largest size the page is as wide as the window. In the phone layout the four tabs stand in two rows of two, a Trash row has `Restore: <title>` under its title, and `Cancel` and `Delete forever` stand under the question. A tag wider than its column wraps inside its pill, clear of the row's dates.
- `text-size-list-room`: in the phone layout the title and its controls stay in place over the list while the list keeps 6 rem of height (96 points at the default size), or its own height when it is shorter. With less room they scroll away with the list.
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
- **`text-size-touch-targets`.** Page tier only: `node --test tests/mobile-text-size.test.mjs`. It opens every screen, the Repeat dialog and the keyboard shortcuts dialog included, at `extra-small`, `large` and `accessibility-extra-extra-extra-large` on the three window sizes, and fails on a sideways scroll, cut text, text drawn over text or a control that takes touches on less than 48 by 48 px. It does not show WKWebView.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points), light appearance:

- `text-size-root`: `control-mobile page 'getComputedStyle(document.documentElement).fontSize + " " + getComputedStyle(document.querySelector(".app__system-text")).fontSize + " " + innerWidth + " " + document.documentElement.scrollWidth'` printed `49.882355px 53px 402 402`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `13.176471px`; after `accessibility-medium`, `26.352942px`; after `accessibility-extra-extra-extra-large`, `49.882355px`. No `relaunch` ran between them.
- `text-size-fit`: the snapshot of Inbox held `button "Inbox" [selected] (0,680 201 x 81)`, `button "Today" (201,680 201 x 81)`, `button "Upcoming" (0,760 201 x 80)` and `button "Browse" (201,760 201 x 80)`. The snapshot of Trash held `staticText "Rake the leaves" (58,439 289 x 54)` and `button "Restore: Rake the leaves" (210,508 169 x 65)`. The screenshots of Inbox, Today, Browse, Trash, the Trash question, the sheet, the toast, the Repeat dialog and the keyboard shortcuts dialog were read: no text is cut and none overlaps. The Repeat dialog and the shortcuts dialog have no touch entry point; `control-mobile page` opened them.
- In the Repeat dialog with `Ends` set to `on date`, the date field is 34 points wider than its panel and the panel scrolls to it. WKWebView gives a date field a least width that grows with the text size and that the page cannot lower. The date is whole.

Proved on duo, 2026-12-03 (iPhone Duo, closed, iOS 27.2, window 466 x 678 points), light appearance:

- `text-size-root`: the `page` command printed `49.882355px 466 466`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `getComputedStyle(document.documentElement).fontSize + " " + document.documentElement.scrollWidth` printed `13.176471px 466`.
- `text-size-fit`: `tapped button "Today" at 233,484 233 x 81` and `tapped button "Browse" at 233,564 233 x 80` show the tabs in two rows. The screenshots of the same nine screens were read: no text is cut and none overlaps. With the on-screen keyboard up the sheet is 306 points tall and holds 409 points: `Cancel` and `Add task` come into view when the sheet is scrolled.
- `text-size-list-room`: in Trash with the question open the area under the tab bar's top is 477 points tall and the title, the question and its two buttons take 489. The list kept 299 points and the title scrolled away with it: `control-mobile page` printed a list of `299` in a page of `788` in `477`. After the list was scrolled, `tapped button "Restore: Rake the leaves" at 190,247 169 x 64` and `Inbox.md` gained `- [ ] Rake the leaves ^k3x9ab`. On Inbox, whose three rows fit, nothing scrolls: `477` in `477`.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points), light appearance:

- `text-size-root`: the `page` command printed `49.882355px 1032 1032`.
- `text-size-live`: after `setting text-size large` the `page` command printed `16px`; after `extra-small`, `getComputedStyle(document.documentElement).fontSize + " " + document.documentElement.scrollWidth` printed `13.176471px 1032`; after `accessibility-medium`, `26.352942px`.
- `text-size-fit`: the snapshot of Inbox held `other "Lists, navigation" (0,32 283 x 1324)`, `button "Inbox 3" (8,76 266 x 73)` and `button "Upcoming" (8,224 266 x 74)`; at `large` the tap on Inbox printed a frame of `203 x 48`. The sidebar grows with the text and `Upcoming` is whole. The mark of the shown list was at the top and height of its item at each size: `[76,73,76,73]` on Inbox and `[150,73,150,73]` on Today at the largest size, `[272,48,272,48]` on Trash at `large`. The screenshots of Inbox, Today, Trash, the Trash question, the new-task form, the toast, the Repeat dialog (weekly and yearly) and the keyboard shortcuts dialog were read: no text is cut and none overlaps. In the weekly Repeat dialog `Sat` and `Sun` wrap under `Mon`: `Mon:341,412` and `Sat:341,475`.

## Gotchas

- `launch --text-size` sets the simulator's setting, and it stays set after the run: the next run on that simulator starts at it unless its `launch` names a size.
- The page tier's `--text-size` is a stand-in: it gives the page the body size that iOS publishes for that setting. Five sizes were measured in the app: see `setting text-size` in `verify-mobile`.
- At the largest size on a closed iPhone Duo the tab bar takes 202 of 678 points, and Trash's title, back button and `Empty Trash` take most of the rest: scroll to reach a row. `control-mobile tap` does not scroll.
- `control-mobile tap` on a control that the on-screen keyboard covers lands on the keyboard. Scroll the sheet first, or tap `Done` over the keyboard.
