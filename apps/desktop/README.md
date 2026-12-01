# Plaintask desktop

The desktop app, built with Tauri 2: four lists, Inbox, Today, Upcoming and Anytime, read from `Inbox.md` and `Tasks.md` in a folder the person picks. A Rust layer owns the folder, the file and updates; a page draws the list with the design system's own `tokens.css`, `bundle.css` and `bundle.js` (`packages/design-system`). macOS first: the sandbox entitlements, the folder bookmark, Sparkle's updates and the window's traffic lights are the macOS-specific parts.

Open source under the MIT License. Plaintask Sync and the agent log are not started.

## What it does

- No folder chosen: asks for one. The choice is remembered across launches. When the `plaintask` command has a folder, the app offers that one: `Use this folder` opens the folder panel on it, and Open picks it. The sandbox does not let the app open the folder without that pick.
- The `plaintask` command uses the app's folder when it has none of its own, with no setup (`apps/cli`).
- `Link Command Line` in the app menu makes the task folder the `plaintask` command's saved folder too (`apps/cli`), and a toast names the folder. `plaintask link` does it from the other side: it opens the app on the command's folder, which is then the app's task folder. So is any folder opened with the app, such as one dropped on its Dock icon.
- Inbox shows every open task of `Inbox.md`, in file order, whatever its dates say. A folder with no `Inbox.md` shows "Inbox zero" and is not written to.
- `Tasks.md` holds the tasks that have left the Inbox and are in no project. Today shows its open tasks whose `when` is a day on or before today, or whose `due` is today or earlier, in file order, under the date. Upcoming shows those planned for a later day, in order of day. Anytime shows the rest: no day, or `when:someday`. Each list has its own empty state. A task is in one list only. The sidebar switches between the four lists and counts Inbox and Today. A folder with no `Tasks.md` gets one when the first task goes into it.
- A row shows the task's words as its title, with its tags under it and its `when` and `due` on the right: "Today", "Tomorrow", "Tue", "Sat 12 Dec", "Due Fri", "Due soon · Mon" at two days or less, "Overdue · Sat 28 Nov". Today rows leave out the `when`.
- A folder that is gone (moved, renamed, deleted or on a disk that is not connected) shows "Your task folder cannot be found" and "Choose folder", not "Inbox zero".
- The Dock icon's badge shows the sidebar's Inbox count plus its Today count. Neither, no badge.
- `N` or "New task" opens the form; Return adds the task as the last line of the file; Escape cancels. From the Inbox the line goes to `Inbox.md`; from Today, Upcoming or Anytime it goes to `Tasks.md`, with `when:<today>`, `when:<tomorrow>` or no `when`. A title typed with a field, such as `when:2026-12-25`, is written as typed; a task that then belongs in another list of `Tasks.md` gets the toast "Added to <list>: <title>" with Show.
- Clicking a checkbox, or Space on a focused row, completes the task: the line's mark becomes `x` and it gets `done:<today>`, the row folds away, and a toast offers Undo for 5 s. Undo writes the space back and removes `done`.
- `T` on a focused Inbox row moves the task to Today: its line, and the indented lines that belong to it, go to the end of `Tasks.md` with `when:<today>` and an id (`^k3x9ab`) if it had none. Undo moves them back to where they were in `Inbox.md`. `T` on a Today task planned for today or earlier removes the `when`, which moves it to Anytime unless it is also due. `T` in Upcoming or Anytime writes `when:<today>`. A toast says where the task went and offers Undo for 5 s.
- Return on a focused row, or a double-click on a title, opens the title in a field in its place. Return or leaving the field saves; Escape keeps the old title. The field holds the title's words, then the task's tags, such as `Order floor tiles #call`. A save changes the line's words and tags to match the text, so a tag deleted from the field is removed from the line; fields and an id stay on the line.
- Delete or Backspace on a focused row, or the row's "Move to Trash" button (shown on hover or focus), deletes the task: its line, and the indented lines that belong to it, go to the end of `Trash.md` with `from:<its file>`, `deleted:<today>` and an id if it had none. The row folds away and a toast offers Undo for 5 s; Undo moves the lines back to where they were. Deleting a repeating task writes no next copy.
- Trash shows every task of `Trash.md`, the day deleted last first, under one heading per day ("Yesterday Mon 30 Nov"). A row has no checkbox; "Restore" moves its lines to the end of the file its `from` names, or of `Inbox.md` when that is neither `Inbox.md` nor `Tasks.md`, without `from` and `deleted`. Trash has no count, no "New task", and its tasks cannot be renamed, planned or made to repeat. A folder with no `Trash.md` shows "Trash is empty" and is not written to.
- "Empty Trash", in Trash's header while it holds a task, asks there "Delete 3 tasks forever?" with Cancel and "Delete forever". Cancel, Escape or showing another list takes the question away. "Delete forever" removes every task of `Trash.md` with the lines that belong to it and keeps the file's other lines. It has no Undo.
- `j`/`k` or the arrow keys move between rows.
- ⌘1 to ⌘5 show the Inbox, Today, Upcoming, Anytime and Trash, from anywhere in the window. Holding ⌘ shows each list's number in the sidebar.
- `?` lists the keyboard shortcuts, with a search field that narrows the list as you type; Escape closes it.
- Rereads the file when the window regains focus. Draws the lists again when the local date changes: at midnight, and when the window regains focus.
- Checks for a new version at launch and every 24 hours. A newer one shows the toast "Plaintask <V> is available" with Update, which stays until it is clicked or closed. Update opens Sparkle's update window, which installs the version in place and restarts the app; the restart waits while the new-task form is open. App menu → "About Plaintask" shows the version and Check for Updates; "Check for Updates…" checks at once.

