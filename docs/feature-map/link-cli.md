# Link the command line

The app and the `plaintask` command each remember a task folder of their own. Linking makes both use one. In the app, the menu item `Link Command Line` makes the app's task folder the command's saved folder, and a toast names the folder. From a terminal, `plaintask link` opens the app on the command's folder, which becomes the app's task folder, as does any folder opened with the app. `Inbox.md` and `Tasks.md` are never written by this feature.

## Use cases

- As a person who uses the app and has just got the `plaintask` command, I pick `Link Command Line` and the command works on my tasks.
- As a person who uses the `plaintask` command and has just installed the app, I run `plaintask link` and the app shows my tasks with no folder panel.

## Sub-features

- `link-menu`: `Link Command Line` shows the toast `Linked. The plaintask command uses: <folder>` and writes the folder's path, on one line, to `~/.config/plaintask/folder`. The list stays as it is. A second pick does the same.
- `link-no-folder`: with no folder chosen, `Link Command Line` shows the toast `No task folder is chosen yet.` and the request for a folder stays.
- `link-failed`: when the file cannot be written, the toast says why and gives the command to run instead: `plaintask folder '<folder>'`.
- `app-folder-published`: after a pick in the folder panel, a folder opened with the app, and each launch that finds the remembered folder, the app writes the folder's path to `~/.config/plaintask/app-folder`. Every `plaintask` command works on it when the command has no folder of its own, with no setup. A launch with `PLAINTASK_ROOT` writes nothing.
- `folder-handed-over`: `plaintask folder <path>` opens the app on that folder, behind the other windows, when the app has published no folder. That is `folder-opened` from the command's side. An app with a folder of its own is left alone.
- `folder-opened`: a folder opened with the app becomes its task folder, with no folder panel, and is remembered across launches. An open window shows that folder's list in place of the list or notice it showed. A file opened with the app changes nothing.

## How to get to it (user POV)

- App menu `Plaintask` → `Link Command Line`. It has no key.
- In a terminal: `plaintask link`.
- In a terminal: `open -b com.airshiplabs.plaintask <folder>`, which is what `plaintask link` runs.
- Drop a folder on the app's Dock icon.

## Driving it with control-desktop

Preconditions:

- `control-desktop` drives the main window's page only, with no Rust layer and no app menu behind it. It never sends the window `link-cli` or `folder-changed`, and its `link_cli` writes no file. The page-tier proofs are tests in `tests/desktop-app.test.mjs`, which send the window the events the Rust layer sends: `node --test --test-name-pattern="Link Command Line|a link that fails|a folder opened with the app" tests/desktop-app.test.mjs`.
- The command's side is proved by `tests/cli.test.mjs` with a stand-in for `open`: `node --test --test-name-pattern="link" tests/cli.test.mjs`.
- The menu item, the two files, the sandbox and a real `open` are real window only. A build under `com.airshiplabs.plaintask.dev` uses `~/.config/plaintask.dev/`, never `~/.config/plaintask/`.

- **`link-menu`.** Action: the window receives `link-cli`. Result: the toast `Linked. The plaintask command uses: /Users/test/Tasks`, one `link_cli` call, the rows unchanged. File: unchanged. Handle: `[data-toasts] .pt-toast`. Page tier: the test `Link Command Line in the app menu links the plaintask command to the task folder and says so`. The menu item and the written file: Real window only: follow the checking-desktop-app skill.
- **`link-no-folder`, `link-failed`.** Action: the window receives `link-cli` with no folder chosen, or with `link_cli` rejecting. Result: a toast with the rejection's text; the notice or the rows stay. File: unchanged. Page tier: the test `a link that fails, or is asked for before a folder is chosen, says why`. It does not show that the app refuses.
- **`app-folder-published`.** Action: pick a folder in the panel, or relaunch with a remembered folder. Result: `~/.config/plaintask.dev/app-folder` holds the folder's path and a line end. File: unchanged. Real window only: follow the checking-desktop-app skill. The page tier has no check for this.
- **`folder-handed-over`.** Action: run `plaintask folder <path>` while `app-folder` does not exist. Result: the command runs `open -g -b com.airshiplabs.plaintask <path>` and prints `Task folder: <path>`; with `app-folder` present it runs no `open`. File: unchanged. Not drivable: it is the command's side, proved by the test `setting the folder gives it to a desktop app that has none, behind the other windows; no app is no error` in `tests/cli.test.mjs` with a stand-in `open`. What the app then does is `folder-opened`.
- **`folder-opened`.** Action: the window receives `folder-changed` while it shows a list, or the request for a folder. Result: the rows of the opened folder's Inbox. File: unchanged. Handle: rows inside `[data-list]`. Page tier: the test `a folder opened with the app, as plaintask link does, replaces the list or the request for a folder`. The open itself, the access the sandbox gives and the remembered choice: Real window only: follow the checking-desktop-app skill, with `open -a <the copy> <folder>` on a folder outside the app's container.

## Gotchas

- `open -b com.airshiplabs.plaintask.dev` picks any app with that identifier that macOS knows, the build under `target/` among them. In a check, name the copy: `open -a <path to the copy> <folder>`.
- A build under `com.airshiplabs.plaintask` writes the person's own `~/.config/plaintask/`. Never check with that identifier.
- A test folder in the app's container proves nothing about `folder-opened`: the app reads its container with no grant. Use a folder in the home folder, and delete it afterwards.
- The toast stays 5 s, and a capture of a window in the background does not paint it. Bring the window to the front to see it drawn. The file `folder` is the proof that the link was made.
- Another session may run a copy under `com.airshiplabs.plaintask.dev`: a menu click sent by identifier can reach that copy. Build under an identifier of your own, such as `com.airshiplabs.plaintask.linkcheck`, which uses `~/.config/plaintask.linkcheck/`.
- The app does not read `XDG_CONFIG_HOME`. It writes under `~/.config` only.
