---
name: release
description: Release the Plaintask desktop app (notarized DMG) or CLI (npm) end to end, after finding which has changes. Use when asked to release, ship, cut, tag or publish a version or the CLI to npm, build the DMG for distribution, see if a release is needed, or resume or recover one, or prepare an iOS build for TestFlight or the App Store. Not for dev builds.
---

# Release

You orchestrate the release of one component at a time, `desktop` or `cli`. You run `survey`, `status` and `preflight` yourself, hand every other task to a fresh subagent, and stop twice for the person's approval. `node .claude/skills/release/scripts/release.mjs` does every deterministic step; its header lists the subcommands, flags, files and exit codes. Pass `--component <component>` on every command but `survey`.

After each subagent, run `status` yourself and go on only when the phase advanced: its reply is not proof.

A CLI GitHub release is never marked latest: installed apps read `appcast.xml` from the latest release, so a CLI release there breaks every app's update check. `stage` and `publish` for the CLI pass `--latest=false` (`make_latest: false`). After publishing and downloading assets to verify checksums, both desktop and CLI `publish` run `node scripts/check-latest-release.mjs` (which fails unless the latest release tag starts with `desktop-v`, has `appcast.xml`, and `https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml` returns 200), then update `airshiplabs/homebrew-tap` via `homebrew.mjs` (`Casks/plaintask.rb` or `Formula/plaintask-cli.rb`) with a signed commit matching the published checksum. A release is not done until the tap matches it. The CLI publish workflow runs the feed check as its final step. A daily workflow runs it and fails; it does not change a release. A failure: `references/recovery.md`.

## iOS builds for TestFlight and the App Store

Start from a clean branch off `origin/main`. An upload creates no GitHub release, tag or changelog section. Only desktop releases may be marked latest because Sparkle reads `appcast.xml` there.

1. Use a three-part SemVer version `X.Y.Z` with no leading zeros, suffixes or build metadata. Match the Version field in App Store Connect exactly (`1.0.0`, never `1.0`). Keep `version` identical in `apps/mobile/package.json`, `apps/mobile/src-tauri/tauri.conf.json`, `apps/mobile/src-tauri/Cargo.toml` and the `plaintask-mobile` entry in `apps/mobile/src-tauri/Cargo.lock`.
2. For each upload, increment `bundle.iOS.bundleVersion` in `tauri.conf.json` by one. Never reuse an uploaded build number. Set `CFBundleShortVersionString` to the version and `CFBundleVersion` to the new build number in all five targets in `apps/mobile/src-tauri/gen/apple/project.yml` and in each of these files under `apps/mobile/src-tauri/gen/apple/`:
   - `plaintask-mobile_iOS/Info.plist`
   - `PlaintaskWidgets/Info.plist`
   - `PlaintaskShare/Info.plist`
   - `PlaintaskWatch/Info.plist`
   - `PlaintaskWatchWidgets/Info.plist`
3. Run `node --test tests/mobile-companions.test.mjs` from the repo root. Put rustup's toolchain first on `PATH` (see `apps/mobile/README.md`), then run `pnpm tauri ios build --export-method app-store-connect --ci` in `apps/mobile`. Unzip the IPA and verify both version fields in all five bundled plists. Check the app's bundle id `com.airshiplabs.plaintask`, `Apple Distribution` signature and team `S83BW9J7XW`.
4. Upload with `xcodebuild -exportArchive -archivePath <xcarchive> -exportOptionsPlist <plist> -exportPath <dir> -allowProvisioningUpdates`; the plist sets `method` `app-store-connect`, `destination` `upload`, `teamID` `S83BW9J7XW` and `signingStyle` `automatic`. Success prints `Upload succeeded`.
5. Commit the build number as its own `chore(mobile)` commit and open a pull request.

## Do not

- Run `cut`, `pr`, `build`, `verify`, `qa`, `stage` or `publish` yourself, edit a changelog or version manifest, or run the `keep-a-changelog` scripts during a release.
- Pass a stop without the person's own answer in this conversation. Approval of one stop, or one component, is not approval of another.
- Bypass signing (`--no-verify`, unsigned commits or tags) or force-push. When signing fails, stop and report the command, its error and the fix in `references/setup.md`.
- Change a published release, run `npm publish`, `unpublish` or `deprecate`, or type an npm password or one-time password.
- Close an issue or change its type to get past the open-Bug check.

## 1. Survey

`release.mjs survey` prints, per component, `needed`, `reason` and `version`. Show the person that table first; when they named one component, release only it but say what the other needs.

- `yes`: release it.
- `undecided`: release it as far as `draft-changelog`. A drafter that returns `"version": null` found nothing a user would notice: say so and stop that component.
- `no`: say so and run nothing else for it.

Order: a release already started first, then `desktop`, then `cli`. Each runs sections 2 to 5 with its own two stops.

One case comes ahead of that order: publish the CLI to npm before the next desktop release. Settings tells people to install `plaintask-mcp`, and the published package `plaintask@0.7.0` does not ship that command. A desktop release before that CLI release would install a version without it.

## 2. Status

`release.mjs status --component <c> [--version <V>]` (`--version` only when the person named one) gives `version`, `phase`, `next`, `releaseSha` and `problems`. A phase other than `plan` means an earlier run stopped: tell the person "resuming <version> at <phase>" and continue from `next`. Each item in `problems` needs an answer first (`references/recovery.md`). `next: none` means nothing to release.

