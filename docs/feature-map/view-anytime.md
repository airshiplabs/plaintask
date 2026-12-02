# View Anytime

The sidebar item `Anytime` shows the open tasks of `Tasks.md` that are in neither Today nor Upcoming: a task with no `when`, or with `when:someday`, that is not due by today. The rows are in file order. A task added while Anytime shows is written to `Tasks.md` with no `when`. `T` on a focused row writes `when:<today>`, which moves the task to Today. A Today task whose plan `T` takes away comes here.

## Use cases

- As a person who has taken a task out of the Inbox but not given it a day, I find it in Anytime.
- As a person who picks what to do next, I press `T` on an Anytime task and it moves to Today.

## Sub-features

- `anytime-list` lists every open task of `Tasks.md` that has no `when` or has `when:someday`, in file order. A task whose `due` is today or earlier is in Today. No task of `Inbox.md` is listed, even one with no dates.
- `anytime-header` shows the heading `Anytime` with no date under it, and the button `New task`. The sidebar item `Anytime` carries no count.
- `anytime-row-dates` shows `Someday` on the right of a row with `when:someday`, and nothing on a row with no `when`. A due date shows as in the Inbox.
- `anytime-empty-state` shows `Nothing waiting` and `Tasks with no day planned show here.` when no task is listed.
- `anytime-add` writes a task added while Anytime shows to the end of `Tasks.md` as `- [ ] <title>`, with no `when`, and shows it as the last row. A title typed with a `when:` keeps it; when the task then belongs in Today or Upcoming, a toast `Added to Today: <title>` or `Added to Upcoming: <title>` with the button `Show` opens that list.
- `anytime-plan-key` acts on `T` or `t` on a focused row: the task gets `when:<today>`, in place of `when:someday` if it had it, the row leaves Anytime, the toast reads `Moved to Today: <title>`, and the keyboard goes to the row that took its place. `Undo` writes the line back as it was. Only `Tasks.md` is written.

## How to get to it (user POV)

- Click the sidebar item `Anytime`.
- Tab to the sidebar item and press Return or Space.
- Click `Show` on the toast `Added to Anytime: <title>`.
- In Today, press `T` on a task planned for today or earlier that is not due: it moves here.
- With Anytime showing, press `N` or click `New task`, type a title and press Return or click `Add task`.
- Move the keyboard to a row with `j`, `k` or the arrow keys, then press `T`, Space or Return.

The app has no Someday list: a task with `when:someday` shows here.

## Driving it with control-desktop

Preconditions:

- The dates, the two lists files, the launch command and the reset are the ones in [View Today](./view-today.md), "Driving it with control-desktop". `D` is today.
- A bullet runs `control-desktop click --selector '[data-view="anytime"]'` first.
- Every proof in this section is from the page tier, run on 2026-11-30 at commit 1a9c72c.

