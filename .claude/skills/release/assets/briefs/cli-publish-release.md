# Task: publish the CLI release and check what was published

Run one command. It publishes `plaintask-cli-<version>.tgz` to npm as `@plaintask/cli@<version>`, turns the draft GitHub release into a published one that is not marked latest, downloads the assets, compares them with the verified build, and writes `dist/release/cli-v<version>/release-report.md`. The person has approved publishing this version.

A version published to npm cannot be replaced or used again.

## Inputs

- `version`: the CLI version being released.

## Steps

Run from the repo root. Allow 5 minutes.

1. Run `node .claude/skills/release/scripts/release.mjs publish --component cli --version <version>`.
2. Act on the exit code:

| Exit | Do |
| --- | --- |
| 0 | Done. Stdout is `{"url", "publishedAt", "npm", "sha256", "report"}`. |
| 1 | Stop. Return `failed` with the last lines of stderr. A checksum mismatch after publishing, or `GitHub marks cli-v<version> as the latest release`, is urgent: say so first in NOTES. |
| 2 | Stop. Return `blocked` with the last lines of stderr. `npm asks for a one-time password` means the person runs the printed `npm publish` command themselves; put that command in NOTES. A later run of this task continues from there. |

## Do not

- Do not type or ask for an npm one-time password, and do not run `npm publish` yourself.
- Do not run `npm unpublish` or `npm deprecate`. That decision is the person's: `references/recovery.md`.
- Do not mark the release latest, set it back to draft, or delete it.
- Do not move or delete the tag, and do not replace an asset. A published release is never changed.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: publish-release
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
