# View Trash and restore

Trash shows every task of `Trash.md`, open or ticked: the tasks a person has deleted. The day deleted last comes first, and the first row of each day has that day as a heading over it: `Today Tue 1 Dec`, `Yesterday Mon 30 Nov`, then the date alone, such as `Tue 20 Oct`. A row has no checkbox and no dates. It shows the title, the task's tags and repeat label, and the button `Restore`. Restore moves the task's line, and the lines that belong to it, to the end of the file its `from` field names, without `from` and `deleted`; a `from` that is neither `Inbox.md` nor `Tasks.md` sends it to `Inbox.md`. A toast reads `Restored: <title>`. Trash has no count in the sidebar, no `New task` button, and its tasks cannot be completed, renamed, planned, made to repeat or deleted again. While Trash holds a task its header has the button `Empty Trash`. A click turns the button into the question `Delete <n> tasks forever?` with `Cancel` and `Delete forever`. `Delete forever` removes every task of `Trash.md` with the lines that belong to it and keeps the file's other lines. It is the one change with no Undo.

## Use cases

- As a person who deleted a task last week, I open Trash, find it under its day and restore it.
- As a person who wonders what they deleted, I read Trash by day.
- As a person who is sure, I empty Trash and its tasks are gone from the folder.

## Sub-features

- `trash-open` shows Trash on a click of the sidebar item `Trash` or on Command-`5`. The heading reads `Trash` and no `New task` button shows.
- `trash-day-headings` puts one heading per day deleted over that day's first row, the day deleted last first. A task with no `deleted` comes last, under `Unknown day`.
- `trash-row` shows a row with the button `Restore: <title>`, its tags and its repeat label, and no checkbox, date or `Move to Trash` button.
- `trash-empty` shows `Trash is empty` when `Trash.md` has no task or the folder has no `Trash.md`. The file is not created.
- `trash-not-counted` leaves a deleted task out of Inbox, Today, Upcoming and Anytime, and out of the sidebar counts and the Dock badge.
- `trash-keys-ignored` does nothing on `N`, `T`, `R`, Delete, Backspace or a double-click on a title. `j`, `k` and the arrow keys move between rows, and the keyboard sits on the row's `Restore` button.
- `trash-restore` restores a task on a click of `Restore`, or on Return or Space with the keyboard on it. The keyboard moves to the row that takes its place.
- `trash-restore-inbox-fallback` restores a task whose `from` names a file the app does not have to the end of `Inbox.md`.
- `trash-restore-last` shows `Trash is empty` after the last task is restored.
- `trash-empty-ask` turns `Empty Trash` into the question `Delete <n> tasks forever?`, with the keyboard on `Cancel`. Nothing is written.
- `trash-empty-cancel` takes the question away on `Cancel`, on Escape, or when another list is shown. The keyboard goes back to `Empty Trash`.
- `trash-empty-forever` removes every task of `Trash.md` on `Delete forever`. The list shows `Trash is empty`, the button goes, and no toast shows.
- `trash-empty-double-click` deletes nothing on a double-click of `Empty Trash`: its second click lands on `Delete forever`, which ignores the second click of a double-click.
- `trash-empty-no-button` shows no `Empty Trash` button while Trash holds no task.
- `trash-empty-count` keeps the question's number right when a task is restored while it shows, and takes the question away with the last task.
- `trash-empty-write-failure` shows a toast with the reason when `Trash.md` cannot be saved. The tasks and the button stay.

## How to get to it (user POV)

- Click `Trash` in the sidebar, or press Command-`5` anywhere in the window.
- Click `Restore` at the right end of a row.
- Move to a row with `j`, `k` or the arrow keys, then press Return or Space.
- Click `Empty Trash` at the right of the heading, then `Delete forever`. `Empty Trash` has no key.

## Driving it with control-desktop

Preconditions:

- The app instance was started by this run on a disposable task folder.
- Set the dates once per shell: `D="$(date +%F)"`, `Y="$(date -v-1d +%F)"`.
- Unless a bullet says otherwise, the run is launched on these files:

