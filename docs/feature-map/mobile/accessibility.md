# Accessibility tree

Every control of the app has the role and the name it has in the desktop app, so VoiceOver reads the words a screen reader reads on the Mac. The controls only the phone layout has are named too: the tabs, `New task`, the Browse items, `Back to Browse` and the new-task sheet. Entry points: Settings, Accessibility, VoiceOver; in a run, `control-mobile snapshot` prints the tree VoiceOver reads and `control-mobile audit` runs Apple's audit on the screen.

## Sub-features

- `a11y-names` — each control's role and name equal the desktop page's for the same control, on every screen. Covered by: mobile-names.test.mjs "a phone's page gives each control the desktop page's role and name"; mobile-names.test.mjs "an iPad's page tells a screen reader what the desktop page does"; mobile-names.test.mjs "a phone's Browse lists Anytime and Trash"

  ```sh
  control-mobile snapshot | grep -E 'switch "Complete: Buy milk"|button "Move to Trash: Buy milk"|button "New task"'
  ```

- `a11y-selected-tab` — the tab bar is a tab list named `Tabs`; the tab of the list on screen is selected, `Browse` in Anytime and Trash. Covered by: mobile-names.test.mjs "the tab bar is a tab list"

  ```sh
  control-mobile tap --role button --name "Browse"
  control-mobile snapshot | grep -F 'button "Browse" [selected]'
  ```

- `a11y-audit` — at the largest text size Apple's accessibility audit finds nothing on Inbox, Today, Upcoming, Browse and Trash and a task's card; on the Repeat dialog it reports one `Potentially inaccessible text` that names no element. No test: on each screen run `control-mobile audit --save <name>`; it prints `<n> issue(s) from Apple's accessibility audit` and one line per issue, and exits 1 on any.
- `a11y-voiceover` — VoiceOver speaks each control's desktop name first. No test: what VoiceOver speaks cannot be read by a script; its caption panel shows it.

  ```sh
  xcrun simctl spawn <udid> defaults write com.apple.Accessibility VoiceOverCaptionPanelEnabled -bool YES
  xcrun simctl spawn <udid> defaults write com.apple.VoiceOverTouch VoiceOverCaptionPanelEnabled -bool YES
  xcrun devicectl device settings voiceover --device <udid> --enable
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile screenshot voiceover-complete
  xcrun devicectl device settings voiceover --device <udid> --disable
  ```

## Gotchas

- The simulator tier lists a checkbox as `switch` and a tab as `button` with `[selected]`; the page tier lists them as `checkbox` and `tab`.
- Chrome hands the page tier the tree as a flat list in another order: `tests/mobile-names.test.mjs` walks it from the root into tree order before it compares.
- At the default text size the audit reports `Hit area is too small` on texts (a row's title and date, the day heading `Mon 7 Dec`, a field's label, a toast's message): it measures a text's own box, one line tall, 17 to 19 points. No control is in that list, and at the largest size, where a line is taller than 44 points, the reports go. `Potentially inaccessible text` names no element.
- The first time VoiceOver starts, iOS shows the alert `VoiceOver Gestures` and every caption reads `OK, Button` while it is up. `control-mobile snapshot --springboard` lists it: turn VoiceOver off, tap its `OK`, turn VoiceOver on again.
- With VoiceOver on, a first tap moves the cursor and a double tap activates. Turn it off, and write `-bool NO` to both keys, before any other recipe.
- The audit judges the screen as drawn: run it once per screen and per text size.
