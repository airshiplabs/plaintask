---
name: verify-mobile
description: Launch the Plaintask iPhone and iPad app (apps/mobile) in the iOS Simulator on files you give it, drive it with real touches and hardware keys, and capture proof - accessibility tree, Apple's accessibility audit, screenshot and the bytes of Inbox.md, Tasks.md and Trash.md. Load this skill before you prove that a mobile app feature works, reproduce a mobile app bug, or write or run a recipe in docs/feature-map/mobile. For layout, tokens and pixels of the mobile page in Chrome, it sends you to verify-desktop's `--app mobile` and `inspect-ui-pixels/scripts/inspect-ui.mjs`.
---

# Verify the mobile app

The mobile app is the desktop app's page in a WKWebView, with a phone shell under 600 points wide, on a Rust layer that reads and writes three files in the folder `Tasks` of the app's shared container (its App Group). The app has no folder to choose. The helper drives the built app in the iOS Simulator through one XCUITest session, which sends real touches and keys and reads the tree VoiceOver reads. Each step is one shell command, so a proof is a list of commands and their output.

Commands, flags, targets and exit codes:

```sh
node .claude/skills/verify-mobile/scripts/control-mobile.mjs help
```

Per-feature recipes, handles and the baseline folder are in `docs/feature-map/mobile/`; start at its `README.md`. Once per Mac: the setup in `apps/mobile/README.md` and `brew install xcodegen`.

## Tiers

| Tier | Runs | Use it for |
| --- | --- | --- |
| Page | The built page (`apps/mobile/dist`) in headless Chrome with a touch screen: `control-desktop.mjs launch --app mobile`, then `inspect-ui-pixels/scripts/inspect-ui.mjs` | Layout at a width, the phone shell, tokens, touch-target sizes, pixels, the bytes the page writes |
| Simulator | The built app in the iOS Simulator, on the task folder in its shared container, which the simulator keeps on the Mac's disk: `control-mobile.mjs` | WKWebView, real touches, the on-screen keyboard, hardware keys, rotation, Dynamic Type, the iPad's window width, VoiceOver's names, the Rust file layer |

Use the page tier for every check it covers: it starts in seconds and measures to the pixel. On it, capture the phone shell and the sidebar layout (`--viewport 1032x1376 --insets 32,0,20,0`), light and dark, and one capture at the largest text size.

Both tiers are headless: `simctl` and `xcodebuild` run the simulator with no window. Never open Simulator.app.

## A run

1. `launch --device <class> --run <id>`. It boots the simulator, builds the app and the driver when their sources changed, installs a fresh copy, writes the seed files into the app's task folder and launches; it is ready when it prints `ready:`. With a simulator to create and builds to make it takes minutes. On a Mac busy with other simulators raise `VERIFY_LAUNCH_WAIT` and `VERIFY_STEP_WAIT`. A failed `launch` removes what it started and keeps the driver's log in `evidence/`: run it again, since some failures (`the driver has stopped`, `Timed out waiting for AX loaded notification`, `Lost pending connection to the test runner`) pass on the next try.
2. The task folder is `Tasks` in the app's shared container on the Mac (`xcrun simctl get_app_container <device> <bundle id> group.<bundle id>`); `launch` and `snapshot` print it as `folder:`. `--no-inbox` with no `--tasks` or `--trash` leaves no folder, as on a first launch. A shell command that writes a file there is a change from outside the app: `background`, the write, then `foreground`, which makes the page read the three files again; `wait` for a control before the next `tap`, since on the iPad the driver read the window at half its size right after it. The next `launch` on that simulator deletes the folder.
3. `doctor --run <id>` whenever a command fails in a way you did not expect. It says when an app source changed after the build.
4. Drive, capture, then `cleanup --run <id>`, a failed run included. Give each agent its own run id. Every agent shares one simulator for a class: `plaintask-verify-iphone`, `plaintask-verify-duo` and `plaintask-verify-ipad`. `launch` reuses one by that name, a booted one first, and never creates a second for that class, including when two runs race. Do not set `VERIFY_SIM_PREFIX`: the script does not read it. A private prefix used to create a simulator per agent and fill the disk.
5. By default `cleanup` shuts down and deletes the simulators this skill created — those three names, duplicates included — unless a live run is still using that simulator. Pass `--keep-simulator` to leave them booted for the next run. `cleanup` never deletes a simulator with any other name. A simulator left by an older private prefix is not one of those names, so delete that one with `xcrun simctl delete <udid>`. `delete-simulators` deletes every simulator of those three names, and leaves one a live run is using. One simulator takes one run at a time.

