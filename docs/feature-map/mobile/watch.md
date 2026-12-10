# Apple Watch

The watch app shows the Inbox and Today, one page each, with the digital crown or a swipe between them. A tap on a task's row, named `Complete: <title>`, completes it. `New task` on the Inbox page opens the field `Task`, which takes dictation, scribble or the watch's keyboard, and `Add task` captures it to the Inbox. The complication `Today` shows the Today count on a watch face.

The watch holds no task files and does not run the task rules. It sends each ask to the iPhone over WatchConnectivity, the iPhone applies the rules of `packages/core` to the files in its shared container and answers with both views, and the page on the iPhone reads the files again. Out of reach of the iPhone the watch shows the last views it got and answers a tap with `Your iPhone is out of reach.`

## Sub-features

- `watch-views` — the Inbox page lists the open Inbox tasks and the Today page the tasks planned for today; done tasks and checklist items do not show. Covered by: mobile-companions.test.mjs "a view from the rules holds the tasks the app shows in it"; the watch recipe below.
- `watch-capture` — `New task`, a title, `Add task`: the watch says `Added to Inbox: <title>` and the iPhone's `Inbox.md` ends with `- [ ] <title>`.
- `watch-done` — a tap on `Complete: Buy milk`: the watch says `Completed: Buy milk`, the row goes, and the iPhone's `Inbox.md` holds `- [x] Buy milk done:<today>`. Covered by: mobile-companions.test.mjs "a tick from the rules completes the second of two tasks with one title"
- `watch-complication` — the complication `Today` shows the count the iPhone's Today view holds, read by VoiceOver as `Today 1`. No test: add it by hand as under Gotchas.

One recipe drives the first three on a watch simulator paired with the iPhone simulator, the app launched on the baseline folder on the iPhone first:

```sh
xcrun simctl pair <watch udid> <iphone udid>
control-mobile launch --device iphone --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md
TEST_RUNNER_PLAINTASK_EVIDENCE="$PWD/.verify/watch" xcodebuild test -project apps/mobile/src-tauri/gen/apple/plaintask-mobile.xcodeproj -scheme PlaintaskWatch -destination "platform=watchOS Simulator,id=<watch udid>"
control-mobile file
```

It passes when xcodebuild prints `** TEST SUCCEEDED **` and `file` prints `- [x] Buy milk done:<today>` and `- [ ] Tiles`. It saves five screenshots in `.verify/watch`.

## Gotchas

- The simulator cannot speak. The recipe types `Tiles` on the watch's keyboard, on the same system text screen dictation uses; dictation itself needs a real watch.
- To put the complication on a face in the simulator: press and hold the face, swipe to `New`, add `Modular` from `Digital Time`, swipe to the complications page, tap the middle one, then `Plaintask`, then `Today`.
- The complication draws from the views the watch last got. It gets them when the watch app asks and when the iPhone app goes to the background.
- The Tauri CLI builds the iPhone app with `-sdk iphonesimulator`, which a watch target cannot build with, so `apps/mobile/native/embed-watch.sh` builds the watch app in a build of its own and copies it into the iPhone app's `Watch` folder.