```sh
printf -- "- [ ] Pay rent when:$D\n- [ ] Read a book\n" > .verify/tasks.md
printf -- "# Trash\n\n- [ ] Old shoes #home from:Tasks.md deleted:2026-10-20 ^abc123\n  size 9\n- [x] Old receipt done:2026-11-01 from:Inbox.md deleted:$Y ^def456\n- [ ] Old rope when:$D repeat:weekly from:Tasks.md deleted:$Y ^ghi789\n- [ ] Filed from:\"Work/Q1 launch.md\" deleted:$D ^jkl012\n" > .verify/trash.md
control-desktop launch --inbox .verify/baseline.md --tasks .verify/tasks.md --trash .verify/trash.md
```

- Every proof in this section is from the page tier.

- **`trash-not-counted`.** Action: none. Result: the sidebar reads `Inbox 3` and `Today 1`, though `Old rope` in Trash has `when:<today>`. File: unchanged. Handle: the snapshot's badge lines. Run `control-desktop snapshot`. It shows `sidebar badge: 3`, `dock badge: 4`, `write_inbox 0`, `write_tasks 0` and `write_trash 0`.
- **`trash-open`.** Action: click the sidebar item `Trash`. Result: the heading reads `Trash`. Handle: button `Trash`; heading `Trash`. Run `control-desktop click --role button --name "Trash"`, then `control-desktop wait --role heading --name "Trash"`. It prints `found`. By key: `control-desktop press 5 --mod meta`, then `control-desktop wait --selector '[data-view="trash"][aria-current="true"]'` prints `found`. `control-desktop press 6 --mod meta` changes nothing.
- **`trash-day-headings` and `trash-row`.** Action: as `trash-open`. Result: four rows under three headings, in this order: `Today <date>` over `Filed`; `Yesterday <date>` over `Old receipt` and `Old rope`; `Tue 20 Oct` over `Old shoes`. Each row has the button `Restore: <title>`. Handle: `.pt-group-h`; button `Restore: <title>`. Run `control-desktop snapshot`. Under `list` it shows, in order, `heading "Today Tue 1 Dec"` (with the day it is run), `text "Filed"`, `button "Restore: Filed"`, `heading "Yesterday Mon 30 Nov"`, `text "Old receipt"`, `button "Restore: Old receipt"`, `text "Old rope"`, `button "Restore: Old rope"`, `heading "Tue 20 Oct"`, `text "Old shoes"`, `button "Restore: Old shoes"`, and no `checkbox`.
- **`trash-keys-ignored`.** Action: with Trash showing, press `n`, then `j` twice so `Old receipt` has the keyboard, then `t`, `r` and Delete, then double-click the title `Old receipt`. Result: no form, dialog or field opens and the four rows stay. File: unchanged. Handle: `focus:` in the snapshot. Run `control-desktop press n`, `control-desktop press j` twice, `control-desktop press t`, `control-desktop press r`, `control-desktop press Delete`. The last prints `pressed Delete with the keyboard in button "Restore: Old receipt"`. Run `control-desktop click --text "Old receipt" --double`, then `control-desktop wait --role textbox --gone --timeout 500`. It prints `gone`. `control-desktop snapshot` shows `write_inbox 0`, `write_tasks 0` and `write_trash 0`.
- **`trash-restore`.** Action: click `Restore: Old rope`. Result: the row leaves and a toast reads `Restored: Old rope`. The keyboard is on `Restore: Old shoes`. The sidebar reads `Today 2`. File: `Tasks.md` gains `- [ ] Old rope when:<today> repeat:weekly ^ghi789` as its last line; `Trash.md` loses that line. Handle: button `Restore: Old rope`. Run `control-desktop click --role button --name "Restore: Old rope"`, then `control-desktop wait --role button --name "Restore: Old rope" --gone`. It prints `gone`. Run `control-desktop file --tasks | cmp - <(printf -- "- [ ] Pay rent when:$D\n- [ ] Read a book\n- [ ] Old rope when:$D repeat:weekly ^ghi789\n")`. It prints nothing and exits 0. `control-desktop snapshot` shows `focus: button "Restore: Old shoes"`, `dock badge: 5`, `write_tasks 1` and `write_trash 1`.
- **`trash-restore-inbox-fallback`.** Precondition: after `trash-restore`, so the keyboard is on `Restore: Old shoes`. Action: press `k` twice so `Filed` has the keyboard, then press Return. Result: the row leaves. File: the last line of `Inbox.md` is `- [ ] Filed ^jkl012`. Handle: button `Restore: Filed`. Run `control-desktop press k` twice, then `control-desktop press Enter`. It prints `pressed Enter with the keyboard in button "Restore: Filed"`. Run `control-desktop file | tail -1`. It prints `- [ ] Filed ^jkl012`.
- **`trash-restore-last` and `trash-empty`.** Precondition: a run on the baseline file with no `Trash.md`, and the task `Water plants` deleted with its `Move to Trash` button. Action: press Command-`5`, then click `Restore: Water plants`. Result: the list shows `Trash is empty` and a toast reads `Restored: Water plants`. File: `Inbox.md` is the baseline file with ` ^<id>` at the end of the `Water plants` line; `Trash.md` is empty. Handle: status region `Trash is empty`. Run `control-desktop click --role button --name "Move to Trash: Water plants"`, `control-desktop press 5 --mod meta`, `control-desktop click --role button --name "Restore: Water plants"`. Run `control-desktop wait --text "Trash is empty"` and `control-desktop wait --text "Restored: Water plants"`. Each prints `found`. Run `control-desktop file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - .verify/baseline.md`. It prints nothing and exits 0. Run `control-desktop file --trash | wc -c`. It prints `0`. A run on a folder with no `Trash.md` shows `Trash is empty` on Command-`5`, and `control-desktop file --trash` exits 3.
- **`trash-empty-ask`.** Action: with Trash showing, click `Empty Trash`. Result: the header reads `Delete 4 tasks forever?` with the buttons `Cancel` and `Delete forever`, and `Cancel` has the keyboard. File: unchanged. Handle: button `Empty Trash`; group `Empty Trash`, `[data-confirm]`. Run `control-desktop click --role button --name "Empty Trash"`, then `control-desktop wait --text "Delete 4 tasks forever?"`. It prints `found`. `control-desktop snapshot` shows `group "Empty Trash"` holding `text "Delete 4 tasks forever?"`, `button "Cancel" [focused]` and `button "Delete forever"`, `focus: button "Cancel"` and `write_trash 0`.
- **`trash-empty-cancel`.** Action: after `trash-empty-ask`, press Escape. Click `Empty Trash` again, then click `Cancel`. Result: each time the question goes and `Empty Trash` is back. File: unchanged. Handle: button `Cancel`. Run `control-desktop press Escape`. It prints `pressed Escape with the keyboard in button "Cancel"`. Run `control-desktop wait --role button --name "Empty Trash"`. It prints `found`, and `control-desktop snapshot` shows `focus: button "Empty Trash"`. Run `control-desktop click --role button --name "Empty Trash"`, then `control-desktop click --role button --name "Cancel"`, then `control-desktop wait --text "Delete 4 tasks forever?" --gone --timeout 500`. It prints `gone`. Run `control-desktop file --trash | cmp - .verify/trash.md`. It prints nothing and exits 0.
- **`trash-empty-forever` and `trash-empty-no-button`.** Action: click `Empty Trash`, then `Delete forever`. Result: the list shows `Trash is empty`, the header has no button, and no toast shows. The sidebar counts stay. File: `Trash.md` is `# Trash`, a blank line and nothing else; `Inbox.md` and `Tasks.md` are not written. Handle: button `Delete forever`; status region `Trash is empty`. Run `control-desktop click --role button --name "Empty Trash"`, then `control-desktop click --role button --name "Delete forever"`. Run `control-desktop wait --text "Trash is empty"`. It prints `found`. Run `control-desktop wait --role button --name "Empty Trash" --gone --timeout 500`. It prints `gone`. Run `control-desktop file --trash | cmp - <(printf '# Trash\n\n')`, `control-desktop file | cmp - .verify/baseline.md` and `control-desktop file --tasks | cmp - .verify/tasks.md`. Each prints nothing and exits 0. `control-desktop snapshot` shows `sidebar badge: 3`, `dock badge: 4`, `write_inbox 0`, `write_tasks 0`, `write_trash 1` and no `button "Undo"`.
- **`trash-empty-double-click`.** Action: double-click `Empty Trash`. Result: the question shows and the four rows stay. File: unchanged. Handle: button `Empty Trash`. Run `control-desktop click --role button --name "Empty Trash" --double`, then `control-desktop wait --text "Delete 4 tasks forever?"`. It prints `found`. Run `control-desktop file --trash | cmp - .verify/trash.md`. It prints nothing and exits 0. `control-desktop snapshot` shows `write_trash 0`.
- **`trash-empty-count` and `trash-empty-write-failure`.** Not driven with `control-desktop` in this pass. The page tests `the Empty Trash question counts the tasks as they are now, and goes with the last one` and `an Empty Trash that cannot be saved says why and keeps the tasks` in `tests/desktop-app.test.mjs` cover them. Command: TBD