## Proof standards

- Drive the person's own path: the tap or key a person uses. `page` reads a fact the tree lacks, such as a computed size; never use it to change the page or press a control.
- `tap --at <x>,<y>` only where the tree's frame is not where the control is drawn, and say so in the proof. Read the point from a `screenshot`: its pixels divided by the scale, 3 on the iPhone, 2 on the iPad.
- Snapshot before the action and after it; the transcript records the action between them.
- A row on screen does not show what was written. After each change compare the files' bytes with `file | cmp`. `cmp`'s status is the pipe's, and an absent file prints nothing, so prove absence with `file` alone exiting 3.
- `wait --gone` exits 0 for a target that was never there, a misspelled name included. Use it only on a target a `wait` or `tap` found earlier, with the name copied from it.
- Prove each entry point (tap, key) separately, on each device class.
- A failing step is reported as failed with its command and output. Do not change the step until it passes.

## Timing

- `tap` waits for its target's frame to settle, then taps. After a step that changes the screen, `wait` for what the next step needs.
- A ticked row stays about 1 s, a toast 5 s, and one command takes 1 to 3 s. Make `tap --role button --name "Undo" --quick` the next command after the tap that shows the toast, with no `file`, `snapshot` or `screenshot` between.
- A failed tap on `Undo` is a miss by the harness, not a fault of the app, when it exits 1 with `no element matches` or `is not hittable`, exits 2 with `no matches found`, or exits 1 with `did not land` and the second of its two times is 4500 ms or more. The first tap was saved, so `cleanup`, `launch` and run the recipe again, and report the miss with its two transcript lines. On a busy Mac the tap can come many seconds late.
- Call Undo broken only when `tap --quick` exits 1 with `did not land` and the second time is under 4500 ms, or exits 0 and the files are not what the recipe says.
- A step the driver does not answer in time exits 2; a step it had started still finishes, so run `doctor` and `snapshot` before the next. After `the driver has stopped`, or 20 min with no step, `cleanup` and `launch` again, and say so in the proof.
- The first `page` call of a run often times out; call it again. If driver steps then wait 60 s each, `cleanup` and `launch` again.

## Hardware keys

`type` and `press` are a hardware keyboard to iOS, and XCUITest sends them only to a text field that has the keyboard, such as the new-task field after a tap on `New task`. A row's checkbox with the focus ring does not have it. So `control-mobile` cannot send `N`, `?`, the row keys, or Command with a number from a list; the next section sends all but the last, and the page tier sends every one. `press` prints `pressed` when it sent the key, whether or not the app acted: follow it with a `wait`, `snapshot` or `file | cmp`. After a key that takes the keyboard out of the field, tap the field before the next key.

## Keys with no field focused

Send them with the simulator tool (`ToolSearch` with `select:mcp__Claude_Code_iOS_Simulator__control`, `device: "plaintask-verify-<class>"`): `text` types characters, and `press_key` sends `return`, `up`, `down`, `forward_delete`, or `delete`, which the page gets as Backspace. It has no Escape and no Command. The page gets its keys only after both, in either order:

1. One touch in the app after `launch`: a `tap` on a tab or a sidebar item.
2. `set_keyboard` with `state: "hide"`, answered `already stays hidden`. Call it again after each `control-mobile press` or `type`; a tap and a field the tool's own Return closed need no new call. In the first minutes after a boot it can fail with `Failed to spawn xcrun`: call it until it answers.

The tool answers `Typed` or `Pressed` whether or not the page got the key. Send one key per call and check each. A key that changes nothing means a step is missing: call `set_keyboard` and send it again. A key sent as the next call after the Return that closes the new-task form can be lost: run a `snapshot` or `wait` between them.

