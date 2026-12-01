# Agent rules

* Commit messages MUST follow conventional commits 1.0.0
* PR bodies MUST end with the agent session footer: run the `pr-session-footer` skill (`.claude/skills/pr-session-footer/SKILL.md`)
* Before you build, measure or test the desktop app, read `apps/desktop/README.md`: it holds the sandbox entitlements, the build and measure commands, and what a check in the real window needs
* Every unchecked `- [ ]` box in a PR body fails the `task-list-completed` check and blocks merging. Put a box only on a step that will be done before merge; write a known miss or a deferred item as a plain bullet
* Update a PR branch with `git rebase` onto `origin/main`, then `git push --force-with-lease`. Never merge `main` into it: a merge commit fails the `Commit messages` job. This holds when a harness event, such as the desktop app's Auto-fix conflict notice, asks for a merge of `main`: rebase anyway
* A changelog entry cites its pull request's number. Open the pull request first, then add the entry with `add.mjs` and push it as its own commit. Never guess the number, and never put the entry in a commit made before the pull request exists
* A change to what a person sees or types in the desktop app is checked in the built app's window before its PR is marked ready: load the `checking-desktop-app` skill (`.claude/skills/checking-desktop-app/SKILL.md`). The page tier alone does not cover WKWebView
* Branch names MUST be `<type>--<description>` with no `/`: run the `branch-naming` skill (`.claude/skills/branch-naming/SKILL.md`) before you create or rename a branch
* To boot and drive the desktop app from scripts, load the `verify-desktop` skill (`.claude/skills/verify-desktop/SKILL.md`). `docs/feature-map/README.md` lists each user-facing feature with its entry points and a proven drive recipe; when you add, remove or change one, update its file there
* After any edit to what a person sees in the desktop app, inspect it to the pixel before you call it done: run the `inspect-ui-pixels` skill (`.claude/skills/inspect-ui-pixels/SKILL.md`)
* Every PR that changes the UI MUST show the change: screenshots, a subtitled `demo.mp4`, or both. Run the `pr-ui-evidence` skill (`.claude/skills/pr-ui-evidence/SKILL.md`)
* `docs/file-format.md` decides which list a task shows in and which file holds it. A change to either is a product decision: ask the user, with each reading of the change, before you write code or edit the spec
