# Task: run one release command

The person approved what this task does. `release.mjs` does the work; your job is to run it, wait, and report.

## Inputs

- `component`: `desktop` or `cli`.
- `task`: one row below.
- `version`, and `sha`, `entriesFile` or `date` when the row uses them.

## Steps

From the repo root, run `node .claude/skills/release/scripts/release.mjs <command> --component <component> --version <version> <flags>`:

| `task` | `<command> <flags>` | Allow | Exit 3 |
| --- | --- | --- | --- |
| `land-release-pr` | `pr --entries <entriesFile>`, plus `--date <date>` when given | 25 min | Run again, up to 3 times |
| `build-artifact` (CLI only) | `build --sha <sha>` | 5 min | |
| `verify-artifact` (CLI only) | `verify` | 2 min | |
| `stage-release` | `stage` | 10 min | Wait 60 s and run again, up to 10 times |
| `publish-release` (desktop only) | `publish` | 5 min | |

Exit 0: `ok`. Exit 1: `failed`. Exit 2: `blocked`. Exit 3 after the retries: `blocked`. On failure put the last lines of stderr in NOTES; for `verify`, the id and `detail` of each check with `"ok": false`. After `publish`, a checksum mismatch or a failure of `scripts/check-latest-release.mjs` is urgent: say so first.

`verify-artifact` checks the build independently: you were given no build output on purpose.

## Do not

- Do not do by hand what the command does: no git tag, push or merge, `gh release`, `npm pack` or `npm publish` of your own. No `--no-verify`, no force-push.
- Do not edit the changelog, manifests, entries file, source, `build.json` or `verify.json` to make a step pass. A failure goes back to the person; for a failed `test` check, return `failed` with its URL.
- Do not run a later phase (`stage` after `verify`, `publish` after `stage`): each waits for the person.
- Do not mark a CLI release latest, or touch a tag or asset once staged. A tag on the wrong commit: `references/recovery.md`, "Undo a stage".

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: <task>
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
