# Task: publish the CLI release

The person approved publishing this version. One command has the `publish-cli.yml` workflow put `plaintask@<version>` on npm, publishes the draft GitHub release (not as latest), and compares the published assets with the verified build. A version on npm can never be replaced or used again.

## Inputs

- `component`: `cli`.
- `version`: the CLI version being released.

## Steps

From the repo root, allow 30 minutes: `node .claude/skills/release/scripts/release.mjs publish --component cli --version <version>`.

Exit 0: `ok`. Exit 1: `failed` with the last lines of stderr; a checksum mismatch, `GitHub marks cli-v<version> as the latest release`, or a failure of `scripts/check-latest-release.mjs` is urgent, so say so first. Exit 2: `blocked` with the last lines of stderr. Exit 3: the workflow is still running; run the same command again, once.

## Do not

- Do not run `npm publish`, `npm unpublish` or `npm deprecate`, or start or rerun the publish workflow, yourself. Those are the person's (`references/recovery.md`).
- Do not mark the release latest, set it back to draft, delete it, move the tag or replace an asset.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: publish-release
FACTS: <the command's stdout JSON, verbatim; "none" when it printed nothing>
NOTES: <at most 5 lines: on failure, the last lines of stderr>
```