## Other apps on the screen

A widget, the share sheet and a system alert are not in the app, so a plain `tap` or `snapshot` does not see them.

- `--in <bundle id>` on `tap`, `wait`, `type` and `snapshot` looks in that app: `com.apple.springboard` for the home screen, a widget and an alert such as `Open in "Plaintask"?`; the app whose share sheet is open, such as `com.apple.mobilesafari`, for the share sheet and Plaintask's form in it.
- `tap --at <x>,<y> --hold <seconds>` keeps the touch down, as for the home screen's edit mode. With `--drag-to <x>,<y>` it then drags there and lifts: a scroll or a swipe.
- `snapshot --in` does not answer while the home screen is in edit mode, a share sheet is open or Safari's menu is open. Take a `screenshot`, or `xcrun simctl io <udid> screenshot` when the app is not in front, and tap by point.
- `doctor` fails `the app is running in front` while another app is: that one failure is expected there.
- The recipes are in `docs/feature-map/mobile/widgets.md` and `share-sheet.md`. The watch app's is an XCUITest run with `xcodebuild` (`watch.md`), and Vision Pro's is `simctl` alone (`vision-pro.md`): `control-mobile` drives neither.

## The on-screen keyboard

- On a simulator set to hide the on-screen keyboard, the first typed key takes it down and the phone layout's sheet moves to the bottom of the screen. In `snapshot`, a `keyboard` line inside the screen is the keyboard up; a `y` at or past the screen's height is it down.
- A simulator `launch` has just created shows it. `set_keyboard` with `show` or `hide` changes it once the simulator has a stored setting; before that it answers `hasn't stored an on-screen keyboard setting yet`. No shell command changes it.
- The tool asks the person at the Mac to allow each simulator once. With nobody there it ends with `The user did not respond to the access request` and does not ask again for ten minutes.
- `launch` marks the slide-to-type introduction as seen. If `snapshot` holds `other [id="UIContinuousPathIntroductionView"]`, a tap on a key does nothing: `tap --role button --name "Continue"`.

## The iPhone Duo's hinge

No shell command moves it; the simulator tool does, between two steps.

1. `launch --device duo`: it boots closed, the outer screen lit, 466 x 678 points, with the phone shell.
2. The tool's `set_posture` with `state` `open`, `half_open` (with `angle`) or `closed`; `posture` reports the state and the lit screen. `snapshot` prints the window: 951 x 669 points on the inner screen. After a move, `wait` for a control of the layout you expect: after `closed` the tool can answer while the inner screen is still lit.
3. `screenshot <name> --screen 1` pictures the inner screen, a quarter turn to the left; `--screen 0` the outer. The screen not lit comes out black.
4. With the inner screen lit, `snapshot` prints the application's frame with its sides swapped over `window (0,0 951 x 669)`: use the window's frames.

## What each tier does not prove

Page tier: Chrome stands in for the safe-area insets and the iOS text size. Of the text sizes only `extra-small` (root 13.18px), `large` (16px), `accessibility-medium` (26.35px), `accessibility-extra-large` (37.65px) and `accessibility-extra-extra-extra-large` (49.88px) were measured in the simulator; the rest use iOS's published body sizes. It has no on-screen keyboard, so the sheet sits at the bottom. CI runs the page tier on Linux, whose fallback font is wider than the Mac's: a test that needs text to fit, or to wrap, leaves room in both, and setting the page's font to Verdana on the Mac shows what Linux will draw.

Simulator tier:

- A real device: the status bar and the keyboard are the simulator's, and the simulator gives the app its shared container with no signing team. On a device the container needs a development team and a provisioning profile that lists the App Group; no device build has been made.
- A widget or a share extension writing the files while the app is open. `background`, a shell write, then `foreground` stands in for it.
- A real hardware keyboard, and whether one sends a key to the page with no field focused.
- VoiceOver's speech: the tree holds the names and roles VoiceOver reads, and `audit` checks them; reading order by ear is not checked.
- The hinge's fold in the page: at half open the page reports no viewport segments.
- Pixels to the token: use the page tier.
