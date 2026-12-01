# Recovering a release

`release.mjs status --version <V>` reports the phase a release is in and the task that moves it forward. Every subcommand inspects first and skips finished work, so the default recovery is: fix the cause, run the same command again.

`R` below is `node .claude/skills/release/scripts/release.mjs`. `<branch>` is the release branch: `chore--release-desktop-v0-1-0` for version 0.1.0, the form the `branch-naming` skill requires.

## Exit codes

| Exit | Means | Do |
| --- | --- | --- |
| 1 | A check failed | Read stderr. Find the row below. Do not run the next phase. |
| 2 | Usage error or missing prerequisite | Fix the command, or follow `references/setup.md`. |
| 3 | CI or notarization is still running | Run the same command again. |

## By phase

| Phase | Failure | Recovery |
| --- | --- | --- |
| `cut` | `cannot cut <V>: ... does not match the changelog format` | The message names the rule and line. `after the release` means an entry in `dist/release/entries.json` breaks it: fix that entry. `before the release` means `apps/desktop/CHANGELOG.md` on `main` is already invalid: fix it in a pull request. |
| `cut` | `[Unreleased] already has the entry` | Remove that entry from `dist/release/entries.json`. |
| `pr` | `the working tree is not clean` | Commit or remove the changes. `dist/` is ignored and can stay. |
| `pr` | The commit is rejected by a hook | `commit-msg` judges the message, `pre-commit` the staged changelog. Read the hook's stderr. Never pass `--no-verify`. |
| `pr` | `the release commit has no valid signature` | Nothing was pushed. Fix signing (`references/setup.md`, `git-signing`), delete the local release branch with `git branch -D <branch>`, run `pr` again. |
| `pr` | `git push` rejected | The release branch from an earlier attempt is on origin. Close its pull request if one is open, delete the branch with `git push origin --delete <branch>`, run `pr` again. |
| `pr` | The `test` check failed on the pull request | Fix the cause on the release branch with a new signed commit and push. Do not amend and force-push. Run `pr` again: it finds the open pull request and waits for the check. |
| `pr` | Pull request conflicts with `main` | Rebase the release branch onto `origin/main` (no merge commit), push, run `pr` again. |
| `build` | `pnpm` or `cargo` failed | Fix forward through a normal pull request. Do not revert the release pull request. Then `R build --version <V> --sha <new origin/main commit>`. The version is not used up: no tag exists yet. |
| `build` | `would fail notarization` | The message names each problem. No secure timestamp or the wrong team: check the network and `signing-probe` in `references/setup.md`. No hardened runtime or `com.apple.security.get-task-allow`: the build was not a release build. Then build again. |
| `build` or `verify` | A codesign, `spctl` or `syspolicy_check` error with no row here | Inspect read-only: `codesign -dvvv` and `codesign --verify --strict --deep -vvv` on the app, `spctl -a -vvv -t exec`, and the command's own full output. An unnotarized Developer ID app is rejected by `spctl` before notarization; that alone is not a fault. Submitting the app to `notarytool` by hand uploads it to Apple: ask the person first. Apple's notary log is the authority when a local check disagrees with it. |
| `build` | Exit 3, notarization in progress | Run the same `build` command. It resumes at the wait and does not rebuild. A team's first submission can take hours. |
| `build` | `notarization ... ended as Invalid` | `dist/release/<V>/notary-log.json` lists each file and message. Fix forward as for a build failure. Remove `dist/release/<V>/` before building the same commit again. |
| `build` | Exit 3, `app notarization ... is still in progress` | The `.app` is notarized before the DMG is made, with a 60-minute wait. Run the same `build` command. It resumes at the wait with the submission id in `build.json` (`appNotary.id`) and does not rebuild or submit again. It builds and submits again only when the app in `apps/desktop/src-tauri/target/` is no longer the one submitted. |
| `build` | `app notarization ... ended as Invalid` | `dist/release/<V>/app-notary-log.json` lists each file and message. Fix forward as for a build failure. |
| `build` | `a GitHub release for desktop-v<V> exists` | A rebuild makes a different DMG than the one staged. To rebuild, undo the stage first (below). |
| `verify` | Any check fails | Do not stage. The failed check ids are in `verify.json`. Fix the cause and build again. Until then `status` lists the failed verify under `problems` and names `build-artifact` as `next`. |
| `verify` | Exit 1, yet every check in its JSON is `ok` and `status` reports `verified` | The script failed after the checks ran; the DMG passed. Do not rebuild. Fix the script forward (see "Fix forward"), and stage only with the person's approval. |
| `qa` | `qa.json records release blockers` | QA filed each blocker with the label `release-blocker`. Fix each forward (see "Fix forward"), closing its issue from the fix pull request. Then build, verify and QA again with the same version. A new build removes `qa.json`. |
| `preflight`, `pr`, `stage` or `publish` | `open issues labeled "bug" block a release` (or the `open-bugs` preflight check) | A release ships with no open issue labeled `bug`. Fix each forward (see "Fix forward"), closing its issue from the fix pull request. After `pr`, build, verify and QA again with the same version. Never close an issue or remove its label to pass the check; if a label is wrong, ask the person. |
| `qa` | The person declined screen control | The `window` rows are `not covered` in `qa-report.md`. The verdict stands on the `page` rows; the person decides at stop 2 whether to publish without the window rows or to run `qa-release` again. |
| `qa` | `a GitHub release for desktop-v<V> exists; QA runs before stage` | The release was staged before QA ran. Undo the stage (below), run `qa-release`, then `stage` again. |
| `stage` or `publish` | `has no qa.json for sha256 ...` | QA has not run on this build, or ran on an earlier one. Run the `qa-release` task. |
| `stage` | Exit 3, `test` check not finished on the release commit | Run `stage` again when the check on `main` finishes. |
| `stage` | `no passing verify.json`, or the DMG `changed after it was built and verified` | Run `verify` again. If the DMG changed, remove `dist/release/<V>/` and build again. |
| `stage` | Tag pushed, `gh release create` failed | Run `stage` again. It keeps the tag when origin's tag points at the release commit. |
| `stage` | `tag desktop-v<V> on origin points at <other>` | See "Undo a stage". |
| `stage` | `sign_update printed no signature` or `would not install as an update` | The Keychain's EdDSA key is missing or is not the one `SUPublicEDKey` in `apps/desktop/src-tauri/Info.plist` names. Run `preflight` and fix `sparkle-key` or `sparkle-pubkey` (`references/setup.md`). An app built with the wrong key needs a new build after the fix. |
| `publish` | `GitHub marks <tag> as the latest release` | Another release is marked latest. `gh release edit desktop-v<V> --latest`, then run `publish` again. Installed copies read only the latest release's `appcast.xml`. |
| `publish` | `the published ... has sha256 <other>` | `gh release edit desktop-v<V> --draft=true`, then find out why the asset differs. Re-upload only from the verified `dist/release/<V>/`: `gh release upload desktop-v<V> dist/release/<V>/<dmg> --clobber`. Run `publish` again. |

