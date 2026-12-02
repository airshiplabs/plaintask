# Keyboard navigation

A person moves between task rows with `j` and `k` or the arrow keys. The keyboard sits on a row's checkbox. From a focused row, Space ticks the task, Return opens its title for renaming `T` plans it for today, which in the Inbox moves it to Today, or takes that plan away, and `R` sets how it repeats. `N` opens the new-task form from anywhere outside a text field. Command-`1` to Command-`4` show the Inbox, Today, Upcoming and Anytime from anywhere. Other keys typed in a text field are text.

## Use cases

- As a person who works from the keyboard, I move down and up the list without the mouse.
- As a person who processes the Inbox top to bottom, I tick a row and the keyboard moves to the next one.
- As a person who works from the keyboard, I show another list without the mouse.

## Sub-features

- `nav-first-row` moves the keyboard to the first row on `j` or the Down arrow when no row has it.
- `nav-down` moves the keyboard to the next row on `j` or the Down arrow.
- `nav-up` moves the keyboard to the previous row on `k` or the Up arrow.
- `nav-stop-at-ends` keeps the keyboard on the last row on `j` and on the first row on `k`. It does not wrap.
- `nav-skip-leaving` skips a row that is folding away after a tick.
- `nav-keys-in-field` leaves `j`, `k`, `n` and the arrow keys to a text field that has the keyboard.
- `nav-modifiers-ignored` leaves a key alone while Command, Control or Option is held, except Command-`1` to Command-`5`.
- `nav-list-jump` shows the Inbox, Today, Upcoming, Anytime or Trash on Command-`1`, `2`, `3`, `4` or `5`, wherever the keyboard is.
- `nav-form-open` ignores row keys while the new-task form is open.
- `nav-list-hints` shows `⌘1` to `⌘5` on the sidebar items, in place of the counts, while Command is held with no other modifier. They show 300 ms after Command goes down and hide when it comes up or the window loses focus.
- `nav-needs-inbox` ignores every row key and `N` while a notice is shown in place of the list.
- `nav-empty-list` does nothing on `j`, `k` and the arrow keys when the list shows `Inbox zero`.

The full key list:

| Key | Where the keyboard is | Does | Feature file |
| --- | --- | --- | --- |
| `N` or `n` | Outside a text field | Opens the new-task form | [Add a task](./add-task.md) |
| Return | `Task` field | Adds the task | [Add a task](./add-task.md) |
| Escape | New-task form open | Closes the form | [Add a task](./add-task.md) |
| `j` or Down arrow | Outside a text field | Moves to the next row | this file |
| `k` or Up arrow | Outside a text field | Moves to the previous row | this file |
| Space | A row's checkbox | Ticks the task | [Complete a task and Undo](./complete-task.md) |
| Return | A row's checkbox | Opens the rename field | [Rename a task](./rename-task.md) |
| `T` or `t` | A row's checkbox | In the Inbox, moves the task's lines to `Tasks.md` with `when:<today>`, so it is in Today. In Today, removes the `when` of a task planned for today or earlier, which moves it to Anytime unless it is due, or writes `when:<today>` on a task that is only due. In Upcoming and Anytime, writes `when:<today>`, which moves the task to Today | [View Today](./view-today.md), [View Upcoming](./view-upcoming.md), [View Anytime](./view-anytime.md) |
| `R` or `r` | A row's checkbox | Opens the dialog `Repeat` for the task | [Repeat a task](./repeat-task.md) |
| Delete or Backspace | A row's checkbox | Moves the task to Trash | [Delete a task and Undo](./delete-task.md) |
| Return or Space | A Trash row's `Restore` button | Restores the task | [View Trash and restore](./view-trash.md) |
| Return | Rename field | Saves the title | [Rename a task](./rename-task.md) |
| Escape | Rename field | Keeps the old title | [Rename a task](./rename-task.md) |
| Command-`1`, `2`, `3`, `4`, `5` | Anywhere | Shows the Inbox, Today, Upcoming, Anytime or Trash | this file |
| `?` | Outside a text field | Opens the list of keyboard shortcuts | [Keyboard shortcuts list](./keyboard-shortcuts-help.md) |
| Escape | Keyboard shortcuts open | Closes the list | [Keyboard shortcuts list](./keyboard-shortcuts-help.md) |
- `nav-long-list` moves to a row that is not in the page yet: the list scrolls and the row is drawn before it gets the keyboard.
- `nav-focus-lost-on-scroll` takes the keyboard off a row that the mouse wheel scrolls more than one view's height away. The next `j` or `k` goes to the first row and scrolls the list back to the top.

