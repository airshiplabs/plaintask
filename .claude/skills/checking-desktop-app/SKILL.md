---
name: checking-desktop-app
description: Check a change to the desktop app (apps/desktop) in its real macOS window without touching the installed app or the person's task folder. It takes the person's screen, so run it only after they say yes; `verify-desktop-app` is the headless way. Load this skill before you launch, click through or screenshot a built Plaintask app.
---

# Checking the desktop app in its real window

`pnpm test` runs the page in headless Chrome. WKWebView, the App Sandbox, the folder panel, the remembered folder, window dragging and installing an update need the built app.

The `verify-desktop-app` skill drives the built app with no screen control: use it first for the page in WKWebView, the files the Rust layer writes, and the Settings and About windows. Use this skill for what macOS itself draws or delivers: the folder panel, the pop-up menu, a drag, the Dock, an update.

## Before you start

- This skill opens windows on the screen the person is using. Do every check `verify-desktop-app` can do there first. Then list what is left, say how many minutes it takes, and wait for a yes to this run. Without one, report those checks as not verified.
- This needs a Mac with an unlocked, awake screen; a locked Mac paints no new window. On another host, such as a Linux cloud container, say so once, write it as a plain bullet in the PR body, and leave the choice to merge without it to the user.
- Before you ask for control of the copy, tell the person which app you will ask for and what you will do in it: the system prompt they see has no other context.

## Run a separate copy

`scripts/test-copy.mjs` starts and stops a copy under a test identifier, in its own sandbox container; its header says what it does. It refuses the installed app's identifier, which would write to the person's own `Inbox.md`.

1. Build with `pnpm --filter @plaintask/desktop app --config '{"identifier":"com.airshiplabs.plaintask.dev"}'`. Use `app`, not `tauri build`: a plain `tauri build` makes an app whose update fails. Pick your own suffix when another session may run `.dev`.
2. Write the test files outside the repo, then `node .claude/skills/checking-desktop-app/scripts/test-copy.mjs start <file>...`. It prints the task folder's path.
3. If the person refuses control, run `test-copy.mjs stop <identifier>` and wait for them. Keep the build under `target/` and the test files: `start` makes the copy again in seconds; the build takes minutes.

To check an update, follow "A real install" in `docs/feature-map/check-for-updates.md`. Never point it at `/Applications/Plaintask.app`: Sparkle replaces the bundle the running app came from.

## Input

- Sent to a window that is not frontmost, the folder panel, a drag by the top strip, a double-click and a right-click that opens a native menu are not real events. List every such step, ask for full-screen control once, and do them all in that grant. Release it right after the last screenshot, with no key presses to tidy the window: `test-copy.mjs stop` closes the copy. In the folder panel, Command-Shift-G takes a typed path.
- Keys work in the background (N, Return, Escape, j, k, arrows, Space), but `?` does not, and a window that has never been in front takes none. Bring it to the front once first.
- The first key reaches the page only after a real click in it. Click a row's title, not its checkbox, which ticks the task. Focus set through accessibility moves nothing.
- A text field takes no text written through accessibility. Send key presses: with the rename field's text selected, one Backspace clears it.
- A toast and its Undo last 5 s: send the action and the Undo click in one batch.

## What counts as checked

- UI changes need before/after screenshots, including a tweak to copy, spacing, or colour, and interactions or animations need a short demo screencast. Put them in the pull request's Screenshots section with the `pr-ui-evidence` skill. Never commit the files.
- WebKit pauses painting in a window behind another, so a capture can show an earlier frame. Judge state from the file on disk and the accessibility tree; bring the window to the front only for a claim about what is drawn.
- After each step, compare `Inbox.md` on disk with the bytes you expect (`cmp`). A row on screen does not show what was written.

## Afterwards

- `test-copy.mjs stop <identifier>`, then build again without `--config`, so `target/` holds the real identifier.
- Record the check in the PR body, not in the repo: the date, the build (commit and identifier), and what you saw for each thing checked.
