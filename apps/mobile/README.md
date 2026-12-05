# Plaintask: mobile

The iPhone and iPad app, built with Tauri 2 (#95). It mounts the desktop app's page (`apps/desktop/src/app.ts`) with its phone shell, and `packages/core` unchanged, on a Rust layer that reads and writes `Inbox.md`, `Tasks.md` and `Trash.md` in a folder picked in the Files app.

A test build, not a product yet. #94 holds the findings from the Tauri test build.

## What it does

- No folder chosen: asks for one. "Choose folder" opens the Files app's folder picker. The pick is kept as a bookmark and is still chosen after the app restarts.
- A window under 600 points wide (the design system's `breakpoint-compact`), such as an iPhone's, gets the phone layout: a tab bar with Inbox, Today, Upcoming and Browse; Browse opens Anytime and Trash, each with "‹ Browse" over its large title; the + button over the tab bar opens the new-task form in a bottom sheet above the keyboard. A wider one, such as a full-screen iPad's, keeps the desktop's sidebar.
- The layout switches as the width crosses 600 points: an iPhone turned on its side, an iPad window dragged narrower or wider, an iPhone Duo folded or unfolded (closed 466 x 678 points, the phone layout; open 951 x 669, the sidebar). The switch keeps the open list (the list Browse opened too), the selected row, the place the list is scrolled to, a half-typed title with its caret (the form moves between the sheet and the list), a half-typed new name for a task, the question Empty Trash asks, and an open Repeat or keyboard shortcuts dialog. The Browse screen itself is not kept: after a switch to the sidebar and back, the list that was open shows. After the switch the new-task field is above the on-screen keyboard: WKWebView does not move the page to a field the page focuses, so `main.ts` does.
- The layout fills the screen and keeps what a person reads or taps inside the safe-area insets the web view reports (`env(safe-area-inset-*)`). The insets follow a turn of the device: an iPhone 18 Pro reports top 62, bottom 34, left and right 0 upright, and top 0, right 62, bottom 20, left 62 on its side, so the sidebar and the list stay clear of the camera and the home bar. The window Tauri makes does not follow a turn by itself, and its insets stay the upright ones; `src-tauri/plugins/screen` sets the window's root view controller again once, when the app becomes active, and from then on the window follows. The closed iPhone Duo keeps a strip at its right edge for the clock, in portrait: the tab bar's and the sheet's ground run under it, and the tabs, the + button and the form stay left of it.
- The new-task form's field, `Cancel` and `Add task` stay above the keyboard and above the bar iOS draws over it. `src-tauri/plugins/screen` tells the page how much of the window the keyboard or its bar covers each time that changes, because the web view's `visualViewport` reports the full height when a hardware keyboard is attached and only the bar shows. UIKit can report the keyboard as off the screen then, so the plugin measures the focused field's input accessory view too. The sheet sits on that height; in the sidebar layout the page scrolls until the field and both buttons are above it.
- Text follows the iOS text size setting (Dynamic Type): `src/main.ts` reads the system body size and sets the root font size from it, and the design system's `--text-*` sizes are in rem.
- Everything the desktop page does, through the same `Backend`, except the Dock badge, updates, the `plaintask` command's folder, and rereading the files when they change outside the app.

## Setup

Once per Mac:

1. Install Xcode and an iOS Simulator runtime.
2. Install `rustup` (Homebrew's `rust` has no iOS targets): `brew install rustup`.
3. Add the targets: `/opt/homebrew/opt/rustup/bin/rustup target add aarch64-apple-ios aarch64-apple-ios-sim`.

`rustup` from Homebrew is keg-only, so put it first on `PATH` for the commands below: `export PATH=/opt/homebrew/opt/rustup/bin:$PATH`.

## Commands

Run from the repo root.

| Command | Does |
| --- | --- |
| `pnpm install --frozen-lockfile` | Installs the Tauri CLI and the page's packages |
| `pnpm --filter @plaintask/mobile build` | Builds the page into `dist/` |
| `pnpm --filter @plaintask/mobile tauri ios build --target aarch64-sim --debug` | Builds `src-tauri/gen/apple/build/arm64-sim/Plaintask.app` for the simulator. CI runs it on macOS when the app or the page it mounts changes (`.github/workflows/mobile-ios.yml`) |

The `tauri` crate must stay on the same minor version as `@tauri-apps/api`, or the build stops. `src-tauri/Cargo.lock` pins it to the desktop app's version.

## Checking it

Two tiers drive the app from shell commands. The `verify-mobile` skill (`.claude/skills/verify-mobile/SKILL.md`) is the reference for both, and `docs/feature-map/mobile/` holds the recipe for each feature. Run from the repo root. The times are for a Mac doing nothing else.

Page tier: the built page in headless Chrome with a touch screen. Needs Google Chrome.

| Step | Command | Takes |
| --- | --- | --- |
| Launch a phone-size page with an iPhone's insets | `.claude/skills/verify-desktop/scripts/control-desktop.mjs launch --app mobile --insets 62,0,34,0 --run <id>` | 5 s |
| Launch an iPad-size page | add `--viewport 1032x1376 --insets 32,0,20,0` | 5 s |
| Dark, or another iOS text size | add `--theme dark`, `--text-size accessibility-extra-extra-extra-large` | 5 s |
| Tap, type, press a key, read the tree, compare a file | `control-desktop.mjs click`, `type`, `press`, `snapshot`, `file`, each with `--run <id>` | 1 s each |
| Measure every element and check it against the tokens | `.claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs capture <name> --run <id>`, then `audit .verify/<id>/evidence/<name>` | 3 s |
| Stop | `control-desktop.mjs cleanup --run <id>` | 1 s |

Simulator tier: the built app in the iOS Simulator. Needs the setup above and `brew install xcodegen`.

| Step | Command | Takes |
| --- | --- | --- |
| Create and boot a simulator (`iphone`, `duo` or `ipad`) | `.claude/skills/verify-mobile/scripts/control-mobile.mjs simulator <class>` | 37 to 64 s the first time, 8 to 78 s after; the iPhone Duo took 5 min 51 s the first time, with its launch |
| Build the app and the driver | `control-mobile.mjs build` | 24 s with a warm Rust cache, 5 to 10 min from nothing; the driver 96 s the first time |
| Install, seed a task folder under `.verify/<id>/`, launch | `control-mobile.mjs launch --device <class> --run <id>` | 20 to 84 s once built; 3 to 6 min when it also creates the simulator |
| Tap, type, press a key, rotate, read the tree, take a picture | `control-mobile.mjs tap`, `type`, `press`, `rotate`, `snapshot`, `screenshot`, each with `--run <id>` | 1 to 3 s each |
| Apple's accessibility audit of the screen | `control-mobile.mjs audit --run <id>` | 3 to 5 s |
| Compare a file with the bytes you expect | `control-mobile.mjs file --run <id> \| cmp - <file>` | under 1 s |
| Stop | `control-mobile.mjs cleanup --run <id>` | 5 to 7 s |
| Delete the simulators it made | `control-mobile.mjs delete-simulators` | 5 s |

`launch` does the first three steps itself when they are not done. The simulators are named `plaintask-verify-<class>`; set `VERIFY_SIM_PREFIX` for another prefix. The iPhone Duo's hinge and the on-screen keyboard's show or hide setting are moved with the simulator tool, not a shell command, and a key pressed while no text field has the keyboard is sent with it: the skill has the steps. The tool needs a person at the Mac to allow each simulator once.

## Layout

| Path | Holds |
| --- | --- |
| `src/main.ts` | Mounts the desktop page's `app.ts` on the Rust commands, with the phone shell at under the width `tokens.css` gives as `--breakpoint-compact`, sets the sheet on the height the keyboard covers (the app's `plaintask:keyboard` event, or `visualViewport` before the app has said), and keeps the focused field and the form's buttons above the keyboard |
| `src/index.html`, `src/mobile.css` | Shell markup, the safe-area insets, and the phone layout: tab bar, Browse, + button, sheet |
| `build.mjs` | Bundles `src/main.ts` and copies the CSS and the design system into `dist/` |
| `src-tauri/src/lib.rs` | The Rust commands: the folder, and reading and writing the three files |
| `src-tauri/plugins/folder` | A Tauri plugin: Swift that opens the Files app's folder picker and keeps the pick as a bookmark |
| `src-tauri/plugins/screen` | A Tauri plugin: Swift that makes the window follow a turn of the device, so its safe area does too, and tells the page how much of it the keyboard or its bar covers (the event `plaintask:keyboard`) |
| `src-tauri/gen/apple` | The Xcode project Tauri generated (`tauri ios init`) |
