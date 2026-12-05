---
name: verify-mobile
description: Launch the Plaintask iPhone and iPad app (apps/mobile) in the iOS Simulator on a disposable task folder, drive it with real touches and hardware keys, and capture proof - accessibility tree, Apple's accessibility audit, screenshot and the bytes of Inbox.md, Tasks.md and Trash.md. Load this skill before you prove that a mobile app feature works, reproduce a mobile app bug, or write or run a recipe in docs/feature-map/mobile. For layout, tokens and pixels of the mobile page in Chrome, it sends you to verify-desktop's `--app mobile` and inspect-ui-pixels.
---

# Verify the mobile app

The mobile app is the desktop app's page in a WKWebView, with a phone shell under 600 points wide, on a Rust layer that reads and writes three files in a task folder. This skill drives the built app in the iOS Simulator with a scripted helper. Each command of the helper is one shell command, so a proof is a list of commands and their output.

There are two tiers. Use the page tier for every check it covers: it starts in seconds and it measures to the pixel.

| Tier | Runs | Drives it | Use it for |
| --- | --- | --- | --- |
| Page | The built page (`apps/mobile/dist`) in headless Chrome with a touch screen, at a size, safe-area insets, an iOS text size and a colour scheme you give. The Rust commands are answered from a real folder under `.verify/` | `verify-desktop`'s `control-desktop.mjs launch --app mobile`, then `inspect-ui-pixels` | Layout at a width, the phone shell, tokens, touch-target sizes, pixels, the bytes the page writes |
| Simulator | The built `Plaintask.app` in the iOS Simulator, on a task folder under `.verify/` on the Mac | `scripts/control-mobile.mjs` in this skill | WKWebView, real touches, the on-screen keyboard, hardware keys, rotation, Dynamic Type, the iPad's window size, VoiceOver's names, the Rust file layer |

Per-feature recipes are in `docs/feature-map/mobile/`. Read `docs/feature-map/mobile/README.md` first; it is the index. This skill is the reference for the commands those recipes use.

Run every command from the repo root. Needs, once per Mac: the setup in `apps/mobile/README.md` (Xcode, an iOS 17 or later simulator runtime, `rustup` with the two iOS targets), `brew install xcodegen`, and `pnpm install --frozen-lockfile`.

## Page tier

```sh
.claude/skills/verify-desktop/scripts/control-desktop.mjs launch --app mobile --run <id>
```

`verify-desktop`'s section "The mobile app's page" has the flags and what the stand-in answers. `inspect-ui-pixels` captures and audits such a run as it does a desktop one, and also checks the inset, size and breakpoint tokens. The rest of this file is the simulator tier.

## Simulators

The helper names its simulators `<prefix>-<class>` and touches no other. The prefix is `$VERIFY_SIM_PREFIX`, or `plaintask-verify`.

| Class | Device type | The page shows |
| --- | --- | --- |
| `iphone` | iPhone 18 Pro, 402 x 874 points | The phone shell |
| `duo` | iPhone Duo: 466 x 678 points closed, 951 x 669 open | The phone shell closed, the sidebar open |
| `ipad` | iPad Pro 13-inch (M5), 1032 x 1376 points | The sidebar; the phone shell in a window under 600 points wide |

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs simulator <class>
```

It reuses the simulator with that name, or creates it on the newest installed runtime that has the device type, then boots it and waits until it has booted. `launch` does the same, so this command is for booting ahead of time. A first boot took 37 to 64 s and a later boot 8 to 78 s. A `launch` that also created and booted the simulator took 3 min 6 s for `ipad`, 3 min 55 s and 5 min 10 s for `iphone`, and 5 min 51 s for `duo`. Keep at most two booted.

`control-mobile.mjs delete-simulators` deletes the three simulators with the prefix. Run it when the work is done.

## Launch

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs launch --device <class> --run <id>
```

`<id>` names the run: 1 to 40 letters, digits, `-` or `_`. Every later command takes the same `--run <id>`. Without `--run`, the id is `$VERIFY_RUN`, or `default`.

`launch` does this, in order:

