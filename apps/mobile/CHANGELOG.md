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
- Under 600 points wide or 500 tall, Repeat is a full-height sheet with its title and buttons in view ([#118])

### Fixed

- Typing a new when, due or repeat into a task replaces the one it has ([#148])
- A read-only task file is left as it is, and the app says so ([#114])
- A message about a save that failed shows whole, with no toast saying the change worked ([#114])
- A tap that lands after a reread of the files acts on the task it went down on, or on nothing ([#114])
- The first tap after a start lands: the files are read again only on a return to the app ([#114])
- A delete refused by a read-only file no longer leaves an empty Trash.md behind ([#114])
- A new task with a when leaves the Inbox for the list that day belongs to ([#161])
- A title made only of when: tokens is refused, the same as one when: token ([#172])
- Toasts, dialogs and the Trash question fit every iPad window size ([#118])
- R opens the Repeat dialog with no menu open, and the dialog fits a narrow or a short window ([#118])
- A task's day picker stays clear of the screen's edges on a phone on its side ([#118])
- With Reduce Motion on, a list scrolled to its end stays still, and a tap on its last task opens it ([#118])
- In the Repeat sheet, Tab or a field taking focus brings the control into view above the buttons ([#118])
- At a large text size, tasks are no longer cut short after the iPad window changes width ([#118])
- With a keyboard, Tab reaches the weekday buttons, Cancel and OK of Repeat, and Return applies it ([#118])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#114]: https://github.com/airshiplabs/plaintask/pull/114
[#118]: https://github.com/airshiplabs/plaintask/pull/118
[#125]: https://github.com/airshiplabs/plaintask/pull/125
[#128]: https://github.com/airshiplabs/plaintask/pull/128
[#148]: https://github.com/airshiplabs/plaintask/pull/148
[#155]: https://github.com/airshiplabs/plaintask/pull/155
[#161]: https://github.com/airshiplabs/plaintask/pull/161
[#172]: https://github.com/airshiplabs/plaintask/pull/172
