# Plaintask mobile feature map

This directory lists the user-facing features of the Plaintask iPhone and iPad app (`apps/mobile`) that have a recipe. People read it to learn what the app does on a phone and on a tablet. Coding agents read it before they drive the app: each feature file is the recipe for reaching, driving and proving one feature. Read this index first, then open the matching feature file.

The app mounts the desktop app's page. What a feature does, its sub-features and its edge cases are in the desktop feature file of the same name, one folder up. A file here holds what differs on touch and the recipes proved on the mobile tiers.

## The app in one screen

The page has two layouts and picks one by the window's width.

### Phone layout: a window under 600 points wide

An iPhone, a closed iPhone Duo, and an iPad window dragged under 600 points.

| Region | Holds |
| --- | --- |
| Large title (top) | The heading `Inbox`, `Today`, `Upcoming`, `Browse`, `Anytime` or `Trash`. Over `Anytime` and `Trash`, the button `Back to Browse`. In Trash, the button `Empty Trash` under the title while Trash holds a task; a tap turns it into the question `Delete <n> tasks forever?` with the buttons `Cancel` and `Delete forever`. |
| List (middle) | The task rows, the list's empty state, or a notice with one button. Each row is 48 points tall and has a checkbox named `Complete: <title>` and the title, which is a button named by the title. A tap on the title opens the task's card in the row's place: see [Open a task's card](./task-card.md). A Trash row has the button `Restore: <title>` in place of the checkbox, and its title is text: it has no card. |
| Card (in the list, one at a time) | The checkbox, the title in a field named `Rename: <title>`, the task's tags and dates, and the buttons `Today: <title>`, `Repeat: <title>` and `Move to Trash: <title>`. |
| Browse screen | Two items: `Anytime` and `Trash`. |
| + button (bottom right, over the tab bar) | The button `New task`. It is not there in Browse and Trash. |
| New-task sheet (bottom, above the on-screen keyboard) | Closed until `New task` is tapped. A field labelled `Task` with the placeholder `e.g. Call the tiler`, and the buttons `Cancel` and `Add task`. |
| Tab bar (bottom) | A navigation region named `Tabs` with four tabs: `Inbox`, `Today`, `Upcoming` and `Browse`. `Inbox` and `Today` carry the count of their open tasks, blank at zero, and the count ends the tab's name: `Inbox 3`, `Today 1`, or `Today` at zero. |
| Toasts (above the tab bar) | Messages that stay for 5 s each. `Completed: <title>`, `Moved to Trash: <title>`, `Moved to Today: <title>`, `Moved to Anytime: <title>`, `Plan removed: <title>`, `Planned for today: <title>`, `Repeats <rule>: <title>` and `Stopped repeating: <title>` have the button `Undo`. |
| Repeat dialog (over the list) | Opened by `Repeat: <title>` in a card. Its heading is the task's title. See [Repeat a task](./repeat-task.md). |

### Sidebar layout: a window 600 points wide or more

A full-screen iPad and an open iPhone Duo. It is the desktop window: see "The app in one screen" in [the desktop index](../README.md). These differ:

| Region | Differs from the desktop window |
| --- | --- |
| Top strip | The status bar. No traffic lights and no window drag. |
| Sidebar | The same five items and counts. |
| Rows | 48 points tall. The title is a button that opens the task's card, as in the phone layout, and the row has no `Move to Trash` button: that is in the card. |
| Dock icon | None. The app sets no badge. |
| About and Settings windows | None. The task folder's path shows nowhere. |
| Update offer | None. |

## Tiers

The harness is the `verify-mobile` skill (`.claude/skills/verify-mobile/SKILL.md`). Load it before you drive anything.

| Tier | What runs | Driven by | Proves |
| --- | --- | --- | --- |
| Page | The built page in headless Chrome with a touch screen, on a task folder under `.verify/<id>/` | `control-desktop` with `launch --app mobile`, and `inspect-ui-pixels` | The page's layout, tokens and writes, at a size, safe-area insets, a text size and a theme |
| Simulator | The built app in the iOS Simulator, on a task folder under `.verify/<id>/` | `control-mobile` | The app in WKWebView with real touches, the on-screen keyboard and the Rust file layer |

