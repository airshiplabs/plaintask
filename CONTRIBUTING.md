# Contributing

Pull requests from anyone are welcome. There is no CLA and no DCO sign-off: by opening a pull request you agree your change is released under this repo's [MIT License](LICENSE).

## Before you open a pull request

1. Open an issue first for a large change, so we can agree on the approach.
2. Write each commit message, and the PR title, in [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). The `commit-msg` hook and the `Commit messages` check enforce it.
3. Run `pnpm test` and `pnpm -r typecheck`. Run `pnpm --filter @plaintask/desktop check:rust` if you touched `apps/desktop/src-tauri`.
4. For a user-facing change, add a line to `apps/desktop/CHANGELOG.md` under `[Unreleased]` (format in `.claude/skills/keep-a-changelog/FORMAT.md`).
5. Show a UI change in the pull request body, under `## Visual evidence` (the template starts that section). A screenshot is required for any UI change, including a tweak to copy, spacing, or colour: before and after where something changed, desktop and mobile widths when both are affected, light and dark when colour or theme is relevant. A demo screencast is required when the change includes interaction or animation. Tick `N/A: no UI change` and write the reason after it when nothing on screen changes. Attach the files in the pull request description. Never commit them to a branch. Delete the box once a screenshot or a screencast is attached, because an open box blocks merge.

## Review

- Link the issue a pull request closes with `Closes #N` in its body, so merging closes the issue.
- Keep history linear: update your branch with `git rebase origin/main`, not a merge.
- Every `- [ ]` box in the PR body must be checked before merge, so list only steps you will finish.
- The `Pull request` check (`scripts/check-pr.mjs`) fails a change under a UI path unless `## Visual evidence` holds an image or video link, or `N/A: no UI change` is ticked there with a reason. UI paths are the desktop and mobile screens (`apps/desktop/src`, `apps/mobile/src`, including `.css` and `.tsx`), the design-system components, tokens, and assets (`packages/design-system`; there is no `packages/ui`), and the native window, icon, menu, and dialog files named in that script.
- A maintainer reviews and merges. CI runs on every pull request. Its `test` job runs only the tests and checks the changed files can affect (`scripts/select-tests.mjs`); a push to `main` runs them all. A test that runs or reads a file it does not import must name that file in `RUNS` or `READS` there, or a pull request that changes the file skips the test.
