---
name: release
description: Release a new version of the Plaintask macOS desktop app, the Plaintask CLI, or both, from start to finish. It first works out which of the two has changes to release. Desktop - changelog, version bump, release pull request, signed and notarized DMG, a QA run of the core user flows, signed git tag, and published GitHub release with the DMG attached. CLI - changelog, version bump, release pull request, npm tarball, a run of the installed command, signed git tag, npm publish, and a GitHub release. Use this skill whenever the user asks to release, ship, cut, tag, or publish a Plaintask version, to publish the CLI to npm, to build the DMG for distribution, to find out whether a release is needed, or to check on, resume, or recover a release in progress. Not for a development build of the app (`pnpm --filter @plaintask/desktop app`).
---

# Release

You are the orchestrator of a release of one component at a time: the desktop app (`desktop`) or the CLI (`cli`). Each has its own version, changelog, tag and release. You run two read-only commands yourself, hand every other task to a subagent with a fresh context, and stop twice for the person's approval. `release.mjs` does every deterministic step; subagents add judgment where a script cannot, and keep build logs out of your context.

```sh
node .claude/skills/release/scripts/release.mjs <subcommand> [flags]
```

Run it from the repo root. Its header lists every subcommand. Every subcommand but `survey` takes `--component desktop|cli`; with none it is `desktop`. Pass it on every command of a CLI release. Exit 0: done. Exit 1: a check failed. Exit 2: usage error or a missing prerequisite. Exit 3: CI or notarization is still running; run the same command again.

A release ships `Plaintask_<version>_aarch64.dmg`, for Apple Silicon Macs, built on this Mac, with `SHA256SUMS.txt` and `appcast.xml`. The tag is `desktop-v<version>`. The app updates itself through Sparkle from `appcast.xml` on the repository's latest release, which offers that same DMG, signed with the updates' EdDSA key (`references/setup.md`, `sparkle-key`).

A CLI release ships `plaintask@<version>` on npm, and `plaintask.mjs`, `plaintask-<version>.tgz` and `SHA256SUMS.txt` on a GitHub release. The tag is `cli-v<version>`. Its GitHub release is never marked latest: a CLI release marked latest would take `appcast.xml` away from every installed app.

The changelogs are `apps/desktop/CHANGELOG.md` and `apps/cli/CHANGELOG.md`. Their format, its scripts, and those tag names belong to the `keep-a-changelog` skill; this skill calls its module and never restates its rules.

## What you must not do

- Do not run `cut`, `pr`, `build`, `verify`, `qa`, `stage`, or `publish` yourself. Each belongs to a subagent.
- Do not edit `apps/desktop/CHANGELOG.md`, `apps/cli/CHANGELOG.md` or a version manifest, and do not run the `keep-a-changelog` scripts `add.mjs` or `release.mjs` during a release. `cut` adds the entries and cuts the release on the release branch.
- Do not treat a subagent's reply as proof. After each one, run `status` and go on only when the phase advanced.
- Do not pass either stop without the person's own answer in this conversation. Approval of one release, or of stop 1, is not approval of stop 2.
- Do not create an unsigned commit or tag, pass `--no-verify`, or force-push. When signing fails, stop and report the command, its error, and the fix from `references/setup.md`.
- Do not move, delete, or re-point a tag, or replace an asset, once the release is published.
- Do not mark a CLI release latest, and do not run `npm publish`, `npm unpublish` or `npm deprecate` yourself. Do not type an npm password or one-time password.
- Do not ship with a known bug. Any open issue labeled `bug` stops `preflight`, `pr`, `stage`, and `publish`. Do not close an issue or remove its label to get past that check.

## 1. Find what needs a release

```sh
node .claude/skills/release/scripts/release.mjs survey
```

Stdout is one row per component, from `origin/main`:

| `needed` | Means | Do |
| --- | --- | --- |
| `yes` | A release of it has started and is not published, or its changelog has `[Unreleased]` entries. `version` is the one in flight or the one the entries call for. | Release it. |
| `undecided` | Commits touch its paths since its last release, and no changelog entry covers them. `commits` is how many. | Release it as far as `draft-changelog`. A drafter that returns `"version": null` found no change a user would notice: tell the person there is nothing to release for it, and stop that component. |
| `no` | No commit on its paths and no entry since its last release. | Tell the person it needs no release. Run nothing else for it. |

`reason` says why, in words to show the person. The desktop paths are `apps/desktop`, `packages/core` and `packages/design-system`; the CLI paths are `apps/cli` and `packages/core`. A change to `packages/core` therefore asks both for a release.

Show the person the table before you start: each component, `needed`, `reason`, and `version`. When they asked for one component by name, release only that one, and still say what the other needs.

Release one component at a time, from sections 2 to 6. Order: a component whose release has started first, then `desktop`, then `cli`. Each component has its own stop 1 and stop 2: approval for one is not approval for the other.

## 2. Find where the release stands

```sh
node .claude/skills/release/scripts/release.mjs status --component <component> [--version <V>]
```

Pass `--version` only when the person named one. Stdout:

