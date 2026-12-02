# Link the command line

The app and the `plaintask` command each remember a task folder of their own. Linking makes both use one. In the app, the Settings window's `Command line` row shows the folder the command uses, and its `Link` button makes the app's task folder the command's saved folder and says so under the button. From a terminal, `plaintask link` opens the app on the command's folder, which becomes the app's task folder, as does any folder opened with the app. `Inbox.md` and `Tasks.md` are never written by this feature.

## Use cases

- As a person who uses the app and has just got the `plaintask` command, I open Settings, click `Link` and the command works on my tasks.
- As a person who uses both, I open Settings and read which folder the command uses.
- As a person who uses the `plaintask` command and has just installed the app, I run `plaintask link` and the app shows my tasks with no folder panel.
- As a person who has only the app and no Node.js, I add `plaintask-cli mcp` to my agent app and it reads and changes my tasks.

## Sub-features

- `settings-open`: the app menu item `Settings…`, or `⌘,`, opens a small window titled `Settings` with two rows, `Task folder` and `Command line`. A second pick brings the open window to the front. Opening it changes nothing.
- `cli-folder-shown`: the `Command line` row shows the path in `~/.config/plaintask/folder`, or `The plaintask command has no folder yet.` when the file is absent or blank. It is read again when the window regains focus, so a `plaintask folder <path>` run in a terminal shows.
- `link-button`: `Link` writes the task folder's path, on one line, to `~/.config/plaintask/folder`. The row then shows that path, with `Linked. The plaintask command uses the task folder.` under the button. The main window's list stays as it is. A second click does the same.
- `link-no-folder`: with no folder chosen, `Link` shows `No task folder is chosen yet.` under the button.
- `link-failed`: when the file cannot be written, the line under the button says why and gives the command to run instead: `plaintask folder '<folder>'`.
- `app-folder-published`: after a pick in the folder panel, a folder opened with the app, and each launch that finds the remembered folder, the app writes the folder's path to `~/.config/plaintask/app-folder`. Every `plaintask` command works on it when the command has no folder of its own, with no setup. A launch with `PLAINTASK_ROOT` writes nothing.
- `folder-handed-over`: `plaintask folder <path>` opens the app on that folder, behind the other windows, when the app has published no folder. That is `folder-opened` from the command's side. An app with a folder of its own is left alone.
- `folder-opened`: a folder opened with the app becomes its task folder, with no folder panel, and is remembered across launches. An open window shows that folder's list in place of the list or notice it showed, and an open Settings window shows its path. A file opened with the app changes nothing.
- `cli-in-app`: `Plaintask.app/Contents/MacOS/plaintask-cli` is the `plaintask` command with Node.js built in (`apps/desktop/scripts/cli-binary.mjs`). It runs every command, and `plaintask-cli mcp` for an agent app, on a Mac with no Node.js. With no folder of its own it uses the app's, from `app-folder`.

## How to get to it (user POV)

- App menu `Plaintask` → `Settings…`, or `⌘,`, then `Link` in the `Command line` row.
- In a terminal: `plaintask link`.
- In a terminal: `open -b com.airshiplabs.plaintask <folder>`, which is what `plaintask link` runs.
- Drop a folder on the app's Dock icon.
- In an agent app's MCP servers: `{"command": "/Applications/Plaintask.app/Contents/MacOS/plaintask-cli", "args": ["mcp"]}`.

## Driving it with control-desktop

Preconditions:

- `control-desktop` drives the main window's page only, with no Rust layer, no app menu and no Settings window behind it. It never sends the window `folder-changed`. The page-tier proofs are tests in `tests/desktop-app.test.mjs`, which open the Settings window's page (`settings.html`) on a stand-in for the Rust commands and send the events the Rust layer sends: `node --test --test-name-pattern="Settings|a folder opened with the app" tests/desktop-app.test.mjs`.
- The command's side is proved by `tests/cli.test.mjs` with a stand-in for `open`: `node --test --test-name-pattern="link" tests/cli.test.mjs`.
- The menu item, `⌘,`, the two files, the sandbox and a real `open` are real window only. A build under `com.airshiplabs.plaintask.dev` uses `~/.config/plaintask.dev/`, never `~/.config/plaintask/`.

