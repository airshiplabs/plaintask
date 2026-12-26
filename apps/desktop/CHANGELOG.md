# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.11.0] - 2026-12-26

### Added

- Connect an agent app from Settings, which shows the config with copy buttons. ([#299])

### Changed

- The shortcuts field says Find shortcuts, and the sidebar and shortcut group say Views ([#295])
- Empty Today now says only “All clear for today” ([#328])

### Fixed

- The next copy of a repeating task no longer inherits the completed task’s claim ([#281])
- Unknown when and due words stay in task titles instead of becoming invalid dates ([#276])
- Card actions no longer change a neighboring task when a rename changes the task’s position ([#279])
- The Pro sync sign-in hint in Settings now reads "Enter the email you used to buy Plaintask Pro." ([#294])
- A confirmed date or repeat change is kept when a rename moves the task to another view ([#324])
- Sync preserves literal claim words and task IDs while merging task files ([#278])
- Repeat now shows one dialog at a time and keeps your choices when you cancel a change ([#328])
- Sync keeps the renewed expiry when two copies hold the same task claim ([#275])
- Dates before year 0100 keep their year in the day picker and repeats ([#280])
- A sync conflict copy beside your Inbox, Tasks or Trash file is named above the list, with what to do ([#327])

## [0.10.0] - 2026-12-15

### Added

- Typing a task marks when:, due:, repeat: and #tags, and suggests days, rules and your tags ([#263])
- Find (⌘F or the header search button) finds tasks by words, #tag, when: and due: ([#263])
- Sign in to Pro sync in Settings to keep your task folder the same on two Macs ([#260])
- The foot of the sidebar and Settings show the Pro sync status ([#260])
- Pro sync merges offline edits from two Macs, and keeps what it cannot merge in a conflict copy ([#260])
- Settings says why a Pro sync sign-in was refused, and what to do next ([#260])
- Settings lists each Mac on Pro sync and signs any out; a Mac signed out by another says so ([#260])
- Pro sync sends a large folder in parts of at most 8 MiB, and syncs up to 10,000 files ([#260])
- Settings asks for all 6 digits of a sign-in code before it sends it ([#260])
- A typed when:, due: or repeat: value that Plaintask cannot read, such as due:tom, is underlined ([#263])
- Pro sync encrypts file names and contents on your Mac, so the server cannot read your tasks ([#260])
- Your first Mac on Pro sync shows a 24-word recovery key to write down; each later Mac asks for it ([#260])
- Pro sync leaves out symbolic links, files over 4 MiB and files that are not UTF-8, and says so ([#260])

## [0.9.0] - 2026-12-11

### Added

- A typed due:today, due:tomorrow, or weekday is that date and leaves the title ([#244])
- P and D open the focused task's When and Due day pickers ([#241])
- The keyboard shortcuts list underlines the letter of the word each key stands for ([#241])
- Upcoming groups tasks under headings: by day for a week, by month for a year, then by year ([#249])

## [0.8.1] - 2026-12-10

### Changed

- Toasts name the action without the task's title, such as Moved to Trash ([#236])
- Clearing a When that moves the task to Anytime says so when it asks first ([#215])
- Task rows no longer show a trash bin; the open task has a Move to Trash button ([#235])

### Fixed

- Renaming a task with when:tomorrow sets its day and moves it to Upcoming ([#209])

## [0.8.0] - 2026-12-09

### Added

- A save that is still waiting shows Saving… beside the list title ([#158])

### Changed

- Opening a task grows its card out of the row, and closing folds it back ([#150])
- Changing a When, Due day, Repeat, Done or Cancelled that already has a value asks first ([#155])

### Fixed

- Double-clicking a task opens its card, including the space beside the title ([#145])
- Typing a new when, due or repeat into a task replaces the one it has ([#148])
- A tick or a delete that cannot be saved no longer shows a toast saying it worked ([#114])
- A click that lands after a reread of the files acts on the task it went down on, or on nothing ([#114])
- A delete refused by a read-only file no longer leaves an empty Trash.md behind ([#114])
- A new task with a when leaves the Inbox for the list that day belongs to ([#161])
- A typed when:today, when:tomorrow, or weekday is that day and leaves the title ([#169])
- A title made only of when: tokens is refused, the same as one when: token ([#172])

## [0.7.0] - 2026-12-08

### Added

- End a repeating task on a date or after a number of times, with Ends in the Repeat dialog ([#92])
- A Close button on the Keyboard shortcuts list, for screens with no Escape key ([#104])
- Double-click a task or press Return to open its card: rename it, plan it for today or set its repeat ([#125])
- A task's card shows its dates and repeat as chips, and When and Due open a day picker. ([#128])
- A right-click on a task opens a menu of its actions, When… and Due… included ([#126])

### Fixed

- Dropdown arrows sit as far from the right edge as their text sits from the left ([#93])
- The Repeat dialog stays inside a short window, with Cancel and OK in view ([#92])
- The tick on an empty list holds still instead of bobbing up and down ([#103])
- Today's date sits beside its title, so the list starts at the same height as in the other lists ([#105])
- Sidebar icons and the New task button draw sharp on a Retina screen ([#106])

## [0.6.0] - 2026-12-01

### Added

- Repeat a task daily, weekly, monthly or yearly, on named days, or N days after it is done ([#39])
- Delete a task with Delete or its row button, see deleted tasks in Trash, and restore them ([#56])
- Empty Trash deletes every task in Trash forever, after asking first ([#58])
- A folder opened with the app, or dropped on its Dock icon, becomes its task folder ([#57])
- First launch offers the plaintask command's folder when it has one ([#67])
- Settings (⌘,) shows the task folder, changes it, and links the plaintask command to it ([#68])

### Fixed

- A tag can be removed from a task: the rename field shows its tags, and a deleted one is removed ([#43])
- Retyping a tag in the rename field no longer writes it twice ([#43])
- Renaming a task no longer turns a last word such as ^abc into its id; the app says why instead ([#43])
- The New task button, task rows and new-task form line up, and shortcut keys sit level with labels ([#72])

## [0.5.0] - 2026-12-01

### Added

- ⌘1 to ⌘4 show the Inbox, Today, Upcoming and Anytime ([#26])
- ? lists the keyboard shortcuts, with a search that narrows the list; Escape closes it ([#25])
- Holding ⌘ shows each list’s number in the sidebar ([#27])

### Fixed

- A click on a task now selects its row, so the keyboard works on it without pressing j first ([#32])
- Switching lists keeps each list’s selected task, so it is selected again when you come back ([#34])
- After a task is ticked with the mouse, the next row is selected, as after Space ([#37])

## [0.4.0] - 2026-12-01

### Added

- Today list: tasks outside the Inbox planned or due by today, with a sidebar count ([#13])
- T moves a task from the Inbox to Today; in Today, T removes its plan ([#13])
- Upcoming and Anytime lists ([#14])
- T in Upcoming or Anytime plans a task for today; Undo reverses any T move ([#14])
- A task added in Today, Upcoming or Anytime is planned for today, tomorrow or no day ([#14])

### Changed

- A task's dates and tags show beside its title instead of in it ([#13])
- Completing a task also writes done:<today> on its line; Undo removes it ([#13])
- A task planned from the Inbox moves to Tasks.md, so Inbox.md holds only what the Inbox shows ([#14])
- The Dock icon counts the tasks in the Inbox and Today together ([#13])

### Fixed

- The About window shows the whole Check for Updates button ([#11])

## [0.3.0] - 2026-11-24

### Added

- The app checks for updates daily and installs a new version in place when you choose Update ([#2])
- About Plaintask shows the version and checks for updates ([#2])

## [0.2.1] - 2026-11-23

### Fixed

- The About window shows the build commit again, not the previous release tag ([df84b28])

## [0.2.0] - 2026-11-23

### Added

- The Dock icon shows the number of open Inbox tasks ([10274cb])

### Changed

- Adding and ticking tasks in an Inbox of thousands of tasks no longer lags ([928beac])

### Fixed

- Inbox.md is read again when the window regains focus after it could not be opened ([e21ed95])
- Task lines inside a code block or an HTML comment no longer show in the Inbox or its count ([2e5a5b0])
- A double-click on Undo no longer completes the task again ([fac2086])
- A task folder that was moved or deleted now says it cannot be found instead of showing Inbox zero ([437eed7])
- Saves keep Finder tags and creation date, and refuse a read-only or hard-linked Inbox.md, saying why ([c12ac3e])
- Long task titles wrap in the list, a ticked title is struck on every line, and Undo stays on screen ([d930459])
- Ticking three tasks in a row no longer takes away the first task's Undo ([06546ee])
- Tasks under a first line of --- with no closing --- show, and adding one no longer shows an error ([f6f5fb3])
- A task ticked while another is being renamed no longer shows as open again ([f821732])
- Ticking a task now also shows what another editor changed in the file ([85f97e9])
- Pressing N while a ticked task folds away keeps the keyboard in the new-task field ([e956d2f])
- A save that lands after a failed reread no longer draws the list over the reason ([0518c85])
- A title being edited closes when a notice replaces the list, so later renames still work ([0518c85])

## [0.1.0] - 2026-11-22

### Added

- Inbox list backed by Inbox.md in a folder you choose, remembered across launches ([a7f6353])
- Add a task with N or the New task button; it lands as the last line of Inbox.md ([a7f6353])
- Tick a task with a click or Space, with Undo in a toast for 5 seconds ([a7f6353])
- Rename a task in place with Return on its row or a double-click on its title ([a7f6353])
- Move between tasks with j and k or the arrow keys ([a7f6353])
- The list rereads Inbox.md when the window regains focus ([a7f6353])
- Light and dark themes that follow the macOS appearance ([a7f6353])
- The About window shows the build's git commit as its build number ([6c9119d])

[Unreleased]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.11.0...HEAD
[0.11.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.10.0...desktop-v0.11.0
[0.10.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.9.0...desktop-v0.10.0
[0.9.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.8.1...desktop-v0.9.0
[0.8.1]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.8.0...desktop-v0.8.1
[0.8.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.7.0...desktop-v0.8.0
[0.7.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.6.0...desktop-v0.7.0
[0.6.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.5.0...desktop-v0.6.0
[0.5.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.4.0...desktop-v0.5.0
[0.4.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.3.0...desktop-v0.4.0
[0.3.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.2.1-moved...desktop-v0.3.0
[0.2.1]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.2.0-moved...desktop-v0.2.1-moved
[0.2.0]: https://github.com/airshiplabs/plaintask/compare/desktop-v0.1.0-moved...desktop-v0.2.0-moved
[0.1.0]: https://github.com/airshiplabs/plaintask/releases/tag/desktop-v0.1.0-moved
[#2]: https://github.com/airshiplabs/plaintask/pull/2
[#11]: https://github.com/airshiplabs/plaintask/pull/11
[#13]: https://github.com/airshiplabs/plaintask/pull/13
[#14]: https://github.com/airshiplabs/plaintask/pull/14
[#25]: https://github.com/airshiplabs/plaintask/pull/25
[#26]: https://github.com/airshiplabs/plaintask/pull/26
[#27]: https://github.com/airshiplabs/plaintask/pull/27
[#32]: https://github.com/airshiplabs/plaintask/pull/32
[#34]: https://github.com/airshiplabs/plaintask/pull/34
[#37]: https://github.com/airshiplabs/plaintask/pull/37
[#39]: https://github.com/airshiplabs/plaintask/pull/39
[#43]: https://github.com/airshiplabs/plaintask/pull/43
[#56]: https://github.com/airshiplabs/plaintask/pull/56
[#57]: https://github.com/airshiplabs/plaintask/pull/57
[#58]: https://github.com/airshiplabs/plaintask/pull/58
[#67]: https://github.com/airshiplabs/plaintask/pull/67
[#68]: https://github.com/airshiplabs/plaintask/pull/68
[#72]: https://github.com/airshiplabs/plaintask/pull/72
[#92]: https://github.com/airshiplabs/plaintask/pull/92
[#93]: https://github.com/airshiplabs/plaintask/pull/93
[#103]: https://github.com/airshiplabs/plaintask/pull/103
[#104]: https://github.com/airshiplabs/plaintask/pull/104
[#105]: https://github.com/airshiplabs/plaintask/pull/105
[#106]: https://github.com/airshiplabs/plaintask/pull/106
[#114]: https://github.com/airshiplabs/plaintask/pull/114
[#125]: https://github.com/airshiplabs/plaintask/pull/125
[#126]: https://github.com/airshiplabs/plaintask/pull/126
[#128]: https://github.com/airshiplabs/plaintask/pull/128
[#145]: https://github.com/airshiplabs/plaintask/pull/145
[#148]: https://github.com/airshiplabs/plaintask/pull/148
[#150]: https://github.com/airshiplabs/plaintask/pull/150
[#155]: https://github.com/airshiplabs/plaintask/pull/155
[#158]: https://github.com/airshiplabs/plaintask/pull/158
[#161]: https://github.com/airshiplabs/plaintask/pull/161
[#169]: https://github.com/airshiplabs/plaintask/pull/169
[#172]: https://github.com/airshiplabs/plaintask/pull/172
[#209]: https://github.com/airshiplabs/plaintask/pull/209
[#215]: https://github.com/airshiplabs/plaintask/pull/215
[#235]: https://github.com/airshiplabs/plaintask/pull/235
[#236]: https://github.com/airshiplabs/plaintask/pull/236
[#241]: https://github.com/airshiplabs/plaintask/pull/241
[#244]: https://github.com/airshiplabs/plaintask/pull/244
[#249]: https://github.com/airshiplabs/plaintask/pull/249
[#260]: https://github.com/airshiplabs/plaintask/pull/260
[#263]: https://github.com/airshiplabs/plaintask/pull/263
[#275]: https://github.com/airshiplabs/plaintask/pull/275
[#276]: https://github.com/airshiplabs/plaintask/pull/276
[#278]: https://github.com/airshiplabs/plaintask/pull/278
[#279]: https://github.com/airshiplabs/plaintask/pull/279
[#280]: https://github.com/airshiplabs/plaintask/pull/280
[#281]: https://github.com/airshiplabs/plaintask/pull/281
[#294]: https://github.com/airshiplabs/plaintask/pull/294
[#295]: https://github.com/airshiplabs/plaintask/pull/295
[#299]: https://github.com/airshiplabs/plaintask/pull/299
[#324]: https://github.com/airshiplabs/plaintask/pull/324
[#327]: https://github.com/airshiplabs/plaintask/pull/327
[#328]: https://github.com/airshiplabs/plaintask/pull/328
[0518c85]: https://github.com/airshiplabs/plaintask/commit/0518c85
[06546ee]: https://github.com/airshiplabs/plaintask/commit/06546ee
[10274cb]: https://github.com/airshiplabs/plaintask/commit/10274cb
[2e5a5b0]: https://github.com/airshiplabs/plaintask/commit/2e5a5b0
[437eed7]: https://github.com/airshiplabs/plaintask/commit/437eed7
[6c9119d]: https://github.com/airshiplabs/plaintask/commit/6c9119d
[85f97e9]: https://github.com/airshiplabs/plaintask/commit/85f97e9
[928beac]: https://github.com/airshiplabs/plaintask/commit/928beac
[a7f6353]: https://github.com/airshiplabs/plaintask/commit/a7f6353
[c12ac3e]: https://github.com/airshiplabs/plaintask/commit/c12ac3e
[d930459]: https://github.com/airshiplabs/plaintask/commit/d930459
[df84b28]: https://github.com/airshiplabs/plaintask/commit/df84b28
[e21ed95]: https://github.com/airshiplabs/plaintask/commit/e21ed95
[e956d2f]: https://github.com/airshiplabs/plaintask/commit/e956d2f
[f6f5fb3]: https://github.com/airshiplabs/plaintask/commit/f6f5fb3
[f821732]: https://github.com/airshiplabs/plaintask/commit/f821732
[fac2086]: https://github.com/airshiplabs/plaintask/commit/fac2086
