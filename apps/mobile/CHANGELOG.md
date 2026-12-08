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

### Changed

- Under 600 points wide or 500 tall, Repeat is a full-height sheet with its title and buttons in view ([#118])

### Fixed

- Toasts, dialogs and the Trash question fit every iPad window size, and no field zooms the page ([#118])
- R opens the Repeat dialog with no menu open, and the dialog fits a narrow or a short window ([#118])
- A task's day picker stays clear of the screen's edges on a phone on its side ([#118])
- With Reduce Motion on, a list scrolled to its end stays still, and a tap on its last task opens it ([#118])
- In the Repeat sheet, Tab or a field taking focus brings the control into view above the buttons ([#118])
- At a large text size, tasks are no longer cut short after the iPad window changes width ([#118])
- With a keyboard, Tab reaches every control of Repeat and opens no menu, and Return applies it ([#118])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#118]: https://github.com/airshiplabs/plaintask/pull/118
[#125]: https://github.com/airshiplabs/plaintask/pull/125
[#128]: https://github.com/airshiplabs/plaintask/pull/128
