---
name: keep-a-changelog
description: Add an entry to, release, or check a CHANGELOG.md in the strict Keep a Changelog 2.0.0 format of FORMAT.md. Load before you edit any CHANGELOG.md, when a user-facing change is ready for a PR, when you cut a release, or when a check rejects one.
---

# Keep a Changelog

Never hand-edit a changelog. `add.mjs` places entries and writes links and `release.mjs` cuts a release; run either with no arguments for its usage. `validate.mjs` checks every changelog. A failure names the rule and points at `FORMAT.md`. Your part is the judgment:

1. **Is it notable?** Record it if a user of that component would notice it or must act on it. Skip refactors, tests, CI, docs and dependency bumps with no user-facing effect. Always record deprecations, removals, breaking changes and security fixes.
2. **Which changelog?** One entry per component whose behavior the user sees change; a change that ships in two gets one in each. A `packages/*` change goes in the app whose behavior changed.
3. **Which type?** Was the old behavior a bug? A vulnerability: `Security`, led by the CVE id if one exists. Another bug: `Fixed`. Intended, now different: `Changed`. New: `Added`. Still works but will go: `Deprecated`, naming the version that removes it. Gone: `Removed`. Breaking: `**Breaking:** ` under `Changed` or `Removed`, saying what breaks.
4. **The text.** One plain line for a user: what changed for them, not how the code changed. No trailing period. Details belong in the PR.
5. **When.** Open the PR first, then run `add.mjs` with its number and push the entry as its own commit. CI (`scripts/check-pr.mjs`) fails a PR whose new entries do not cite it. Cite a sha only for a commit already on `main`.

```sh
node .claude/skills/keep-a-changelog/add.mjs apps/desktop/CHANGELOG.md Fixed '#41' 'Sync no longer drops tasks edited offline'
```

## Rebase conflict

Two PRs that add to `[Unreleased]` conflict in the sections and in the link block. Keep both sides of each: every entry under its type, and the union of the link lines. Run `validate.mjs` on the file before `git rebase --continue`.

## Release

For a TestFlight or App Store upload, follow the iOS steps in `../release/SKILL.md`. An upload creates no tag or changelog section.

Pick the version from the `[Unreleased]` entries by SemVer: any `**Breaking:**` → major (minor while below 1.0.0); any `Added` or `Deprecated` → minor; else patch. Run `release.mjs`, then tag the release commit, signed, with the component's tag prefix: `git tag -s desktop-v0.2.0`.
