---
name: verify-desktop
description: Launch the Plaintask desktop app's page (apps/desktop) in headless Chrome on a disposable task folder, drive it with real mouse and key events, and capture proof. Load before you prove a desktop feature works, reproduce a desktop bug, or write or run a docs/feature-map recipe.
---

# Verify the desktop app

The desktop app is one page (`apps/desktop/src`) that reaches the outside only through its Rust commands. The helper serves the built page in headless Chrome, answers those commands from a real folder under `.verify/<id>/`, and drives it with real DevTools input events. Each step is one shell command, so a proof is a list of commands and their output.

Commands, flags, targets and exit codes:

```sh
node .claude/skills/verify-desktop/scripts/control-desktop.mjs help
```

Per-feature recipes, stable handles and the baseline file are in `docs/feature-map/`; start at its `README.md`.

Use `exploratory-qa` instead to hunt for unnamed bugs; it has its own harness.

## Tiers

| Tier | Runs | Use it for |
| --- | --- | --- |
| Page | The built page in headless Chrome, Rust commands answered by this helper | Everything it covers: the lists, adding, ticking, Undo, renaming, keys, notices, counts, the files' bytes |
| App | The built, sandboxed app, headless, driven through its verification channel by the `verify-desktop-app` skill | WKWebView, the Rust commands and the files they write, the Settings and About windows. No person needed |
| Real window | A build under screen control, by the `checking-desktop-app` skill. It takes the person's screen: ask first | What needs macOS itself: the folder panel, the pop-up menu, dragging, the Dock, an update |

Use the page tier for every check it covers, and state which tier each proof came from.

## A run

1. `launch --run <id>` (one id per agent; the seed `Inbox.md` shows two rows; recipes pass `--inbox .verify/baseline.md`). Do not launch while `pnpm test` runs in the same checkout: both rebuild `apps/desktop/dist`.
2. `doctor --run <id>` whenever a command fails in a way you did not expect. If it says the page source changed after the build, `cleanup` and `launch` again: the run serves the old page.
3. Drive, capture, then `cleanup --run <id>`, a failed run included. Evidence in `.verify/<id>/evidence/` is kept; `transcript.log` there records every command and every Rust command the page called.
4. A run that gets no command for 30 minutes stops its Chrome and its background process, and `transcript.log` says so. Then `cleanup` and `launch` again. `VERIFY_IDLE_MS` at `launch` sets another time, in ms.

A snapshot starts with state lines (files' sizes and hashes, sidebar and Dock badges, focus, `commands since load`, failures, console errors), then the accessibility tree. Read roles and names from it when the feature map does not list them.

## Proof standards

- UI changes need before/after screenshots, including a tweak to copy, spacing, or colour, and interactions or animations need a short demo screencast. Put them in the pull request's Screenshots section with the `pr-ui-evidence` skill. Never commit the files.
- Drive the person's own path: the click or key a person uses. A helper command a person has no equivalent for proves nothing.
- Snapshot before the action and after it; the transcript records the action between them.
- A row on screen does not show what was written. After each change compare the file's bytes: `file --run <id> | cmp - <(printf '...')` (add `--tasks` or `--trash` for those files).
- Check what must not happen. "Nothing is saved" is `write_inbox 0` in the snapshot and unchanged bytes. A refused save still counts as a call, so the bytes are the proof.
- Prove each entry point (key, button, gesture) separately. One does not cover another.
- A failing step is reported as failed with its command and output. Do not change the step until it passes.

## Timing

- A ticked row stays about 1 s with its checkbox still named. Use `wait <target> --gone` before you assert it left; to assert absence fast, add `--timeout 500` (a failing `wait` otherwise takes 10 s).
- A second command after a tick can arrive after the row folded. Assert the ticked state in the click itself with `click ... --expect <css>`, and picture it with `click ... --screenshot <name>` (under 600 ms after the click shows the row before it folds; if the first pictures of a run are slow, `reload` and retry with a new name).
- A toast stays about 5 s. Two toasts make `Undo` match twice: add `--nth`, or `reload`.
- `type` and `press` go to whatever has the keyboard; their output names it. With nothing focused, keys reach the app's shortcuts.
- Use `wait`, never a fixed sleep.

## Simulating what is outside the page

| Situation | Commands |
| --- | --- |
| No folder chosen; the person picks or cancels | `launch --no-folder [--panel cancel]`, then click `Choose folder`. `panel pick\|cancel` changes the next answer |
| Another editor changes `Inbox.md` | `external --append <line>` / `--from <file>` / `--remove`, then `refocus`. Other files: write at `file --tasks --path` |
| The file cannot be read or saved, or the folder not recalled | `fail read\|write\|folder "<message>"`, or a non-UTF-8 file via `external --from`; `fail <what> --off` ends it |
| The file is read-only or hard-linked | `chmod 444` or `ln` on the path `file --path` prints, then the edit |
| The folder is moved away and back | `external --move-folder` / `--return-folder`, then `refocus`. A pick after the move puts it back |
| The app is relaunched | `reload`; the folder stays chosen |
| The Settings window | Add `--window settings` to `click`, `fill`, `type`, `press`, `wait`, `text`, `snapshot`, `screenshot`, `refocus` or `reload`. The first such command opens it, as `Settings…` does; `reload --window settings` is closing and opening it. Events between the two windows (`sync-account`, `sync-status`, `folder-changed`) are passed on |
| Pro sync | `launch --sync <origin> --mac <name>` builds the page for that server and answers the sync commands from the run's own records. Load the `verify-sync` skill, which starts the server and two Macs |
| The window regains focus | `refocus` (synthetic `blur`/`focus` on `window`: a field with the keyboard gets no `blur`, so leaving a field by switching apps is not covered) |

## The mobile app's page

`launch --app mobile` serves the mobile app's page (`apps/mobile/dist`) with its phone shell on a touch screen; `help` lists its flags (`--viewport`, `--insets`, `--text-size`). `click` then sends a touch. It refuses `--no-folder` and `--panel`: the mobile app has no folder to choose. It is the page tier of the `verify-mobile` skill, whose simulator tier covers WKWebView, the on-screen keyboard and the Rust file layer.

## What the page tier does not prove

The helper, not the app, answers the Rust commands. Its file code is Node, not `src-tauri/src/inbox_file.rs`; its refusal texts are copied from Rust. A refusal seen here shows what the page does with it, not that the app refuses. It sends no `update-available` event, and the About window's page has no stand-in here. Without `--sync` the page never signs in to Pro sync.

Not covered: WKWebView, the App Sandbox, the system folder panel, the remembered folder (security-scoped bookmark), window drag and traffic lights, the real Dock badge (only the requested count is recorded), the metadata a save keeps, and launch time.

- The Rust file and folder layer: `pnpm --filter @plaintask/desktop check:rust`.
- WKWebView, the App Sandbox and the metadata a save keeps: load the `verify-desktop-app` skill. It drives the built app with no person at the Mac.
- Everything else on that list: load the `checking-desktop-app` skill. It builds under the test identifier, so it never touches the installed app or the person's task folder.

The helper reads and writes only inside `.verify/` and `apps/desktop/dist`.
