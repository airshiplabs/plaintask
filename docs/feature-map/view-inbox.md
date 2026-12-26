# View the Inbox

The Inbox is the open tasks of `Inbox.md` as rows, in file order, and shows at launch. A line stays in the Inbox whatever its dates say (a `when:<today>` row reads `Today`, a past `due` reads `Overdue · …`) until `T` or a When day moves it to `Tasks.md`. A new task whose title has a `when` is not written here: it goes to `Tasks.md`. A row's title is the line's words; tags show under it and dates at its right. The sidebar item `Inbox` carries the row count; the Dock icon carries Inbox plus Today. The window rereads the files each time it regains focus.

## Sub-features

- `inbox-list` — every open task of `Inbox.md`, in file order; never a task of `Tasks.md`. Covered by: desktop-app.test.mjs "the list is the file's open tasks, in file order"; desktop-app.test.mjs "the Inbox is Inbox.md line for line"
- `inbox-done-hidden` — no row for `- [x] ` or `- [X] ` lines. Covered by: desktop-app.test.mjs "the list is the file's open tasks, in file order"
- `inbox-not-tasks` — no row for headings, prose, indented checklist items, front matter, `* [ ]`, `+ [ ]`, `1. [ ]`, `-[ ]`, `- []`, or `- [ ] ` with a blank title. Covered by: inbox.test.ts "a task is a"; inbox.test.ts "lines inside the front matter at the top of a file are never tasks"
- `inbox-front-matter` — `---` on the first line opens front matter; with no closing `---` the lines after it are read as usual; a lower `---` is not front matter. Covered by: inbox.test.ts "lines inside the front matter at the top of a file are never tasks"; desktop-app.test.mjs "a file whose first line is --- with no closing ---"
- `inbox-code-block` — no row (and no count) for task lines inside a closed ```` ``` ```` or `~~~` fence. Covered by: inbox.test.ts "lines inside a fenced code block or an HTML comment are never tasks"
- `inbox-html-comment` — no row for task lines inside a `<!--` … `-->` comment that starts a line, on one line or several. Covered by: inbox.test.ts "lines inside a fenced code block or an HTML comment are never tasks"
- `inbox-unclosed-block` — a fence or `<!--` that never closes hides nothing. Covered by: inbox.test.ts "a code block or comment that never closes hides nothing"
- `inbox-title-is-words` — the title is the words joined by single spaces, without `when`, `due`, `repeat`, `done`, `cancelled`, `#tags` and a last `^id`; markup shows as text; an unknown `key:value` or an unparsable field value is a word; a line with no words is not a task. Covered by: inbox.test.ts "a task line reads as fields, tags, an id and words"; desktop-app.test.mjs "the list is the file's open tasks, in file order"
- `inbox-row-dates` — `when` reads `Tomorrow`, a weekday within a week, then a short date such as `Sat 12 Dec` (a time follows the day; `when:someday` reads `Someday`); `due` reads `Due <day>`, and `Due soon · <day>` or `Overdue · <day>` with class `pt-due-soon` at two days or less or past. Covered by: dates.test.ts "a when reads as a day relative to today within a week"; dates.test.ts "a due date warns at two days or less"
- `inbox-long-title` — a long title wraps inside its row; a run with no space breaks at the row's end. Covered by: desktop-app.test.mjs "a long title with no space wraps inside its row"
- `inbox-duplicate-titles` — two tasks with one title show as two rows, `data-row` `0:<title>` and `1:<title>`. Covered by: inbox.test.ts "two tasks with the same title are told apart by their order"
- `inbox-header` — the heading `Inbox` and the button `New task` with key hint `N`. Covered by: desktop-app.test.mjs "N opens the new-task form, Return adds the task"; desktop-app.test.mjs "a folder with no Inbox.md shows the empty state"
- `inbox-empty-state` — `Inbox zero` and `New tasks you capture land here first.` for a missing file or no open task; nothing is written. Covered by: desktop-app.test.mjs "a folder with no Inbox.md shows the empty state"
- `inbox-sidebar-count` — the sidebar item `Inbox` counts the rows, blank at zero. Covered by: desktop-app.test.mjs "the list is the file's open tasks, in file order"
- `inbox-dock-badge` — the Dock icon shows Inbox plus Today, absent at zero. Covered by: desktop-app.test.mjs "the list is the file's open tasks, in file order" (the count the page sends; the icon itself needs the real window)
- `inbox-reread-on-focus` — window focus rereads the file and updates rows and counts. Covered by: desktop-app.test.mjs "a task typed into the file in another editor shows when the window is used again"
- `inbox-read-error` — an unreadable file shows `Could not open Inbox.md`, the reason and `Choose another folder`, and is left as it is. Covered by: desktop-app.test.mjs "a file that cannot be read says why"; storage.test.ts "a file that is not UTF-8 is not read"
- `inbox-read-error-on-focus` — a file that stops being readable shows the same notice on focus; the counts go blank. Covered by: desktop-app.test.mjs "a file that stops being readable takes the count off the Dock icon"
- `inbox-read-recovers` — once readable, focus brings back rows, `New task` and the counts with no folder pick. Covered by: desktop-app.test.mjs "a file that was unreadable is read again when the window is used again"
- `inbox-read-error-stays` — a file still unreadable is read again on focus; the same notice stays and the keyboard stays on its button. Covered by: desktop-app.test.mjs "a file that stays unreadable is read again on focus"
- `inbox-conflict-copy` — a file the format calls a conflict copy of `Inbox.md`, `Tasks.md` or `Trash.md` (`docs/file-format.md` §4.4) is named in a notice above the list, in every view, saying its tasks are not shown. A `!keep` line in `.plaintask/ignore` takes the notice away. Nothing is merged or written. Covered by: desktop-app.test.mjs "a conflict copy beside Inbox.md is named"; desktop-app.test.mjs "the conflict copy warning comes and goes"; desktop-app.test.mjs "no warning shows for a kept file"
- `inbox-no-page-menu` — a right-click shows no web page menu outside a row (on a row it opens the [task menu](./task-menu.md)); in a text field it shows the usual text menu. Covered by: desktop-app.test.mjs "a right-click shows no web page menu on the window"
- `inbox-window-drag` — a real mouse drag on the top strip (`[data-tauri-drag-region]`) moves the window. No test: real window only, follow the `checking-desktop-app` skill; a synthetic drag does not move it.
- `inbox-long-list` — a long list keeps only rows within one view's height above and below the view in the page; scrolling swaps them; rows carry `aria-posinset` and `aria-setsize`; counts and scroll bar cover every task. Covered by: desktop-app.test.mjs "a long Inbox draws only the rows near the view"

## Gotchas

- The reread on focus is skipped while a rename field is open and under the notices with no folder chosen (`Choose a folder for your tasks`, `Could not open your task folder`). Under `Could not open Inbox.md` and `Your task folder cannot be found` the window rereads on focus.
- A `<!--` in the middle of a line starts no comment.
- The page test of `inbox-no-page-menu` checks that the event is cancelled; whether a menu is drawn needs the real window.
