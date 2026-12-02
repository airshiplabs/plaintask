# Keyboard shortcuts list

`?` opens a dialog named `Keyboard shortcuts` that takes most of the window and lists the app's shortcuts in two columns, under four group titles: `General`, `Moving between tasks`, `On the focused task` and `Lists`. The keys a form takes, such as Return to add a task and Escape to close a form, are not listed. A Close (×) button sits at the end of the title's line. A search field under the title narrows the list as the person types: `today` leaves the two shortcuts that name Today. Escape or the Close button closes the dialog and the keyboard goes back to where it was. The dialog reads and writes no file.

## Use cases

- As a person who forgot a key, I press `?` and read the list.
- As a person who wants the keys for one thing, I type its name, such as `today` or `rename`, and read only those.
- As a person on a touch screen with no Escape key, I tap Close to put the dialog away.

## Sub-features

- `keys-open` opens the dialog on `?` when the keyboard is not in a text field. The search field is empty and has the keyboard, and all 14 shortcuts show under their four group titles.
- `keys-search` narrows the list as the person types. A shortcut stays when every word typed is in its keys, its description or its group's title, in any letter case. A group with no shortcut left is not shown.
- `keys-no-match` shows `No shortcuts match "<text>"` in place of the list when nothing matches.
- `keys-close` closes the dialog on Escape, whatever the search field holds, and gives the keyboard back to the element that had it.
- `keys-close-button` closes the dialog on a click on its Close (×) button, named `Close`, and gives the keyboard back to the element that had it. On opening, the search field has the keyboard, not this button.
- `keys-close-outside` closes the dialog on a click on the dimmed area around it.
- `keys-search-cleared` empties the search field each time the dialog opens.
- `keys-in-field` leaves `?` to a text field that has the keyboard: the `Task` field, a rename field and the search field itself.
- `keys-modifiers-ignored` leaves `?` alone while Command, Control or Option is held.
- `keys-others-wait` stops every other shortcut while the dialog is open: `N` does not open the new-task form, `j` does not move to a row and Command-`2` does not change the list.
- `keys-on-notice` opens the dialog while a notice is shown in place of the list, such as `Choose a folder for your tasks`.

## How to get to it (user POV)

- Press `?` (Shift and `/` on a US keyboard) while the keyboard is not in a text field.
- Type in the search field to narrow the list. Clear the field to see all of it again.
- Press Escape, click the Close (×) button at the top right, or click outside the dialog, to close it.

No button or menu item opens the dialog.

## Driving it with control-desktop

Preconditions:

- The app instance was started by this run on a disposable task folder, with `control-desktop launch`, on the seed `Inbox.md`. A bullet that names another launch command needs its own run id.
- The dialog is closed and the new-task form is closed before each bullet. `control-desktop reload` gets there.
- No bullet writes to a file. After every bullet `control-desktop file | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n')` prints nothing and exits 0.
- Every proof in this section is from the page tier, run on 2026-11-30 on top of commit 6e13507. `keys-close-button` was run on 2026-12-02 on top of commit 2b86580. The `<dialog>` element and the `?` key in WKWebView are real window only: follow the checking-desktop-app skill.