Not built yet: Someday, projects, areas, day headings in Upcoming, a control for a date other than today, a control that moves a task back to the Inbox, filtering by tag, repeating tasks (a `repeat` field is read and kept, but completing the task does not write its next copy), deleting a completed task, reordering, a view of completed tasks, a live file watcher, sync.

## Commands

Run from the repo root.

| Command | Does |
| --- | --- |
| `pnpm install --frozen-lockfile` | Installs the Tauri CLI and TypeScript for this package. Run it first in a new git worktree: `apps/desktop/node_modules` is absent there, and the page build fails with `Could not resolve "@tauri-apps/api/core"`. The install creates it even when it prints "Already up to date". No `NODE_PATH` is needed |
| `PLAINTASK_ROOT=~/Tasks pnpm --filter @plaintask/desktop tauri dev` | Runs the app from source on that folder, with no folder panel and no sandbox |
| `pnpm --filter @plaintask/desktop app` | Builds `src-tauri/target/release/bundle/macos/Plaintask.app`: sandboxed, ad-hoc signed without the hardened runtime (Developer ID and hardened runtime with `APPLE_SIGNING_IDENTITY`), Sparkle's nested code signed again afterwards. Use it, not `tauri build`, for any app that must install an update |
| `pnpm --filter @plaintask/desktop typecheck` | Type-checks `src/` |
| `pnpm test` | Runs the task file rules and the page tests with the repo's other tests |
| `pnpm test:perf` | Runs the speed budgets below, one test file at a time |
| `pnpm --filter @plaintask/desktop check:rust` | Runs clippy on the Rust layer with warnings as errors, then its file and folder tests. CI runs it on macOS when `src-tauri/` changes (`.github/workflows/desktop-rust.yml`) |
| `pnpm --filter @plaintask/desktop measure` | Times launches of the built app |
| `node .claude/skills/release/scripts/release.mjs build --version <V> --adhoc` | Builds an ad-hoc-signed `dist/release/<V>-adhoc/Plaintask_<V>_aarch64.dmg` to rehearse a release. The `release` skill makes the signed, notarized one |

## Layout

