---
name: conventional-commits
description: Check a commit message or a pull request title against Conventional Commits 1.0.0. Load this skill before you write a commit message, when a commit-msg hook rejects a commit, or when someone asks if a message or PR title is valid.
---

# Conventional Commits

Check a message or PR title with the validator. Pipe the text in, so the shell does not change it. On failure it names each rule broken and the allowed types and scopes:

```sh
printf '%s\n' 'feat(app): add the checkout banner' | node .claude/skills/conventional-commits/validate.mjs -
```

Choose the type by what a user of the product sees change: `feat` for a new ability, `fix` for a bug they hit; `refactor`, `test`, `docs`, `ci`, `build` or `chore` when nothing changes for them.

Write a revert as a `revert` commit with a `Refs` footer, not git's `Revert "…"` header:

```text
revert: add the checkout banner

Refs: 676104e
```
