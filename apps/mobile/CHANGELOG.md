# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A test build of the iPhone and iPad app that opens a task folder from the Files app ([#97])
- An iPhone layout: a tab bar, Browse for Anytime and Trash, and a sheet for new tasks ([#97])
- Text follows the iOS text size setting ([#97])

### Fixed

- Folding, unfolding or turning the screen keeps a half-typed title, the open list and open dialogs ([#111])
- The closed iPhone Duo keeps the tabs, the add button and the form clear of its clock ([#111])
- The new-task form stays above the keyboard after the screen turns, folds or unfolds ([#111])
- An iPhone or a closed iPhone Duo on its side keeps the lists clear of the camera ([#111])
- Cancel and Add task stay above the bar iOS draws over the keyboard ([#111])
- A list scrolled to its end keeps its end through fast folds and unfolds ([#111])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#111]: https://github.com/airshiplabs/plaintask/pull/111