| Path | Holds |
| --- | --- |
| `../../packages/core` | The task rules the app shares with the CLI: what a task file means, which list a task is in, and how each change is saved. Pure: no window, no file system |
| `src/app.ts` | The window: draws the shown list, the sidebar and its counts, the new-task form, ticking, Undo, renaming, planning for today, keys. Reaches the outside only through its `Backend` |
| `src/session.ts` | The window's session as a state machine: what the list area shows, the form, a rename. `specs/DesktopSession.tla` models it |
| `src/rows.ts` | The list's rows, drawn only in and one view's height around the scroll view, so a 10,000-task Inbox draws ~50 rows |
| `src/main.ts` | Mounts `app.ts` on the Rust commands and asks for the window |
| `src/about.ts`, `src/about-main.ts`, `src/about.html`, `src/about.css` | The About window: the version and Check for Updates |
| `src/index.html`, `src/app.css` | Shell markup; the layout `bundle.css` leaves to the app |
| `build.mjs` | Bundles `src/` and copies the design system's three files into `dist/` |
| `src-tauri/src/main.rs` | The commands the page calls: `folder`, `choose_folder`, `read_inbox`, `write_inbox`, `read_tasks`, `write_tasks`, `cli_folder`, `link_cli`, `ready`, `first_frame`. A folder opened with the app becomes the task folder |
| `src-tauri/src/folder.rs` | Remembers the chosen folder as a security-scoped bookmark |
| `src-tauri/src/link.rs` | The `plaintask` command's config folder: `app-folder`, the folder the app uses, and `folder`, the command's saved folder |
| `src-tauri/src/update.rs` | Sparkle 2: the checks at launch and every 24 hours, the `update-available` and `update-restart` events, `check_for_updates`, `restart_for_update` |
| `src-tauri/src/about.rs` | The app menu's About Plaintask, Check for Updates… and Link Command Line items, the About window, `app_version` |
| `src-tauri/Info.plist` | The folder document type that lets a folder be opened with the app. Sparkle's feed URL, the updates' public EdDSA key, and its switches: install through Installer.xpc, no checks or installs of its own |
| `scripts/sparkle.mjs` | Downloads Sparkle 2.9.6 (pinned SHA-256) into `src-tauri/Sparkle.framework` and `src-tauri/sparkle-bin/`, both git-ignored. The build, `tauri dev` and `check:rust` run it |
| `scripts/build-app.mjs` | `tauri build`, then Sparkle's XPC services, Autoupdate and Updater.app signed again without the app's entitlements, then the framework and the app |
| `src-tauri/src/inbox_file.rs` | Reads `Inbox.md`, `Tasks.md` and `Trash.md`; replaces any of them through a temporary file and a rename that keeps its metadata |
| `scripts/measure-launch.mjs` | Launch timing |

