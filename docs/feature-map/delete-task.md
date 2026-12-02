# Delete a task and Undo

A person deletes a task by pressing Delete or Backspace on its row, or by clicking the row's `Move to Trash` button. The task's line, and the indented lines that belong to it, leave their file at once and go to the end of `Trash.md` with `from:<its file>`, `deleted:<today>` and an id (` ^` and six characters) if the task had none. The row folds away in about 0.4 s with no tick, and a toast `Moved to Trash: <title>` offers `Undo` for 5 s. Undo moves the lines back to where they were, without `from` and `deleted`; the id stays. A deleted task shows in [Trash](./view-trash.md) and in no other list.

## Use cases

- As a person who no longer wants a task, I delete it and it leaves the list without being marked done.
- As a person who deleted the wrong task, I press `Undo` and the task is back where it was.
- As a person who works from the keyboard, I delete with Delete and the keyboard moves to the next row.

## Sub-features

- `delete-key` deletes the focused row on Delete: the toast shows, the sidebar count and the Dock badge drop at once, and both files change at once.
- `delete-backspace-undo` deletes the focused row on Backspace, and `Undo` puts its lines back between their neighbours with its id.
- `delete-button` deletes a row on a click of its `Move to Trash: <title>` button, which shows while the mouse is on the row or the keyboard is in it.
- `delete-lines-and-fields` moves the task's line and the lines that belong to it to the end of `Trash.md`, and adds ` from:<file> deleted:<today>` after the line's last token that is not an id.
- `delete-focus-next` moves the keyboard to the row below the deleted row, or to the row above when there is none below.
- `delete-tasks-file` deletes a task of Today, Upcoming or Anytime from `Tasks.md`, with `from:Tasks.md`. Its `when`, `due`, `repeat` and tags stay on the line.
- `delete-repeating` writes no next copy for a task with `repeat`.
- `delete-write-failure` shows a toast with the reason when a file cannot be saved. The row comes back, the sidebar count is restored and no file is changed.
- `delete-not-in-trash` does nothing on Delete or Backspace in Trash. See `trash-keys-ignored` in [View Trash and restore](./view-trash.md).

```mermaid
flowchart TD
  row["Open row"] -- "Delete, Backspace, or its Move to Trash button" --> gone["Row folds away<br>Files: lines leave their file, Trash.md gains them<br>Toast: 'Moved to Trash: title' and 'Undo'"]
  gone -- "click 'Undo' within 5 s" --> row
  gone -- "5 s" --> trash["Toast removed<br>The task is in Trash"]
  trash -- "Restore, in Trash" --> end_["Last row of the list it was deleted from"]
  row -- "save failed" --> redraw["Toast with the reason<br>List redrawn from the files"]
```

## How to get to it (user POV)

- Move the keyboard to a row with `j`, `k` or the arrow keys, then press Delete or Backspace.
- Put the mouse on a row and click the bin at its right end.
- Click `Undo` on the toast `Moved to Trash: <title>`.

A completed task has no row, so it cannot be deleted. Undo has no key.

## Driving it with control-desktop

Preconditions:

- The app instance was started by this run on a disposable task folder.
- The folder holds the baseline file and no `Trash.md` unless the bullet names another file.
- The three rows `Buy milk`, `Call mum`, `Water plants` are showing. No toast is on screen.
- Set the date the app writes once per shell: `D="$(date +%F)"`.
- Reset before each bullet: write the baseline file to `"$(control-desktop file --path)"`, remove `"$(control-desktop file --trash --path)"` if it is there, then `control-desktop reload`.
- Every proof in this section is from the page tier. Delete and Backspace in the app's own web view are proved only in the real window.