## How to get to it (user POV)

- Press `j` or the Down arrow while a list with rows is shown, Inbox, Today, Upcoming or Anytime, and the keyboard is not in a text field.
- Press `k` or the Up arrow in the same state.
- After a row has the keyboard, press Space, Return, `T`, `j`, `k` or an arrow key.
- Press Command-`1`, Command-`2`, Command-`3` or Command-`4` at any time.
- Hold Command to see which number shows which list.

A mouse click on a row, outside its checkbox, gives that row the keyboard without ticking it, in every list. A click in an open rename field keeps the keyboard in the field. A click on a checkbox ticks the task.

Each list remembers the task that last had the keyboard. Showing that list again gives the task the keyboard back, if the list still holds it. A list where no task has had the keyboard yet shows none selected.

## Driving it with control-desktop

Preconditions:

- The app instance was started by this run on a disposable task folder.
- The folder holds the baseline file.
- The three rows `Buy milk`, `Call mum`, `Water plants` are showing. The new-task form is closed. No rename field is open. No row has the keyboard.
- No bullet in this file writes to `Inbox.md`. After every bullet the file is byte for byte the baseline file.
- Write the baseline file once: `mkdir -p .verify && printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n' > .verify/baseline.md`.
- Start the run with `control-desktop launch --inbox .verify/baseline.md`, then `control-desktop doctor`. A bullet that names another launch command needs its own run id.
- Before each bullet, return to the baseline state: `control-desktop external --from .verify/baseline.md`, then `control-desktop reload`. After a reload no row has the keyboard.
- `control-desktop snapshot` prints a `focus:` line. That line is the handle `the focused element's accessible name`.
- Every command below was run in the page tier, in headless Chrome. Keys in WKWebView are real window only: follow the checking-desktop-app skill.