Tests: `tests/inbox.test.ts` (file rules), `tests/dates.test.ts` (Today's rule and date wording), `tests/desktop-app.test.mjs` (the built page in headless Chrome, with the Rust commands replaced by a folder held in memory), `tests/spec-desktop-session.test.mjs` (`session.ts` against its TLA+ spec, see `specs/README.md`; needs Java, and skips outside CI without it), and the `#[cfg(test)]` modules in `src-tauri/src/`.

## File rules

- A task is a line that starts at the left margin with `- [ ] ` or `- [x] `, has a title, and is not inside front matter, a fenced code block (```` ``` ```` or `~~~`) or an HTML comment (`<!--` … `-->`) that starts a line. A block counts only once it closes: an unclosed fence or `<!--` hides nothing. A task line never closes a comment. Every other line is kept as it is and never shown: headings, notes, front matter, code blocks, comments, indented subtasks.
- Front matter is a first line of `---` up to the next line of `---`. A first `---` with no closing `---` is a horizontal rule, and the tasks after it are shown.
- A task line's content is read as tokens (`docs/file-format.md` 5.3 to 5.7): the fields `when`, `due`, `repeat`, `done` and `cancelled`, `#tags`, a last `^id`, and words. The title is the words joined by single spaces. A field whose value does not parse, and the second of a repeated key, are words.
- Completing writes `x` and `done:<today>` after the last token that is not an id; reopening writes a space and removes `done` and `cancelled`. Renaming changes the words and the tags and nothing else on the line. Planning changes the `when` field in place, or adds or removes it. Adding appends one line, in the file's own line ending.
- No id is written to the file. A task is named by its title and its order among tasks with that title, so changing its fields does not rename it.
- Every change reads both files as they are on disk, applies the change and saves only the file it altered, so lines written by another editor since the last read survive.
- A move alters both files. The file that gains the task is saved first. If the second save fails, the first file is put back as it was; if that fails too, the task is in both files, not in neither.
- A save writes a temporary file beside the file and renames it into place, so a reader sees the old text or the new, never half. The new file keeps the old one's permissions. It also keeps the owner, ACL, extended attributes (Finder tags among them) and creation date where the volume supports them; one it cannot keep is logged and does not stop the save. A symlinked `Inbox.md` stays a symlink.
- A read-only or locked `Inbox.md` is not changed, and neither is one with a hard link: the rename would leave the other name with the old text. The app says which in a toast. A symlink works in place of a hard link.

## Sandbox

The app runs in the macOS App Sandbox (`src-tauri/Entitlements.plist`). `com.apple.security.network.client` is there because WKWebView loads no page without it inside the sandbox, the app's own bundled page included; Sparkle also reads the feed and downloads updates through it. The app makes no other network requests. Two `mach-lookup` exceptions, `<bundle id>-spks` and `<bundle id>-spki`, let it reach Sparkle's Installer.xpc, which installs an update from outside the sandbox (https://sparkle-project.org/documentation/sandboxing/). One `home-relative-path.read-write` exception, `/.config/plaintask/`, lets it write the two files that link it to the `plaintask` command (`src-tauri/src/link.rs`); the Mac App Store does not accept this exception. A build under another identifier gets its own folder, such as `~/.config/plaintask.dev/` for `com.airshiplabs.plaintask.dev`: `scripts/build-app.mjs` writes it into the entitlement, so a check of that build leaves the person's own link alone.

Launch a Developer ID signed build through Launch Services: `open -W -n --env PLAINTASK_MEASURE_LAUNCH=1 --stdout <file> Plaintask.app`. Executing `Contents/MacOS/plaintask` directly starts the process, but the page never draws and "ready" never prints. An ad-hoc-signed build draws either way. `scripts/measure-launch.mjs` launches through `open`, so it times either build.

## Speed budgets

Launch: measured 2026-11-21 on an M-series Mac at a load average of 6 to 8, sandboxed release build, screen unlocked. The other three: measured 2026-11-22 on the same Mac at a load average of about 65, by `pnpm test:perf`, which runs one test file at a time: run beside the other test files, the p95 measures the other files, not this code.

| Budget | Threshold | Measured | Met | Command |
| --- | --- | --- | --- | --- |
| Launch to first painted frame, median of 10, folder chosen | 400 ms | 483 ms | No | `pnpm --filter @plaintask/desktop measure` |
| Parse + tick + serialize, 10,000 lines, p95 | 5 ms | 2.8 ms (median 1.6 ms) | Yes | `pnpm test:perf` |
| Add a task, 10,000 tasks, key press to row drawn, median | 16 ms | 6.0 ms | Yes | same |
| Tick a task, 10,000 tasks, click to row changed, median | 16 ms | 1.0 ms | Yes | same |

Where the launch time goes, same machine and minute:

| Launch | Median first frame |
| --- | --- |
| A bare AppKit window (no web view) | 132 ms |
| Plaintask, no folder chosen: Tauri, WKWebView and the page, no bookmark and no file read | 417 ms |
| Plaintask, folder chosen: the above plus resolving the bookmark and reading `Inbox.md` | 483 ms |
| Plaintask outside the sandbox, folder from `PLAINTASK_ROOT`: no bookmark, file read | 432 ms |

About 285 ms of the launch is the web view starting, which this stack cannot avoid. Resolving the security-scoped bookmark costs about 50 ms; it runs after the page loads and could run beside it.

`measure` reports two milestones per launch, in ms from the start of `open`: `ready` (the page has drawn itself and asked for its window) and `first-frame` (that page's first frame is painted). macOS paints no new window while the screen is locked, so only `ready` is reported then.

## Checked in the built app's window

Checked by hand on 2026-11-21 and 2026-11-22 in the sandboxed build: the folder panel, picking an empty folder, the bookmark across a relaunch and across an ad-hoc-signed rebuild, the traffic lights over the sidebar, dragging the window by its top strip with a real mouse, `N` / Return / Escape, the blank-title message, `j` and the arrow keys, Space and a click to tick, Undo, renaming by Return and by a real double-click, the reread when the window regains focus, the light and dark themes, and the file on disk after each step.

Checked on 2026-11-30, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev`, window at the front, dark theme: ⌘2, ⌘3, ⌘4 and ⌘1 showed Today, Upcoming, Anytime and the Inbox with the sidebar highlight on each; ⌘5 changed nothing; `N` then ⌘2 showed Today with the form closed; `Inbox.md` and `Tasks.md` were byte for byte as before. Not checked in the window: ⌘-number from a rename field (page tests only). Checked the same day in a later build under the same identifier: with ⌘ held for 7 s the sidebar showed ⌘1 to ⌘4 in place of the counts, and the counts were back after ⌘ was let go; both task files were unchanged. Not checked in the window: the numbers hiding when the window loses focus (page tests only). With the window behind another app and never yet at the front, key presses sent to it did not arrive.

Checked by hand on 2026-11-23, sandboxed Developer ID build under `com.airshiplabs.plaintask.dev`, local appcast on `127.0.0.1`: 0.2.1 read the feed by itself at launch and showed "Plaintask 0.2.2 is available"; Update opened Sparkle's window with the release notes; Install Update downloaded the DMG, checked its EdDSA signature, replaced the bundle and relaunched it as 0.2.2, still sandboxed; About read "Version 0.2.2". Not checked in the window: the restart waiting for an open new-task form (page tests only), the close button, and a Developer ID build that is also notarized.

Checked on 2026-11-30, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder in its container: Today in the sidebar with both counts, the header date, the tags and the overdue date on its rows; a real mouse click on Inbox and on Today, with the sidebar highlight moving to the clicked item; a task added from Today written with `when:<today>`; `T` on a focused Inbox row writing `when:<today>`; a tick in Today writing `x` and `done:<today>`; and the file on disk after each write. Not checked in the window: the Dock badge, `T` taking a plan away, Undo, the "Added to Inbox" toast, the redraw at midnight (page tests and the page tier only), and the dark theme (page tier only). While the window is behind another, WebKit pauses the sidebar highlight's slide, so a capture of the background window shows the highlight on the item it left.

Checked on 2026-11-30, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder with an `Inbox.md` and no `Tasks.md`, with the window in the background: the four sidebar items and the Inbox and Today counts; `T` on an Inbox row creating `Tasks.md` and moving the task's line and its indented line there with `when:<today>` and an id; Undo of a second move putting the line back in `Inbox.md` with its id and leaving `Tasks.md` as it was; `T` in Today removing the `when`, the Today empty state, and the task showing in Anytime; a task added from Upcoming written to `Tasks.md` with `when:<tomorrow>`; and both files on disk compared after each write. Not checked in the window: the Dock badge, Upcoming's order with several days, a failed second save of a move, an unreadable `Tasks.md`, and the dark theme (page tests or the page tier only).

Checked on 2026-11-30, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder in its container, with the window in front and in the dark theme: `?` with the keyboard on a row opening the keyboard shortcuts dialog over most of the window, with the search field focused and the 11 shortcuts in two columns under their four group titles; `today` typed in the field leaving `T` under `On the focused task` and `⌘2` under `Lists`; Command-2 with the dialog open leaving the Inbox shown; Escape closing the dialog with the keyboard back on the row; `?` typed in the `Task` field staying text; a real mouse click on the dimmed margin closing the dialog; and `Inbox.md` on disk unchanged afterwards. Not checked in the window: the no-match line, `?` with a modifier held, the dialog over a notice, and the light theme (page tests and the page tier only). A background window does not take the `?` key, so this check needs the window in front.

Checked on 2026-12-01, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder in its container, with the window in the background: a click on the row of `Order floor tiles due:2030-11-28 #call` then Return opened the rename field holding `Order floor tiles #call`; with the field's text replaced by `Order floor tiles`, Return removed the tag's chip from the row and kept the due date; `Inbox.md` on disk then read `- [ ] Order floor tiles due:2030-11-28`, byte for byte as expected. Not checked in the window: a tag kept or added in the field, a rename in Today, Upcoming or Anytime, and Return with the text unchanged (page tests and the page tier only).

Checked on 2026-12-01, sandboxed ad-hoc build under `com.airshiplabs.plaintask.linkcheck`, with the window in the background and two test folders in the home folder: `open -a <the copy> <folder A>` with the app not running showed A's Inbox with no folder panel and wrote A's path to `~/.config/plaintask.linkcheck/app-folder` within a second; the app menu listed `Link Command Line` under `Check for Updates…`, and picking it wrote A's path and a line end to `~/.config/plaintask.linkcheck/folder`, with a line of text 416 px wide in the accessibility tree at the bottom of the window, where a toast goes; `open -g -a <the copy> <folder B>` with the app running replaced the list with B's two tasks and the Inbox count `2`, and changed `app-folder` to B and left `folder` at A; after a quit and a launch with no folder named the app wrote the opened folder's path again, so its bookmark is recalled; the signed app's entitlement named `/.config/plaintask.linkcheck/`; `~/.config/plaintask/folder` was byte for byte as before; no macOS prompt showed. Not checked: the toast at rest (a later capture with the window in front caught it part-way through sliding in, with its words readable), a Developer ID build, a folder dropped on the Dock icon, and `plaintask link` against the installed app.

Checked on 2026-12-01, sandboxed ad-hoc build under `com.airshiplabs.plaintask.linkdefault`, with the window in the background and a test folder in the home folder. With that folder's path in `~/.config/plaintask.linkdefault/folder` and no folder chosen, the first launch showed `Use the plaintask command's folder?` with the path and `Use this folder`; a click on the button opened the folder panel on that folder, showing its `Inbox.md`; `Open` with nothing selected picked it, and the accessibility tree then read `Inbox 2` and `New task`; `app-folder` held the path. With `folder` then deleted, the built command printed that path for `plaintask folder`, listed the Inbox and added a task, and wrote no `folder` file. With the app quit and its bookmark and `app-folder` deleted, `plaintask folder <path>`, through a stand-in `open` that names the copy, started the app behind the other windows; `app-folder` held the path within a second and the tree read `Inbox 3`. `~/.config/plaintask/folder` was byte for byte as before. Not checked: the notice's wording after it was changed to `Press Open in the folder panel to use <path>` (the capture has the earlier wording; the page test has the new one), a Developer ID build, and the built command against the installed app.

Background input that is not a real mouse does not drag the window or count as a double-click: a synthetic drag left the window in place and a synthetic double-click did not open the rename field.

Checked on 2026-12-01, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder in its container that held `Inbox.md` and no `Trash.md`, with the window in the background and the files read from disk after each step: a click on the title of `Call mum` then Backspace (the Mac's delete key) showed "Moved to Trash: Call mum" with Undo, the Inbox count went from 3 to 2, `Inbox.md` lost the task's line and its subtask line, and `Trash.md` was created with those two lines and `from:Inbox.md deleted:2026-12-01` and an id. A click on the Move to Trash button of `Buy milk` then on Undo left `Buy milk` first in the list with an id on its line, and `Trash.md` as it was. ⌘5 showed Trash with the heading "Today Tue 1 Dec" over `Call mum` and its Restore button. A click on Restore showed "Trash is empty" and "Restored: Call mum", the Inbox count read 3, `Inbox.md` ended with the task's two lines without `from` and `deleted`, and `Trash.md` was empty. Not checked in the window: the forward Delete key, Return and Space on a Restore button, the row button's hover with a real mouse, a task of `Tasks.md`, and a window at the front, so what is drawn while a row folds away was not judged.

Checked on 2026-12-01, sandboxed ad-hoc build under `com.airshiplabs.plaintask.dev` on a test folder in its container that held `Inbox.md` and a `Trash.md` with a heading and two tasks, with the window in the background and the files read from disk after each step: Trash showed "Empty Trash" at the right of its heading. A click on it showed "Delete 2 tasks forever?" with Cancel and "Delete forever" in its place. A click on Cancel brought "Empty Trash" back and left `Trash.md` byte for byte as it was. A click on "Empty Trash" and then on "Delete forever" showed "Trash is empty" with no button and no toast, `Trash.md` held its heading and blank line only, and `Inbox.md` was unchanged. Not checked in the window: Escape on the question, and a double-click on "Empty Trash", which background input cannot send; the page tier sends a real one (`trash-empty-double-click` in `docs/feature-map/view-trash.md`).
