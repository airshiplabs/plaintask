# Task: build the CLI and pack the npm tarball

Run one command. It checks out the release commit, bundles the CLI into `plaintask.mjs`, packs `plaintask-cli-<version>.tgz` with `pnpm pack`, and writes both with `build.json` and `SHA256SUMS.txt` into `dist/release/cli-v<version>/`. Nothing is signed or uploaded.

## Inputs

- `version`: the CLI version being released.
- `sha`: the full commit id on `main` to build, 40 characters.

## Steps

Run from the repo root. Allow 5 minutes.

1. Run `node .claude/skills/release/scripts/release.mjs build --component cli --version <version> --sha <sha>`.
2. Act on the exit code:

| Exit | Do |
| --- | --- |
| 0 | Done. Stdout is the build record. |
| 1 | Stop. Return `failed` with the last lines of stderr. |
| 2 | Stop. Return `blocked` with the last lines of stderr. |

## Do not

- Do not run `npm pack`, `pnpm pack` or `npm publish` yourself.
- Do not edit source files to make the build pass. A build failure goes back to the person.
- Do not delete anything in `dist/release/cli-v<version>/`.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: build-artifact
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
