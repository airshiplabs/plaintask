# Plaintask: mobile

The iPhone and iPad app, built with Tauri 2 (#95). It mounts the desktop app's page (`apps/desktop/src/app.ts`) with its phone shell, and `packages/core` unchanged, on a Rust layer that reads and writes `Inbox.md`, `Tasks.md` and `Trash.md` on the device.

A test build, not a product yet. #94 holds the findings from the Tauri test build.

## What it does

- Keeps `Inbox.md`, `Tasks.md` and `Trash.md` on the device, in the layout and format of the desktop app's task folder (`docs/file-format.md`). The app has no folder picker and never asks for a folder: the first launch opens the Inbox with `Inbox zero`.
- Shows what the files hold when it comes back to the foreground, as the desktop app does when its window regains focus.
- Makes no network request. Sync with the desktop app, the CLI and other devices is later work.
- A window under 600 points wide (the design system's `breakpoint-compact`), such as an iPhone's, gets the phone layout: a tab bar with Inbox, Today, Upcoming and Browse; Browse opens Anytime and Trash, each with "‹ Browse" over its large title; the + button over the tab bar opens the new-task form in a bottom sheet above the keyboard. A wider one, such as a full-screen iPad's, keeps the desktop's sidebar.
- Text follows the iOS text size setting (Dynamic Type): `src/main.ts` reads the system body size and sets the root font size from it, and the design system's `--text-*` sizes are in rem.
- A tap on a task opens its card, as a double-click does on the desktop: the title in a field, and its plan, due day and repeat as chips with an ×, and icons for what it has not. When and Due open a day picker: this is how a phone sets a task's when and due days, as a right-click does on the desktop. A tap outside the card closes it and saves a changed title.
- Everything the desktop page does, through the same `Backend`, except the Dock badge, updates, and the task folder's rows: choosing it, seeing it and sharing it with the `plaintask` command.

## Where the files are

The three files sit in the folder `Tasks` inside the app's shared container, the App Group `group.<bundle identifier>` (today `group.com.airshiplabs.plaintask.spike`). A widget or a share extension in the same group reads and writes the same files.

- The group id is made from the bundle identifier in two places, each from the one identifier in `src-tauri/tauri.conf.json`: `app_group` in `src-tauri/src/lib.rs`, and `group.$(PRODUCT_BUNDLE_IDENTIFIER)` in the entitlements. `tests/mobile-app.test.mjs` fails when they differ.
- The entitlement is written in `src-tauri/gen/apple/project.yml`; `xcodegen generate` writes `plaintask-mobile_iOS.entitlements` from it. Change both together.
- When iOS gives the app no container for the group, the app shows `Could not open your task folder` with the reason, offers no button, and reads and writes nothing. It uses no other folder.
- In the simulator the folder is on the Mac: `xcrun simctl get_app_container <device> com.airshiplabs.plaintask.spike group.com.airshiplabs.plaintask.spike` prints the container, and the files are in its `Tasks` folder. Copy that folder to the Mac and the desktop app or `plaintask --folder <copy>` opens it; copy a desktop task folder's three files into it and the app shows them when it next comes to the foreground.
- A build for a real device needs a development team and a provisioning profile that lists the group. Neither is set up yet.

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
| `pnpm --filter @plaintask/mobile check:rust` | Runs clippy with warnings denied, then the Rust layer's tests, on the Mac. CI runs it in the same job as the build |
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
| Install, write the seed files into the app's task folder in the simulator, launch | `control-mobile.mjs launch --device <class> --run <id>` | 20 to 84 s once built; 3 to 6 min when it also creates the simulator |
| Tap, type, press a key, rotate, read the tree, take a picture | `control-mobile.mjs tap`, `type`, `press`, `rotate`, `snapshot`, `screenshot`, each with `--run <id>` | 1 to 3 s each |
| Send the app to the background and bring it back | `control-mobile.mjs background`, `foreground`, each with `--run <id>` | 1 to 4 s each |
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
| `src-tauri/src/lib.rs` | The Rust commands: opening the folder in the shared container, and reading and writing the three files |
| `src-tauri/gen/apple` | The Xcode project Tauri generated (`tauri ios init`) |
