---
name: checking-desktop-app
description: Check a change to the desktop app (apps/desktop) in its real macOS window without touching the installed app or the person's task folder. Load this skill before you launch, click through or screenshot a built Plaintask app.
---

# Checking the desktop app in its real window

`pnpm test` runs the app's page in headless Chrome. It does not cover WKWebView, the App Sandbox, the folder panel, the remembered folder, window dragging or installing an update. A check of any of those needs the built app.

## Before you start

- This check needs a Mac with a screen. A session on another host, such as a Linux cloud container, cannot run it: say so once, write it as a plain bullet in the PR body (not a `- [ ]` box), and leave the choice to merge without it to the user.
- The screen must be unlocked and awake. macOS paints no new window while it is locked, so a launch looks hung and a request to control the app is refused.
- A build from this repo and the app in `~/Applications` share the identifier `com.airshiplabs.plaintask`. They share one container and one remembered folder, so typing into a build under that identifier writes to the person's own `Inbox.md`. Never check with that identifier.
- Before you ask for control of the copy, tell the person in the chat which app you will ask for and what you will do in it. The request reaches them as a system prompt with no other context.
- If the request is refused, run `test-copy.mjs stop` and wait for the person to say whether to try again. `stop` deletes the copy and its container, test files included. Keep the build under `target/` and the test files outside the repo: the build takes minutes to repeat, and `test-copy.mjs start` makes the copy, the container and the folder again from them in seconds. Run the rest of "Afterwards" only once the check is done or the person says to skip it.

## Make a separate copy

1. Build under a test identifier:
   `pnpm --filter @plaintask/desktop app --config '{"identifier":"com.airshiplabs.plaintask.dev"}'`
   `app`, not `tauri build`: it signs Sparkle's nested code again afterwards and writes the test identifier into Sparkle's sandbox entitlements. A plain `tauri build` makes an app whose update fails with "An error occurred while launching the installer".
   Any `com.airshiplabs.plaintask.<suffix>` works. Use a suffix of your own when another session may run a copy under `.dev`.
2. Write the test files, such as `Inbox.md`, somewhere outside the repo, then start the copy:
   `node .claude/skills/checking-desktop-app/scripts/test-copy.mjs start <file>...`
   It refuses a build under `com.airshiplabs.plaintask`, and refuses to start while an app under the test identifier already runs. It copies the build to `~/Library/Caches/plaintask-test-copies/<identifier>/`, since the next build overwrites the one under `target/`. It opens the copy once and waits up to 30 s for macOS to create `~/Library/Containers/<identifier>`, quits it, writes the files into `Data/tmp/tasks/` there, and opens the copy with `open -n --env PLAINTASK_ROOT=<that folder>`. The sandboxed copy reads its own container with no folder panel. A copy whose binary is run directly shows a blank window.
   An `open` of a copy right after it quits can fail with error -600. `start` tries it again; run your own `open` again.
   It prints the folder's path on stdout. Compare the files there with `cmp`. The copy's output goes to `plaintask.log` beside it. `--app <path>` starts a build other than the one under `target/`.

## Check an update

The recipe is in `docs/feature-map/check-for-updates.md`, "A real install". It builds two versions under the test identifier with a throwaway EdDSA key and a feed on `127.0.0.1`. Never point it at `/Applications/Plaintask.app`: Sparkle replaces the bundle the running app was started from.

## Input a background window does not accept

- Input sent to a window that is not frontmost is not a real event for three things: the system folder panel, a drag of the window by its top strip, and a double-click.
- Each of those needs full-screen control. List every such step first, ask for full-screen control once, and do them all in that grant.
- In the folder panel, Command-Shift-G takes a typed path.
- Keys work in the background: N, Return, Escape, j, k, the arrows and Space. `?` does not: a check of the keyboard shortcuts dialog needs the window in front.
- A window that has never been at the front takes no key presses sent to it in the background. Bring it to the front once first.
- The first key reaches the page only after a real click inside the page. Setting focus through accessibility is accepted and moves nothing: click a row's title, not its checkbox, which ticks the task.
- A text field in the page takes no text written through accessibility. Send key presses to the focused element: with the field's text selected, as the rename field opens, one Backspace clears it, and typed text then goes in at the caret.
- A toast and its Undo stay for 5 s. Send the action and the click on Undo in one batch: by the next tool call the toast is gone.

## What a background capture shows

- WebKit pauses painting and animation in a window that is behind another. A capture of it can show an earlier frame: a row that has since gone, or the sidebar highlight on the item it left.
- Judge the state from the file on disk and the accessibility tree. Bring the window to the front only for a claim about what is drawn.

## What counts as checked

- After each step, compare `Inbox.md` on disk with the bytes you expect (`cmp`). A row on screen does not show what was written.

## Afterwards

- Quit the copy and delete it and its container: `node .claude/skills/checking-desktop-app/scripts/test-copy.mjs stop <identifier>`. It refuses an identifier that `start` made no copy under, and keeps the container when another app under that identifier still runs.
- Build again without `--config`, so the bundle under `target/` carries the real identifier.
- In each feature file under `docs/feature-map/`, section "Seen in the built app's window", set `Last seen` to the check's date for every sub-feature the check covered, adding a row for one not yet listed.
