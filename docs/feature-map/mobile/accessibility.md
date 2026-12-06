# Accessibility tree

Every control of the app has the role and the name it has in the desktop app, so VoiceOver reads the same words a screen reader reads on the Mac. The controls only the phone layout has are named too: the tabs, the + button, the Browse items, `Back to Browse` and the new-task sheet. The names themselves are in "Stable handles" of [the mobile index](./README.md) and [the desktop index](../README.md).

## Use cases

- As a person who uses VoiceOver, I hear what each control does and which tab is selected.
- As an agent, I target each control by the role and name VoiceOver reads.

## Sub-features

- `a11y-names`: each control's name in the accessibility tree is the desktop app's name for it.
- `a11y-selected-tab`: the tab bar is a tab list named `Tabs`, and the tab of the list on screen is the selected one. In Anytime and Trash the selected tab is `Browse`.
- `a11y-audit`: Apple's accessibility audit of each screen.
- `a11y-voiceover`: what VoiceOver speaks for each control.

## How to get to it (user POV)

- Settings, Accessibility, VoiceOver. Then touch a control to hear it, or swipe right for the next one.
- In a run: `control-mobile snapshot` prints the tree VoiceOver reads, and `control-mobile audit` runs Apple's audit on the screen.

## Driving it on the mobile tiers

Preconditions: a run launched on the baseline folder.

- **`a11y-names`.** Action: open each screen and read its tree. Result: Inbox holds `switch "Complete: <title>"`, `staticText "<title>"` and `button "Move to Trash: <title>"` per row, `button "New task"` and the four tabs; Trash holds `button "Back to Browse"`, `button "Empty Trash"` and `button "Restore: <title>"` per row; the sheet is `New task, web dialog` with `textField "Task"`, `button "Cancel"` and `button "Add task"`; a toast holds `staticText "Completed: <title>"` and `button "Undo"`. File: unchanged. Run `control-mobile snapshot --save <name>` on each screen. Page tier: `node --test tests/mobile-names.test.mjs` walks every control of every screen of the mobile page and of the desktop page and compares role and name.
- **`a11y-selected-tab`.** Action: tap each tab. Result: the tapped tab's line ends in `[selected]` and no other tab's does. Handle: `--role button --name "<tab>"`. Run `control-mobile tap --role button --name "Browse"`, then `control-mobile snapshot`. It prints `button "Browse" [selected]`. The simulator tier lists a tab as a button with the state `[selected]`; the page tier lists it as `tab`.
- **`a11y-audit`.** Action: on each screen run `control-mobile audit --save <name>`. Result: it prints `<n> issue(s) from Apple's accessibility audit` and one line per issue, and exits 1 when there is one.
- **`a11y-voiceover`.** Action: turn on VoiceOver with its caption panel, then tap each control. Result: the panel at the bottom of the screen shows what VoiceOver speaks, the control's desktop name first. File: unchanged. Commands, with `<udid>` the simulator's:
  1. `xcrun simctl spawn <udid> defaults write com.apple.Accessibility VoiceOverCaptionPanelEnabled -bool YES`, and the same with `com.apple.VoiceOverTouch`.
  2. `xcrun devicectl device settings voiceover --device <udid> --enable`.
  3. The first time, iOS shows the alert `VoiceOver Gestures`, and every caption reads `OK, Button` while it is up. `control-mobile snapshot --springboard` lists it. Turn VoiceOver off with `--disable`, `control-mobile tap --at <x>,<y>` on its `OK`, and turn VoiceOver on again.
  4. `control-mobile tap --role <role> --name <name>`, then `control-mobile screenshot <name>`, per control.
  5. Turn VoiceOver off with `--disable` and write `-bool NO` to both keys before any other recipe.

Proved on iphone, 2026-12-03 (iPhone 18 Pro, iOS 27.2, window 402 x 874 points):

- `a11y-names`, at `accessibility-extra-extra-extra-large`: the snapshot of Inbox held `switch "Complete: Buy milk" [value="0"]`, `staticText "Buy milk"`, `button "Move to Trash: Buy milk"`, the same three for `Call mum` and `Water plants`, `button "New task"`, and under `other "Tabs"` the four tabs. The snapshot of Trash held `button "Back to Browse"`, `button "Empty Trash"`, `button "Restore: Rake the leaves"` and `button "Restore: Old rope"`. The snapshot of the sheet held `other "New task, web dialog"`, `staticText "Task"`, `textField "Task"` and `button "Cancel"`. The snapshot of the toast held `staticText "Completed: Buy milk"` and `button "Undo"`.
- `a11y-selected-tab`: Inbox printed `button "Inbox" [selected] (0,680 201 x 81)`; Trash printed `button "Browse" [selected] (201,760 201 x 80)`. No other tab line had `[selected]`.
- `a11y-audit` at `accessibility-extra-extra-extra-large`: `0 issue(s) from Apple's accessibility audit` on each of Inbox, Today, Browse, Trash, the Trash question, the sheet, the Repeat dialog and the keyboard shortcuts dialog.
- `a11y-voiceover`, 2026-12-04, at the text size `large`, after the `OK` of `VoiceOver Gestures` was tapped with VoiceOver off: the caption panel read `selected, Inbox, Tab`, `Today, Tab`, `Complete: Buy milk, Checkbox, unchecked, Double tap to toggl…` (cut by the panel), `Move to Trash: Buy milk, Button` and `New task, Button, Collapsed, Double-tap to expand`. One tab is one stop. In an earlier run the panel read `Cancel, Button` and `Add task, Button` on the sheet, and `Back to Browse, Button, main, Landmark`, `Empty Trash, Button`, `Restore: Rake the leaves, Button`, `Cancel, Button` and `Delete forever, Button` on Trash and its question.

