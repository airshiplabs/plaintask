# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-26

### Added

- Connect an agent app with one command, `plaintask-mcp`; `plaintask connect` prints the config ([7a1013e])

### Changed

- **Breaking:** An exact task title in a project now wins over a partial match in another list ([ab1727a])
- **Breaking:** Edits exit 1 if a project task makes the title ambiguous ([ab1727a])
- **Breaking:** If the project file is missing, `restore` exits 1 and leaves the task in the Trash ([ab1727a])

### Fixed

- The next copy of a repeating task no longer inherits the completed task’s claim ([#281])
- Unknown when and due words stay in task titles instead of becoming invalid dates ([#276])
- Project choices in ambiguity errors select the intended project ([#291])
- Project queries leave hidden metadata folders out of projects ([#277])
- Project queries skip ignored files before reading their contents ([#274])
- when, done and the other edits find tasks in project files ([#325])
- Unrecognized commands such as constructor now report an unknown-command error ([#296])
- Repeating tasks with dates before year 0100 keep their year ([#280])
- view, projects, find and their MCP tools warn about sync conflict copies, whose tasks are not shown ([#327])

## [0.7.0] - 2026-12-20

### Added

- `plaintask sync-status` and the MCP tool `sync_status` say where Pro sync stands, signed out too ([#260])
- The next CLI release can list this MCP server on the official MCP Registry ([#301])

### Changed

- find and the MCP find tool match a #tag whole and take when: or due: with a day word ([#263])
- list and add say to use view and capture, and help names the desktop app's folder ([#295])

### Fixed

- Task commands reject blank title text instead of changing an unintended task ([#283])
- View projects with the same name using their area and project names ([#273])

## [0.6.0] - 2026-12-11

### Added

- capture takes due:today, due:tomorrow, or a weekday as that date, in the CLI and MCP ([#244])

## [0.5.0] - 2026-12-10

### Added

- projects lists areas and projects, and find searches the task line and notes ([#212])
- view shows a project's open tasks: plaintask view "Q1 launch", and the MCP view tool ([#212])

### Changed

- **Breaking:** list and add are view and capture; MCP is view, capture, plan, done, projects, find ([#212])

### Removed

- **Breaking:** MCP list_tasks, add_task and change_task are gone: use view, capture, plan and done ([#212])
- **Breaking:** MCP task_folder is gone: set the folder with plaintask folder or plaintask link ([#212])

### Fixed

- rename reads when:tomorrow in the new title as a date and moves an Inbox task to Upcoming ([#209])

## [0.4.0] - 2026-12-09

### Added

- Claim a task, or give the claim back, from the command and over MCP ([#158])

### Fixed

- A delete refused by a read-only file no longer leaves an empty Trash.md, in the CLI and over MCP ([#114])
- Adding a task with a when puts it in the list that day belongs to ([#161])
- add takes when:today, when:tomorrow, or a weekday as that day, in the CLI and MCP ([#169])
- add refuses a title made only of when: tokens, in the CLI and over MCP ([#172])

## [0.3.0] - 2026-12-08

### Added

- repeat takes a rule with an end, weekly/until-2027-06-30 or daily/5x, in the CLI and over MCP ([#92])
- when and due set or remove a task's planned day and due date, in the CLI and over MCP ([#124])

### Fixed

- A command run twice on "Learn Italian" no longer changes "Learn Italian verbs" the second time ([#130])
- MCP's refusal of a repeat rule lists every rule it takes, as the CLI's does ([#130])
- MCP's list_tasks declares all four tool hints, so directories that require them accept the server ([#138])
- rename replaces a when, due or repeat typed in the new title ([#148])

## [0.2.0] - 2026-12-02

### Added

- plaintask mcp: an MCP server so agent apps can list, add and change tasks with the same commands ([#88])

## [0.1.0] - 2026-12-01

### Added

- The plaintask command: add, list, complete, reopen, rename, plan and repeat tasks from a terminal ([#41])
- `plaintask delete`, `plaintask restore` and `plaintask list trash` ([#56])
- `plaintask empty-trash` deletes every task in the Trash forever ([#58])
- `plaintask link` makes the desktop app and the command use one task folder ([#57])
- `plaintask --version` prints the version of the command ([#76])
- Install the command from npm with `npm install --global plaintask` ([#79])

### Changed

- plaintask list starts each task line with "- " so wrapped titles are easy to tell apart ([#55])
- With no folder set, commands use the desktop app's; `folder <path>` gives it to an app with none ([#67])

[Unreleased]: https://github.com/airshiplabs/plaintask/compare/cli-v0.8.0...HEAD
[0.8.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.7.0...cli-v0.8.0
[0.7.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.6.0...cli-v0.7.0
[0.6.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.5.0...cli-v0.6.0
[0.5.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.4.0...cli-v0.5.0
[0.4.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.3.0...cli-v0.4.0
[0.3.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.2.0...cli-v0.3.0
[0.2.0]: https://github.com/airshiplabs/plaintask/compare/cli-v0.1.0...cli-v0.2.0
[0.1.0]: https://github.com/airshiplabs/plaintask/releases/tag/cli-v0.1.0
[#41]: https://github.com/airshiplabs/plaintask/pull/41
[#55]: https://github.com/airshiplabs/plaintask/pull/55
[#56]: https://github.com/airshiplabs/plaintask/pull/56
[#57]: https://github.com/airshiplabs/plaintask/pull/57
[#58]: https://github.com/airshiplabs/plaintask/pull/58
[#67]: https://github.com/airshiplabs/plaintask/pull/67
[#76]: https://github.com/airshiplabs/plaintask/pull/76
[#79]: https://github.com/airshiplabs/plaintask/pull/79
[#88]: https://github.com/airshiplabs/plaintask/pull/88
[#92]: https://github.com/airshiplabs/plaintask/pull/92
[#114]: https://github.com/airshiplabs/plaintask/pull/114
[#124]: https://github.com/airshiplabs/plaintask/pull/124
[#130]: https://github.com/airshiplabs/plaintask/pull/130
[#138]: https://github.com/airshiplabs/plaintask/pull/138
[#148]: https://github.com/airshiplabs/plaintask/pull/148
[#158]: https://github.com/airshiplabs/plaintask/pull/158
[#161]: https://github.com/airshiplabs/plaintask/pull/161
[#169]: https://github.com/airshiplabs/plaintask/pull/169
[#172]: https://github.com/airshiplabs/plaintask/pull/172
[#209]: https://github.com/airshiplabs/plaintask/pull/209
[#212]: https://github.com/airshiplabs/plaintask/pull/212
[#244]: https://github.com/airshiplabs/plaintask/pull/244
[#260]: https://github.com/airshiplabs/plaintask/pull/260
[#263]: https://github.com/airshiplabs/plaintask/pull/263
[#273]: https://github.com/airshiplabs/plaintask/pull/273
[#274]: https://github.com/airshiplabs/plaintask/pull/274
[#276]: https://github.com/airshiplabs/plaintask/pull/276
[#277]: https://github.com/airshiplabs/plaintask/pull/277
[#280]: https://github.com/airshiplabs/plaintask/pull/280
[#281]: https://github.com/airshiplabs/plaintask/pull/281
[#283]: https://github.com/airshiplabs/plaintask/pull/283
[#291]: https://github.com/airshiplabs/plaintask/pull/291
[#295]: https://github.com/airshiplabs/plaintask/pull/295
[#296]: https://github.com/airshiplabs/plaintask/pull/296
[#301]: https://github.com/airshiplabs/plaintask/pull/301
[#325]: https://github.com/airshiplabs/plaintask/pull/325
[#327]: https://github.com/airshiplabs/plaintask/pull/327
[7a1013e]: https://github.com/airshiplabs/plaintask/commit/7a1013e
[ab1727a]: https://github.com/airshiplabs/plaintask/commit/ab1727a