| Field | Use |
| --- | --- |
| `version` | The release in flight, or the one the `[Unreleased]` entries call for. `null` with `next: draft-changelog`: no version is known until the entries are drafted. `null` with `next: none`: there is nothing to release; say so and stop. |
| `phase` | One of `plan`, `pr-open`, `pr-merged`, `built`, `verified`, `qa-passed`, `staged`, `published`. A CLI release has no `qa-passed`: `verified` is followed by `stage-release`. |
| `next` | The task that moves the release forward. Go to its row in section 4. |
| `releaseSha` | The commit to build, once the release pull request is merged. Before a tag exists, a commit on `main` after the build makes this the new `origin/main` commit, with `next: build-artifact`. |
| `problems` | Each one needs an answer before you go on. `references/recovery.md` has the fix. |

A phase other than `plan` means an earlier run stopped partway. Tell the person "resuming <version> at <phase>" and continue from `next`. Do not start over.

## 3. Preflight (phase `plan` only)

```sh
node .claude/skills/release/scripts/release.mjs preflight --component <component>
```

| Exit | Do |
| --- | --- |
| 0 | Go on. A check with `warn: true` passed; show the person its `id`, `detail`, and `fix` first. `notary-profile` warns when the team has no notary submission yet: point them to "One-time test submission" in `references/setup.md`. |
| 2 | A setup or checkout check failed, and no quality gate ran. Show each failing check's `id`, `detail`, and `fix`. Fix what is yours to fix: `head-at-main` (`git switch --detach origin/main`) and `git-hooks` (`pnpm run prepare`). `signing-identity`, `signing-probe`, `notary-profile`, and the CLI's `npm-auth` are the person's: point them to `references/setup.md` and stop. `open-bugs` lists each open issue labeled `bug`: show them with their links and stop. A release does not start until each is fixed and closed. |
| 1 | A quality gate failed on `origin/main`: the changelog format check, `pnpm test`, the component's `typecheck`, or the desktop `check:rust`. Report it and stop. A release does not start from failing code. |

The gates take about 5 minutes. A CLI preflight runs no signing, notary or Sparkle check.

## 4. Run the phases

Start at the row `status` named in `next`. One subagent per row, one at a time. Every brief takes the input `component`.

| `next` | Brief | Inputs | Then |
| --- | --- | --- | --- |
| `draft-changelog` | `draft-changelog.md` | none | Review, then stop 1 |
| | `review-changelog.md` | `version`, `entriesFile` | See "Draft and review" |
| `land-release-pr` | `land-release-pr.md` | `version`, `entriesFile`, and `date` when the person chose one | Only after stop 1 |
| `build-artifact` | `build-artifact.md` | `version`, `sha` = `releaseSha` | About 10 to 25 minutes |
| `verify-artifact` | `verify-artifact.md` | `version` | |
| `qa-release` | `qa-release.md` | `version`, `sha` = `releaseSha` | About 30 minutes. The subagent asks the person once for screen control. See "QA verdict" |
| `stage-release` | `stage-release.md` | `version` | Then stop 2 |
| `publish-release` | `publish-release.md` | `version` | Only after stop 2 |
| `done` | | | Section 6 |

For `cli`, the same `next` names another brief in four rows, and `qa-release` never comes up:

| `next` | CLI brief | Inputs | Then |
| --- | --- | --- | --- |
| `build-artifact` | `cli-build-artifact.md` | `version`, `sha` = `releaseSha` | About 1 minute |
| `verify-artifact` | `cli-verify-artifact.md` | `version` | |
| `stage-release` | `cli-stage-release.md` | `version` | Then stop 2 |
| `publish-release` | `cli-publish-release.md` | `version` | Only after stop 2 |

### Dispatching a subagent

Start a general-purpose subagent, not a fork: a fork inherits this conversation, and the reviewer and the verifier are worth having only because they do not. Send this prompt and nothing else:

```text
Release task for Plaintask. Work in the repo at <absolute repo root>; do not change directory out of it.
Read .claude/skills/release/assets/briefs/<brief> and follow it exactly.
Inputs:
component: <desktop or cli>
<name>: <value>
```

Do not add a summary of earlier phases, what you expect to find, or advice. The brief holds the task.

Every brief ends in the same block:

```text
RESULT: ok | failed | blocked
PHASE: <task>
FACTS: <the script's stdout JSON>
NOTES: <at most 5 lines>
```

After each reply from `land-release-pr` onward, run `status --component <component> --version <V>`:

- The phase advanced: go to the next row.
- `RESULT: failed` or `blocked`, or the phase did not advance: stop. Report NOTES and the matching row of `references/recovery.md` to the person. Do not dispatch the same task again until the cause is fixed.

### Draft and review

Drafting and review change no phase: `status` stays at `plan` until the release pull request opens. Their proof is the exit code of `cut --dry-run`, which each of them runs.