1. Creates or reuses the simulator of that class and boots it. It refuses when another live run drives that simulator.
2. Builds the app for the simulator (`pnpm --filter @plaintask/mobile tauri ios build --target aarch64-sim --debug`) when no build exists or a source file is newer than the last build. A source file is a file under the app's source folders that git does not ignore, so the files the build itself writes there (`Package.resolved`, `.tauri/`) do not count: on a clean checkout `control-mobile.mjs build` printed `app: built in 44 s`, and the next `build` printed `app: current`. 24 to 44 s with a warm Rust cache; the same build takes 2 to 5 min in CI, from nothing. Set `CARGO_TARGET_DIR` to share one Rust build folder between worktrees.
3. Builds the driver when its sources changed: `xcodegen` makes an Xcode project from `scripts/driver/project.yml` under `.verify/.mobile-driver/`, and `xcodebuild build-for-testing` builds it: 96 s the first time, 13 to 16 s after an edit. The app's own Xcode project is not touched.
4. Creates the task folder `.verify/<id>/scratch/Tasks` on the Mac and writes the seed `Inbox.md` into it.
5. Removes the app from the simulator and installs the new build, so the app starts with no remembered folder. Sets the appearance, the text size and a fixed status bar (9:41, full battery). Marks the keyboard's slide-to-type introduction as seen (`DidShowContinuousPathIntroduction` in the simulator's `com.apple.keyboard.preferences`), so it does not cover the keys the first time the keyboard shows.
6. Starts the driver: one `xcodebuild test-without-building` process that stays alive for the run and takes one step at a time.
7. Launches the app with the launch argument `-taskFolderBookmark <bookmark>`, which the app reads as its remembered folder, and waits until the page has drawn a button.

The run is ready when `launch` prints `ready: the app launched and its page drew` and exits 0. On a failure it prints the reason, copies the driver's log to `evidence/launch-failed-<time>.xcodebuild.log`, removes what it started, and exits 1. `launch` took 34 to 84 s on a booted simulator with the app and the driver built. It waits 240 s for the app and every other step waits 90 s for the driver. On a Mac that is busy with other simulators both can be too short: set `VERIFY_LAUNCH_WAIT` and `VERIFY_STEP_WAIT` to longer times in ms. With seven other simulators running, one `launch` took 19 min. These `launch` failures were each seen once or twice on 2026-12-03, and the next `launch` passed. `launch` removes what it started, so run `launch` again:

- `the driver has stopped`, after 174 s, while a second simulator booted.
- `Timed out waiting for AX loaded notification`, right after a simulator was shut down and booted again.
- `Test crashed with signal abrt while preparing to run tests`, after 5 min 45 s, on a simulator `launch` had just created. The next `launch` took 55 s.
- `Lost pending connection to the test runner after launch`, right after another run's `cleanup`.

The seed `Inbox.md` is the 68 bytes `verify-desktop` uses. The recipes in `docs/feature-map/mobile` launch on their own three files.

| Launch flag | Effect |
| --- | --- |
| `--device iphone\|duo\|ipad` | The simulator class. Required |
| `--inbox <file>` | Use this file's bytes as `Inbox.md` in place of the seed |
| `--tasks <file>` | Use this file's bytes as `Tasks.md`. Without it the task folder has no `Tasks.md` |
| `--trash <file>` | Use this file's bytes as `Trash.md`. Without it the task folder has no `Trash.md` |
| `--no-inbox` | The task folder has no `Inbox.md` |
| `--no-folder` | No folder is chosen: the app shows its folder request. The task folder still exists |
| `--text-size <size>` | The Dynamic Type size. Default `large`, the iOS default |
| `--theme light\|dark` | The appearance. Default `light` |

The task folder is on the Mac's disk, so `Inbox.md`, `Tasks.md` and `Trash.md` are read with `file` or any shell command. The launch argument works in the simulator only: a simulator app can open any Mac folder, a device cannot.

`launch` refuses a run id that already has scratch state. Run `cleanup` for that id first, or use another id.