## The CLI

Every row above that names no DMG, notary, Sparkle or QA step holds for a CLI release too: add `--component cli` to the command, read `cli-v<V>` for `desktop-v<V>`, `apps/cli/CHANGELOG.md` for the changelog, and `dist/release/cli-v<V>/` for `dist/release/<V>/`. These rows are the CLI's own.

| Phase | Failure | Recovery |
| --- | --- | --- |
| `build` | `pnpm pack wrote no plaintask-cli-<V>.tgz` | `apps/cli/package.json` at the release commit does not record `<V>`, or its `name` changed. Run `check --component cli --version <V>`. |
| `verify` | `tarball-files` fails | The tarball holds a file other than `LICENSE`, `README.md`, `dist/plaintask.mjs` and `package.json`, or lacks one. Fix `files` in `apps/cli/package.json` forward, then build again. |
| `verify` | `version` fails | The installed command printed another version. `apps/cli/build.mjs` writes the version in from `apps/cli/package.json`: fix forward, then build again. |
| `publish` | `npm asks for a one-time password` | The person runs the printed `npm publish <tarball> --access public --otp <code>` themselves. Then run `publish` again: it sees the version on npm and goes on to the GitHub release. |
| `publish` | `npm publish ...: exit 1` with `E403` or `E404` | The signed-in npm user cannot publish `@plaintask/cli`. `references/setup.md`, `npm-auth`. Nothing was published; the GitHub release is still a draft. |
| `publish` | npm has the version, and the GitHub release is still a draft | Run `publish` again. It skips npm when npm's integrity equals the verified tarball's. |
| `publish` | `npm already has @plaintask/cli@<V> with integrity <other>` | Another tarball was published as `<V>`. It cannot be replaced. Ask the person: the usual answer is `npm deprecate @plaintask/cli@<V> "<reason>"`, undo the stage, and release the next patch version. |
| `publish` | `GitHub marks cli-v<V> as the latest release` | The desktop app's update check now fails for every installed copy. At once: `gh release edit desktop-v<newest desktop version> --latest`. Then run `publish` again. |

A bad CLI release that is already on npm: never `npm unpublish`. Ask the person, then `npm deprecate @plaintask/cli@<V> "<what is wrong; use <next version>>"` and release the fix as the next patch version.

## Fix forward

A fault in the app or in this skill's tooling after the release pull request merged is fixed in its own pull request on `main`; the version is not used up until a tag exists.

1. Wait for any running release subcommand to finish: they need a clean checkout, and the fix shares it.
2. Ask the person once whether to open the fix pull request and merge it when its checks pass.
3. Branch from `origin/main` with the `branch-naming` skill, commit signed with a Conventional Commits message, and end the body with the `pr-session-footer` skill. A change to release tooling alone needs no changelog entry; a change to the shipped app gets one under `[Unreleased]` (see "A change lands after the release pull request").
4. Merge with a squash once every check on the pull request has finished and passed. GitHub refuses auto-merge while any check, required or not, is still running.
5. Run `status`. Until a tag exists, it lists the commit on `main` after the build under `problems`, and names `build-artifact` as `next` and the new `origin/main` commit as `releaseSha`. Build with that `--sha`.

## Undo a stage

Allowed only while the release is a draft. Ask the person first: this deletes a tag on origin.

```sh
gh release delete desktop-v<V> --yes
git push origin :refs/tags/desktop-v<V>
git tag -d desktop-v<V>
```

Then run `build`, `verify` and `qa-release` again if the artifact is to change, and `stage` again.

## After publishing

A published release is never changed.

- Do not move or delete the tag.
- Do not replace the asset.
- A bad release: add a line to its notes on GitHub saying so, then release the fix as the next patch version.

## A change lands after the release pull request

A fix-forward pull request after the release pull request can add a change the `[<V>]` release in `apps/desktop/CHANGELOG.md` does not mention. Its own entry goes under `[Unreleased]`, with the `keep-a-changelog` skill's `add.mjs`, and ships in the next version's notes. The DMG built from the newer commit still contains the change. Tell the person, who decides whether that is acceptable or whether to release `<V>` as it is and follow with a patch.

## Start a release over

Before `stage`, nothing public exists except the release commit on `main`. Remove `dist/release/<V>/` and run `status`.
