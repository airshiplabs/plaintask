# Keyboard navigation

`j` or Down and `k` or Up move the keyboard between rows; it sits on a row's checkbox, so the focused element's name (`Complete: <title>`) tells which row has it. Command-1 to Command-5 show the Inbox, Today, Upcoming, Anytime and Trash from anywhere. A click on a row outside its checkbox gives it the keyboard without ticking it, in every list, and each list remembers its selected task while another shows (tests: "a click on a task selects its row", "each list keeps its selected task"). The sidebar items are buttons: Tab reaches them, Return or Space shows the list.

| Key | Keyboard on | Does | Feature file |
| --- | --- | --- | --- |
| `N`, `n` | not a text field | opens the new-task form | [add-task](./add-task.md) |
| `j`/Down, `k`/Up | not a text field | next / previous row | this file |
| Space | a row | ticks | [complete-task](./complete-task.md) |
| Return | a row | opens the rename field | [rename-task](./rename-task.md) |
| `T`, `t` | a row | plans for today, or takes the plan away | [view-today](./view-today.md) |
| `R`, `r` | a row | opens `Repeat` | [repeat-task](./repeat-task.md) |
| Delete, Backspace | a row | moves to Trash | [delete-task](./delete-task.md) |
| Return, Space | a Trash row's `Restore` | restores | [view-trash](./view-trash.md) |
| Command-1 … Command-5 | anywhere | shows a view | this file |
| `?` | not a text field | opens the shortcuts list | [keyboard-shortcuts-help](./keyboard-shortcuts-help.md) |

## Sub-features

- `nav-first-row` — `j` or Down with no row focused goes to the first row (`k` does too). Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows"
- `nav-down` — `j` or Down moves to the next row. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows"
- `nav-up` — `k` or Up moves to the previous row. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows"
- `nav-stop-at-ends` — the keyboard stays on the last row on `j` and the first on `k`; no wrap. Covered by: desktop-app.test.mjs "j, k and the arrow keys move between rows"
- `nav-skip-leaving` — a row folding away after a tick is skipped. No test: drive it: `press j`, then one command `type " j"` (Space and `j` a few ms apart); `snapshot` shows `focus: checkbox "Complete: Call mum"` while `wait --selector 'li[data-row="0:Buy milk"][data-leaving]' --timeout 100` still finds the ticked row.
- `nav-keys-in-field` — `j`, `k`, `n` and the arrows are left to a text field. Covered by: desktop-app.test.mjs "Escape and Cancel close the form without adding, and N typed in the field is a letter"; desktop-app.test.mjs "a double-click on a title edits it"
- `nav-modifiers-ignored` — a key with Command, Control or Option held is left alone, except Command-1 to Command-5. Covered by: desktop-app.test.mjs "Command-1 to Command-5 show the Inbox" (Command and Command-Shift). No test for Control and Option: drive it: `press j --mod ctrl`, `press k --mod alt`, `press n --mod ctrl`; `snapshot` keeps `focus: the document, no element` and the `Task` combobox stays gone.
- `nav-list-jump` — Command-1 … 5 show a view wherever the keyboard is, closing an open form and saving a changed rename first; Command-6, Command-Shift-2 and a bare `2` do nothing. Covered by: desktop-app.test.mjs "Command-1 to Command-5 show the Inbox"; desktop-app.test.mjs "Command-2 with the new-task form open closes the form"
- `nav-form-open` — row keys do nothing while the new-task form is open, even with its field unfocused. No test: drive it: `press n`, `click --selector '[data-list]'`, `press j`; `snapshot` shows `focus: the document, no element` and `wait --role combobox --name "Task"` finds the field.
- `nav-list-hints` — Command held alone for 300 ms shows `⌘1` … `⌘5` on the sidebar items in place of the counts; they hide when Command comes up or the window loses focus, and stay out of the items' names. Covered by: desktop-app.test.mjs "holding Command shows each list's key in the sidebar"
- `nav-needs-inbox` — with a notice in place of the list, row keys and `N` do nothing. Covered by: desktop-app.test.mjs "a folder that is moved away says it cannot be found" (`N`). No test for `j`/`k`: drive it: `launch --no-folder`, `press j`, `press k`; `snapshot` shows `focus: the document, no element` and `read_inbox 0`.
- `nav-empty-list` — `j`, `k` and the arrows do nothing under `Inbox zero`. No test: drive it: `launch --no-inbox`, `press j`, `press ArrowDown`; `wait --selector '[data-list] :focus' --gone --timeout 500` exits 0.
- `nav-long-list` — moving to a row not yet in the page scrolls the list and draws it before it gets the keyboard. Covered by: desktop-app.test.mjs "in a long Inbox, j moves the keyboard past the rows drawn so far"
- `nav-focus-lost-on-scroll` — a wheel scroll of more than one view's height takes the keyboard off the row; the next `j` or `k` goes to the first row and scrolls back to the top. A smaller scroll keeps it. No test: drive it: on a 500-task file, `press j`, `scroll 6000`; `snapshot` shows `focus: the document, no element`; `press j` then shows `focus: checkbox "Complete: Task 001"`.

## Gotchas

- Capital `J` and `K` do nothing; `n`/`N`, `t`/`T` and `r`/`R` are the same.
- `T` needs a row with the keyboard: on the document or a sidebar item it does nothing; with Command held it is left alone.
- Command-1 … 5 leave the keyboard where it was; a focused row or field the change removes leaves it on the document. They work while a notice is shown.
- The page tests send made-up key events and stand in for Space with a click; `control-desktop press` sends real key events to Chrome. Keys in WKWebView need the real window.
- `control-desktop press` sends a key down and up in one command, so it cannot hold Command: `nav-list-hints` has no drive recipe.
- `nav-skip-leaving` needs both keys in one command. Two commands run about 0.75 s apart and the row may have left; if the second's output names the next row, the proof failed.
