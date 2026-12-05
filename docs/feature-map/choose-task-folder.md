# Choose the task folder

Tasks live in a folder the person picks through the macOS folder panel; the choice is remembered across launches. Four notices in place of the list carry the only folder buttons in the main window: `Choose folder` on `Choose a folder for your tasks`, `Could not open your task folder` and `Your task folder cannot be found`, and `Choose another folder` on `Could not open Inbox.md`. While a list shows, only Settings (app menu `Plaintask` → `Settings…`, or `⌘,`) → `Change…` in the `Task folder` row, or a folder opened with the app ([Link the command line](./link-cli.md), `folder-opened`), changes it. No key opens the panel. `PLAINTASK_ROOT` names a folder with no panel and no stored choice.

## Sub-features

- `folder-ask` — with no folder chosen: `Choose a folder for your tasks`, `Plaintask keeps them there as plain Markdown files.` and `Choose folder`; no file read, no `New task`, blank count. Covered by: desktop-app.test.mjs "with no folder chosen, the app asks for one"
- `folder-offer-command` — with no folder chosen and a `plaintask` command that has one: `Use the plaintask command's folder?`, `Press Open in the folder panel to use <path>` and `Use this folder`, which opens the panel on that folder; a cancelled panel leaves the offer. Covered by: desktop-app.test.mjs "with no folder chosen and a plaintask command that has one"; desktop-app.test.mjs "a cancelled offer of the command"
- `folder-pick` — the button opens the panel and the picked folder's Inbox shows. Covered by: desktop-app.test.mjs "with no folder chosen, the app asks for one and shows the Inbox once it is picked"
- `folder-pick-empty` — a folder with no `Inbox.md` shows `Inbox zero` and `New task`; no file is made. Covered by: desktop-app.test.mjs "picking a folder with no Inbox.md replaces the request"
- `folder-cancel` — a cancelled panel leaves the notice. Covered by: desktop-app.test.mjs "cancelling the folder panel leaves the app asking"
- `folder-remembered` — the next launch opens the same folder with no panel. No test: real window only, follow the `checking-desktop-app` skill (the page tier's `reload` keeps the folder chosen and proves only the page's part).
- `folder-forgotten` — a remembered folder deleted while the app was closed leads to `folder-ask` at the next launch, not an error notice. No test: real window only.
- `folder-recall-error` — a stored choice that cannot be read: `Could not open your task folder`, the reason, `Choose folder`; the window still appears. Covered by: desktop-app.test.mjs "a folder choice that cannot be recalled says why"
- `folder-choose-another` — `Choose another folder` on `Could not open Inbox.md` opens the panel; the pick shows its Inbox. No test: drive it: `fail read "<reason>"`, `reload`, `fail read --off`, `click --role button --name "Choose another folder"`; the snapshot shows the rows and `choose_folder 1`.
- `folder-gone` — a chosen folder gone at the next focus (moved, renamed, deleted, disk not connected): `Your task folder cannot be found`, `It may have been moved, renamed or deleted, or its disk is not connected.`, `Choose folder`; not `Inbox zero`; no `New task`, `N` does nothing, counts blank; nothing written, the folder not made again. Covered by: desktop-app.test.mjs "a folder that is moved away says it cannot be found"
- `folder-gone-save` — a tick or a delete made after the folder went shows `Your task folder cannot be found`, and no `Completed:` or `Moved to Trash:` toast; nothing written. Covered by: mobile-app.test.mjs "a ${edit} on ${device} after its task folder is deleted shows that the folder cannot be found, with no toast that says it worked, and writes nothing"
- `folder-gone-at-launch` — the same notice when the folder opened at launch is not there. Covered by: storage.test.ts "a folder that is gone reads as null". Page part: drive it: `external --move-folder`, `reload`; `wait --text "Your task folder cannot be found"` exits 0 and the snapshot's `folder:` line ends `(gone)`.
- `folder-gone-pick` — `Choose folder` on that notice opens the panel and the pick shows its Inbox. Covered by: desktop-app.test.mjs "a folder that is moved away says it cannot be found, offers the folder panel"
- `folder-gone-returns` — a folder back in its place shows the Inbox at the next focus. Covered by: desktop-app.test.mjs "a title being edited when a reread finds the folder gone closes, and the window still rereads on focus"
- `folder-from-environment` — `PLAINTASK_ROOT` opens its folder with no panel and no stored choice; the page never sees it. No test: real window only.
- `folder-shown` — the Settings row `Task folder` shows the path, or `No folder chosen yet.` Covered by: desktop-app.test.mjs "Settings shows the task folder and the folder the plaintask command uses"
- `folder-change` — `Change…` opens the panel; a pick shows the new path, the main window redraws on `folder-changed`, the choice is remembered, and the command is not linked; a cancel changes nothing. Covered by: desktop-app.test.mjs "Change… in Settings opens the folder panel"; desktop-app.test.mjs "a folder opened with the app or chosen in Settings replaces the list" (neither shows the app sending the event between windows)

## Gotchas

- `PLAINTASK_ROOT` wins over a stored choice on every launch: a run that sets it cannot prove `folder-ask`, `folder-remembered` or `folder-forgotten`.
- A changed code signature can make macOS refuse the stored choice, which leads to `folder-ask`.
- A pick that fails after the panel closes, because the choice cannot be stored, shows nothing: the notice stays with no reason. Real window only.
- In the page tier, `fail folder` changes only what the page is told at load; a click on `Choose folder` still returns the folder. While the folder is moved away, `external --append`, `--from` and `--remove` are refused: `external --return-folder` first. A run has one folder, so a pick while it is away puts it back.
- `external --remove` makes a folder with no `Inbox.md` (`Inbox zero`); `external --move-folder` makes a folder that is gone (`Your task folder cannot be found`).