## Doctor

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs doctor --run <id>
```

It changes nothing but the transcript, which gets one line. Run it first whenever a command fails in a way you did not expect. It exits 0 and ends with `healthy`, or exits 1 and ends with `NOT HEALTHY`. It checks that the simulator is booted, the driver process is alive and answers, the app is in front, the task folder exists and no app source changed since the build. It also prints the window size, the three files' sizes and hashes, the text size and the appearance.

## Drive

Every drive command is one step for the driver, an XCUITest test (`scripts/driver/Driver/Driver.swift`). XCUITest sends real touches and key presses through the simulator, and reads the same accessibility tree VoiceOver reads. No command reaches into the page.

### Naming an element

A target is `--role <role>` with `--name <exact name>` or `--contains <part of the name>`, or `--id <identifier>`. The role is the one `snapshot` prints: `button`, `switch`, `textField`, `staticText`, `other`, or `any`. When several elements match, the command fails and says how many: add `--nth <n>`, counted from 1.

`tap --at <x>,<y>` touches a point of the screen, in points from its top left corner. Use it only where the tree's frame for a control is not where the control is drawn, and say so in the proof: read the point from a `screenshot` (its pixels divided by the screen's scale, 3 on an iPhone 18 Pro and 2 on an iPad Pro).

Roles and names in this app:

| Element | Target |
| --- | --- |
| A tab (phone shell) | `--role button --name "Inbox"`, `"Today"`, `"Upcoming"`, `"Browse"` |
| A Browse item (phone shell) | `--role button --name "Anytime"`, `"Trash"` |
| Back from Anytime or Trash (phone shell) | `--role button --name "Back to Browse"` |
| The + button (phone shell) | `--role button --name "New task"` |
| A sidebar item (sidebar layout) | `--role button --contains "Inbox"`, `--contains "Today"`: the name ends with the count, as in `Inbox 3`. `--name "Upcoming"`, `"Anytime"`, `"Trash"` |
| New task in the header (sidebar layout) | `--role button --name "New task N"`. `--contains "New task"` matches it in both layouts |
| New-task field | `--role textField --name "Task"` |
| Add and Cancel in the form | `--role button --name "Add task"`, `--role button --name "Cancel"` |
| A key of the on-screen keyboard | `--role key --name "Q"`, `--role button --name "return"` |
| A task's checkbox | `--role switch --name "Complete: <title>"`; its value is `0` or `1` |
| A task's title | `--role staticText --name "<title>"` |
| A row's Move to Trash button | `--role button --name "Move to Trash: <title>"` |
| Restore on a Trash row | `--role button --name "Restore: <title>"` |
| Undo in a toast | `--role button --name "Undo"`, tapped with `tap --quick` |
| The list's heading | `--role staticText --name "Inbox"`, `"Today"` and so on |
| An empty state | `--role staticText --name "Inbox zero"`, `"Trash is empty"` |
| Empty Trash and its question | `--role button --name "Empty Trash"`, `--role staticText --name "Delete 1 task forever?"`, `--role button --name "Delete forever"` |
| The folder request (with `--no-folder`) | `--role button --name "Choose folder"` |

### Timing

- `tap` waits up to 5 s for its target, then fails. It then waits, up to 3 s, until the target's frame is the same in two reads 0.2 s apart, so a control that is still moving is not tapped where it was. `wait <target>` waits 10 s, or `--timeout <ms>`. After a step that changes the screen, run `wait` for the thing the next step needs.
- `tap --quick <target>` taps as soon as the target is there: it skips the wait for the frame to settle and the check that the target is hittable. It is for a control that goes by itself and whose tap writes a file: `Undo` on a toast, and nothing else. After the touch it checks that the tap landed: the target goes from the screen within 2 s, and `Inbox.md`, `Tasks.md` or `Trash.md` is written at or after the time the touch began, within 3 s. Then it prints `tapped <target> as soon as it was there, and <file> was written <n> ms after the touch began` and exits 0.
- When no file was written it exits 1 with `the tap on <target> did not land: no file of the task folder was written in the 3000 ms after it. The touch was sent <a> to <b> ms after the last write to the task folder, and the target has gone from the screen.` The two times are when XCUITest's tap began and when it returned, counted from the write the earlier tap made, which is when the toast showed. When a file was written and the target stayed, it exits 1 with `is not proved to have landed`.
- A ticked row stays for about 1 s and a toast for 5 s, then takes 0.2 s to leave. To prove Undo, make `tap --role button --name "Undo" --quick` the next command after the tap that shows the toast: a `file` or `screenshot` between them can use up the 5 s. On an iPad simulator with nothing else running, the time from the first tap's line in the transcript to the `Undo` line was 1.9 s in each of three tries on 2026-12-04 and 2.2 to 2.7 s in three on 2026-12-03, and the file was written 142 to 156 ms after the touch began. A line's time is when its command ended: a tap whose line came 5.2 s after the tick's line landed. Judge a failed tap by the two times in its own output.
- A tap on `Undo` that fails is a miss by the harness unless its own output says the touch came in time. It is a miss when it exits 1 with `no element matches button "Undo"` or `button "Undo" is not hittable`, when it exits 2 with `no matches found`, and when it exits 1 with `did not land` and the second of the two times is 4500 ms or more: the toast had gone, or was going, when the touch came. On 2026-12-04 a tap made to come late printed `The touch was sent 5131 to 5487 ms after the last write`, and another `5105 to 5457 ms`; before this check the same tap printed `tapped` and exited 0 with the file not restored. On a busy Mac the tap can come much later: in one run of another session it returned 22 s after a tick and 15 s after a delete. A miss says nothing about the app. The first tap was saved, so the files are no longer the baseline: run `cleanup`, `launch` again and run the recipe again. Report each miss with its two transcript lines.
- Call Undo broken only when `tap --quick` exits 1 with `did not land` and the second of the two times is under 4500 ms: the touch reached a toast that was still there, and nothing was written.
- The driver finds an element in 15 to 400 ms. One command, with Node's start and XCUITest's wait for the app to be idle, took 1 to 3 s in the proved runs.
- A step the driver does not answer in time exits 2. The helper marks that step abandoned, so the driver skips it if it has not started it. A step it had started still finishes: run `doctor` and `snapshot` before the next step.
- The driver stops by itself after 20 min with no step. `doctor` then reports it; run `cleanup` and `launch` again.
- When the driver's process ends during a step, the step exits 2 with `the driver has stopped`, and the helper copies the driver's log to `evidence/driver-stopped.log`. On 2026-12-03 it ended twice on the iPad, both times during a `type` about 80 s after `launch`, with no error in the last lines of its log; the same commands passed in the next run. Run `cleanup` and `launch` again, and say in the proof that you did.

### Hardware keys

`type <text>` and `press <key>` send the keys of a hardware keyboard through XCUITest.

- Both need a text field that has the keyboard, such as the new-task field after a tap on `New task`. XCUITest sends a key only to an element that has the keyboard. A row's checkbox with the focus ring does not have it.
- With no such field, `press` exits 1 with `nothing in the app has the keyboard, and XCUITest sends a key only to an element that has it. Tap a text field first.`, and `type` exits 2 with `Failed to synthesize event: Neither element nor any descendant has keyboard focus`. The run stays healthy. So `control-mobile` cannot drive a key the page takes with no field focused: `N`, `?`, the row keys, and Command with a number from a list. The simulator tool sends each of them but Command with a number: see "Keys with no field focused". The page tier sends every one.
- With the app not running in front, `press` exits 1 with `the app is not running in front, so no key was sent. Run `doctor`.`
- `press` takes one character, or `Enter`, `Escape`, `Space`, `Tab`, `Backspace`, `ArrowUp`, `ArrowDown`, `ArrowLeft` or `ArrowRight`. `--mod meta,ctrl,alt,shift` goes with a character, `Space` or an arrow.
- `press` exits 1 for a key the driver cannot send: `Delete`, `Home`, `End`, and `Enter`, `Escape`, `Tab` or `Backspace` with a modifier. On Xcode 27.2 XCUITest's `typeKey` sent nothing for these, or the modifier alone, so the driver refuses them.
- `press` prints `pressed <key> on the hardware keyboard` and exits 0 when the key was sent, whether or not the app acted on it. Follow each `press` with a `wait`, a `snapshot` or a `file | cmp` for what the key should have done.
- `type $'\n'` and `press Enter` are the same key.
- After a `press` or `type` that takes the keyboard out of the field (Tab, or Command with the number of the list on screen), tap the field again before the next key.
- A `press <n> --mod meta` printed `pressed` and the list did not change one time in six in one run and one time in eight in another; a review's two runs on 2026-12-04 missed 4 presses of 15 and 3 of 24. The `wait` after it exits 1 and the form is still open. Tap the field, press the key again, and report the miss.
- After a `press` with Command the sidebar can stay as it is while Command is held: each item shows its key, such as `⌘1`, in place of its count, so `button "Inbox 3"` reads `button "Inbox"`. It was seen after `press 5 --mod meta`, and not after `press 3 --mod meta` or six `press 2 --mod meta` before it. It stayed through later taps and Command presses. `--contains "Inbox"` matches in both states. A key with no Command typed into a field brings the counts back: `tap --role button --name "New task N"`, `type "Ab"`, `press Escape`.

Checked on the iPad simulator on 2026-12-03, with the new-task field focused and `Abcd` typed: `press Backspace` left `value="Abc"`, `press ArrowLeft` then `type "X"` left `value="AbXc"`, `press Escape` closed the form, and `press Enter` on a typed title added the task. `docs/feature-map/mobile/hardware-keyboard.md` has the commands and their output.

### Keys with no field focused

The page takes `N`, `?` and the row keys (`J`, `K`, Return, `T`, `R`, Space, Delete) while no text field has the keyboard, and `press` refuses them. Send them with the simulator tool: find it with `ToolSearch`, `select:mcp__Claude_Code_iOS_Simulator__control`, and pass `device: "<prefix>-<class>"`. Its `text` action types the characters of `text`, and its `press_key` action presses `return`, `up`, `down`, `forward_delete`, or `delete`, which the page gets as Backspace. It has no Escape and sends no key with Command.

The page gets the tool's keys only after both of these, in either order:

1. One touch in the app after `launch`: `tap` on a tab or a sidebar item.
2. The tool's `set_keyboard` action with `state: "hide"`. It answers `The on-screen keyboard of ... already stays hidden`. Call it after each `launch`, and again after each `press` or `type` of `control-mobile`: until that call the page gets none of the tool's keys. A tap, and a field that the tool's own Return closed, need no new call. On a simulator booted under two minutes before, the call failed two times with `set_keyboard failed: Error: Failed to spawn xcrun (via disclaimer): /Applications/Claude.app/Contents/Helpers/disclaimer exited with code 143: Child process terminated with signal 15: Terminated`; a third call under a minute later answered. Call it until it answers.

The tool answers `Typed 1 characters` or `Pressed <key>` whether or not the page got the key. Send one key per call, then check it with `snapshot`, `wait` or `file | cmp`. A key that changes nothing means a step is missing: call `set_keyboard` and send it again.

Seen on the iPad simulator on 2026-12-04, in a 375 point window and in the 1032 point one:

- As the first step after `launch`, `text` with `j` changed nothing, and nothing again after `set_keyboard`. After `tap --role button --name "Inbox"` the same key gave `switch "Complete: Buy milk" [value="0", focused]`.
- On another `launch`, after the tap and before `set_keyboard`, `j` changed nothing; after the call it gave the first row the keyboard.
- After `press Escape`, `?` sent two times changed nothing; after `set_keyboard` it opened the shortcuts list. After `type "Ab"` into the new-task field and the tool's `return`, `j` changed nothing; after `set_keyboard` it gave the first row the keyboard.
- With both steps done: `n` opened the new-task form, `?` the shortcuts list, `j` and `k`, and `press_key` with `down` and `up`, moved the keyboard between rows, `press_key` with `return` opened `textField "Rename: Buy milk"`, `r` opened the Repeat form, `t` wrote `when:` to `Tasks.md`, a space wrote `- [x] ... done:`, and `press_key` with `delete` and with `forward_delete` wrote the line to `Trash.md`. `docs/feature-map/mobile/hardware-keyboard.md` has each key's output.
- A `?` sent as the next call after the `press_key` `return` that added a task changed nothing, two times of two. A key sent after one `snapshot` got to the page, three times of three.
- With the new-task field focused the tool's keys reach the page as `type`'s do: `text` with `Order tiles` and `press_key` with `return` added the task.

Command with a number while no field has the keyboard cannot be sent on this tier by either tool. Its proof is the page tier's.

### The on-screen keyboard

`type` and `press` are a hardware keyboard to iOS. On a simulator that hides the on-screen keyboard when a hardware keyboard is used, the first typed key takes the on-screen keyboard down, and in the phone layout the new-task sheet then moves to the bottom of the screen. `snapshot` shows which holds: the line `keyboard (0,590 402 x 226)` is the on-screen keyboard on the screen, and a `y` at or past the screen's height is the keyboard off the screen.

A simulator that `launch` or `simulator` has just created shows the on-screen keyboard while a field has focus: there is nothing to set. No shell command changes the setting. The simulator tool does, once the simulator has a stored setting: find it with `ToolSearch`, `select:mcp__Claude_Code_iOS_Simulator__control`, and call it with `action: "set_keyboard"`, `device: "<prefix>-<class>"` and `state: "show"` or `"hide"`. On a simulator with no stored setting it changes nothing and answers `hasn't stored an on-screen keyboard setting yet, so it was left as it is`: a newly created simulator on 2026-12-03, and the shared iPad simulator in one session on 2026-12-04. Later that day the same iPad simulator answered `already stays hidden` to each `hide` that did not fail, 13 calls in two sessions; what stored the setting in between is not known. With `hide` the call is also the second step of "Keys with no field focused".

