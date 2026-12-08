# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A test build of the iPhone and iPad app that opens a task folder from the Files app ([#97])
- An iPhone layout: a tab bar, Browse for Anytime and Trash, and a sheet for new tasks ([#97])
- Text follows the iOS text size setting ([#97])
- Tap a task to open its card: rename it, plan it for today or set its repeat ([#125])
- A phone can set a task's when and due days: tap the task, then its When or Due icon. ([#128])
- The app shows changes to its files when it comes back to the front ([#114])

### Changed

- The app keeps its task files on the device and no longer asks for a folder ([#114])
- Changing a When, Due day, Repeat, Done or Cancelled that already has a value asks first ([#155])

### Fixed

- Typing a new when, due or repeat into a task replaces the one it has ([#148])
- A read-only task file is left as it is, and the app says so ([#114])
- A message about a save that failed shows whole, with no toast saying the change worked ([#114])
- A tap that lands after a reread of the files acts on the task it went down on, or on nothing ([#114])
- The first tap after a start lands: the files are read again only on a return to the app ([#114])
- A delete refused by a read-only file no longer leaves an empty Trash.md behind ([#114])
- A new task with a when leaves the Inbox for the list that day belongs to ([#161])
- A title made only of when: tokens is refused, the same as one when: token ([#172])
- Folding, unfolding or turning the screen keeps a half-typed title, the open list and open dialogs ([#111])
- The closed iPhone Duo keeps the tabs, the add button and the form clear of its clock ([#111])
- The new-task form stays above the keyboard after the screen turns, folds or unfolds ([#111])
- An iPhone or a closed iPhone Duo on its side keeps the lists clear of the camera ([#111])
- Cancel and Add task stay above the bar iOS draws over the keyboard ([#111])
- A list scrolled to its end keeps its end through fast folds and unfolds ([#111])
- A task's open day picker stays open under its button through a fold or a turn ([#111])
- The closed new-task sheet no longer shows above the keyboard while a task's card has it ([#111])
- A task's day picker stays clear of the closed iPhone Duo's clock ([#111])
- On an iPhone on its side a task's card keeps When, Due day and Repeat above the keyboard's bar ([#111])
- A task's day picker opened low in the list stays in sight with its When button after a turn ([#111])
- A task's day picker on a phone stays clear of the tab bar and the home indicator ([#111])
- A task's day picker stays open when the half-open iPhone Duo turns with its list at its end ([#111])
- With a hardware keyboard a task's card stays above the bar iOS shows, on the last row too ([#111])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#111]: https://github.com/airshiplabs/plaintask/pull/111
[#114]: https://github.com/airshiplabs/plaintask/pull/114
[#125]: https://github.com/airshiplabs/plaintask/pull/125
[#128]: https://github.com/airshiplabs/plaintask/pull/128
[#148]: https://github.com/airshiplabs/plaintask/pull/148
[#155]: https://github.com/airshiplabs/plaintask/pull/155
[#161]: https://github.com/airshiplabs/plaintask/pull/161
[#172]: https://github.com/airshiplabs/plaintask/pull/172
