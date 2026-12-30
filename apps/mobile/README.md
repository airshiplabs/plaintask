# Plaintask: mobile

The iPhone and iPad app, built with Tauri 2 (#95). It mounts the desktop app's page (`apps/desktop/src/app.ts`) with its phone shell, and `packages/core` unchanged, on a Rust layer that reads and writes `Inbox.md`, `Tasks.md` and `Trash.md` on the device.

A test build, not a product yet. #94 holds the findings from the Tauri test build.

## What it does

- Keeps `Inbox.md`, `Tasks.md` and `Trash.md` on the device, in the layout and format of the desktop app's task folder (`docs/file-format.md`). The app has no folder picker and never asks for a folder: the first launch opens the Inbox with `Inbox zero`.
- Shows what the files hold when it comes back to the foreground, as the desktop app does when its window regains focus.
- Works locally until you sign in to Sync in Settings. Tap the gear above a list on iPhone, or choose Settings in the iPad sidebar (⌘,). Sync uses HTTPS and WSS at `sync.plaintask.io`. The app keeps its device and state records in its private application data folder, excluded from backups.
- A window under 600 points wide (the design system's `breakpoint-compact`), such as an iPhone's, gets the phone layout: a tab bar with Inbox, Today, Upcoming and Browse, where Inbox and Today show the counts the sidebar shows, blank at zero; Browse opens Anytime and Trash, each with "‹ Browse" over its large title; the + button over the tab bar opens the new-task form in a bottom sheet above the keyboard. A wider one, such as a full-screen iPad's, keeps the desktop's sidebar.
- The layout switches as the width crosses 600 points: an iPhone turned on its side, an iPad window dragged narrower or wider, an iPhone Duo folded or unfolded (closed 466 x 678 points, the phone layout; open 951 x 669, the sidebar). The switch keeps the open list (the list Browse opened too), the selected row, the place the list is scrolled to, a half-typed title with its caret (the form moves between the sheet and the list), a half-typed new name for a task, the question Empty Trash asks, and an open Repeat or keyboard shortcuts dialog. The Browse screen itself is not kept: after a switch to the sidebar and back, the list that was open shows. After the switch the new-task field is above the on-screen keyboard: WKWebView does not move the page to a field the page focuses, so `main.ts` does.
- The layout fills the screen and keeps what a person reads or taps inside the safe-area insets the web view reports (`env(safe-area-inset-*)`). The insets follow a turn of the device: an iPhone 18 Pro reports top 62, bottom 34, left and right 0 upright, and top 0, right 62, bottom 20, left 62 on its side, so the sidebar and the list stay clear of the camera and the home bar. The window Tauri makes does not follow a turn by itself, and its insets stay the upright ones; `src-tauri/plugins/screen` sets the window's root view controller again once, when the app becomes active, and from then on the window follows. The closed iPhone Duo keeps a strip at its right edge for the clock, in portrait: the tab bar's and the sheet's ground run under it, and the tabs, the + button and the form stay left of it.
- The new-task form's field, `Cancel` and `Add task` stay above the keyboard and above the bar iOS draws over it. `src-tauri/plugins/screen` tells the page how much of the window the keyboard or its bar covers each time that changes, because the web view's `visualViewport` reports the full height when a hardware keyboard is attached and only the bar shows. UIKit can report the keyboard as off the screen then, so the plugin measures the focused field's input accessory view too. The sheet sits on that height; in the sidebar layout the page scrolls until the field and both buttons are above it.
- An iPad window of any size from 375 points wide and 320 points tall, full screen, tiled, in Slide Over or in Stage Manager, gets one of the two layouts with nothing cut off: toasts stay inside the safe area and, in the phone layout, above the + button; the keyboard shortcuts dialog stays inside the window and scrolls down when it is short. In a window under 600 points wide or 500 tall Repeat opens as a full-height sheet, its title and buttons in view and the form scrolling between them; in the phone layout it puts each label above its fields.
- With a hardware keyboard the desktop's keys work in both layouts. In the phone layout `N` opens the sheet, and `⌘4` and `⌘5` open Anytime and Trash with "‹ Browse" over the title.
- Text follows the iOS text size setting (Dynamic Type), from the smallest size to the largest accessibility size, and follows a change while the app is in front. `src/mobile.css` gives a hidden square the font `-apple-system-body`, which WebKit sizes by Dynamic Type. `src/main.ts` reads the square's font size, sets the root font size to 16px times that size over 17px (the default body size), and sets it again each time the square changes size. The design system's `--text-*` sizes are in rem, so all text follows.
- An engine without that font, such as Chrome in the tests, reads the size from `--system-text-size` on `<html>` (`tests/mobile-page.mjs` sets it). With neither, the root stays 16px.
- At a larger text size a line that cannot fit wraps or stacks by the rules in the usage text of the `relative` tokens in `packages/design-system/tokens.json`. No text is capped or shrunk.
- On a touch screen, tabs, the back button, sidebar items, the new-task and Repeat fields, menus and toasts are at least 48 points tall (`size-target`), and a row's checkbox and Restore, a button and a toast's Undo take a touch on 48 by 48 points where nothing beside them takes it. A task's card is in the next line.
- On a phone a toast sits above the + button, clear of the tab bar, at every text size.
- On a phone the title and its controls stay in place over the list while the list keeps `size-list-min` (6 rem), or its own height when it is shorter. With less room they scroll away with the list. `src/main.ts` gives the page the list's height as `--list-height`.
- The Repeat dialog's menus are as wide as their longest choice. A menu that would be wider than the dialog wraps its label and grows by a line, and a word wider than the menu breaks inside the word. In the phone layout the seven weekday buttons share one row as one joined strip, each 48 points tall and as wide as the row allows: about 44 points on a 375 point iPhone, the one control narrower than `size-target`.
- The Repeat dialog's buttons stay at its bottom edge while its lines scroll in a window at least `size-pinned-min` (16 rem) tall. In a shorter one they scroll with the lines.
- A field's hint (`e.g. Call the tiler`, `e.g. today`) stands under the field once it is wider than the field: `src/main.ts` measures each one when its field's width or the text size changes.
- With Reduce Motion on, a text size change gives every text its new size in one step: `src/main.ts` turns transitions off for that one style update. Without that, each level of the page would get the size one frame after the level above it.
- The tab bar is a tab list: a screen reader hears each tab as a tab, with the shown list's tab as selected. Every other control has the role and name it has in the desktop app.
- A tap on a task opens its card, as a double-click does on the desktop, with nothing focused: a tap on its title field brings the keyboard. The card holds the title in a field, and its plan, due day and repeat as chips with an ×, and icons for what it has not. When and Due open a day picker: this is how a phone sets a task's when and due days, as a right-click does on the desktop. A tap outside the card closes it and saves a changed title. On a touch screen the card's chips, their × and its icons are `size-target` (48 points) tall, the × and the icons as wide with the icon in the middle, and a chip has a `surface-2` fill.
- Two widgets, Inbox and Today, show that view's count on the home screen and the lock screen; a tap opens the view through the link `plaintask://view/<view>`.
- `Plaintask` in the iOS share sheet captures shared text, or a page's title and link, to the Inbox.
- An Apple Watch app shows the Inbox and Today, completes a task on a tap and captures a task by dictation, scribble or the watch's keyboard; its complication shows the Today count. The watch keeps no files: the iPhone app applies each change (WatchConnectivity) and the watch shows `Your iPhone is out of reach.` when it cannot ask.
- The widgets, the share sheet and the iPhone's side of the watch app run the task rules of `packages/core` themselves: `build.mjs` bundles `native/rules.ts` into `native/build/rules.js`, and Swift (`TaskRules`) runs it in JavaScriptCore on the files in the shared container. No rule is written twice.
- The app, share sheet and watch edits hold the same App Group lock (`Locks/write.lock`) across each read, change and save. They wait up to two seconds.
- The iPad app runs on Apple Vision Pro as a compatible app.
- Everything the desktop page does, through the same `Backend`, except the Dock badge, updates, and the task folder's rows: choosing it, seeing it and sharing it with the `plaintask` command.

## Where the files are

The three files sit in the folder `Tasks` inside the app's shared container, the App Group `group.<bundle identifier>` (today `group.com.airshiplabs.plaintask`). A widget or a share extension in the same group reads and writes the same files.

- The group id is made from the bundle identifier in two places, each from the one identifier in `src-tauri/tauri.conf.json`: `app_group` in `src-tauri/src/lib.rs`, and `group.$(PRODUCT_BUNDLE_IDENTIFIER)` in the entitlements. `tests/mobile-app.test.mjs` fails when they differ.
- The entitlement is written in `src-tauri/gen/apple/project.yml`; `xcodegen generate` writes `plaintask-mobile_iOS.entitlements` from it. Change both together.
- When iOS gives the app no container for the group, the app shows `Could not open your task folder` with the reason, offers no button, and reads and writes nothing. It uses no other folder.
- In the simulator the folder is on the Mac: `xcrun simctl get_app_container <device> com.airshiplabs.plaintask group.com.airshiplabs.plaintask` prints the container, and the files are in its `Tasks` folder. Copy that folder to the Mac and the desktop app or `plaintask --folder <copy>` opens it; copy a desktop task folder's three files into it and the app shows them when it next comes to the foreground.
- A build for a real device or TestFlight uses team `S83BW9J7XW` (`bundle.iOS.developmentTeam` in `src-tauri/tauri.conf.json`) and automatic signing through the Xcode account: `pnpm tauri ios build --export-method app-store-connect`, with rustup's toolchain, which has the `aarch64-apple-ios` target, ahead of any other `rustc` on `PATH`.

## Setup

Once per Mac:

1. Install Xcode and an iOS Simulator runtime.
2. Install `rustup` (Homebrew's `rust` has no iOS targets): `brew install rustup`.
3. Add the targets: `/opt/homebrew/opt/rustup/bin/rustup target add aarch64-apple-ios aarch64-apple-ios-sim`.

`rustup` from Homebrew is keg-only, so put it first on `PATH` for the commands below: `export PATH=/opt/homebrew/opt/rustup/bin:$PATH`.

## Commands

The scripts are in `scripts` in `apps/mobile/package.json`; run them from the repo root with `pnpm --filter @plaintask/mobile <script>`. What they do not say:

- `pnpm --filter @plaintask/mobile tauri ios build --target aarch64-sim --debug` builds `src-tauri/gen/apple/build/arm64-sim/Plaintask.app` for the simulator. CI runs it on macOS when the app or the page it mounts changes (`.github/workflows/mobile-ios.yml`).
- Every `tauri ios build` and `tauri ios dev` first runs `check-rust-target.mjs`: when the `rustc` first on `PATH` has no std for the target (Homebrew's `rust` ahead of rustup), it stops in seconds and names the `PATH` fix from Setup.
- The `tauri` crate must stay on the same minor version as `@tauri-apps/api`, or the build stops. `src-tauri/Cargo.lock` pins it to the desktop app's version.
- `pnpm --filter @plaintask/mobile check:rust` runs clippy with warnings denied, then the Rust layer's tests, on the Mac. CI runs it in the same job as the build.

## TestFlight

Run [Mobile iOS TestFlight](../../.github/workflows/mobile-ios-testflight.yml) from **Actions → Mobile iOS TestFlight → Run workflow** on `main`. Leave `dry_run` checked to run the version checks, build the page, run clippy and the Rust tests, and build the unsigned simulator app. This needs no Apple credentials.

```sh
gh workflow run mobile-ios-testflight.yml --ref main -f dry_run=true
```

Before the first upload:

1. In GitHub **Settings → Environments**, create or open `testflight`. Allow only the branch `main` to deploy, exclude tags and require a trusted reviewer before adding secrets. Only uploads (`dry_run=false`) enter this environment. Dry runs skip its secrets and approvals.
2. In Apple Developer, check that team `S83BW9J7XW` has the App Group `group.com.airshiplabs.plaintask` on all five App IDs — `com.airshiplabs.plaintask` and the same ID with suffixes `.widgets`, `.share`, `.watchkitapp` and `.watchkitapp.widgets`. The phone app needs a record in App Store Connect.
3. Use an App Store Connect **team API key** with access to upload builds, manage provisioning profiles and use cloud-managed Apple Distribution certificates. Set three **environment secrets** in `testflight` — `ASC_ISSUER_ID` (issuer UUID), `ASC_KEY_ID` (key ID) and `ASC_PRIVATE_KEY` (the entire multiline `.p8` file, including its header and footer, without base64 encoding).

For an upload, uncheck `dry_run`. Use a build number higher than the last upload for this version. Leaving `bundle_version` blank uses `bundle.iOS.bundleVersion` from [tauri.conf.json](src-tauri/tauri.conf.json). An override must be a positive integer without leading zeros. It applies to all five bundles for this run only.

```sh
gh workflow run mobile-ios-testflight.yml --ref main -f dry_run=false -f bundle_version=42
```

Tauri uses the API key for Xcode automatic signing at export. No distribution `.p12` or provisioning profile files are required. The workflow checks the signed IPA, including each bundle's versions and App Group, then uploads it with `xcrun altool`. Check processing in App Store Connect → TestFlight.

## Checking it

The `verify-mobile` skill (`.claude/skills/verify-mobile/SKILL.md`) drives the page in headless Chrome and the built app in the iOS Simulator; `docs/feature-map/mobile/` holds the recipe for each feature. The simulator tier needs the setup above and `brew install xcodegen`. The iPhone Duo's hinge, the on-screen keyboard's setting and a key pressed while no text field has the keyboard need the simulator tool, which a person at the Mac allows once per simulator.

## Layout

| Path | Holds |
| --- | --- |
| `src/main.ts` | Mounts the desktop page's `app.ts` on the Rust commands, with the phone shell at under the width `tokens.css` gives as `--breakpoint-compact`, sets the sheet on the height the keyboard covers (the app's `plaintask:keyboard` event, or `visualViewport` before the app has said), and keeps the focused field and the form's buttons above the keyboard |
| `src/index.html`, `src/mobile.css` | Shell markup, the safe-area insets, and the phone layout: tab bar, Browse, + button, sheet, and where toasts and the two dialogs sit in each layout |
| `check-rust-target.mjs` | Stops an iOS build whose `rustc` has no std for the target, before the page is bundled |
| `build.mjs` | Bundles `src/main.ts` and copies the CSS and the design system into `dist/` |
| `src-tauri/src/lib.rs` | The Rust commands: opening the folder in the shared container, and reading and writing the three files |
| `src-tauri/plugins/screen` | A Tauri plugin: Swift that makes the window follow a turn of the device, so its safe area does too, and tells the page how much of it the keyboard or its bar covers (the event `plaintask:keyboard`) |
| `src-tauri/plugins/companions` | A Tauri plugin: Swift that answers the watch app over WatchConnectivity, runs the task rules for it, and tells the widgets and the page when the files changed. Its `Shared` folder (`TaskFolder`, `TaskRules`) is compiled into the widgets and the share sheet too |
| `native/rules.ts` | The task rules the native code runs: a view's tasks, a capture, a tick |
| `native/Widgets`, `native/Share`, `native/Watch`, `native/WatchWidgets`, `native/Shared` | SwiftUI for the widgets, the share sheet, the watch app and its complication. Every size and colour comes from `packages/design-system/PlaintaskTokens.swift` |
| `native/WatchUITests` | The watch recipe of `docs/feature-map/mobile/watch.md` |
| `native/embed-watch.sh` | Builds the watch app and copies it into the iPhone app, since the Tauri CLI builds with the iPhone SDK only |
| `src-tauri/gen/apple` | The Xcode project: `xcodegen generate` writes it from `project.yml`, which names the app, the widgets, the share sheet, the watch app and its complication |