In every feature file, `control-mobile <command>` stands for this, run from the repo root:

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs <command> --run <id>
```

and `control-desktop <command>` for `.claude/skills/verify-desktop/scripts/control-desktop.mjs <command> --run <id>`. `<id>` names one run. The feature files leave `--run <id>` out.

A recipe is proved per device class: `iphone` (iPhone 18 Pro, phone layout) and `ipad` (an iPad Pro in the sidebar layout: the 13-inch the harness creates, or the 11-inch). Each proved bullet names the class, the date, the device and window it ran on, and what each command printed. A bullet proved on one class says nothing about the other.

## Baseline folder

Every recipe starts from this folder unless its preconditions say otherwise. Write it once a day, since two lines hold today's and tomorrow's date:

```sh
mkdir -p .verify/mobile
D="$(date +%F)"; T="$(date -v+1d +%F)"
printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a subtask the app leaves alone\n- [x] Done already\n- [ ] Water plants\n' > .verify/mobile/Inbox.md
printf -- "- [ ] Pay rent when:$D\n- [ ] Book flights when:$T\n- [ ] Paint the fence\n" > .verify/mobile/Tasks.md
printf -- "# Trash\n\n- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n- [ ] Old rope from:Tasks.md deleted:2026-11-30 ^ghi789\n" > .verify/mobile/Trash.md
```

Launch a run on it:

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs launch --device iphone --inbox .verify/mobile/Inbox.md --tasks .verify/mobile/Tasks.md --trash .verify/mobile/Trash.md --run <id>
```

- `Inbox.md` is the desktop map's baseline file, 116 bytes. Inbox shows three rows in this order: `Buy milk`, `Call mum`, `Water plants`.
- Today shows `Pay rent`, Upcoming `Book flights`, Anytime `Paint the fence`.
- Trash shows `Rake the leaves` and `Old rope` under one day heading.
- The sidebar, and the tab bar of the phone layout, read `Inbox 3` and `Today 1`. After a `press` with Command on the simulator tier the counts can be gone from the names: see Gotchas in [Hardware keyboard](./hardware-keyboard.md).
- `launch` exits 0 and its last line starts with `ready:`. Then run `control-mobile doctor`. It ends with `healthy`.
- A phone-layout run that types needs the on-screen keyboard shown. A newly created simulator shows it: see "The on-screen keyboard" in `verify-mobile`.
- Give each agent its own run ids and its own simulator prefix (`VERIFY_SIM_PREFIX`). One simulator takes one run at a time.
- Run `control-mobile cleanup` for every run you launched, a failed one included.

## Stable handles

Target a control by its role and name. The simulator tier reads the names VoiceOver reads.

