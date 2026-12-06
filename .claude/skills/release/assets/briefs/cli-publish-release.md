# Task: publish the CLI release

The person approved publishing this version. One command puts `plaintask@<version>` on npm, publishes the draft GitHub release (not as latest), and compares the published assets with the verified build. A version on npm can never be replaced or used again.

## Inputs

- `component`: `cli`.
- `version`: the CLI version being released.

## Steps

From the repo root, allow 5 minutes: `node .claude/skills/release/scripts/release.mjs publish --component cli --version <version>`.

Exit 0: `ok`. Exit 1: `failed` with the last lines of stderr; a checksum mismatch or `GitHub marks cli-v<version> as the latest release` is urgent, so say so first. Exit 2: `blocked` with the last lines of stderr. When npm asks for a one-time password, put the printed `npm publish` command in NOTES: the person runs it, and a later run of this task goes on from there.

## Do not

- Do not type or ask for an npm one-time password, or run `npm publish`, `npm unpublish` or `npm deprecate` yourself. Those are the person's (`references/recovery.md`).
- Do not mark the release latest, set it back to draft, delete it, move the tag or replace an asset.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: publish-release
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
