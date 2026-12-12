# Link the command line

The app and the `plaintask` command each remember a task folder; linking makes both use one. The Settings window (app menu `Plaintask` → `Settings…`, or `⌘,`) has a `Command line` row with the command's folder and a `Link` button. From a terminal, `plaintask link` runs `open -b com.airshiplabs.plaintask <folder>`, and any folder opened with the app (or dropped on its Dock icon) becomes its task folder. No task file is written. `control-desktop` serves only the main window's page and never sends `folder-changed`; the page tests open `settings.html` on a stand-in (`node --test --test-name-pattern="Settings|a folder opened with the app" tests/desktop-app.test.mjs`), and the command's side is in `tests/cli.test.mjs`.

## Sub-features

- `settings-open` — `Settings…` or `⌘,` opens a window titled `Settings` (520 by 472 points with its title bar) with the rows `Task folder`, `Command line` and `Pro sync` and the buttons `Change…`, `Link` and `Sign in…`; a second pick brings it to the front; opening it changes nothing. Covered by: desktop-app.test.mjs "Settings shows the task folder and the folder the plaintask command uses"; desktop-app.test.mjs "Settings fits its window" (the page; the menu item and `⌘,` are real window only)
- `cli-folder-shown` — the row shows the path in `~/.config/plaintask/folder`, or `The plaintask command has no folder yet.`; it is read again on window focus, and an unreadable file shows why. Covered by: desktop-app.test.mjs "Settings shows a folder changed from outside it"; desktop-app.test.mjs "Settings says why the command"
- `link-button` — `Link` writes the task folder's path on one line to `~/.config/plaintask/folder`, shows it, and says `Linked. The plaintask command uses the task folder.`; the main list stays; a second click does the same. Covered by: desktop-app.test.mjs "Link in Settings makes the task folder the plaintask command"
- `link-no-folder` — with no folder chosen, `Link` says `No task folder is chosen yet.` Covered by: desktop-app.test.mjs "a link from Settings that fails, or is asked for before a folder is chosen"
- `link-failed` — a file that cannot be written: the line says why and gives `plaintask folder '<folder>'` to run instead. Covered by: desktop-app.test.mjs "a link from Settings that fails"
- `app-folder-published` — after a pick, a folder opened with the app, or a launch that finds the remembered folder, the app writes the path to `~/.config/plaintask/app-folder`; every command with no folder of its own then works on it. A launch with `PLAINTASK_ROOT` writes nothing. Covered by: cli.test.mjs "with no folder set, every command works on the desktop app" (the command's side; the app's write is real window only)
- `folder-handed-over` — `plaintask folder <path>` runs `open -g -b com.airshiplabs.plaintask <path>` (behind other windows) when the app has published no folder, and no `open` when it has. Covered by: cli.test.mjs "setting the folder gives it to a desktop app that has none"
- `folder-opened` — a folder opened with the app becomes its task folder with no panel, is remembered, and replaces the list or notice; an open Settings window shows it; a file opened with the app changes nothing. Covered by: desktop-app.test.mjs "a folder opened with the app or chosen in Settings replaces the list" (the event; the open, the sandbox grant and the remembered choice are real window only, with `open -a <copy> <folder>` on a folder outside the app's container)

## Gotchas

- A build under `com.airshiplabs.plaintask` writes the person's own `~/.config/plaintask/`; `com.airshiplabs.plaintask.dev` uses `~/.config/plaintask.dev/`. Another session may run a `.dev` copy, and a menu click sent by identifier can reach it: build under an identifier of your own (`com.airshiplabs.plaintask.linkcheck` uses `~/.config/plaintask.linkcheck/`).
- `open -b <identifier>` picks any app macOS knows with it, the build under `target/` among them: name the copy with `open -a <path to the copy> <folder>`.
- A test folder inside the app's container proves nothing about `folder-opened`: the app reads its container with no grant. Use a folder in the home folder, and delete it afterwards.
- The `Linked…` line goes when the task folder or the command's folder changes; a refusal stays until the next click. The file `folder` is the proof of the link.
- The app does not read `XDG_CONFIG_HOME`; it writes under `~/.config` only.
- The Settings window cannot be resized; long paths and refusals wrap and the window scrolls. `inner_size` counts the title bar: asked for at 472 points, the page gets 440.
- A capture of a Settings window that has never been frontmost can show a blank page until its first click (WebKit paints it late): read the accessibility tree, or bring the app to the front.
- A screen recording shows every window on the screen: crop to the app's windows, and cut the folder panel, which lists the person's own folders.
