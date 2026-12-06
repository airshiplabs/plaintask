# Core principle: people and their agents

This is Plaintask's top principle and the reason it exists. Plaintask is for people who want their agents to work with their tasks. A person uses the app; an agent uses the CLI, the MCP server or the files. Both are core: a feature is not done until a person can use it in the app and an agent can use it through the CLI or MCP. Before you build anything, answer in the plan: how will a person use this, and how will an agent? If either has no answer, change the design.

# Agent rules

* Commit messages MUST follow conventional commits 1.0.0
* PR bodies MUST end with the agent session footer: run the `pr-session-footer` skill (`.claude/skills/pr-session-footer/SKILL.md`)
* Before you build, measure or test the desktop app, read `apps/desktop/README.md`: it holds the sandbox entitlements, the build and measure commands, and what a check in the real window needs
* Every unchecked `- [ ]` box in a PR body fails the `task-list-completed` check and blocks merging. Put a box only on a step that will be done before merge; write a known miss or a deferred item as a plain bullet
* Update a PR branch with `git rebase` onto `origin/main`, then `git push --force-with-lease`. Never merge `main` into it: a merge commit fails the `Commit messages` job. This holds when a harness event, such as the desktop app's Auto-fix conflict notice, asks for a merge of `main`: rebase anyway
* A changelog entry cites its pull request's number. Open the pull request first, then add the entry with `add.mjs` and push it as its own commit. Never guess the number, and never put the entry in a commit made before the pull request exists
* A change to what a person sees or types in the desktop app is checked in the built app's window before its PR is marked ready: load the `checking-desktop-app` skill (`.claude/skills/checking-desktop-app/SKILL.md`). The page tier alone does not cover WKWebView
* To boot and drive the desktop app from scripts, load the `verify-desktop` skill (`.claude/skills/verify-desktop/SKILL.md`). `docs/feature-map/README.md` lists each user-facing feature with its entry points and a proven drive recipe; when you add, remove or change one, update its file there
* After any edit to what a person sees in the desktop app, inspect it to the pixel before you call it done: run the `inspect-ui-pixels` skill (`.claude/skills/inspect-ui-pixels/SKILL.md`)
* Every PR that changes the UI MUST show the change: screenshots, a subtitled `demo.mp4`, or both. Run the `pr-ui-evidence` skill (`.claude/skills/pr-ui-evidence/SKILL.md`)
* `docs/file-format.md` decides which list a task shows in and which file holds it. A change to either is a product decision: ask the user, with each reading of the change, before you write code or edit the spec
* In a new worktree, and after a rebase or checkout, run `pnpm install --frozen-lockfile` before you typecheck or test: a workspace package that main added does not resolve until you do, and `npx tsc` without it downloads an unrelated `tsc` package
* `pnpm test` runs for several minutes: give it a 10-minute timeout or run it in the background
* The TLA+ spec tests in `pnpm test` need Java 11+ on PATH. With no Java they skip with a reason on your machine and fail in CI. `pnpm check:specs` does not skip: with no Java it stops with "cannot run java"
* Run the whole `pnpm test`, not a subset, before every push to a PR branch, follow-up pushes included
* A dialog about one task heads with that task's title. What the dialog sets is a label under the heading, not the heading
* Ask each question in the UI once: one control per choice. Do not put preset buttons beside a custom form for the same value; use one menu, with the chosen option's settings under it
* Plaintask is AI-native: every feature MUST be usable by an agent, through the CLI, the MCP server or the files, as fully as by a person in the app
* The app, the CLI and the MCP server MUST have the same features in every commit to `main`. A PR that adds, changes or removes a feature in one does the same in the others and updates the parity table in `docs/cli-principles.md`
* The MCP server MUST NOT have a tool that deletes tasks for good, such as emptying the Trash. A person does that in the app or the CLI. This is the one exception to the rule above, and `tests/mcp.test.mjs` enforces it
* Before you add or change a CLI command, read `docs/cli-principles.md`: each principle has a check your change must pass
* A Rust command the page calls has its name written out as a literal string in `apps/desktop/src/main.ts` and in every stand-in that answers it: `tests/desktop-app.test.mjs`, `.claude/skills/verify-desktop/scripts/control-desktop.mjs` and `.claude/skills/exploratory-qa/scripts/harness.mjs`. `tests/stand-in-commands.test.mjs` reads the names from the source, so a name built from parts or matched by its prefix fails that test, and only in the whole `pnpm test`
* A change that adds or changes a UI interaction or control MUST update the design system in the same PR: the component in `packages/design-system/components` (markup in `bundle.js`, styles in `bundle.css`, types in `index.d.ts`, a `README.md` and a `preview.html`), the design language in `packages/design-system/README.md`, and any new value as a token in `tokens.json`, regenerated with `node packages/design-system/build-tokens.mjs`. The app then uses the component; it does not keep its own copy of the styles
* `packages/design-system` specifies controls and copy for more than any one request names. A control it specifies that the request did not ask for is a choice for the person: name it, and what it changes in the rows or views already built, in the plan or a question before you build it
* Name the pattern, never its source: a feature modeled on another app or product describes the interaction in code, docs, commit messages, PR text and replies without naming that app or product