The simulator tool asks the person at the Mac to allow each simulator the first time it is used on it. With nobody there the call ends with `The user did not respond to the access request` and the tool does not ask again for ten minutes: the keyboard setting and the iPhone Duo's hinge then stay as they are.

The first time the keyboard shows on a new simulator, iOS covers its keys with an introduction to slide-to-type. A tap on a key then prints `tapped` and does nothing: on 2026-12-03 `tap --role button --name "return"` printed `tapped button "return" at 301,759 99 x 54` and the `wait --gone` for the field exited 1. `launch` marks the introduction as seen before the app starts, so it does not show in a run: on a simulator that `launch` had just created, the same `tap` added the task. If `snapshot` holds `other [id="UIContinuousPathIntroductionView"]`, run `tap --role button --name "Continue"`.

The on-screen keyboard's keys are in the tree under the `keyboard` line: a letter is `--role key --name "Q"` and Return is `--role button --name "return"`. A tap on one is the path of a person with no keyboard attached.

### The rest

| Command | Does |
| --- | --- |
| `rotate portrait\|landscapeLeft\|landscapeRight\|portraitUpsideDown` | Turns the device and prints the window's new size: on the iPad, `rotated to landscapeLeft; window 0,0 1376 x 1032 points` |
| `window --min <points> --max <points>` | iPad: drags the window's resize handle (SpringBoard's `resize-grabber`) until the window's width is in that range, in up to 8 drags. Use it for the narrowest and the widest window: on the iPad Pro 13-inch `--min 340 --max 420` printed `window 329,0 375 x 1376 points after 1 drag(s) of the resize handle` and the page showed the phone shell, and `--min 900 --max 1100` put it back at 1032. A window in the middle of the screen grows and shrinks on both sides, so a drag of 122 points changes the width by 244: a range between the two ends exits 1 after 8 drags and prints the widths it saw, as in `375.0, 864.0, 375.0, 864.0`. Use `--drag` for those |
| `window --drag <dx>,<dy>` | iPad: one drag of the resize handle by that many points, then the window's new frame. From the 375 point window, `--drag 122,0` printed `window 207,0 619 x 1376 points after one drag of the resize handle by 122,0; it was 329,0 375 x 1376`. In Stage Manager `--drag -700,-1400` printed `window 329,388 375 x 486 points`, the smallest window, and `--drag 1000,1400` `window 0,0 1032 x 1376 points` |
| `window --place <place>` | iPad: taps the window controls, holds the Zoom button for 1.2 s and taps one item of its menu: `left`, `right`, `top`, `bottom`, `fill`, `thirds`, `quarters`, `slide-over` or `exit-slide-over`. `--place left` printed `window 0,0 511 x 1376 points after "Left" in the window's Zoom menu`, `--place slide-over` `window 637,44 375 x 1312 points after "Enter Slide Over" in the window's Zoom menu`, and `--place fill` `window 0,0 1032 x 1376 points`. A window that fills the screen has no window controls, with Full Screen Apps and with the other two modes alike: the command then exits 1 and prints `the window has no window controls` and what to run first. From Slide Over, `--place left` printed `window 0,0 511 x 1376 points`, so `exit-slide-over` is not needed before another place. An item the menu does not have, such as `exit-slide-over` outside Slide Over, exits 1, lists SpringBoard's buttons and closes the menu |
| `window --mode full-screen\|windowed\|stage-manager` | iPad: opens Settings, taps Multitasking & Gestures and the mode, closes Settings and brings the app back. A new simulator is in `windowed`. `--mode stage-manager` printed `window 207,0 619 x 1376 points with Multitasking & Gestures set to Stage Manager`. The window keeps its size across a change of mode |
| `setting appearance light\|dark` | The appearance. iOS fades to it, so the command returns 1.5 s after it set it, and prints `appearance is now dark`. A `screenshot` as the next command was byte for byte the one taken 4 s later; with no such wait, a screenshot 0.4 s after the change showed the fade half done |
| `setting text-size <size>` | The Dynamic Type size. The page reads it when it loads: run `relaunch` after it. At `accessibility-extra-large` `control-mobile.mjs page 'getComputedStyle(document.documentElement).fontSize'` printed `37.64706px`, and at `large` `16px` |
| `relaunch [--no-folder]` | Terminates the app and launches it again, with the folder chosen or not. The task folder keeps its files |