Failing on iphone, 2026-12-03, `a11y-audit` at the text size `large`. `control-mobile audit --save <name>` exited 1 on five screens:

```
Inbox: 3 issue(s)
  Hit area is too small: staticText "Buy milk"
  Hit area is too small: staticText "Call mum"
  Hit area is too small: staticText "Water plants"
Trash: 2 issue(s)
  Hit area is too small: staticText "Mon 30 Nov"
  Hit area is too small: staticText "Rake the leaves"
The Trash question: 3 issue(s)
  Hit area is too small: staticText "Delete 1 task forever?"
  Hit area is too small: staticText "Mon 30 Nov"
  Hit area is too small: staticText "Rake the leaves"
The sheet: 3 issue(s)
  Hit area is too small: staticText "Task"
  Potentially inaccessible text:
  Potentially inaccessible text:
A toast: 3 issue(s)
  Hit area is too small: staticText "Buy milk"
  Hit area is too small: staticText "Water plants"
  Hit area is too small: staticText "Completed: Call mum"
```

Cause: each `Hit area is too small` is on a text, not on a control: a row's title, a day heading, the question, the field's label and a toast's message. The audit measures the text's own box, which is one line of text tall. No control is in the list. The two `Potentially inaccessible text` lines name no element; which text they mean is not known.

Proved on duo, 2026-12-03 (iPhone Duo, closed, iOS 27.2, window 466 x 678 points):

- `a11y-selected-tab`: `tapped button "Browse" at 233,564 233 x 80`, and the screenshot shows `Browse` in the accent colour.
- `a11y-audit` at `accessibility-extra-extra-extra-large`: `0 issue(s) from Apple's accessibility audit` on each of Inbox, Today, Browse, the Trash question, the sheet, the Repeat dialog and the keyboard shortcuts dialog.

Failing on duo, 2026-12-03, `a11y-audit` at the text size `large`: Inbox has the same three issues as on iphone, and Trash has `Hit area is too small` on `staticText "Mon 30 Nov"`, `staticText "Rake the leaves"` and `staticText "Old rope"`. Cause: as on iphone.

Proved on ipad, 2026-12-03 (iPad Pro 13-inch (M5), iOS 27.2, window 1032 x 1376 points):

- `a11y-names`, at `accessibility-extra-extra-extra-large`: the snapshot of Inbox held `other "Lists, navigation"` with `button "Inbox 3"`, `button "Today 1"`, `button "Upcoming"`, `button "Anytime"` and `button "Trash"`, then `button "New task N"` and, per row, `switch "Complete: <title>" [value="0"]`, `staticText "<title>"` and `button "Move to Trash: <title>"`.
- `a11y-audit` at `accessibility-extra-extra-extra-large`: `0 issue(s) from Apple's accessibility audit` on each of Inbox, Today, Trash, the Trash question, the new-task form and the keyboard shortcuts dialog.

Failing on ipad, 2026-12-03, `a11y-audit`:

- The weekly Repeat dialog at `accessibility-extra-extra-extra-large`: `3 issue(s)`, each `Potentially inaccessible text` with no element named.
- At the text size `large`: Inbox `3 issue(s)` and Trash `3 issue(s)`, each `Hit area is too small` on a row's title or the day heading; the weekly Repeat dialog `9 issue(s)`: `Hit area is too small` on `staticText "Repeat"`, `"Every"`, `"week"`, `"on"`, `"Ends"`, `"Next:"` and the line of next dates, and two `Potentially inaccessible text` with no element named.

Cause: as on iphone. The texts in the Repeat dialog are labels and the line of dates.

## Gotchas

- Chrome hands the page tier the tree as a flat list in another order. `tests/mobile-names.test.mjs` walks it from the root into tree order before it compares the names.
- The simulator tier lists a checkbox as `switch` and a tab as `button`. The page tier lists them as `checkbox` and `tab`.
- VoiceOver changes what a tap does: the first tap moves the cursor and a double tap activates. Turn VoiceOver off before any other recipe.
- The audit judges the screen as drawn: run it once per screen and per text size.