- **`nav-first-row`.** Action: press `j`. Result: the checkbox `Complete: Buy milk` has the keyboard. File: unchanged. Handle: the focused element's accessible name. Command: Run `control-desktop press j`. `control-desktop snapshot` prints `focus: checkbox "Complete: Buy milk"` and `write_inbox 0`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0. After `control-desktop reload`, `control-desktop press ArrowDown` gives the same focus line.
- **`nav-down`.** Action: with `Buy milk` focused, press the Down arrow, then press `j`. Result: after the first key `Complete: Call mum` has the keyboard. After the second, `Complete: Water plants` has it. File: unchanged. Handle: the focused element's accessible name. Command: Run `control-desktop press j` to focus `Buy milk`. Run `control-desktop press ArrowDown`: `control-desktop snapshot` prints `focus: checkbox "Complete: Call mum"`. Run `control-desktop press j`: `control-desktop snapshot` prints `focus: checkbox "Complete: Water plants"`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-up`.** Action: with `Water plants` focused, press `k`, then press the Up arrow. Result: after the first key `Complete: Call mum` has the keyboard. After the second, `Complete: Buy milk` has it. File: unchanged. Handle: the focused element's accessible name. Command: Run `control-desktop press j` three times to focus `Water plants`. Run `control-desktop press k`: `control-desktop snapshot` prints `focus: checkbox "Complete: Call mum"`. Run `control-desktop press ArrowUp`: `control-desktop snapshot` prints `focus: checkbox "Complete: Buy milk"`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-stop-at-ends`.** Action: with `Water plants` focused, press `j`. Result: `Complete: Water plants` still has the keyboard. Then move to `Buy milk` and press `k`. Result: `Complete: Buy milk` still has the keyboard. File: unchanged. Handle: the focused element's accessible name. Command: Run `control-desktop press j` three times to focus `Water plants`. Run `control-desktop press j`: `control-desktop snapshot` prints `focus: checkbox "Complete: Water plants"`. Run `control-desktop press k` twice to focus `Buy milk`. Run `control-desktop press k`: `control-desktop snapshot` prints `focus: checkbox "Complete: Buy milk"`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-skip-leaving`.** Action: restore the baseline file after this bullet, because it ticks a task. Focus `Buy milk`, press Space, and within 0.5 s press `j`. Result: `Complete: Call mum`, the first row that is staying, has the keyboard. File: the baseline file with `- [x] Buy milk done:<today>`. This bullet is the one exception to the no-write precondition. Handle: the focused element's accessible name; `li[data-row]:not([data-leaving])`. Command: Run `control-desktop press j` to focus `Buy milk`. Run `control-desktop type " j"`: one command sends Space and then `j`, a few milliseconds apart. Its output is `typed " j" with the keyboard in checkbox "Complete: Buy milk"`. Run `control-desktop wait --selector 'li[data-row="0:Buy milk"][data-leaving]' --timeout 100` at once: it prints `found`, so the ticked row was still on the page. `control-desktop snapshot` prints `focus: checkbox "Complete: Call mum"`. Then `control-desktop wait --selector 'li[data-row="0:Buy milk"]' --gone` prints `gone`, and `control-desktop snapshot` still prints `focus: checkbox "Complete: Call mum"`. `control-desktop file | cmp - <(printf "# Inbox\n\n- [x] Buy milk done:$(date +%F)\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n")` prints nothing and exits 0.
- **`nav-keys-in-field`.** Action: press `N`, then type `jk`. Result: the `Task` field reads `jk` and keeps the keyboard. No row gains the keyboard. Press Escape to close the form. File: unchanged. Handle: textbox `Task`. Command: Run `control-desktop press n`, `control-desktop type "jk"`, `control-desktop press ArrowDown`, `control-desktop press ArrowUp`. `control-desktop snapshot` prints `focus: textbox "Task"` and `textbox "Task" [value="jk", focused]`. Run `control-desktop press Escape`: `control-desktop wait --role textbox --name "Task" --gone` prints `gone`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-modifiers-ignored`.** Action: press Control-`j`, then Option-`k`, then Control-`n`. Result: no row gains the keyboard. The new-task form stays closed. File: unchanged. Handle: `[data-composer]` is `inert`; the focused element. Command: Run `control-desktop press j --mod ctrl`, `control-desktop press k --mod alt`, `control-desktop press n --mod ctrl`, `control-desktop press j --mod meta`. After each one `control-desktop snapshot` prints `focus: the document, no element`. `control-desktop wait --role textbox --name "Task" --gone` prints `gone`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-list-jump`.** Action: press Command-`2`, Command-`3`, Command-`4`, then Command-`1`. Then press Command-`6`, Command-Shift-`2` and `2`. Then press `N` and press Command-`2`. Result: the sidebar item `Today`, then `Upcoming`, then `Anytime`, then `Inbox` is the current one and its list shows. The next three keys change nothing. Command-`2` typed in the `Task` field shows Today and closes the form. File: unchanged. Handle: `[data-view="<list>"][aria-current="true"]`. Command: Run `control-desktop press 2 --mod meta`: `control-desktop wait --selector '[data-view="today"][aria-current="true"]'` prints `found` and `control-desktop wait --role heading --name "Today"` prints `found`. Run `control-desktop press 3 --mod meta`: `control-desktop wait --selector '[data-view="upcoming"][aria-current="true"]'` prints `found`. Run `control-desktop press 4 --mod meta`: `control-desktop wait --selector '[data-view="anytime"][aria-current="true"]'` prints `found`. Run `control-desktop press 1 --mod meta`: `control-desktop wait --selector '[data-view="inbox"][aria-current="true"]'` prints `found` and `control-desktop wait --text "Buy milk"` prints `found`. Run `control-desktop press 6 --mod meta`, `control-desktop press 2 --mod meta,shift` and `control-desktop press 2`: `control-desktop wait --selector '[data-view="inbox"][aria-current="true"]'` prints `found`. Run `control-desktop press n`, then `control-desktop press 2 --mod meta`: its output is `pressed meta+2 with the keyboard in textbox "Task"`, `control-desktop wait --selector '[data-view="today"][aria-current="true"]'` prints `found` and `control-desktop wait --role textbox --name "Task" --gone` prints `gone`. `control-desktop snapshot` prints `write_inbox 0` and `write_tasks 0`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-list-hints`.** Action: hold Command for more than 300 ms, then let go. Result: while it is held each sidebar item shows `⌘1`, `⌘2`, `⌘3`, `⌘4` or `⌘5` at its right edge and the counts of `Inbox` and `Today` are hidden. After it is let go the counts are back. File: unchanged. Handle: `.pt-nav.is-hinting`; `.pt-nav-kbd`. Command: none. `control-desktop press` sends a key down and up in one command, so it cannot hold Command. The page test `holding Command shows each list's key in the sidebar in place of its count, and letting go puts the counts back` in `tests/desktop-app.test.mjs` covers it with made-up key events.
- **`nav-form-open`.** Action: press `N`, click an empty part of the list area so the `Task` field loses the keyboard, then press `j`. Result: the form is still open. No row gains the keyboard. Press Escape to close the form. File: unchanged. Handle: `[data-composer]` is not `inert`; the focused element. Command: Run `control-desktop press n`, then `control-desktop click --selector '[data-list]'`. The click lands at the centre of the list area, below the rows. `control-desktop snapshot` prints `focus: the document, no element`. Run `control-desktop press j`: `control-desktop snapshot` prints `focus: the document, no element`, `control-desktop wait --selector '[data-composer]:not([inert])'` prints `found` and `control-desktop wait --role textbox --name "Task"` prints `found`. Run `control-desktop press Escape`: `control-desktop wait --role textbox --name "Task" --gone` prints `gone`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-needs-inbox`.** Precondition: a notice is shown, for example `Choose a folder for your tasks`. Action: press `j`, `k` and `N`. Result: nothing changes. The form stays closed. File: unchanged. Handle: status region inside `[data-list]`. Command: Start a run with `control-desktop launch --no-folder --inbox .verify/baseline.md`. `control-desktop wait --text "Choose a folder for your tasks"` prints `found`. Run `control-desktop press j`, `control-desktop press k`, `control-desktop press N`. `control-desktop snapshot` prints `focus: the document, no element`, `read_inbox 0`, `write_inbox 0` and the status region with `Choose a folder for your tasks`. `control-desktop wait --role textbox --name "Task" --gone` prints `gone`. `control-desktop wait --selector '[data-list] [role="status"]'` prints `found`. `control-desktop file | cmp - .verify/baseline.md` prints nothing and exits 0.
- **`nav-empty-list`.** Precondition: the folder has no `Inbox.md` and the list shows `Inbox zero`. Action: press `j`, `k`, the Down arrow and the Up arrow. Result: `Inbox zero` still shows. No element inside `[data-list]` has the keyboard. File: the folder still has no `Inbox.md`. Handle: status region `Inbox zero`. Command: Start a run with `control-desktop launch --no-inbox`. `control-desktop wait --text "Inbox zero"` prints `found`. Run `control-desktop press j`, `control-desktop press k`, `control-desktop press ArrowDown`, `control-desktop press ArrowUp`. `control-desktop snapshot` prints `focus: the document, no element`, `Inbox.md: absent` and `write_inbox 0`. `control-desktop wait --text "Inbox zero"` prints `found`. `control-desktop wait --selector '[data-list] :focus' --gone` prints `gone`. `control-desktop file` exits 3 and prints that `Inbox.md` is absent.
- **`nav-long-list`.** Action: on a file of 500 tasks, press `j` 60 times, then `k` once. Result: after the 60 presses the keyboard is on `Complete: Task 060` and `Task 001` is no longer in the page. After `k` it is on `Complete: Task 059`. File: unchanged. Handle: the `focus:` line of `snapshot`. Run `for i in $(seq -w 1 500); do printf -- '- [ ] Task %s\n' $i; done > .verify/long.md`, then `control-desktop launch --inbox .verify/long.md`. Run `control-desktop type "$(printf 'j%.0s' $(seq 1 60))"`, then `control-desktop snapshot | grep '^focus'`. It prints `focus: checkbox "Complete: Task 060"`. Run `control-desktop wait --text "Task 001" --gone --timeout 500`. It exits 0. Run `control-desktop press k`, then `control-desktop snapshot | grep '^focus'`. It prints `focus: checkbox "Complete: Task 059"`. `control-desktop file | cmp - .verify/long.md` prints nothing.
- **`nav-focus-lost-on-scroll`.** Action: after `nav-long-list`, turn the mouse wheel 6000 px down over the list, then press `j`. Result: after the wheel no element has the keyboard. After `j` the keyboard is on `Complete: Task 001` and the list is back at the top. File: unchanged. Handle: the `focus:` line of `snapshot`. On the `nav-long-list` run, run `control-desktop scroll 6000`, then `control-desktop snapshot | grep '^focus'`. It prints `focus: the document, no element`. Run `control-desktop press j`, then `control-desktop snapshot | grep '^focus'`. It prints `focus: checkbox "Complete: Task 001"`. Run `control-desktop wait --text "Task 001" --timeout 500`. It exits 0.

## Gotchas

- A key typed while a text field has the keyboard is text. After a save, Escape or `Cancel` in the new-task form, the keyboard is on the `New task` button, so row keys work again, and Return or Space there opens the form.
- The keyboard sits on the row's checkbox. Read the focused element's name (`Complete: <title>`) to learn which row has it.
- `k` with no row focused moves to the first row, the same as `j`.
- Return on a focused row opens the rename field. It does not tick. Space ticks.
- After a tick, the keyboard moves to the next row only when the ticked row has folded away, about 1 s later. A `j` or `k` sent before that moves to the first row that is staying.
- The page tests (`tests/desktop-app.test.mjs`) send keys as made-up key events and stand in for Space with a click. `control-desktop press` and `control-desktop type` send real key events to headless Chrome. Keys in WKWebView are proved only in the real window.
- Two `control-desktop` commands run about 0.75 s apart. A ticked row leaves after 1 s. To send Space and `j` inside that time, use one command: `control-desktop type " j"`. Two commands, `control-desktop press Space` then `control-desktop press j`, do not prove `nav-skip-leaving` unless the output of the second names `Complete: Buy milk`. If it names `Complete: Call mum`, the row had left before the key.
- Keys reach the app's window while it is in the background.
- A key pressed with Command, Control or Option held is left alone by the page, except Command-`1` to Command-`4` with no other modifier.
- Capital `J` and `K` do nothing. `n` and `N` both open the form. `t` and `T` both plan a focused row.
- `T` needs a row with the keyboard. With the keyboard on the document or a sidebar item it does nothing. Typed in a text field it is a letter, and with Command held it is left alone: `control-desktop press t --mod meta` on a focused row leaves the file byte for byte as it was.
- The keys work the same in Today, Upcoming and Anytime. The sidebar items are buttons: Tab reaches them and Return or Space on one shows its list. Command-`1` to Command-`5` show a list and leave the keyboard where it was; a focused row or text field that the change removes leaves it on the document. Typed in an open rename field they save a changed title first, as a click on a sidebar item does. They also work while a notice is shown, as a click on a sidebar item does. No letter key changes the list. The `⌘1` to `⌘5` labels are hidden from the accessibility tree, so a sidebar item's name stays `Inbox 3` or `Today` while they show.
- A wheel scroll of less than one view's height leaves the focused row in the page, and it keeps the keyboard.

## Seen in the built app's window

One row per sub-feature: the newest check of it in the built, sandboxed app, done with the `checking-desktop-app` skill. `never` means no such check is recorded; the page tier may still cover it.

| Sub-feature | Last seen | Build | Not seen |
| --- | --- | --- | --- |
| `nav-first-row` | 2026-11-22 | ad-hoc, commit not recorded | not recorded |
| `nav-down` | 2026-11-22 | ad-hoc, commit not recorded | not recorded |
| `nav-up` | 2026-11-22 | ad-hoc, commit not recorded | not recorded |
| `nav-stop-at-ends` | never | | |
| `nav-skip-leaving` | never | | |
| `nav-keys-in-field` | never | | |
| `nav-modifiers-ignored` | never | | |
| `nav-list-jump` | 2026-12-01 | ad-hoc, commit not recorded | ⌘1 to ⌘4 (seen 2026-11-30 with the window in front), a Command-number from a rename field, the window in front |
| `nav-form-open` | never | | |
| `nav-list-hints` | 2026-11-30 | ad-hoc, commit not recorded | the hints hiding when the window loses focus, ⌘5 |
| `nav-needs-inbox` | never | | |
| `nav-empty-list` | never | | |
| `nav-long-list` | never | | |
| `nav-focus-lost-on-scroll` | never | | |