### The iPhone Duo's hinge

No shell command moves the hinge. Move it with the simulator tool between two driver steps:

1. Find the tool: `ToolSearch` with `select:mcp__Claude_Code_iOS_Simulator__control`. It needs a person at the Mac to allow the simulator: see "The on-screen keyboard".
2. `control-mobile.mjs launch --device duo --run <id>`. The Duo boots closed, with the outer screen lit: `launch` prints `window: 0,0 466 x 678 points` and the page shows the phone shell.
3. Call the tool with `action: "set_posture"`, `device: "<prefix>-duo"` and `state: "open"`, `"half_open"` (with `angle`, 1 to 179) or `"closed"`. Its answer names the lit screen's size in points.
4. Check which screen is lit: the tool's `action: "posture"` reports the state, the angle and the lit screen. `control-mobile.mjs snapshot` prints the app's window size: 466 x 678 on the outer screen, 951 x 669 on the inner one. After a move, `wait` for a control of the layout you expect before the next `tap`: after `closed` the tool can answer while the inner screen is still lit.
5. Take the picture of the lit screen: `control-mobile.mjs screenshot <name> --screen 0` for the outer screen, `--screen 1` for the inner one. Without `--screen` it is the outer screen. The screen that is not lit comes out black. The inner screen's picture is 2006 x 2852 pixels and shows the page a quarter turn to the left: turn it a quarter turn to the right to read it.
6. With the inner screen lit, `snapshot` prints the application's frame with its sides swapped, `application "Plaintask" (0,0 669 x 951)`, over `window (0,0 951 x 669)`. The window's frame and the frames under it are the page's: use those.

