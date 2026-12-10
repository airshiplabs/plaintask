# Share sheet

`Plaintask` in the iOS share sheet takes shared text or one link and adds it to the Inbox. The form is headed `Inbox` and holds the field `Task`, filled with the shared text, or the page's title then its link, and the buttons `Cancel` and `Add task`. `Add task` writes the line with the task rules of `packages/core`, the same as a capture in the app, and closes the sheet. A title the rules refuse stays in the form with the reason under the field.

## Sub-features

- `share-capture` — a page shared from Safari becomes one Inbox line `- [ ] <page title> <link>`, and the other files stay as they were. Covered by: mobile-companions.test.mjs "a capture from the rules adds one line to Inbox.md and leaves the other files alone"

  ```sh
  xcrun simctl openurl <udid> https://example.com/
  control-mobile tap --in com.apple.mobilesafari --id MoreMenuButton --role button
  control-mobile tap --in com.apple.mobilesafari --at 168,478
  control-mobile tap --in com.apple.mobilesafari --at 332,665
  control-mobile tap --in com.apple.mobilesafari --at 334,100
  control-mobile file | tail -1 | cmp - <(printf -- "- [ ] Example Domain https://example.com/\n")
  ```

  The three points are `Share` in Safari's menu, `Plaintask` in the share sheet's row of apps, and `Add task`. Take a screenshot before each and read the point from it.

- `share-refusal` — an empty title is refused with the reason, and nothing is written. Covered by: mobile-companions.test.mjs "a capture with no title is refused and writes nothing"
- `share-read-only` — a read-only `Inbox.md` is left as it is, and the form says so. Covered by: mobile-companions.test.mjs "a file the device refuses to write makes the rules reject with the reason"

## Gotchas

- `control-mobile snapshot --in com.apple.mobilesafari` does not answer while Safari's menu or the share sheet is open: use screenshots.
- The share sheet animates for about 3 s in the simulator. A screenshot taken earlier is blank.
- The app shows the new task when it next comes to the front.