- **`keys-open`.** Action: press `?`. Result: the dialog `Keyboard shortcuts` shows 14 shortcuts and the search field has the keyboard. Handle: dialog `Keyboard shortcuts`; textbox `Search shortcuts`; `dialog[open]`. Command: Run `control-desktop press '?'`. It prints `pressed ? with the keyboard in the document, no element`. `control-desktop snapshot` prints `focus: textbox "Search shortcuts"`, the line `dialog "Keyboard shortcuts"` 14 `listitem` lines and the headings `General`, `Moving between tasks`, `On the focused task` and `Lists`, and `write_inbox 0`.
- **`keys-search`.** Action: with the dialog open, type `today`. Result: two shortcuts are left: `T`, `Plan for Today, or take that plan away`, under `On the focused task`, and `⌘2`, `Show Today`, under `Lists`. Handle: `listitem` inside the dialog. Command: Run `control-desktop press '?'`, then `control-desktop type today`. It prints `typed "today" with the keyboard in textbox "Search shortcuts"`. `control-desktop snapshot` prints `textbox "Search shortcuts" [value="today", focused]` the headings `On the focused task` and `Lists`, and two `listitem` lines: one with the texts `T` and `Plan for Today, or take that plan away`, one with `⌘2` and `Show Today`.
- **`keys-no-match`.** Action: with the dialog open, type `nj`. Result: the list is replaced by `No shortcuts match "nj"`. Handle: role `status` inside the dialog. Command: Run `control-desktop press '?'`, then `control-desktop type nj`. `control-desktop wait --text 'No shortcuts match "nj"'` prints `found`.
- **`keys-close`.** Action: click the sidebar item `Today`, press `?`, then press Escape. Result: the dialog is gone and the sidebar item has the keyboard again. Handle: `dialog[open]`; the `focus:` line of `snapshot`. Command: Run `control-desktop click --role button --name "Today"`, `control-desktop press '?'`, `control-desktop press Escape`. `control-desktop wait --selector 'dialog[open]' --gone` prints `gone`. `control-desktop snapshot` prints `focus: button "Today"`.
- **`keys-close-button`.** Action: click the sidebar item `Today`, press `?`, then click `Close`. Result: the dialog is gone and the sidebar item has the keyboard again. Handle: button `Close` inside the dialog; `dialog[open]`. Command: Run `control-desktop click --role button --name "Today"`, `control-desktop press '?'`, `control-desktop click --role button --name "Close"`. `control-desktop wait --selector 'dialog[open]' --gone` prints `gone`. `control-desktop snapshot` prints `focus: button "Today"`. The page test `the Close button closes the keyboard shortcuts, so a touch screen with no Escape can close them` in `tests/desktop-app.test.mjs` covers it with a real mouse click.
- **`keys-close-outside`.** Not drivable: `control-desktop click` clicks the centre of an element, and the centre of the dialog is not the dimmed area. The page test `while the keyboard shortcuts are open no other shortcut acts, and ? in the Task field is text` in `tests/desktop-app.test.mjs` covers it with a made-up click.
- **`keys-search-cleared`.** Action: press `?`, type `today`, press Escape, press `?`. Result: the search field is empty and 14 shortcuts show. Handle: textbox `Search shortcuts`. Command: Run `control-desktop press '?'`, `control-desktop type today`, `control-desktop press Escape`, `control-desktop press '?'`. `control-desktop snapshot | grep -c listitem` prints `14`.
- **`keys-in-field`.** Action: press `n`, then type `why?`. Result: the `Task` field reads `why?` and the dialog stays closed. Handle: textbox `Task`; `dialog[open]`. Command: Run `control-desktop press n`, then `control-desktop type "why?"`. `control-desktop snapshot` prints `focus: textbox "Task"` and `textbox "Task" [value="why?", focused]`. `control-desktop wait --selector 'dialog[open]' --gone --timeout 500` prints `gone`. Run `control-desktop press Escape` to close the form.
- **`keys-modifiers-ignored`.** Action: press Command-`?`, Control-`?` and Option-`?`. Result: the dialog stays closed. Handle: `dialog[open]`. Command: Run `control-desktop press '?' --mod meta`, `control-desktop press '?' --mod ctrl`, `control-desktop press '?' --mod alt`. `control-desktop wait --selector 'dialog[open]' --gone --timeout 500` prints `gone`.
- **`keys-others-wait`.** Action: with the dialog open, type `nj`. Result: the letters go to the search field. The new-task form stays closed and no row gains the keyboard. Handle: textbox `Search shortcuts`; textbox `Task`. Command: Run `control-desktop press '?'`, then `control-desktop type nj`. `control-desktop snapshot` prints `focus: textbox "Search shortcuts"` and `textbox "Search shortcuts" [value="nj", focused]`. `control-desktop wait --role textbox --name "Task" --gone --timeout 500` prints `gone`. The page test named under `keys-close-outside` also sends `n` and `j` with the keyboard on the dialog itself, outside the search field.
- **`keys-on-notice`.** Action: with no folder chosen, press `?`, then Escape. Result: the dialog opens over the notice and closes again. No file is read. Handle: dialog `Keyboard shortcuts`. Command: Start a run with `control-desktop launch --no-folder`. `control-desktop wait --text "Choose a folder for your tasks"` prints `found`. Run `control-desktop press '?'`: `control-desktop wait --role dialog --name "Keyboard shortcuts"` prints `found`. Run `control-desktop press Escape`: `control-desktop wait --selector 'dialog[open]' --gone` prints `gone`. `control-desktop snapshot` prints `read_inbox 0`.

## Gotchas

- The list of shortcuts is `GROUPS` in `apps/desktop/src/shortcuts.ts`. The keys themselves are handled in `apps/desktop/src/app.ts`. A new shortcut needs a line in both, and in the key list of [Keyboard navigation](./keyboard-navigation.md).
- The search matches text, not meaning. `today` finds the `T` and `⌘2` shortcuts because their descriptions name Today. `j` and `k` also work in the Today list, and `today` does not find them.
- The Close button is placed out of the line's flow, so it does not make the title's line taller and the search field stays where it was before the button was added. `showModal` would give the keyboard to the first button; `openKeys` moves it to the search field.
- The keys of a form are left out on purpose: Return to add a task or save a title, and Escape to close the form, the rename field or this dialog. `escape` finds nothing.
- While the dialog is open the rest of the window is inert: `control-desktop` targets outside the dialog do not match.
- `control-desktop press '?'` needs no `--mod shift`. With it the dialog opens too.
- The dialog keeps its size whatever the search finds, so the search field does not move.
- Escape closes the dialog even when the search field holds text. It does not clear the field first.

## Seen in the built app's window

Sub-features seen working in the built, sandboxed app (the `checking-desktop-app` skill), with the date of the newest check. A sub-feature not listed has not been checked there.

| Sub-feature | Last seen |
| --- | --- |
| `keys-open` | 2026-11-30 |
| `keys-search` | 2026-11-30 |
| `keys-close` | 2026-11-30 |
| `keys-close-button` | 2026-12-02 |
| `keys-close-outside` | 2026-11-30 |
| `keys-in-field` | 2026-11-30 |
| `keys-others-wait` | 2026-11-30 |