- **`settings-open`.** Action: pick `Settings…` in the app menu, or press `⌘,`. Result: a window titled `Settings`, 520 by 312 points with its title bar, with the headings `Task folder` and `Command line` and the buttons `Change…` and `Link`. File: unchanged. Real window only: follow the checking-desktop-app skill. Page tier, the page's part: the test `Settings shows the task folder and the folder the plaintask command uses, each with one button`.
- **`cli-folder-shown`.** Action: open Settings. Result: `[data-row="cli"] [data-value]` holds the command's folder, or `The plaintask command has no folder yet.` File: unchanged. Page tier: the same test, and `Settings shows a folder changed from outside it: one opened with the app, and the command's when the window is used again`. The read of the real file: Real window only, and `pnpm --filter @plaintask/desktop check:rust` (`the_commands_folder_is_read_back_and_none_when_it_has_none`).
- **`link-button`.** Action: click `Link`. Result: `[data-row="cli"] [data-status]` reads `Linked. The plaintask command uses the task folder.`, the row's value is the task folder, one `link_cli` call. File: unchanged. Handle: button `Link` inside `[data-row="cli"]`. Page tier: the test `Link in Settings makes the task folder the plaintask command's folder and says so in the window`. The written file: Real window only: follow the checking-desktop-app skill.
- **`link-no-folder`, `link-failed`.** Action: click `Link` with no folder chosen, or with `link_cli` rejecting. Result: the rejection's text in `[data-row="cli"] [data-status]`; the row's value stays. File: unchanged. Page tier: the test `a link from Settings that fails, or is asked for before a folder is chosen, says why in the window`. It does not show that the app refuses.
- **`app-folder-published`.** Action: pick a folder in the panel, or relaunch with a remembered folder. Result: `~/.config/plaintask.dev/app-folder` holds the folder's path and a line end. File: unchanged. Real window only: follow the checking-desktop-app skill. The page tier has no check for this.
- **`folder-handed-over`.** Action: run `plaintask folder <path>` while `app-folder` does not exist. Result: the command runs `open -g -b com.airshiplabs.plaintask <path>` and prints `Task folder: <path>`; with `app-folder` present it runs no `open`. File: unchanged. Not drivable: it is the command's side, proved by the test `setting the folder gives it to a desktop app that has none, behind the other windows; no app is no error` in `tests/cli.test.mjs` with a stand-in `open`. What the app then does is `folder-opened`.
- **`folder-opened`.** Action: the window receives `folder-changed` while it shows a list, or the request for a folder. Result: the rows of the opened folder's Inbox. File: unchanged. Handle: rows inside `[data-list]`. Page tier: the test `a folder opened with the app or chosen in Settings replaces the list or the request for a folder`. The open itself, the access the sandbox gives and the remembered choice: Real window only: follow the checking-desktop-app skill, with `open -a <the copy> <folder>` on a folder outside the app's container.

- **`cli-in-app`.** Action: build the app, then run its `Contents/MacOS/plaintask-cli --folder <folder> list inbox` with `PATH=/usr/bin:/bin`, and `PLAINTASK_BIN=<that path> node --test tests/mcp.test.mjs`. Result: the folder's Inbox lines, and every MCP test passes against the bundled command. File: unchanged by `list`. Built app only, no window: `pnpm --filter @plaintask/desktop app` under a test identifier. `codesign -d --entitlements - <that path>` shows `com.apple.security.cs.allow-jit` and no `app-sandbox`.

## Gotchas

- `open -b com.airshiplabs.plaintask.dev` picks any app with that identifier that macOS knows, the build under `target/` among them. In a check, name the copy: `open -a <path to the copy> <folder>`.
- A build under `com.airshiplabs.plaintask` writes the person's own `~/.config/plaintask/`. Never check with that identifier.
- A test folder in the app's container proves nothing about `folder-opened`: the app reads its container with no grant. Use a folder in the home folder, and delete it afterwards.
- `Linked. The plaintask command uses the task folder.` stays while it is so: it goes when the task folder or the command's folder changes. A refusal stays until the next click on `Link`. The file `folder` is the proof that the link was made.
- A path or a refusal too long for the Settings window wraps, and the window scrolls. The window cannot be resized.
- A capture of the Settings window in the background can show a blank page until its first click: WebKit paints a window that has never been at the front late. Read the accessibility tree, or bring the app to the front.
- A screen recording shows every window on the screen, not only the app's. Crop it to the app's windows, and cut the folder panel, which lists the person's own folders.
- Another session may run a copy under `com.airshiplabs.plaintask.dev`: a menu click sent by identifier can reach that copy. Build under an identifier of your own, such as `com.airshiplabs.plaintask.linkcheck`, which uses `~/.config/plaintask.linkcheck/`.
- The app does not read `XDG_CONFIG_HOME`. It writes under `~/.config` only.
- `plaintask-cli` in a build under a test identifier still uses `~/.config/plaintask/`, the person's own, like any `plaintask` command. Give it `--folder` in a check.
- `inner_size` counts the title bar on this macOS: the Settings window, asked for at 312 points, gives its page 280. Seen in the real window on 2026-12-01.

## Seen in the built app's window

Sub-features seen working in the built, sandboxed app (the `checking-desktop-app` skill), with the date of the newest check. A sub-feature not listed has not been checked there.

| Sub-feature | Last seen |
| --- | --- |
| `settings-open` | 2026-12-01 |
| `cli-folder-shown` | 2026-12-01 |
| `link-button` | 2026-12-01 |
| `app-folder-published` | 2026-12-01 |
| `folder-handed-over` | 2026-12-01 |
| `folder-opened` | 2026-12-01 |