- **`anytime-list`.** Action: launch on the two lists files and click the sidebar item `Anytime`. Result: two rows in this order: `Learn to sail` and `Sort the shed`. `Buy milk`, which has no dates and is in `Inbox.md`, does not show. Files: unchanged. Handle: `li[data-row]` inside `[data-list]`. Run `control-desktop click --role button --name "Anytime"`. It prints `clicked button "Anytime"`. Run `control-desktop wait --selector '[data-list] li:nth-child(1)[data-row="0:Learn to sail"]'` and `control-desktop wait --selector '[data-list] li:nth-child(2)[data-row="0:Sort the shed"]'`. Each prints `found`. Run `control-desktop wait --selector '[data-list] li:nth-child(3)' --gone --timeout 500`. It prints `gone`. `control-desktop file | cmp - .verify/lists-inbox.md` and `control-desktop file --tasks | cmp - .verify/lists-tasks.md` print nothing.
- **`anytime-header`.** Action: with Anytime showing, read the header and the sidebar. Result: the heading `Anytime` and the item `Anytime` with no count. Handle: heading `Anytime`; `[data-badge="anytime"]`. Run `control-desktop wait --role heading --name "Anytime"` and `control-desktop wait --selector '[data-badge="anytime"]:empty'`. Each prints `found`.
- **`anytime-row-dates`.** Action: with Anytime showing on the lists files, read the rows. Result: `Learn to sail` shows `Someday`; `Sort the shed` shows nothing beside its title. Handle: `.pt-task__side` inside the row. Run `control-desktop snapshot --save anytime-list`. Its list reads `Learn to sail`, `Someday`; `Sort the shed`.
- **`anytime-empty-state`.** Action: launch on the baseline file with no `Tasks.md` and click `Anytime`. Result: a status region shows the bold line `Nothing waiting` and the line `Tasks with no day planned show here.`. Files: `Inbox.md` unchanged; no `Tasks.md`. Handle: status region inside `[data-list]`. Run `control-desktop launch --inbox .verify/baseline.md`, then `control-desktop click --role button --name "Anytime"`. Run `control-desktop wait --text "Nothing waiting"` and `control-desktop wait --text "Tasks with no day planned show here."`. Each prints `found`. The snapshot has `Tasks.md: absent`, `button "Anytime" [focused]`, a `status` and `write_tasks 0`.
- **`anytime-add`.** Action: with Anytime showing, press `N`, type `Read the manual`, press Return. Then press `N`, type `Call the bank when:<today>`, press Return. Result: `Read the manual` is the third row; `Tasks.md` is the lists Tasks file plus `- [ ] Read the manual`. `Call the bank` is not a row; a toast reads `Added to Today: Call the bank` with `Show`. `Inbox.md` is unchanged. Handle: textbox `Task`; `li[data-row]`. Run `control-desktop press n`, `control-desktop type "Read the manual"` and `control-desktop press Enter`. Run `control-desktop wait --selector '[data-list] li:nth-child(3)[data-row="0:Read the manual"]'`. It prints `found`. Run `control-desktop file --tasks | cmp - <(cat .verify/lists-tasks.md; printf -- "- [ ] Read the manual\n")`. It prints nothing and exits 0. `control-desktop file | cmp - .verify/lists-inbox.md` prints nothing. Run `control-desktop press n`, `control-desktop type "Call the bank when:$D"` and `control-desktop press Enter`. Run `control-desktop wait --text "Added to Today: Call the bank"`. It prints `found`.
- **`anytime-plan-key`.** Action: with Anytime showing, press `j` twice so `Sort the shed` has the keyboard, press `t`, then click `Undo`. On a fresh reset, press `j` so `Learn to sail` has the keyboard and press `t`. Result: `Sort the shed` leaves Anytime, its line reads `- [ ] Sort the shed when:<today>`, the toast reads `Moved to Today: Sort the shed`, the sidebar reads `Today 4` and the keyboard is on `Learn to sail`. After `Undo` the row is second again and `Tasks.md` is the lists Tasks file. `Learn to sail` moves with `when:<today>` in place of `when:someday`. `Inbox.md` is unchanged. Handle: the focused checkbox; button `Undo`. Run `control-desktop press j` twice, then `control-desktop press t`. It prints `pressed t with the keyboard in checkbox "Complete: Sort the shed"`. Run `control-desktop wait --text "Moved to Today: Sort the shed"`. It prints `found`. Run `control-desktop file --tasks | cmp - <(sed "s/Sort the shed/Sort the shed when:$D/" .verify/lists-tasks.md)`. It prints nothing and exits 0. The snapshot has `focus: checkbox "Complete: Learn to sail"` and `button "Today 4"`. Run `control-desktop click --role button --name "Undo"`, then `control-desktop wait --selector '[data-list] li:nth-child(2)[data-row="0:Sort the shed"]'`. It prints `found`. `control-desktop file --tasks | cmp - .verify/lists-tasks.md` prints nothing. Reset, click `Anytime`, run `control-desktop press j` and `control-desktop press t`, then `control-desktop wait --text "Moved to Today: Learn to sail"`. It prints `found`. Run `control-desktop file --tasks | cmp - <(sed "s/when:someday/when:$D/" .verify/lists-tasks.md)`. It prints nothing. `control-desktop file | cmp - .verify/lists-inbox.md` prints nothing.

## Gotchas

- Anytime reads `Tasks.md` only. An Inbox task with no dates is in the Inbox, not here.
- `when:someday` is shown here because the app has no Someday list. `T` on such a row replaces `someday` with today's date; `Undo` puts it back for 5 s.
- The sidebar item has no count, so its accessible name is `Anytime` at any number of tasks. The Dock badge does not count Anytime tasks.
- A task with no `when` and a `due` by today is in Today, not here.
- No control moves a task from here back to the Inbox.
- `control-desktop reload` shows the Inbox. Click `Anytime` again after it.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `anytime-list` | 2026-11-30 | ad-hoc, commit not recorded | the dark theme, the window in front |
| `anytime-header` | never | | |
| `anytime-row-dates` | never | | |
| `anytime-empty-state` | never | | |
| `anytime-add` | never | | |
| `anytime-plan-key` | never | | |