In phase `plan`, run `release.mjs preflight --component <c>` first (about 5 minutes). A `warn` check passed; show it (a `notary-profile` warning: "One-time test submission" in `references/setup.md`). Exit 2: fix what is yours (`head-at-main`: `git switch --detach origin/main`; `git-hooks`: `pnpm run prepare`); signing, notary and `publish-workflow` checks are the person's (`references/setup.md`); open Bug issues stop the release until fixed and closed. Exit 1: a quality gate failed on `origin/main`; report and stop.

## 3. Phases

One subagent per `next`, one at a time. Each brief is in `assets/briefs/`.

| `next` | Brief | Inputs besides `component` | Then |
| --- | --- | --- | --- |
| `draft-changelog` | `draft-changelog.md`, then `review-changelog.md` | reviewer: `version`, `entriesFile` | Draft and review, then stop 1 |
| `land-release-pr` | `run-command.md` | `task`, `version`, `entriesFile`, `date` if chosen | Only after stop 1 |
| `build-artifact` | desktop `build-artifact.md`; CLI `run-command.md` | `version`, `sha` = `releaseSha` (CLI also `task`) | Desktop 10 to 25 min |
| `verify-artifact` | desktop `verify-artifact.md`; CLI `run-command.md` | `version` (CLI also `task`) | |
| `qa-release` | `qa-release.md` (desktop only) | `version`, `sha` = `releaseSha` | About 30 min; asks the person once for screen control |
| `stage-release` | `run-command.md` | `task`, `version` | Then stop 2 |
| `publish-release` | desktop `run-command.md`; CLI `cli-publish-release.md` | `version` (desktop also `task`) | Only after stop 2 |
| `done` | | | Section 5 |

`task` is the `next` value. Start a general-purpose subagent, not a fork: the reviewer and verifier are worth having because they lack this context. Send only this:

```text
Release task for Plaintask. Work in the repo at <absolute repo root>; do not change directory out of it.
Read .claude/skills/release/assets/briefs/<brief> and follow it exactly.
Inputs:
component: <desktop or cli>
<name>: <value>
```

No summary of earlier phases, expectations or advice. Every brief ends with `RESULT`, `PHASE`, `FACTS`, `NOTES`. On `failed`, `blocked`, or a phase that did not advance: stop, report NOTES and the matching `references/recovery.md` row, and do not dispatch again until the cause is fixed.

**Draft and review.** These change no phase; their proof is `cut --dry-run`, which each runs. Pass the reviewer only `version` and `entriesFile`, nothing from the drafter's reply. On verdict `CHANGES`, dispatch the drafter again with `findings: <the reviewer's JSON>`, then review again; at most 2 rounds, then open findings go to stop 1.

**QA verdict.** `qa-passed`: go on. `verified` with `qa.json records release blockers`, or an open Bug problem: stop, show each issue with its link. Blockers and Bugs are fixed forward with a normal pull request; then the same version is built, verified and QA'd again.

## 4. The stops

**Stop 1, before the release pull request** (the last point where nothing has left this Mac). Show the version with `bump` and `reason`, the rendered section, each omitted commit with its reason, and the reviewer's verdict and open findings. Answers: approve → `land-release-pr`; change the entries → drafter with `notes: <their words, verbatim>`, review, back here; another version → reviewer with `version: <theirs>`, back here (it must be above the last release); a date → pass `date` (default today in UTC).

**Stop 2, before publishing** (a published release cannot be withdrawn; a fix ships as the next version). Desktop: the draft URL, tag and commit; the DMG's name, size and SHA-256, and that every installed copy offers it within 24 hours; how many `verify` checks passed and every notary log issue; the QA verdict, each row `not covered` and why, and each issue QA filed. CLI: the draft URL, tag and commit; each asset's name and SHA-256; the `verify` count; that npm versions can never be replaced; that the release is not marked latest. Answers: publish → `publish-release`; not now → stop, the draft stays and a later run resumes here; something is wrong → `references/recovery.md`, "Undo a stage", after asking.

## 5. Report

When `status` says `published`, note that `status` reads only whether the GitHub release is published, not the Homebrew tap. Completion is proved by `publish` exiting 0 with its stdout JSON and writing `release-report.md` in the release's `dist/release/` folder (desktop: `qa-report.md` beside it). Show the release URL, `release-report.md`, and its last section: the one check left to the person. The report's update-feed line is the output of `scripts/check-latest-release.mjs`, and its Homebrew tap line confirms `airshiplabs/homebrew-tap` matches the published version and SHA-256. For the 1.0 release, record the update-feed line on #310. Then return to the survey for the other component.

A failure after the release pull request merged is fixed forward and built from the new `origin/main` commit with the same version; nothing is tagged until a build passes `verify`. To rehearse the desktop build without credentials, `build --adhoc` and `verify --adhoc`; `stage` refuses that build.

`references/setup.md`: credentials and one-time setup. `references/recovery.md`: failures, undo, fix forward. `references/bad-release.md`: stop offering a published desktop release, then ship the patch. `references/changelog.md`: where entries come from and the entries file. Version numbers from 1.0.0 follow `docs/decisions/0001-one-point-zero-version-policy.md`.
