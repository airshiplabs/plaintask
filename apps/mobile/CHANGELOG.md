# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A test build of the iPhone and iPad app that opens a task folder from the Files app ([#97])
- An iPhone layout: a tab bar, Browse for Anytime and Trash, and a sheet for new tasks ([#97])
- Text follows the iOS text size setting ([#97])

### Changed

- VoiceOver reads the tab bar as tabs and says which one is selected ([#117])

### Fixed

- At the largest text sizes no label is cut off and no screen scrolls sideways ([#117])
- Text follows a text size change while the app is open ([#117])
- Every control takes a touch on at least 48 by 48 points ([#117])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#117]: https://github.com/airshiplabs/plaintask/pull/117
