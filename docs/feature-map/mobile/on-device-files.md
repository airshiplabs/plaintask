# Files on the device

The app keeps `Inbox.md`, `Tasks.md` and `Trash.md` in the folder `Tasks` of its shared container (its App Group), in the layout and format of the desktop app's task folder (`docs/file-format.md`). It never asks for a folder and has no button that chooses one. It reads the three files again when it comes back to the front after it was away: Home, another app, or the window losing focus. The first touch after a start reads nothing. In the simulator the folder is on the Mac: `FOLDER="$(dirname "$(control-mobile file --path)")"`. The desktop app's folder features are not on iOS: see "Not on iOS" in [the index](./README.md).

## Sub-features

- `files-first-launch` — a new install opens on Inbox with `Inbox zero`, no notice and no `Choose folder` button; the app makes its folder and writes no file. Covered by: mobile-app.test.mjs "a first launch on ${device} opens the Inbox with its empty state and asks for no folder"

  ```sh
  control-mobile launch --device <class> --no-inbox
  control-mobile wait --role staticText --name "Inbox zero"
  control-mobile wait --role button --name "Choose folder" --gone --timeout 500
  test -d "$FOLDER" && test -z "$(ls -A "$FOLDER")"
  ```

- `files-first-write` — the first task writes `Inbox.md` with the 17 bytes the desktop app writes into an empty folder, and no other file. Covered by: mobile-app.test.mjs "the add button opens the form in a bottom sheet, and Add task writes the task". After `files-first-launch`:

  ```sh
  control-mobile tap --role button --contains "New task"
  control-mobile wait --role textField --name "Task"
  control-mobile type "Buy stamps"
  control-mobile press Enter
  control-mobile wait --role switch --name "Complete: Buy stamps"
  control-mobile file | cmp - <(printf -- '- [ ] Buy stamps\n') && [ "$(ls -A "$FOLDER")" = Inbox.md ]
  ```

- `files-kept` — the tasks are there after the app is closed and opened again. No test: after `files-first-write`, `control-mobile relaunch`, `control-mobile wait --role switch --name "Complete: Buy stamps"` and the same `cmp`.
- `files-reread` — on a return to the front the app shows what the three files hold, the first return after a start included, and writes nothing. Covered by: mobile-app.test.mjs "coming back to the app shows what the files hold now"; mobile-app.test.mjs "when iOS puts the app's window back in front after it lost focus"

  ```sh
  control-mobile background
  printf -- '- [ ] Added while away\n' >> "$FOLDER/Inbox.md"
  printf -- "- [ ] Planned elsewhere when:$D\n" > "$FOLDER/Tasks.md"
  control-mobile foreground
  control-mobile wait --role switch --name "Complete: Added while away"
  control-mobile tap --role button --contains "Today"
  control-mobile wait --role switch --name "Complete: Planned elsewhere"
  control-mobile file --tasks | cmp - <(printf -- "- [ ] Planned elsewhere when:$D\n")
  ```

- `files-first-touch` — the first touch after a start reads no file, so the tap acts on the row drawn under the finger; a file changed from outside before that touch keeps its other lines. Covered by: `cargo test` in apps/mobile/src-tauri "the_window_becoming_key_at_launch_and_at_the_first_touch_rereads_nothing"; mobile-app.test.mjs "when iOS puts the app's window back in front after it lost focus". Launch on the baseline folder, then:

  ```sh
  control-mobile relaunch
  control-mobile wait --role switch --name "Complete: Buy milk"
  printf -- "# Inbox\n\n- [ ] New one\n- [ ] New two\n- [ ] Buy milk\n- [ ] Call mum\n" > "$FOLDER/Inbox.md"
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile wait --role button --name "Undo"
  control-mobile file | cmp - <(printf -- "# Inbox\n\n- [ ] New one\n- [ ] New two\n- [x] Buy milk done:$D\n- [ ] Call mum\n")
  ```

- `files-reread-under-finger` — a tap whose row a reread draws again with another task ticks the task the finger went down on, or writes nothing; never the task drawn under the finger after the reread. Covered by: mobile-app.test.mjs "a tap on ${device} that lands after a reread drew other rows under the finger ticks the task the finger went down on"; mobile-app.test.mjs "a tap that lands after a reread took away the task the finger went down on writes nothing". On iOS only a return rereads, so no tap meets it in the simulator: `files-first-touch` is the simulator recipe.
- `files-read-only` — a read-only or locked task file is left as it is; the edit is refused with `<file> is read-only or locked, so Plaintask will not change it.`, the one toast after a tick or a delete, with its text whole and no `Undo`; a refused delete in a folder with no `Trash.md` leaves none. Covered by: mobile-app.test.mjs "a ${edit} on ${device} that a read-only file refuses says why in a toast whose text is whole"; `cargo test` "a_read_only_file_is_refused_by_name_and_keeps_its_bytes_and_its_mode"; `cargo test` "a_write_says_whether_it_made_the_file_and_a_removed_file_reads_as_empty"; folder.test.ts "a delete whose second write fails removes the Trash.md its first write made"

  ```sh
  chmod 444 "$FOLDER/Inbox.md"
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile wait --role staticText --name "Inbox.md is read-only or locked, so Plaintask will not change it."
  control-mobile snapshot | grep -c -e 'Completed:' -e 'button "Undo"'   # prints 0
  cmp "$FOLDER/Inbox.md" .verify/mobile/Inbox.md
  rm -f "$FOLDER/Trash.md"
  control-mobile tap --role button --name "Move to Trash: Call mum"
  control-mobile wait --role staticText --name "Inbox.md is read-only or locked, so Plaintask will not change it."
  ls "$FOLDER"   # Inbox.md and Tasks.md only
  chmod 644 "$FOLDER/Inbox.md"
  ```