## Gotchas

- Return and Space on a focused Trash row press its `Restore` button. Do not send Return to a Trash row in a step that is meant to change nothing.
- `control-desktop press 5 --mod meta` leaves the page as if Command were still held, so the sidebar counts are hidden and an item's name reads `Inbox`, not `Inbox 3`. Read the counts from the snapshot's `sidebar badge` and `dock badge` lines, or `reload` first.
- A restored task goes to the end of its list, not to the lines it left. Only `Undo` on the delete's toast puts it back in place.
- A restored task keeps its mark: a ticked task goes back ticked and so shows in no list.
- The headings read `Today` and `Yesterday` by the device's date, so a recipe's expected heading holds the day it is run.
- Trash rows are drawn again on every change, so a row's element is new after a restore. Find rows by `li[data-row]`, not by a handle kept from before.
- `Delete forever` has no Undo and no toast. A recipe that needs the tasks afterwards launches a new run.
- The question's buttons replace `Empty Trash`, so `--role button --name "Empty Trash"` matches nothing while the question shows. The group that holds them is also named `Empty Trash`; target it with `--selector '[data-confirm]'`.
- A headed or indented line that is not a task, such as `# Trash`, stays in `Trash.md` after it is emptied.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `trash-open` | 2026-12-01 | ad-hoc, commit not recorded | a click on the sidebar item, the window in front |
| `trash-day-headings` | 2026-12-01 | ad-hoc, commit not recorded | several days deleted, the window in front |
| `trash-row` | 2026-12-01 | ad-hoc, commit not recorded | the window in front |
| `trash-empty` | never | | |
| `trash-not-counted` | never | | |
| `trash-keys-ignored` | never | | |
| `trash-restore` | 2026-12-01 | ad-hoc, commit not recorded | Return and Space on a Restore button, the window in front |
| `trash-restore-inbox-fallback` | never | | |
| `trash-restore-last` | 2026-12-01 | ad-hoc, commit not recorded | the window in front |
| `trash-empty-ask` | 2026-12-01 | ad-hoc, commit not recorded | the window in front |
| `trash-empty-cancel` | 2026-12-01 | ad-hoc, commit not recorded | Escape on the question, the window in front |
| `trash-empty-forever` | 2026-12-01 | ad-hoc, commit not recorded | the window in front |
| `trash-empty-double-click` | never | | |
| `trash-empty-no-button` | 2026-12-01 | ad-hoc, commit not recorded | the window in front |
| `trash-empty-count` | never | | |
| `trash-empty-write-failure` | never | | |
