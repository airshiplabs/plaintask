Release Plaintask CLI {{version}}.

## Changelog

{{changelogSection}}

## Changes

- `{{changelog}}`: `[Unreleased]` becomes `[{{version}}]`, and the link block is rewritten.
- `apps/cli/package.json` and `apps/cli/server.json`: version `{{version}}`.

`release.mjs check --component cli --version {{version}}` passed on this branch before the commit.

## After merge

The `release` skill builds `{{fileName}}` and `{{tarball}}` from the merge commit, installs the tarball and runs it, tags the commit `{{tag}}`, publishes `{{package}}@{{version}}` to npm, and publishes the GitHub release. The release is not marked latest: the desktop app reads its updates from the latest release. Nothing is tagged before the tarball passes verification.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
