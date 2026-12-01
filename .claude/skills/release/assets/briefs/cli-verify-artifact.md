# Task: verify the built CLI

Check the artifact independently of the build that made it. You were given no build output, on purpose. One command installs the npm tarball into an empty folder, as `npm install --global` would, and runs the installed `plaintask`: `--version`, `--help`, then `add` and `list` on a temporary task folder. It touches no real task folder and no `~/.config/plaintask`.

## Inputs

- `version`: the CLI version being released.

## Steps

Run from the repo root. Allow 2 minutes.

1. Run `node .claude/skills/release/scripts/release.mjs verify --component cli --version <version>`.
2. Act on the exit code:

| Exit | Do |
| --- | --- |
| 0 | Every check passed. |
| 1 | Stop. Return `failed`. NOTES lists the id and `detail` of each check with `"ok": false`. |
| 2 | Stop. Return `blocked`: there is no finished build. |

## Do not

- Do not rebuild or repack to make a check pass. A failed check goes back to the person.
- Do not edit `verify.json` or `build.json`.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: verify-artifact
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
