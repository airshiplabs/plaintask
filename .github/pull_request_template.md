## Summary

What changed, and why.

## Screenshots

UI changes need before and after screenshots here, including a tweak to copy, spacing, or colour. An interaction or an animation also needs a short demo screencast.

Attach the files in this description (drag them onto the pull request, or paste an uploaded link). Never commit them to a branch.

When nothing on screen changes, add a line that starts with `No UI evidence:` and give the reason.

## Testing

- `pnpm test` and `pnpm -r typecheck`.
- `pnpm --filter @plaintask/desktop check:rust` when `apps/desktop/src-tauri` changes.
- A user-facing change adds a line under `[Unreleased]` in `apps/desktop/CHANGELOG.md`.

## Review

- `Closes #N` in this body when the pull request closes an issue.
- Update the branch with `git rebase origin/main`.
- A maintainer reviews and merges. CI runs on every pull request.
