# Task: draft the missing changelog entries

Find the changes in this release that the component's changelog does not yet list, and write an entry for each to the entries file. You decide which commits a person using the component would notice and how to word them. You do not edit the changelog, commit, or push.

## Inputs

- `component`: `desktop` or `cli`. Pass it to every `release.mjs` command as `--component <component>`. The table below gives its changelog, its paths and its entries file.
- `findings` (optional): a reviewer's findings on an earlier draft. Resolve each one.
- `notes` (optional): the person's own instructions for this draft. They outrank your judgment.

## Steps

Run every command from the repo root.

| `component` | Changelog | Paths | Entries file | What it does and does not do |
| --- | --- | --- | --- | --- |
| `desktop` | `apps/desktop/CHANGELOG.md` | `apps/desktop`, `packages/core`, `packages/design-system` | `dist/release/entries.json` | `apps/desktop/README.md` |
| `cli` | `apps/cli/CHANGELOG.md` | `apps/cli`, `packages/core` | `dist/release/cli-entries.json` | `apps/cli/README.md` |

1. Run `node .claude/skills/release/scripts/release.mjs plan --component <component>`. Its stdout lists `commits`, the commits since the component's last release that touch its paths, and `unreleased`, the entries already under `[Unreleased]`. Exit 1 with "nothing to release": stop and return `blocked`.
2. Read `.claude/skills/release/references/changelog.md` in full, then the "Add an entry" section of `.claude/skills/keep-a-changelog/SKILL.md`. That section's rules for what is notable, which type, and how to word the text are the rules here.
3. For each commit, read what it changed: `git show --stat <sha>`, then the diff of the files under the component's paths. When the subject is unclear and `pr` is set, read `gh pr view <pr> --json title,body`. The component's README says what it does and what is not built. A commit under `packages/core` is in both components' lists: write an entry only when this component behaves differently after it. For `cli`, the "Versions" section of `docs/cli-principles/versions.md` lists the changes whose entry starts with `**Breaking:** `.
4. Decide, per commit: an entry in `unreleased` already covers it; it needs a new entry; or it is omitted, with a one-line reason. One commit with two visible changes gets two entries, each citing that commit's pull request.
5. Write the entries file: the list of new entries, in the shape the references file gives. Write `[]` when `[Unreleased]` already covers every notable change. With `findings` or `notes`, start from the existing file.
6. Run `node .claude/skills/release/scripts/release.mjs plan --component <component> --entries <entries file>`. Its `next`, `bump`, and `reason` are the version the entries call for. `next: null` means the release would hold no entry: no commit is notable, so the component needs no release. Return `ok` with `"version": null` and every commit under `omitted`.
7. Run `node .claude/skills/release/scripts/release.mjs cut --component <component> --version <next> --entries <entries file> --dry-run`. Exit 1: the message names the rule; fix the entry and run it again. Exit 0: its stdout holds the release as it will be published.

## Do not

- Do not run `cut` without `--dry-run`, and do not run the `keep-a-changelog` scripts `add.mjs` or `release.mjs`. `release.mjs pr` writes the changelog on the release branch.
- Do not run `pr`, `build`, `stage`, or `publish`.
- Do not write an entry for something the diff does not show the shipped component doing.
- Do not repeat an entry that is already in `unreleased`.
- Do not drop a `feat` or `fix` commit without a reason in `omitted`.

## Return

End your reply with exactly this block and nothing after it:

```text
RESULT: ok | failed | blocked
PHASE: draft-changelog
FACTS: {"version": "<next>", "bump": "<bump>", "reason": "<reason>", "entriesFile": "<entries file>", "section": "<the section from step 7>", "omitted": [{"sha": "<sha>", "subject": "<subject>", "why": "<one line>"}]}
NOTES: <at most 5 lines: anything the person should decide, or the stderr of a failed command>
```
