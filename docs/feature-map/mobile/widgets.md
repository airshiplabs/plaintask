# Widgets

Two widgets, `Inbox` and `Today`, each show how many tasks that view holds, on the home screen (small) and the lock screen (inline, circular, rectangular). A tap opens that view in the app through the link `plaintask://view/<view>`. The widget extension reads `Inbox.md` and `Tasks.md` in the app's shared container with the task rules of `packages/core` (`apps/mobile/native/rules.ts`), so a count is the count the app's tab shows. iOS draws a widget again when the app goes to the background, after the share sheet adds a task, after the watch changes a task, and at midnight.

## Sub-features

- `widget-count` — each widget shows its view's count: with the baseline folder `Inbox` shows `3` and `Today` shows `1`, and VoiceOver reads `Inbox 3`. Covered by: mobile-companions.test.mjs "a view from the rules holds the tasks the app shows in it"

  ```sh
  control-mobile launch --device iphone --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md
  xcrun simctl launch <udid> com.apple.springboard
  control-mobile tap --in com.apple.springboard --at 300,560 --hold 2
  control-mobile tap --in com.apple.springboard --at 77,33
  control-mobile tap --in com.apple.springboard --at 148,93
  xcrun simctl io <udid> screenshot widget-list.png
  ```

  The last three taps are the home screen's edit button, then `Add Widget`. Read `Plaintask`'s row from the screenshot, tap it, swipe to `Today` with `tap --at 320,400 --hold 0.1 --drag-to 80,400`, tap `Add Widget`, then the done button at `325,33`. A screenshot of the home screen shows both counts.

- `widget-follows-files` — a widget's count changes when the files do: after the share sheet adds a task `Inbox` shows `4`. No test: run `share-capture` in [Share sheet](./share-sheet.md), go to the home screen and take a screenshot.
- `widget-opens-view` — a tap on a widget opens the app in that widget's view, from a cold start and while the app runs. Covered by: mobile-app.test.mjs "a link from a widget opens its view at the start"; the Rust test `a_view_link_names_one_of_the_five_views`

  ```sh
  control-mobile tap --in com.apple.springboard --at 105,170
  control-mobile wait --role staticText --name "Today"
  ```

  The same link from a shell: `xcrun simctl openurl <udid> plaintask://view/today`. The simulator asks `Open in "Plaintask"?` the first time: `control-mobile tap --in com.apple.springboard --role button --name "Open"`.

- `widget-unreadable` — when the files cannot be read the widget shows a dash and VoiceOver reads `<view>: could not read your tasks`. No test: the simulator always gives the group its container.

## Gotchas

- `control-mobile snapshot --in com.apple.springboard` does not answer while the home screen is in edit mode. Read positions from a screenshot: its pixels divided by 3 on the iPhone.
- The widget's numbers and words take their sizes and colours from `PlaintaskTokens.swift`. Covered by: mobile-companions.test.mjs "no widget, share sheet or watch view writes a size or a colour in place".
