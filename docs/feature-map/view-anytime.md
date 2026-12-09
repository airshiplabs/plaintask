# View Anytime

Anytime is the open tasks of `Tasks.md` with no `when` or `when:someday` and not due by today, in file order. The app has no Someday view, so `when:someday` shows here. A Today task whose plan `T` takes away comes here. Entry points: the sidebar item `Anytime`, Command-4, `Show` on a toast that moved a task here, `N` while it shows, and `T`, Space or Return on a focused row.

## Sub-features

- `anytime-list` — open `Tasks.md` tasks with no `when` or `when:someday`, in file order; a `due` by today puts a task in Today; no `Inbox.md` line is listed. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"; folder.test.ts "a Tasks.md task is in Today, Upcoming or Anytime by its when and due"
- `anytime-header` — the heading `Anytime` with no date, `New task`, and a sidebar item with no count. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `anytime-row-dates` — `Someday` on a `when:someday` row, nothing on a row with no `when`; a due date shows as in the Inbox. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `anytime-empty-state` — `Nothing waiting` and `Tasks with no day planned show here.` Covered by: desktop-app.test.mjs "each list with nothing in it shows its own empty state"
- `anytime-add` — a task added from Anytime is `- [ ] <title>` with no `when` at the end of `Tasks.md`, the last row; a typed `when:` wins, and a task that lands elsewhere gets the move toast (`Moved to Today: <title>` or `Moved to Upcoming · Fri, Dec 12: <title>`) with `Show`. Covered by: desktop-app.test.mjs "a task is added to the file of the list that shows"
- `anytime-plan-key` — `T` or `t` writes `when:<today>` (replacing `when:someday`); the row leaves, toast `Moved to Today: <title>`, keyboard to the row that took its place; `Undo` writes the line back; only `Tasks.md` is written. Covered by: desktop-app.test.mjs "T in Today takes a plan away, T in Upcoming and Anytime plans for today"

## Gotchas

- `T` on a `when:someday` row replaces `someday` with today's date; `Undo` puts it back for 5 s, then it is gone from the file.
