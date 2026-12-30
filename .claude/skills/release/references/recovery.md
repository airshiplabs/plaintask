# Recovering a release

Every subcommand inspects first and skips finished work, so the default recovery is: fix the cause, run the same command again. Most `release.mjs` errors name their own fix; this file lists only the ones that do not.

`R` is `node .claude/skills/release/scripts/release.mjs`; add `--component cli` for the CLI, and read `cli-v<V>` for `desktop-v<V>` and `dist/release/cli-v<V>/` for `dist/release/<V>/`. `<branch>` is the release branch, `chore--release-desktop-v0-1-0` for 0.1.0.

| Phase | Failure | Recovery |
| --- | --- | --- |
| `cut` | `does not match the changelog format` | `after the release`: an entry in the entries file breaks the named rule; fix it. `before the release`: the changelog on `main` is already invalid; fix it in a pull request |
| `pr` | A hook rejects the commit | Read the hook's stderr (`commit-msg` judges the message, `pre-commit` the changelog). Never `--no-verify` |
| `pr` | `the release commit has no valid signature` | Nothing was pushed. Fix signing (`setup.md`, `git-signing`), `git branch -D <branch>`, run `pr` again |
| `pr` | `git push` rejected | An earlier attempt's branch is on origin. Close its pull request, `git push origin --delete <branch>`, run `pr` again |
| `pr` | The `test` check failed | Fix on the release branch with a new signed commit and push; no amend or force-push. `pr` again finds the open pull request |
| `pr` | Conflicts with `main` | Rebase the release branch onto `origin/main`, push, `pr` again |
| `build` | `pnpm`, `cargo`, or notarization `ended as Invalid` | Fix forward (below); do not revert the release pull request. For an Invalid DMG, remove `dist/release/<V>/` before building the same commit again |
| `build` | `would fail notarization` | No secure timestamp or wrong team: check the network and `signing-probe` (`setup.md`). No hardened runtime or `get-task-allow`: not a release build. Build again |
| `build`, `verify` | A codesign, `spctl` or `syspolicy_check` error not listed | Inspect read-only: `codesign -dvvv`, `codesign --verify --strict --deep -vvv`, `spctl -a -vvv -t exec`. `spctl` rejects any app before notarization; that alone is no fault. Ask before submitting to `notarytool` by hand: it uploads to Apple. Apple's notary log wins over a local check |
| `build`, `qa` | `a GitHub release for desktop-v<V> exists` | The release was staged. Undo the stage (below) first |
| `verify` | Any check fails | Do not stage. Fix the cause and build again |
| `verify` | Exit 1, yet every check is `ok` and `status` says `verified` | The script failed after the checks; the DMG passed. Do not rebuild. Fix the script forward, and stage only with the person's approval |
| `qa` | The person declined screen control | The `window` rows are `not covered`. The person decides at stop 2 whether to publish without them or run `qa-release` again |
| `stage` | `changed after it was built and verified` | Remove `dist/release/<V>/` and build again |
| `stage` | `tag desktop-v<V> on origin points at <other>` | Undo the stage |
| `stage` | `sign_update printed no signature` or `would not install as an update` | The Keychain's EdDSA key is missing or not the one `SUPublicEDKey` names. Fix `sparkle-key` or `sparkle-pubkey` (`setup.md`); an app built with the wrong key needs a new build |
| `publish` | `GitHub marks <tag> as the latest release` | `gh release edit desktop-v<V> --latest`, then `publish` again |
| `publish` | `check-latest-release.mjs` fails | The latest release is not a `desktop-v*` release that carries `appcast.xml`, or the feed URL did not return 200. Mark the newest desktop release latest again: `gh release edit desktop-v<good> --repo airshiplabs/plaintask --latest`. Then `node scripts/check-latest-release.mjs`. Never mark a `cli-v*` release latest |
| `publish` | Homebrew tap update fails after release publish | The release and feed are already live, and `release-report.md` was not written; do not re-release or mark a CLI release latest. Fix push access, `gh auth setup-git`, signing, or tap drift, then rerun `R publish --version <V>` (idempotent; skips `gh release edit` and finished `publish-cli.yml` runs) so the tap is updated and `release-report.md` is written. Running `homebrew.mjs` alone updates the tap without generating `release-report.md` |
| `publish` | `the published ... has sha256 <other>` | The release is already public, and its assets cannot be replaced. Do not `gh release upload --clobber`. Desktop: `bad-release.md`. CLI: the row below |
| CLI `build` | `pnpm pack wrote no plaintask-<V>.tgz` | `apps/cli/package.json` does not record `<V>` or its `name` changed: `R check --component cli --version <V>` |
| CLI `verify` | `tarball-files` or `version` fails | Fix `files` in `apps/cli/package.json`, or `apps/cli/build.mjs`, forward; build again |
| CLI `publish` | `the publish-cli.yml run for cli-v<V> ended failure` | Open the run's link. A 404 or `ENEEDAUTH` from npm means the trusted publisher on npmjs.com does not match the workflow (`references/setup.md`). After the fix, `gh run rerun <id>`, then `publish` again |
| CLI `publish` | `npm already has plaintask@<V>`, or a bad version on npm | Never `npm unpublish`. Ask the person; the usual answer is `npm deprecate plaintask@<V> "<reason>"`, undo the stage if unpublished on GitHub, and release the next patch |

## Fix forward

A fault in the app or the release tooling after the release pull request merged is fixed in its own pull request on `main`. The version is not used up until a tag exists.

1. Wait for any running release subcommand: they share the clean checkout.
2. Ask the person once whether to open the fix pull request and merge it when its checks pass.
3. Branch from `origin/main`, sign the commit, end the body with the `pr-session-footer` skill. A change to the shipped app gets an `[Unreleased]` entry; it ships in the next version's notes though the rebuilt artifact contains it, so tell the person, who may prefer to release `<V>` as it is and follow with a patch.
4. Squash-merge once every check finished and passed (GitHub refuses auto-merge while any check runs).
5. `status` then names `build-artifact` and the new `releaseSha`. Build, verify and QA again with the same version.

## Undo a stage

Only while the release is a draft. Ask the person first: it deletes a tag on origin.

```sh
gh release delete desktop-v<V> --yes
git push origin :refs/tags/desktop-v<V>
git tag -d desktop-v<V>
```

Then build, verify and QA again if the artifact is to change, and stage again.

## After publishing

A published release keeps its tag and its assets. GitHub still allows an edit to the notes and a change to which release is latest. A bad release gets a line in its notes saying so, and the fix ships as the next patch. For a desktop release that should stop reaching installed Macs, follow `bad-release.md`. Do not delete the release or the tag: once an immutable release is deleted, that tag name cannot be used again.

## Start over

Before `stage`, nothing public exists but the release commit on `main`. Remove `dist/release/<V>/` and run `status`.