- `files-folder-deleted` — the folder deleted while the app runs: `Your task folder cannot be found` with no button and no row, no toast that says a tick or a delete worked, nothing written and the folder not made again, on a return too; the next launch makes it again, empty. Covered by: mobile-app.test.mjs "a ${edit} on ${device} after its task folder is deleted shows that the folder cannot be found"; `cargo test` "a_task_folder_deleted_while_the_app_runs_reads_as_gone_and_is_not_made_again_until_the_next_launch". Launch on the baseline folder, then:

  ```sh
  rm -rf "$FOLDER"
  control-mobile tap --role switch --name "Complete: Buy milk"
  control-mobile snapshot | grep -e 'cannot be found' -e 'Completed:' -e 'switch "Complete'   # the notice and its toast only
  control-mobile background && control-mobile foreground
  control-mobile wait --role staticText --name "Your task folder cannot be found"
  test ! -e "$FOLDER"
  control-mobile relaunch
  control-mobile wait --role staticText --name "Inbox zero"
  test -d "$FOLDER" && test -z "$(ls -A "$FOLDER")"
  ```

- `files-to-desktop` — a folder the app wrote lists the same tasks in the same lists in `plaintask view` and in the desktop page. No test: on `--device ipad`, `launch --no-inbox --tasks <file>` with `- [ ] Book the hotel when:2027-01-04` and `- [ ] Sort the shed` (the app has no control that puts a task in Upcoming or Anytime); add five tasks with `New task`, `type` and `press Enter`; tick one with a tap; then with the simulator tool (see "Keys with no field focused" in `verify-mobile`) `text` `j` to focus a row, `text` `t` to plan it for today, `text` `r` and `control-mobile tap --role button --name "weekly"` and `--name "OK"` to make one repeat, and `press_key` `delete` on another. Copy the folder (`cp -R "$FOLDER" <copy>`). For each list compare the titles of the app's `switch "Complete: <title>"` lines (in Trash `button "Restore: <title>"`) with `plaintask view <view> --folder <copy> --json`, run with `HOME` and `XDG_CONFIG_HOME` in a scratch folder as `tests/cli.test.mjs` does, and with `control-desktop launch --inbox <copy>/Inbox.md --tasks <copy>/Tasks.md --trash <copy>/Trash.md`, `click --selector '[data-view="<list>"]'` and `snapshot`; then `cmp` the desktop page's three files with the copy.
- `files-from-desktop` — a folder the `plaintask` command wrote shows the same tasks in the same lists in the app, and the app leaves its bytes as they were. No test: write a folder with `plaintask capture`, `plan`, `due`, `when`, `repeat`, `delete` and `done` (a task in each list, one repeating, one with a tag and a due date), `control-mobile launch --device <class> --inbox <folder>/Inbox.md --tasks <folder>/Tasks.md --trash <folder>/Trash.md`, compare each list with `plaintask view <view> --json` as in `files-to-desktop`, then `control-mobile file | cmp - <folder>/Inbox.md` and the same with `--tasks` and `--trash`.
- `files-no-container` — when iOS gives the app no place for its files, the app says so with the desktop's `Could not open your task folder`, offers no button and reads and writes nothing. Covered by: mobile-app.test.mjs "${device} says why when the place for its files cannot be opened"; `cargo test` "no_shared_container_is_an_error_that_names_the_group_and_no_other_folder_is_used". The simulator always gives the app its container.
- `files-no-network` — the app makes no network request. Covered by: mobile-app.test.mjs "the app can reach nothing over the network"

## Gotchas

- `launch` deletes the simulator's task folder and writes a new one, so two runs on one simulator share it: run one at a time. `launch --no-inbox` with `--tasks` or `--trash` is not a first launch.
- A file changed from the shell while the app is on screen shows only after `background` and `foreground`, or `relaunch`. Nothing on a device writes the three files while the app is on screen.
- The return is taken from iOS (the window's focus), not from the page's `visibilitychange`: on the iPad the first return after a start, 1.6 to 3.1 s after Home, gave the page no `visibilitychange` event.
- `foreground` exits 1 when the app is not running: `relaunch`. `background` exits 1 when the iPad's window is not full width: `control-mobile window --min 900 --max 1100`.
- With the simulator tool's keys, call `set_keyboard` with `hide` again after a `control-mobile snapshot` too: the first `t` sent after a snapshot changed nothing on both classes, and the same key after `set_keyboard` acted.
- In the phone layout at 402 points the Repeat form's `OK` is past the right edge of the screen, so `files-to-desktop` makes a task repeat on the iPad only.
- A message about a failed save is a toast at the bottom: the open new-task sheet covers it in the phone layout, and the on-screen keyboard in both. The file is still left as it is.
- The copy made with `cp -R` is a copy: to send files to the app, write them into `$FOLDER` while the app is in the background.
- A device needs a development team and a provisioning profile that lists the App Group; no device build has been made.
