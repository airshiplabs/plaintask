# Plaintask mobile feature map

One file per feature of the iPhone and iPad app (`apps/mobile`) that differs on touch or has been driven on a simulator. Load the `verify-mobile` skill (`.claude/skills/verify-mobile/SKILL.md`) before you drive anything; this file holds only what the skill does not.

The app mounts the desktop app's page and keeps `Inbox.md`, `Tasks.md` and `Trash.md` on the device, in the desktop app's layout and format. It has no folder to choose: it never asks for one, and no notice has a `Choose folder` or `Choose another folder` button. What a feature does is in the desktop file of the same name one folder up. A window under 600 points wide (an iPhone, a closed iPhone Duo, a narrow iPad window) gets the phone layout: a large title; a tab bar named `Tabs` with `Inbox`, `Today`, `Upcoming` and `Browse`; Browse lists `Anytime` and `Trash`, each with `Back to Browse`; the + button `New task` over the tab bar, except in Browse and Trash, opens a bottom sheet with the field `Task`, `Cancel` and `Add task`. A wider window (a full-screen iPad, an open Duo) gets the desktop window with its sidebar, without the traffic lights, the Dock badge, About, Settings or the update offer. Rows are at least 48 points tall and `Move to Trash: <title>` always shows.

Files follow "Shape of a feature file" in [the desktop index](../README.md). No test under `tests/` runs the app on a simulator, so a sub-feature driven there has its simulator recipe under its line: issue #95 takes it as the proof on iPhone and iPad. `Covered by` names the page test that proves the same behaviour in Chrome.

## Features

- [Files on the device](./on-device-files.md): the first launch, where the three files are, rereading them on return to the app, and moving a task folder between the device and the desktop app or `plaintask`.
- [View the views](./view-lists.md): Inbox, Today, Upcoming, Anytime and Trash in both layouts.
- [Add a task](./add-task.md): the + button, the sheet, the header button.
- [Complete a task and Undo](./complete-task.md): a tap on the checkbox, Undo.
- [Open a task's card](./task-card.md): a tap on a task, the title field, the day pickers, the × on a chip, Repeat, the size of the card's controls.
- [Delete a task and Undo](./delete-task.md): a swipe left on a row, the card's Move to Trash button, Undo.
- [View Trash, restore and empty it](./view-trash.md): Restore, Empty Trash.
- [Turn, fold or resize: the layout switch](./layout-switch.md): what stays when the width crosses 600 points.
- [Hardware keyboard](./hardware-keyboard.md): the keys of a keyboard attached to an iPad.
- [Text size](./text-size.md): the iOS text size setting from `extra-small` to `accessibility-extra-extra-extra-large`, a change while the app is in front, what wraps.
- [Accessibility tree](./accessibility.md): each control's role and name, the selected tab, Apple's accessibility audit, VoiceOver.
- [iPad window sizes](./ipad-windows.md): every window from 375 x 486 to the whole screen, the Repeat sheet in a short or narrow window, toasts and dialogs inside the safe area.
- [Widgets](./widgets.md): the Inbox and Today counts on the home screen and the lock screen, a tap that opens the view.
- [Share sheet](./share-sheet.md): shared text or a link becomes an Inbox task.
- [Apple Watch](./watch.md): the Inbox and Today on the watch, a tick, a new task, the Today complication.
- [Apple Vision Pro](./vision-pro.md): the iPad app as a compatible app.

## Driving conventions

`control-mobile <command>` stands for `.claude/skills/verify-mobile/scripts/control-mobile.mjs <command> --run <id>`, and `control-desktop <command>` for `.claude/skills/verify-desktop/scripts/control-desktop.mjs <command> --run <id>`, from the repo root.

- The baseline folder. Write it on the day of the run, since two lines hold today's and tomorrow's dates, then launch on it and run `control-mobile doctor`:

  ```sh
  mkdir -p .verify/mobile
  D="$(date +%F)"; T="$(date -v+1d +%F)"
  printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a checklist item the app leaves alone\n- [x] Done already\n- [ ] Water plants\n' > .verify/mobile/Inbox.md
  printf -- "- [ ] Pay rent when:$D\n- [ ] Book flights when:$T\n- [ ] Paint the fence\n" > .verify/mobile/Tasks.md
  printf -- "# Trash\n\n- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n- [ ] Old rope from:Tasks.md deleted:2026-11-30 ^ghi789\n" > .verify/mobile/Trash.md
  control-mobile launch --device iphone --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md
  ```

  `launch` installs the app anew and copies the three files into its task folder in the simulator. Inbox then shows `Buy milk`, `Call mum`, `Water plants`; Today `Pay rent`; Upcoming `Book flights`; Anytime `Paint the fence`; Trash `Rake the leaves` and `Old rope` under one day heading.
- Run each recipe on a new launch with `--device iphone` and with `--device ipad`, unless its file names one class. A pass on one class says nothing about the other. State the tier and the class of each proof.
- A recipe passes when every command in it exits 0. `$D` is `date +%F`. Compare every file a step can write; a step that must not write leaves all three byte for byte the baseline.
- A deleted or moved task gets an id, ` ^` and six characters, and Undo keeps it: compare with it stripped, `sed -E 's/ \^[a-z0-9]{6}$//'`.
- Tap `Undo` with `tap --quick`, as the next command after the tap that shows the toast. Two toasts make `Undo` match twice: add `--nth`, or wait for the first to go.
- Handles, as the simulator reads them: tabs, Browse items, `Back to Browse`, `New task` (phone) and `New task N` (sidebar), `Add task`, `Cancel`, `Restore: <title>`, `Undo`, `Empty Trash`, `Delete forever` are `--role button --name`. Sidebar items and phone tabs `Inbox` and `Today` end with their counts (`Inbox 3`): use `--contains`. In a task's card the title field is `--role textField --name "Rename: <title>"`; chips (`When: <words>`, `Repeat: <words>`, the due words), their × (`Remove plan`, `Remove due day`, `Stop repeating`) and icons (`When`, `Due day`, `Repeat`, `Move to Trash`) are `--role button --name`; the picker's `Today` is a `switch`. The checkbox is `--role switch --name "Complete: <title>"` with value `0` or `1`; wait for it rather than the title, which is a `staticText` too. The field is `--role textField --name "Task"`; headings, empty states and the Empty Trash question are `--role staticText`; on-screen keys are `--role key --name "Q"` and `--role button --name "return"`.
- On the page tier (`control-desktop launch --app mobile`) the switch is a `checkbox`, a phone tab a `tab`, the field a `textbox`, a `staticText` is `--text`, a sidebar item's name is its whole name (`Inbox 3`), and the desktop map's data attributes work.

## Not mapped

- Dark appearance: `control-mobile help` and `verify-mobile` have the commands; no recipe. Rotation and the iPhone Duo are in [the layout switch](./layout-switch.md), the iPad's window sizes in [iPad window sizes](./ipad-windows.md).

## Not on iOS

- Choosing the task folder, seeing which folder is in use, and sharing a folder with `plaintask`: [Choose the task folder](../choose-task-folder.md) and [Link the command line](../link-cli.md). The app keeps its files in one place on the device and iOS has no command line.
