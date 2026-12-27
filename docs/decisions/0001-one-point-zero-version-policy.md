# 1.0 version and compatibility policy

## Status
Accepted

## Context

Plaintask 1.0 is the release gate in [#310](https://github.com/airshiplabs/plaintask/issues/310). Before the version changes, the desktop app was 0.10.0 (`desktop-v0.10.0`), the CLI, the npm package `plaintask`, and the MCP Registry entry `io.github.airshiplabs/plaintask` were 0.7.0 (`cli-v0.7.0`), and the iPhone and iPad app was 0.1.0. Below 1.0.0 a breaking changelog entry bumps the minor version. From 1.0.0 it bumps the major. That rule is already what the release skill computes (`.claude/skills/release/scripts/plan.mjs`, the comment at lines 91–93 and the branches at lines 117–126) and what `.claude/skills/keep-a-changelog/SKILL.md` states under Release.

[#310](https://github.com/airshiplabs/plaintask/issues/310) freezes scope: 1.0 ships the desktop app that 0.10.0 already ships, plus fixes merged since, the CLI and MCP server, and the public spec at `docs/file-format.md`. It adds no feature. Paid sync is out of the launch. This decision follows that freeze.

The spec's format rules and its byte rule are different lines. Section 9.1 (`docs/file-format.md` lines 389–395) is only the format version:

- Line 391: a root with no `.plaintask/format` is format 1.
- Line 393: a version is raised only by a change that would make an older writer damage the folder. Adding a field, a front matter key, a view, or an optional file does not raise it.
- Line 394: a reader that finds a version higher than its own must open the folder read-only and say why.
- Line 395: a writer must not lower the version.

The byte-for-byte rule is principle 2, line 10: a writer must keep every byte it does not mean to change, and lines, keys, tokens, and files it does not understand stay exactly as they are. The same duty is restated for line endings and a byte order mark (lines 30–31), for unknown files under `.plaintask/` (line 385: a reader keeps files in it that it does not know), and for a format 1 writer (lines 421–422: change only the bytes an edit needs; keep every line, token, key, and file it does not understand). This decision cites those lines. It does not add a rule the spec does not already state.

Tags keep the prefixes in `.claude/skills/keep-a-changelog/FORMAT.md`: `desktop-v` and `cli-v`. `SUFeedURL` in `apps/desktop/src-tauri/Info.plist` (lines 6–7) is `https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml`. A CLI release is published with `--latest=false` so it does not become that feed (`.claude/skills/release/SKILL.md`, and `release.mjs` `NOT_LATEST`).

## Decision

The GitHub release of 1.0.0 covers two components, cut together:

- The desktop app, tag `desktop-v1.0.0`, marked latest on GitHub.
- The CLI and the MCP server, which are one package. Tag `cli-v1.0.0`. npm package `plaintask` at 1.0.0. MCP Registry server `io.github.airshiplabs/plaintask` at 1.0.0. This release is not marked latest.

1.0.0 is an explicit version chosen for both components. It is not inferred from a `**Breaking:**` entry. The desktop app moves from 0.10.0 and the CLI from 0.7.0 straight to 1.0.0, as [#310](https://github.com/airshiplabs/plaintask/issues/310) proposes.

After 1.0.0 each component has its own changelog, its own tag, and its own semver. A breaking change in one does not bump the other. The MCP Registry version is the npm package version, because one publish writes both.

Semver applies from 1.0.0 on, which is the rule the release skill already implements:

- A `**Breaking:**` entry bumps the major version (1.4.2 becomes 2.0.0).
- An Added or Deprecated entry bumps the minor version.
- Otherwise the patch version bumps.
- Below 1.0.0, a breaking entry still bumps the minor version. 1.0.0 is the point that changes.

The iPhone and iPad app moves independently to `1.0.0`. App Store Connect's Version and `CFBundleShortVersionString` on the app and its companions must match the three-part SemVer version (`X.Y.Z`) in `apps/mobile/src-tauri/tauri.conf.json`. Each TestFlight or App Store upload increments the build number across all five targets. An upload creates no `desktop-v` or `cli-v` release and is never marked latest. Sparkle keeps reading the desktop release's `appcast.xml`.

### What is a breaking change

A breaking change gets a `**Breaking:**` changelog entry and, from 1.0.0, a major bump of the component that breaks.

File format. A change is breaking when a 1.x reader would fail to read a task folder a 1.0 writer wrote, or a 1.x writer would stop keeping the bytes principle 2 and lines 421–422 require. Raising `.plaintask/format` is that kind of change, so it is a new major of both the desktop app and the CLI, not a 1.x release. Adding a field, a front matter key, a view, or an optional file does not raise the format version (line 393) and is not breaking.

CLI. The list in `docs/cli-principles/versions.md` is the CLI contract:

- the name of a command or a flag, and the arguments it takes
- exit codes 0, 1, and 2, and which result gets which
- the line a command prints when it worked
- the fields of `view --json`
- the paths `~/.config/plaintask/folder` and `~/.config/plaintask/app-folder`

The wording of an error, and of `--help`, may change in any release. That sentence in the Versions section stays.

MCP. Six tool names and their input and output schemas are stable for every 1.x release of the package: `view`, `capture`, `plan`, `done`, `projects`, and `find`. The schemas are the `inputSchema` values in `apps/cli/src/mcp.ts` (lines 30–90) and the result shape beside them (lines 113–115): one text content block, `isError` when the tool refuses, and a JSON-RPC error only for a malformed request (lines 241–242). `plan`'s `action` enum is the core action list without `done`: `reopen`, `rename`, `plan`, `unplan`, `when`, `due`, `repeat`, `delete`, `restore`, `claim`, `release` (`packages/core/src/commands.ts` line 13). A success string is the line the CLI prints, so a breaking CLI success line is a breaking MCP result too.

Removing a tool, renaming one, removing or renaming a required property, or changing an enum value is breaking. Adding an optional property that old callers can omit is not. Error prose may change, as it may on the CLI.

`sync_status` is a seventh tool in `mcp.ts` (lines 92–97) and in `docs/cli-principles/mcp-server.md`. [#310](https://github.com/airshiplabs/plaintask/issues/310) does not name it, and paid sync is out of the 1.0 launch. It is outside this promise: a change to its schema is not a breaking change. Removing the tool still follows the deprecation rule below, because an agent can call it today. That is the one place this decision is narrower than the current principles page, and it matches the scope freeze.

### File-format promise for 1.x

A 1.x desktop app and a 1.x CLI read every task folder, and every file in it, that a 1.0 desktop app or a 1.0 CLI wrote. Through the whole 1.x line the format version stays 1. Writers keep principle 2 (line 10), the encoding rules (lines 30–33), unknown files under `.plaintask/` (line 385), and the format 1 writer rules (lines 421–423). A reader that implements only some features still keeps what it does not implement when it writes (line 425).

### Deprecation

Deprecate in a minor release. The Deprecated changelog entry names the next major as the version that removes it. Remove only in that major, as a Removed entry. Do not remove in the minor that deprecates.

A file-format field a 1.0 writer wrote is not removed inside 1.x. Removing it would break the read promise, so it waits for the next major and a format decision of its own.

### Tags and the update feed

Desktop tags stay `desktop-v*`. CLI tags stay `cli-v*`. Only a desktop release is ever marked latest. A `cli-v*` release, and any mobile tag, is not. The Sparkle feed remains `releases/latest/download/appcast.xml`.

## Consequences

The release skill's version math already matches this decision. This record does not change `plan.mjs` or a workflow. `.claude/skills/release/references/changelog.md` points here so a release reads the same rule.

A person on 1.x can keep a task folder written by 1.0, and a later 1.x writer leaves bytes it does not understand as the spec already requires. An agent on 1.x can keep calling the six tools with the schemas above.

Mobile builds can share a version across uploads. The compatibility promises above still cover the desktop app, CLI and MCP server.

How a bad desktop release is pulled off the Sparkle feed is `../../.claude/skills/release/references/bad-release.md`, not a version-number rule.