Run on 2026-12-03: closed, `wait --role button --name "Browse"` printed `found`; after `set_posture` `open` the tool answered `is now open. Its lit screen is 951x669 points`, `snapshot` printed `window: 0,0 951 x 669 points`, `wait --role button --name "Browse" --gone` printed `gone after 117 ms`, `tap --role button --name "Upcoming"` printed `tapped button "Upcoming" at 8,224 203 x 48` and the `wait` for `Complete: Book flights` printed `found`; `screenshot open-screen1 --screen 1` was 2006 x 2852 pixels with the sidebar layout and `--screen 0` was black; after `closed`, `wait --role button --name "Browse"` printed `found after 560 ms` and `snapshot` printed `window: 0,0 466 x 678 points`.

## Evidence

Evidence goes to `.verify/<id>/evidence/`. `.verify/` is in `.gitignore`. A name is letters, digits, `.`, `-` and `_`. An existing evidence file is never overwritten.

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs snapshot --save <name> --run <id>     # evidence/<name>.snapshot.txt
.claude/skills/verify-mobile/scripts/control-mobile.mjs audit --save <name> --run <id>        # evidence/<name>.audit.json
.claude/skills/verify-mobile/scripts/control-mobile.mjs screenshot <name> --run <id>          # evidence/<name>.png
.claude/skills/verify-mobile/scripts/control-mobile.mjs file --save <name> --run <id>         # evidence/<name>.Inbox.md, a byte copy
```

The helper also writes `evidence/transcript.log`: one timestamped line with the result for each drive and evidence command and each `doctor`, whether or not it saved a file. `file --path` and `cleanup` write no line.

A snapshot is ten state lines, then the accessibility tree with each element's role, name, marks and frame in points:

```
run: proof
device: iphone (plaintask-verify-iphone, iOS 27.2)
app: com.airshiplabs.plaintask.spike built at git ac51de4
window: 0,0 402 x 874 points
folder: chosen /path/to/repo/.verify/proof/scratch/Tasks
Inbox.md: 116 bytes, sha256 ba703677289c
Tasks.md: absent
Trash.md: absent
text size: large
appearance: light
--- accessibility tree ---
application "Plaintask" (0,0 402 x 874)
  window (0,0 402 x 874)
    webView (0,0 402 x 874)
      ...
          switch "Complete: Buy milk" [value="0"] (16,166 22 x 22)
          staticText "Buy milk" (50,167 61 x 20)
          button "Move to Trash: Buy milk" (354,165 24 x 24)