| Thing | Simulator tier (`control-mobile`) | Page tier (`control-desktop`) |
| --- | --- | --- |
| Tab (phone layout) | `--role button --contains "Inbox"`, `--contains "Today"`: the name ends with the count, as in `Inbox 3`. `--name "Upcoming"`, `"Browse"` | `--role button --name "Inbox 3"` and so on |
| Browse item (phone layout) | `--role button --name "Anytime"`, `"Trash"` | The same |
| Back from Anytime or Trash (phone layout) | `--role button --name "Back to Browse"` | The same |
| + button (phone layout) | `--role button --name "New task"` | The same |
| Sidebar item (sidebar layout) | `--role button --contains "Inbox"`, `--contains "Today"`, `--name "Upcoming"`, `"Anytime"`, `"Trash"` | `--role button --name "Inbox 3"` and so on |
| New task in the header (sidebar layout) | `--role button --name "New task N"` | The same |
| New-task field | `--role textField --name "Task"` | `--role textbox --name "Task"` |
| Add, Cancel | `--role button --name "Add task"`, `"Cancel"` | The same |
| A key of the on-screen keyboard | `--role key --name "Q"`, `--role button --name "return"` | None: Chrome has no on-screen keyboard |
| Row checkbox | `--role switch --name "Complete: <title>"`, value `0` or `1` | `--role checkbox --name "Complete: <title>"` |
| Row title, which opens the card | `--role button --name "<title>"` | The same; its `aria-expanded` is `false` |
| Card title field | `--role textView --name "Rename: <title>"`; its value is the title, then the tags | `--role textbox --name "Rename: <title>"` |
| Card Today button | `--role switch --name "Today: <title>"`, value `1` while the task is planned for today | `--role button --name "Today: <title>"`, with `aria-pressed` |
| Card Repeat button | `--role button --name "Repeat: <title>"` | The same |
| Card Move to Trash button | `--role button --name "Move to Trash: <title>"` | The same |
| Repeat dialog: the menus | `--role other --name "Repeat" --nth 2`, `--role other --name "Ends" --nth 2`: the first match is the label. An open menu's items are buttons: `"daily"`, `"on date"`, `"after"`, `"never"` | `--role combobox --name "Repeat"`, `"Ends"` |
| Repeat dialog: the rest | `--role any --name "Last day"`, `--role textField --name "Times"`, `--role button --name "OK"`, `"Cancel"`, `"Don't repeat"` | The same names |
| Trash row title | `--role staticText --name "<title>"` | `--text "<title>"` |
| Restore on a Trash row | `--role button --name "Restore: <title>"` | The same |
| Undo in a toast | `--role button --name "Undo"`, tapped with `tap --quick` | `--role button --name "Undo"` |
| List heading | `--role staticText --name "Inbox"` and so on | `--role heading --name "Inbox"` |
| Empty state | `--role staticText --name "Trash is empty"` and so on | `--text "Trash is empty"` |
| Empty Trash | `--role button --name "Empty Trash"`, `--role staticText --name "Delete <n> tasks forever?"`, `--role button --name "Delete forever"` | The same, with `--text` for the question |

The page tier also takes the desktop map's data attributes (`[data-list]`, `li[data-row]`, `[data-toasts]`); the simulator tier does not see them.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on what the feature does on touch. It then uses exactly five H2 sections in this order.

1. `Use cases` gives one to three lines on who uses the feature and why.
2. `Sub-features` lists short kebab-case IDs with one line for each behaviour the file has a recipe for. An ID the desktop file of the same name uses means the same behaviour.
3. `How to get to it (user POV)` lists every entry point per layout: tap, and key on a hardware keyboard.
4. `Driving it on the mobile tiers` starts with `Preconditions:` and then has one labelled bullet per sub-feature. Each bullet gives the user action, the observable result, what the three files must hold afterwards, the handle to target and the commands to run. After the bullets come the proofs, one block per device class: `Proved on <class>, <date>:` with what each command printed, per sub-feature; and `Failing on <class>, <date>:` with the command that failed, its output and the cause as far as it is known. A sub-feature with no simulator proof has `Page tier only:` with the `control-desktop` commands, what they printed and what the check does not show, or `Command: TBD` where no pass has proved a command.
5. `Gotchas` lists mistakes that waste or invalidate a run.

Keep implementation details out of the map. Name only user paths, handles, required state, commands and observable proof.

## Proof rules

