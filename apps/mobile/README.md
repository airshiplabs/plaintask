# Plaintask: mobile

The iPhone and iPad app, built with Tauri 2 (#95). It mounts the desktop app's page (`apps/desktop/src/app.ts`) with its phone shell, and `packages/core` unchanged, on a Rust layer that reads and writes `Inbox.md`, `Tasks.md` and `Trash.md` in a folder picked in the Files app.

A test build, not a product yet. #94 holds the findings from the Tauri test build.

## What it does

- No folder chosen: asks for one. "Choose folder" opens the Files app's folder picker. The pick is kept as a bookmark and is still chosen after the app restarts.
- A window under 600 points wide (the design system's `breakpoint-compact`), such as an iPhone's, gets the phone layout: a tab bar with Inbox, Today, Upcoming and Browse; Browse opens Anytime and Trash, each with "‹ Browse" over its large title; the + button over the tab bar opens the new-task form in a bottom sheet above the keyboard. A wider one, such as a full-screen iPad's, keeps the desktop's sidebar.
- Text follows the iOS text size setting (Dynamic Type), from the smallest size to the largest accessibility size, and follows a change while the app is in front. `src/mobile.css` gives a hidden square the font `-apple-system-body`, which WebKit sizes by Dynamic Type. `src/main.ts` reads the square's font size, sets the root font size to 16px times that size over 17px (the default body size), and sets it again each time the square changes size. The design system's `--text-*` sizes are in rem, so all text follows.
- An engine without that font, such as Chrome in the tests, reads the size from `--system-text-size` on `<html>` (`tests/mobile-page.mjs` sets it). With neither, the root stays 16px.
- At a larger text size a line that cannot fit wraps or stacks by the rules in `packages/design-system/README.md` (Platforms and Type). No text is capped or shrunk.
- On a touch screen every control takes a touch on at least 48 by 48 points (`size-target`).
- On a phone a toast sits above the + button, clear of the tab bar, at every text size.
- On a phone the title and its controls stay in place over the list while the list keeps `size-list-min` (6 rem), or its own height when it is shorter. With less room they scroll away with the list. `src/main.ts` gives the page the list's height as `--list-height`.
- The Repeat dialog's menus are as wide as their longest choice. A menu that would be wider than the dialog wraps its label and grows by a line, and a word wider than the menu breaks inside the word. The weekday buttons wrap under the first one.
- The Repeat dialog's buttons stay at its bottom edge while its lines scroll in a window at least `size-pinned-min` (16 rem) tall. In a shorter one they scroll with the lines.
- A field's hint (`e.g. Call the tiler`, `e.g. today`) stands under the field once it is wider than the field: `src/main.ts` measures each one when its field's width or the text size changes.
- With Reduce Motion on, a text size change gives every text its new size in one step: `src/main.ts` turns transitions off for that one style update. Without that, each level of the page would get the size one frame after the level above it.
- The tab bar is a tab list: a screen reader hears each tab as a tab, with the shown list's tab as selected. Every other control has the role and name it has in the desktop app.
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
| `src/main.ts` | Mounts the desktop page's `app.ts` on the Rust commands, with the phone shell at under 600 points wide, and measures the keyboard for the sheet |
| `src/index.html`, `src/mobile.css` | Shell markup, the safe-area insets, and the phone layout: tab bar, Browse, + button, sheet |
| `build.mjs` | Bundles `src/main.ts` and copies the CSS and the design system into `dist/` |
| `src-tauri/src/lib.rs` | The Rust commands: the folder, and reading and writing the three files |
| `src-tauri/plugins/folder` | A Tauri plugin: Swift that opens the Files app's folder picker and keeps the pick as a bookmark |
| `src-tauri/gen/apple` | The Xcode project Tauri generated (`tauri ios init`) |
