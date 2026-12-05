# Plaintask: mobile

The iPhone and iPad app, built with Tauri 2 (#95). It mounts the desktop app's page (`apps/desktop/src/app.ts`) with its phone shell, and `packages/core` unchanged, on a Rust layer that reads and writes `Inbox.md`, `Tasks.md` and `Trash.md` in a folder picked in the Files app.

A test build, not a product yet. #94 holds the findings from the Tauri test build.

## What it does

- No folder chosen: asks for one. "Choose folder" opens the Files app's folder picker. The pick is kept as a bookmark and is still chosen after the app restarts.
- A window under 600 points wide (the design system's `breakpoint-compact`), such as an iPhone's, gets the phone layout: a tab bar with Inbox, Today, Upcoming and Browse; Browse opens Anytime and Trash, each with "‹ Browse" over its large title; the + button over the tab bar opens the new-task form in a bottom sheet above the keyboard. A wider one, such as a full-screen iPad's, keeps the desktop's sidebar.
- Text follows the iOS text size setting (Dynamic Type): `src/main.ts` reads the system body size and sets the root font size from it, and the design system's `--text-*` sizes are in rem.
- A tap on a task opens its card, as a double-click does on the desktop: the title in a field, and its plan, due day and repeat as chips with an ×, and icons for what it has not. When and Due open a day picker: this is how a phone sets a task's when and due days, as a right-click does on the desktop. A tap outside the card closes it and saves a changed title.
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

## Layout

| Path | Holds |
| --- | --- |
| `src/main.ts` | Mounts the desktop page's `app.ts` on the Rust commands, with the phone shell at under 600 points wide, and measures the keyboard for the sheet |
| `src/index.html`, `src/mobile.css` | Shell markup, the safe-area insets, and the phone layout: tab bar, Browse, + button, sheet |
| `build.mjs` | Bundles `src/main.ts` and copies the CSS and the design system into `dist/` |
| `src-tauri/src/lib.rs` | The Rust commands: the folder, and reading and writing the three files |
| `src-tauri/plugins/folder` | A Tauri plugin: Swift that opens the Files app's folder picker and keeps the pick as a bookmark |
| `src-tauri/gen/apple` | The Xcode project Tauri generated (`tauri ios init`) |
