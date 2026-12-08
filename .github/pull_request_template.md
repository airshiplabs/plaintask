## Summary

What changed, and why.

## Visual evidence

Screenshots are required for any UI change. A tweak to copy, spacing, or colour still needs a screenshot. Show before and after where something changed. Include desktop and mobile widths when both are affected, and light and dark when colour or theme is relevant.

A demo screencast is required when this pull request includes interaction or animation.

Attach screenshots and screencasts in this description (drag them onto the pull request, or paste an uploaded link). Never commit them to a branch.

Tick the box and write the reason after it when nothing on screen changes. Delete the box once a screenshot or a screencast is attached: an open box blocks merge.

- [ ] N/A: no UI change

## Testing

- `pnpm test` and `pnpm -r typecheck`.
- `pnpm --filter @plaintask/desktop check:rust` when `apps/desktop/src-tauri` changes.
- A user-facing change adds a line under `[Unreleased]` in `apps/desktop/CHANGELOG.md`.

## Review

- `Closes #N` in this body when the pull request closes an issue.
- Update the branch with `git rebase origin/main`.
- A maintainer reviews and merges. CI runs on every pull request.