- Capture the user action and the resulting state. A final screen alone is not proof.
- After every step that can write, compare `Inbox.md`, `Tasks.md` and `Trash.md` on the Mac's disk byte for byte with the expected text: `control-mobile file | cmp - <file>`, with `--tasks` or `--trash` for the other two. `cmp` prints nothing and exits 0 on a match.
- A task that is deleted or moved gets a random id, ` ^` and six characters, and Undo keeps it. Compare with the id stripped: `control-mobile file | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <file>`.
- A step that must not write is proved by the three files being byte for byte what they were.
- The exit status of `control-mobile file | cmp` is `cmp`'s. An absent file prints nothing, so `cmp - /dev/null` exits 0 for an absent file as for an empty one. Prove absence with `control-mobile file` alone: it exits 3.
- `control-mobile wait --gone` exits 0 for a name that was never on the screen, a misspelled one included. Use it only on a target an earlier `wait` or `tap` found, with the name copied from that command.
- `tap` fails at once when its target is not on screen: run `control-mobile wait <target>` after each step that changes the screen. A ticked row stays for about 1 s and a toast for about 5 s.
- Tap `Undo` with `control-mobile tap --role button --name "Undo" --quick`, as the next command after the tap that shows the toast. It exits 0 only when the button went and a file was written after the touch. A tap that comes after the toast has gone exits 1 or 2. That is a miss by the harness: run `cleanup`, `launch` and the recipe again, and report the miss. It is a fault of Undo only when the command prints `did not land` and the second time in that line is under 4500 ms. "Timing" in `verify-mobile` has the rule.
- On the page tier `control-desktop click` on `Undo` makes no such check: a click that comes after the toast's 5 s can print `tapped button "Undo"` and undo nothing. Compare the file after it, and read the times of the two clicks' lines in the transcript before you call Undo broken.
- Save proof with `control-mobile snapshot --save <name>` (state lines and the accessibility tree), `control-mobile screenshot <name>`, `control-mobile audit --save <name>` and `control-mobile file --save <name>`. They go to `.verify/<id>/evidence/` with `transcript.log`. An existing evidence file is never overwritten.
- State the tier and the device class of each proof. A page-tier proof says the page is right in Chrome: it does not show WKWebView, the on-screen keyboard or the Rust file layer.
- A step that fails is reported as failed, with the command and its output. Do not change the step until it passes. A bullet marked `Failing` stays in the file until a pass proves it.
- A proof through one entry point does not cover another. A tap does not prove a key.

## Features

- [View the lists](./view-lists.md) covers Inbox, Today, Upcoming, Anytime and Trash in both layouts.
- [Add a task](./add-task.md) covers the + button, the sheet and the header button.
- [Complete a task and Undo](./complete-task.md) covers a tap on the checkbox and Undo.
- [Open a task's card](./task-card.md) covers a tap on a row's title, the card's controls, closing it and one card at a time.
- [Rename a task](./rename-task.md) covers the card's title field: Return, Escape, a tap outside, and a tag added and removed.
- [Plan a task for today](./view-today.md) covers the card's `Today` button in Inbox and in Today, and the counts on the tabs and the sidebar.
- [Repeat a task](./repeat-task.md) covers the card's `Repeat` button and the dialog: a schedule, an end on a day and after a number of times, no end, `Don't repeat`, the row's label and a tick.
- [Delete a task and Undo](./delete-task.md) covers the card's Move to Trash button and Undo.
- [View Trash, restore and empty it](./view-trash.md) covers Restore and Empty Trash.
- [Hardware keyboard](./hardware-keyboard.md) covers the keys of a keyboard attached to an iPad: the new-task key, the row keys, Command with a number, the shortcuts list and Escape. The keys of the new-task field are proved with `control-mobile`: typing, Return, Backspace, the Left arrow, Escape and Command with a number. `control-mobile` sends no key while no text field has the keyboard. The new-task key, the shortcuts list and the row keys are proved on the iPad simulator with the simulator tool's `text` and `press_key`, after one touch in the app and the tool's `set_keyboard` with `hide`; each has a page-tier check too. Command with a number while no field has the keyboard has a page-tier check only: neither tool can send it.

## Not mapped

These work in the app and have no recipe here yet. The desktop file of the same name describes each.

- Rotation, the iPad's narrow windows, the iPhone Duo's two screens, Dynamic Type sizes and dark appearance as recipes. `verify-mobile` has the commands for each.
- Choosing the task folder. The app on `main` asks for a folder with the Files picker the first time it opens. That picker is going away: the three files will live on the device in the app's own storage, in the desktop app's layout and format. The `storage` part of issue #95 removes the picker. Until then every recipe starts with the folder chosen by `launch`, and no recipe drives the picker.