```

- Marks in brackets: `value="..."`, `placeholder="..."`, `id="..."`, `focused`, `selected`, `disabled`. `focused` shows only while one element has the keyboard.
- An element with the role `other` and no name is left out, and its children take its place.
- `snapshot --springboard` prints SpringBoard's tree in place of the app's: the iPad's window controls and the status bar.
- `audit` runs Apple's accessibility audit (`performAccessibilityAudit`) on the screen and prints each issue with its element. It exits 1 when it has an issue.
- `file` prints `Inbox.md`'s bytes, `--tasks` `Tasks.md`'s and `--trash` `Trash.md`'s. It exits 3 when the folder has no such file.

### Facts from inside the page

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs page 'getComputedStyle(document.documentElement).fontSize' --run <id>
```

`page` evaluates JavaScript in the app's web view over the simulator's Web Inspector socket (`scripts/page-eval.py`) and prints the value. It works on debug builds only, which is what `launch` builds. Use it to read a fact the tree does not hold, such as a computed size or `innerWidth`. Do not use it to change the page or to press a control: that proves nothing about a touch. It waits 45 s for the inspector, which starts on demand; the first call of a run timed out and exited 1 in three runs of five. The second call answered in under 1 s in two of those three, and failed too in the third. In one run every driver step after a `page` call waited 60 s for the app to be idle: when that happens, run `cleanup` and `launch` again.