- **`delete-key`.** Action: press `j` twice so `Call mum` has the keyboard, then press Delete. Result: a toast reads `Moved to Trash: Call mum` and holds the button `Undo`. `[data-badge="inbox"]` and the Dock badge read `2`. File: `Inbox.md` is the baseline file without the `Call mum` line and its subtask line; `Trash.md` is those two lines with the fields added. Handle: the focused checkbox `Complete: Call mum`. Run `control-desktop press j` twice, then `control-desktop press Delete`. It prints `pressed Delete with the keyboard in checkbox "Complete: Call mum"`. Run `control-desktop snapshot`. It shows `text "Moved to Trash: Call mum"`, `button "Undo"`, `sidebar badge: 2`, `dock badge: 2`, `write_inbox 1` and `write_trash 1`. Run `control-desktop file | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [x] Done already\n- [ ] Water plants\n')`. It prints nothing and exits 0.
- **`delete-lines-and-fields`.** Action and result: as `delete-key`. File: `Trash.md` is `- [ ] Call mum from:Inbox.md deleted:<today> ^<id>` and the subtask line under it. Handle: `control-desktop file --trash`. After `delete-key`, run `control-desktop file --trash | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf -- "- [ ] Call mum from:Inbox.md deleted:$D\n  - [ ] a subtask the app leaves alone\n")`. It prints nothing and exits 0. Run `control-desktop file --trash | grep -cE ' \^[a-z0-9]{6}$'`. It prints `1`.
- **`delete-focus-next`.** Action: as `delete-key`, then wait until the row is gone. Result: the checkbox `Complete: Water plants` has the keyboard. Handle: the focused element's accessible name. After `delete-key`, run `control-desktop wait --role checkbox --name "Complete: Call mum" --gone`. It prints `gone after <n> ms`. Run `control-desktop snapshot`. It shows `focus: checkbox "Complete: Water plants"`.
- **`delete-backspace-undo`.** Action: press `j` twice, press Backspace, then click `Undo` within 5 s. Result: three rows in the order `Buy milk`, `Call mum`, `Water plants`. `[data-badge="inbox"]` and the Dock badge read `3`. File: `Inbox.md` is the baseline file with ` ^<id>` at the end of the `Call mum` line; `Trash.md` is empty. Handle: button `Undo`. Run `control-desktop press j` twice, then `control-desktop press Backspace && control-desktop click --role button --name "Undo"`. It prints `pressed Backspace with the keyboard in checkbox "Complete: Call mum"` and `clicked button "Undo"`. Run `control-desktop wait --selector '[data-list] li:nth-child(2)[data-row="0:Call mum"]'`. It prints `found`. Run `control-desktop file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/baseline.md`. It prints nothing and exits 0. Run `control-desktop file | grep -E 'Call mum \^[a-z0-9]{6}$'`. It prints the line. Run `control-desktop file --trash | wc -c`. It prints `0`. `control-desktop snapshot` shows `sidebar badge: 3`, `write_inbox 2` and `write_trash 2`.
- **`delete-button`.** Action: click the button `Move to Trash: Water plants`. Result: the row is leaving, and the toast `Moved to Trash: Water plants` shows. File: `Trash.md` holds `- [ ] Water plants from:Inbox.md deleted:<today> ^<id>`. Handle: button `Move to Trash: Water plants`; `li[data-row="0:Water plants"][data-leaving]`. Run `control-desktop click --role button --name "Move to Trash: Water plants" --expect 'li[data-row="0:Water plants"][data-leaving]'`. It prints `clicked button "Move to Trash: Water plants"` and `then found:` with the selector. Run `control-desktop wait --text "Moved to Trash: Water plants"`. It prints `found`. Run `control-desktop file --trash | sed -E 's/ \^[a-z0-9]{6}$//'`. It prints `- [ ] Water plants from:Inbox.md deleted:<today>`.
- **`delete-tasks-file` and `delete-repeating`.** Precondition: a run launched with `--tasks` on a file that holds `- [ ] Gym when:<today> repeat:weekly` and `- [ ] Read a book`, each with `\n`. Action: click the sidebar item `Today 1`, press `j`, press Delete. Result: Today shows `All clear for today`. File: `Tasks.md` is `- [ ] Read a book\n`, with no next copy of `Gym`; `Trash.md` is `- [ ] Gym when:<today> repeat:weekly from:Tasks.md deleted:<today> ^<id>`; `Inbox.md` is not written. Handle: checkbox `Complete: Gym`. Run `printf -- "- [ ] Gym when:$D repeat:weekly\n- [ ] Read a book\n" > .verify/repeat.md`, then `control-desktop launch --inbox .verify/baseline.md --tasks .verify/repeat.md`. Run `control-desktop click --role button --name "Today 1"`, `control-desktop press j`, `control-desktop press Delete`. It prints `pressed Delete with the keyboard in checkbox "Complete: Gym"`. Run `control-desktop wait --text "All clear for today"`. It prints `found`. Run `control-desktop file --tasks | cmp - <(printf -- "- [ ] Read a book\n")` and `control-desktop file --trash | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(printf -- "- [ ] Gym when:$D repeat:weekly from:Tasks.md deleted:$D\n")`. Each prints nothing and exits 0. `control-desktop snapshot` shows `write_inbox 0`, `write_tasks 1` and `write_trash 1`.
- **`delete-write-failure`.** Precondition: a file cannot be saved. In the page tier `fail write` gives the reason. Action: click `Move to Trash: Buy milk`. Result: a toast shows the reason. The three rows show again and `[data-badge="inbox"]` reads `3`. File: `Inbox.md` is byte for byte the baseline file and the folder has no `Trash.md`. Handle: `[data-toasts] .pt-toast`; checkbox `Complete: Buy milk`. Run `control-desktop fail write "Could not save Inbox.md: Permission denied"`. Run `control-desktop click --role button --name "Move to Trash: Buy milk"`, then `control-desktop wait --text "Could not save Inbox.md: Permission denied"` and `control-desktop wait --role checkbox --name "Complete: Buy milk"`. Each prints `found`. Run `control-desktop file | cmp - .verify/baseline.md`. It prints nothing and exits 0. Run `control-desktop file --trash`. It exits 3. `control-desktop snapshot` shows `sidebar badge: 3`. Run `control-desktop fail write --off`.