1. Dispatch `draft-changelog.md`. Its FACTS give `version`, `bump`, `reason`, `entriesFile`, the rendered `section`, and `omitted`. `"version": null` means no commit is notable: this component needs no release. Show the person the `omitted` list with each reason, and stop this component.
2. Dispatch `review-changelog.md` with that `version` and `entriesFile`. Pass nothing from the drafter's reply.
3. Verdict `CHANGES`: dispatch `draft-changelog.md` again with the input `findings: <the reviewer's findings JSON>`, then review again. At most 2 rounds. Findings still open after round 2 go to the person at stop 1.

### QA verdict

Desktop only.

`qa-release` tests the release commit, not the DMG, against `assets/qa-checklist.md`: the flows most people use, not every edge case. It files each problem it reproduces as a GitHub issue, and a blocker also gets the label `release-blocker`. Its brief defines a blocker.

- `status` reports `qa-passed`: the verdict is `ready`. Go on to `stage-release`.
- `status` reports `verified` with a `qa.json records release blockers` problem: stop. Show the person each blocker issue and its link. A blocker is fixed forward with a normal pull request; then `status` names `build-artifact`, and the release runs build, verify and QA again with the same version.
- `status` lists an `open issues labeled "bug" block a release` problem: stop, whatever the verdict. A `bug` issue QA filed that is not a blocker still holds the release: `stage` refuses it. Show the person each issue and its link, and fix each forward the same way.

### Stop 1: version and changelog

Show the person:

1. The version, and `bump` and `reason` from the drafter.
2. The rendered section, as it will appear in the release notes. It holds the entries already in the component's changelog and the ones the drafter adds.
3. Each omitted commit with its reason.
4. The reviewer's verdict and any open finding.

Ask whether to open the release pull request. This is the last point where nothing has changed outside this Mac. After it, the subagent pushes a branch, opens a pull request, and merges it into `main` when the `test` check passes.

| Answer | Do |
| --- | --- |
| Approve | Dispatch `land-release-pr.md`. |
| Change the entries | Dispatch `draft-changelog.md` with `notes: <their words, verbatim>`, review, and return to this stop. |
| A different version | Dispatch `review-changelog.md` with `version: <theirs>` and the same `entriesFile`, then return to this stop. It must be above the last release. |
| A different date | Pass it as `date: <YYYY-MM-DD>` to `land-release-pr.md`. The section is dated today in UTC otherwise. |

### Stop 2: publish

After `stage-release`, show the person:

1. The draft release URL, the tag, and the commit.
2. The asset name, size, and SHA-256. Publishing marks the release latest, so every installed copy offers it within 24 hours.
3. How many `verify` checks passed, by count, and every notary log issue the verifier reported.
4. The QA verdict, each checklist row marked `not covered` and why, and each issue QA filed, with its link. None is labeled `bug`, or `stage` would have refused; the person decides whether any of them should hold the release.

For `cli`, show instead: the draft release URL, the tag and the commit; each asset's name and SHA-256; how many `verify` checks passed; and that publishing puts `plaintask@<version>` on npm, where a version can never be replaced or used again, and that the GitHub release will not be marked latest.

Ask whether to publish. A published release cannot be withdrawn: the tag and the asset stay as they are, and a fix ships as the next version.

| Answer | Do |
| --- | --- |
| Publish | Dispatch `publish-release.md`, or `cli-publish-release.md` for `cli`. A `blocked` reply that says npm asks for a one-time password: show the person the `npm publish` command from NOTES, wait for them to say it ran, then dispatch the brief again. |
| Not now | Stop. The draft stays. `status` reports `staged`, and a later run resumes at this stop. |
| Something is wrong | `references/recovery.md`, "Undo a stage". Ask before running it: it deletes a tag on origin. |

## 5. When something fails

`references/recovery.md` lists each failure by phase with the command that recovers it. The usual fix is to remove the cause and run the same task again: every subcommand skips work that is already done.

A build that fails after the release pull request merged is fixed forward with a normal pull request, then built from the new `origin/main` commit with the same version. Nothing is tagged until a DMG passes `verify`.

## 6. Report

When `status` reports `published`, show the person:

1. The release URL.
2. The contents of `dist/release/<version>/release-report.md` (`dist/release/cli-v<version>/release-report.md` for `cli`). For `desktop`, `qa-report.md` sits next to it.
3. Its last section: the one check no script ran, which is theirs to do.

Then go back to the `survey` table: when the other component is `yes` or `undecided` and not yet released, start it at section 2.

## Rehearsal

Desktop only. To try the build and the checks without credentials, on any checkout:

```sh
node .claude/skills/release/scripts/release.mjs build --version <V> --adhoc
node .claude/skills/release/scripts/release.mjs verify --version <V> --adhoc
```

This writes an ad-hoc-signed DMG to `dist/release/<V>-adhoc/`. It is never part of a release: `stage` refuses it, and `status` reports its presence under `problems`.

## Reference files

| File | Read it when |
| --- | --- |
| `references/setup.md` | Preflight exits 2, or signing, notarization or npm credentials fail |
| `references/recovery.md` | A task fails, `status` lists a problem, or the person wants to undo a step |
| `references/changelog.md` | The person asks where entries come from, how the version is picked, or why `cut` rejected the entries file |
| `assets/` | Templates the scripts fill: release notes, pull request body, report, the QA checklist and report, and the subagent briefs |
