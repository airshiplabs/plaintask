---
name: verify-desktop-app
description: Build the real Plaintask Mac app (apps/desktop) with its verification channel, run it headless in its own sandbox container, and drive its windows one shell command per step with nothing on the screen - WKWebView, the Rust commands, the files they write, the Settings and About windows. Load before you prove a change to apps/desktop/src-tauri works, or prove a page change in WKWebView rather than Chrome.
---

# Verify the built Mac app

The `verify-desktop` skill runs the page in Chrome with stand-ins for the Rust commands. This skill runs the app a person installs: the same bundle, the App Sandbox, WKWebView, and the Rust layer writing the files. It needs no person at the Mac, and shows nothing to one who is using it.

```sh
node .claude/skills/verify-desktop-app/scripts/control-app.mjs help
```

## How it reaches the app

`apps/desktop/src-tauri/src/verify.rs` is the verification channel. It is compiled only with the cargo feature `verify`, and starts only when `PLAINTASK_VERIFY` names a folder and the build is not under `com.airshiplabs.plaintask`. The helper drops a JSON request in `<container>/Data/tmp/verify/in`; the app runs it and writes the answer in `out`. The folder is inside the app's own container, so the build's entitlements are the released ones.

No release build has the channel: `tests/verify-channel.test.mjs` fails when a release path names the feature, and the release's `app-no-verify-channel` check refuses a binary that holds `PLAINTASK_VERIFY`.

## Why nothing shows

A build with the feature is headless, and has no switch to turn that off. macOS runs it as a background-only app (`scripts/Headless.plist`, and the activation policy in `headless.rs`), so it has no Dock icon and never comes to the front. Its windows are fully transparent and take no clicks. `headless.rs` tells WebKit that each window is in view, so timers and animation frames run. `verify.rs` gives the keyboard to one window at a time: the last one opened, or the one a `click`, `fill`, `type`, `press` or `refocus` acts on. The window that had it gets a real blur. `wait`, `text` and `snapshot` move nothing. `launch` refuses a build without `LSBackgroundOnly`, and `doctor` fails when macOS lists the app as anything but `BackgroundOnly`. A click that would open the folder panel or Sparkle's update window is refused in the Rust command, so neither window appears.

## A run

1. `build --run <id>`: minutes the first time, about 4 after a Rust change. The build is under `com.airshiplabs.plaintask.verify-<id>`; pick an id no other session uses.
2. `launch --run <id>` copies the build out of the repo and opens it on a seeded task folder in its container. Nothing opens on the screen.
3. Drive it with the `verify-desktop` vocabulary: `click`, `fill`, `type`, `press`, `wait`, `text`, `snapshot`. `menu settings` and `menu about` open those windows through the handler the app menu calls; add `--window settings` to act there.
4. `file | cmp - <(printf '...')` after each change. `file --path` gives the path for `xattr`, `stat` or `ls -l`.
5. `screenshot <name>` is WKWebView's own picture of the page: real fonts and rendering, no title bar.
6. `doctor` when a step fails in a way you did not expect, then `cleanup`, a failed run included. It quits the copy and deletes it and its container.
7. Before a release build, build again without `--features` and `--config`: `target/` holds the test build until then.

After a change to the page only (`apps/desktop/src`), the app must be built again too: the page is inside the bundle.

## Proof standards

- Compare the file's bytes after each change, as in `verify-desktop`. Here the bytes were written by `inbox_file.rs`, so the mode and the extended attributes count: set one with `xattr -w` before the step and read it after.
- `snapshot` names the build's binary hash and commit. A proof is of that build; build again after the last code change.
- Prove a refusal as well: a step on a missing row exits 1, and the file is unchanged.
- The command and the app on one folder: start a `verify-cli` run with `launch --no-folder --no-inbox`, then `run -- --folder "$(dirname "$(node $A file --path --run <id>)")" capture "Typed by an agent"`, then `refocus` here and `wait` for the row. The two keep their write locks in different home folders, so this does not prove the lock.

## What this does not prove

- Input from macOS. `click`, `type` and `press` make the events inside the page; the page handles them as it handles a person's, but no click passed through the window server. Focus rings from the keyboard, drag and drop, and text input from an input method differ.
- Switching to another app: the app never loses the keyboard to one, so use `refocus` for the blur and focus that gives.
- The folder panel and Sparkle's window. Settings' Change… (`choose_folder`) and Check for Updates (`check_now`) return an error that names `checking-desktop-app`, and no macOS window opens. The task pop-up menu, the menu bar's own items, window dragging and resizing, and the Dock are still not driven here. `menu` calls the handler behind Settings… and About Plaintask and nothing else.
- Accessibility as VoiceOver reads it. The outline in `snapshot` is worked out in the page.
- Signing, notarization and the installed app's update: the build is ad-hoc signed under a test identifier.

For those, the `checking-desktop-app` skill takes the person's screen: ask first.