## Gotchas

- The row is in the page for about 0.4 s after the delete, with `data-leaving`. Assert it in the click itself with `click --expect <css>`.
- `Trash.md` is saved before the file the task leaves. In the page tier `fail write` fails every save, so the failed delete in `delete-write-failure` stops at `Trash.md`. A save of `Trash.md` that works followed by a failed save of the other file puts `Trash.md` back; the page test `a delete that cannot be saved says why, puts the row back and leaves the files as they were` in `tests/desktop-app.test.mjs` covers that.
- A deleted task gets a random id, and Undo keeps it. Compare files with the id stripped, `sed -E 's/ \^[a-z0-9]{6}$//'`.
- A delete writes today's date. Build expected files with `$D`.
- The `Move to Trash` button is in the page for every row and is see-through until the mouse is on the row or the keyboard is in it. `click --role button --name "Move to Trash: <title>"` moves the mouse there first, so it works on any row.
- The button takes 32 px at the right end of each row, so a row's dates sit 32 px further left than a build without it.
- A title word that Trash would read as its field, such as `from:amazon`, stays in the title: the delete writes its own `from` before that word. `tests/folder.test.ts` covers it.
- When a delete fails, the toast `Moved to Trash: <title>` with `Undo` still shows next to the failure toast.
- `fail write` stays on across `reload`. Run `control-desktop fail write --off` after `delete-write-failure`.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `delete-key` | never | | |
| `delete-backspace-undo` | 2026-12-01 | ad-hoc, commit not recorded | the forward Delete key, the window in front |
| `delete-button` | 2026-12-01 | ad-hoc, commit not recorded | the button shown on hover with a real mouse, the window in front |
| `delete-lines-and-fields` | 2026-12-01 | ad-hoc, commit not recorded | a task of `Tasks.md`, the window in front |
| `delete-focus-next` | never | | |
| `delete-tasks-file` | never | | |
| `delete-repeating` | never | | |
| `delete-write-failure` | never | | |
| `delete-not-in-trash` | never | | |
