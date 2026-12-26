# The changelog in a release

Format, entry rules and rule ids belong to the `keep-a-changelog` skill (`SKILL.md`, "Add an entry"; `FORMAT.md`, "Rules"). This file covers only what a release adds.

A pull request may add its own entry under `[Unreleased]`; CI does not require one. At release time a drafter writes the missing entries to an entries file, an independent reviewer checks old and new entries against the diffs, and `release.mjs cut` adds them, cuts the release and writes the manifests. Nobody edits a changelog by hand during a release.

## The entries file

`dist/release/entries.json` (`dist/release/cli-entries.json` for the CLI): the entries to add, `[]` when `[Unreleased]` is complete.

```json
[{ "type": "Added", "ref": "#30", "text": "Inbox list backed by Inbox.md in a folder you choose" }]
```

- `ref`: the merged pull request (`plan` gives it as `pr` on each commit), or the commit's sha when it has none.
- `text`: one line, written for a person using the component.

The file can only add. A wrong entry already under `[Unreleased]` is fixed in a normal pull request before the release.

## The version

`plan --entries <file>` prints `next`, `bump` and `reason` from the entries, by the `keep-a-changelog` rule. From 1.0.0 that rule is the one in `docs/decisions/0001-one-point-zero-version-policy.md`: a `**Breaking:**` entry bumps the major, an Added or Deprecated entry bumps the minor, and anything else bumps the patch. Below 1.0.0 a breaking entry still bumps the minor. For the CLI, the "Versions" section of `docs/cli-principles/versions.md` says which changes are breaking. The person may choose another version at stop 1; it must be above the last release. 1.0.0 for the desktop app and the CLI is that kind of choice, made in the decision record, not a breaking entry.

A `check` format failure in a file `cut` wrote means it was edited afterwards: restore it with `git checkout -- <changelog>` and cut again.