### Proof standards

- Drive the user's own path: the tap or key a person uses.
- Capture the action and the state it produced: a snapshot before the action and one after it. The transcript records the action between them.
- Check the side effect with the visible result. After each change, compare the file with the bytes you expect:

  ```sh
  .claude/skills/verify-mobile/scripts/control-mobile.mjs file --run <id> | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n')
  ```

  `cmp` prints nothing and exits 0 when the bytes match. A recipe whose expected bytes are wrong exits 1 here; a recipe that names a control that is not on screen exits 1 at its `tap` or `wait`.
- The exit status of `file | cmp` is `cmp`'s. When the file is absent `file` exits 3 and prints nothing, so `file --trash | cmp - /dev/null` exits 0 for an absent `Trash.md` as it does for an empty one. To prove a file is absent, run `file` alone and check that it exits 3. In a script, `set -o pipefail` makes that pipe exit 3.
- `wait --gone` passes for a target that was never on the screen, a misspelled name included: `wait --role staticText --name "Trash is emptyy" --gone` exits 0. Use `--gone` only on a target that a `wait` or a `tap` found earlier in the run, with the name copied from that command.
- A feature with several entry points (a tap and a key) is proved once per entry point.
- State the tier and the device class of each proof. A page-tier proof says the page is right in Chrome. It says nothing about WKWebView, the on-screen keyboard or the Rust file layer.
- A step that fails is reported as failed, with the command and its output. Do not change the step until it passes.

## Cleanup

```sh
.claude/skills/verify-mobile/scripts/control-mobile.mjs cleanup --run <id>
```

- Stops the run's driver and terminates the app and the driver's runner in the simulator. It does not shut the simulator down: its first line ends with `stays booted.`, or with `is not booted.` when the simulator was shut down before it ran.
- Clears the status bar override.
- Deletes `.verify/<id>/scratch/`. Keeps `.verify/<id>/evidence/` and lists it.

Run it after every run, including a failed one. Then `delete-simulators` when no more runs follow.

## Helpers

| File | Is |
| --- | --- |
| `scripts/control-mobile.mjs` | The helper. No dependencies beyond Node, Xcode and `xcodegen`. `help` prints its usage |
| `scripts/driver/project.yml`, `scripts/driver/Driver/Driver.swift` | The XCUITest driver's sources. `launch` and `build` generate its Xcode project under `.verify/.mobile-driver/` |
| `scripts/bookmark.swift` | Prints the bookmark of a folder, for the launch argument |
| `scripts/page-eval.py` | The Web Inspector client behind `page` |

Exit codes: 0 done; 1 refused or not found (the reason is on stderr), or `audit` with an issue; 2 the helper or the driver failed; 3 `file` when the file is absent.

Each run id has its own task folder, driver process and evidence folder under `.verify/<id>/`. One simulator takes one run at a time. The helper reads and writes inside `.verify/`, `apps/mobile/dist`, the app's build output and its own simulators.

## What this tier does not show

- A real device: the launch-argument folder, the status bar and the simulator's keyboard are the simulator's. The Files folder picker, iCloud Drive folders, a file not yet downloaded and file coordination with another app are not covered.
- A real hardware keyboard. `press` and `type` send XCUITest's keys to a simulator that was booted without the Simulator app's window, and only while a text field has the keyboard. The simulator tool's keys reach the page with no field focused only after a touch in the app and its `set_keyboard` call. Whether a keyboard attached to a real iPad sends a key to the page with no field focused is not checked.
- VoiceOver's speech. The tree holds the names and roles VoiceOver reads; `audit` checks them. Reading order by ear is not checked.
- The hinge's fold in the page: at half open the page reports no viewport segments.
- Pixels to the token: use the page tier and `inspect-ui-pixels`.
