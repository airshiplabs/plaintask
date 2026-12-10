# Core principle: people and their agents

Plaintask is for people who want their agents to work with their tasks. A person uses the app; an agent uses the CLI, the MCP server or the files. A feature is not done until both can use it: before you build, answer how a person will use it and how an agent will. If either has no answer, change the design. Ship each feature in the app, the CLI and MCP in one PR, with its row in the Parity table of `docs/cli-principles.md`; read that file's principles before you change a CLI command.

Before you plan a feature, run `gh pr list --state open` and build on any open PR that touches the same area, or name the overlap in your first question. When a rebase or a merged PR would change a product decision the person already made, ask about that change as its own question and name their earlier choice. Split a feature into several pull requests only when each one changes its own files; parts that edit the same files, such as one test file or one changelog, go in one pull request.

A pull request that changes what a person sees shows it under `## Screenshots`: before and after screenshots for any UI change, including a tweak to copy, spacing, or colour, and a short demo screencast when the change is an interaction or an animation. Attach the files to the pull request description. Never commit them to a branch. When nothing on screen changes, write a line starting `No UI evidence:` and the reason. The same rule is in `CONTRIBUTING.md` and the `pr-ui-evidence` skill.

# Domain language

Plaintask follows domain-driven design's ubiquitous language: [GLOSSARY.md](GLOSSARY.md). Use its terms in all code and documentation: identifiers, public API names (MCP tools, CLI commands, endpoints, SDK methods), UI copy, docs, issues and commits. Don't use a word in its Avoid column, and don't name a public API with a generic word like list, add, update, change or get. Before you use a new domain word, add it to `GLOSSARY.md` in the same pull request.

# Brand guidance

Brand guidance for UI and user-facing copy lives in `.ghost/`. Read it through the ghost CLI (`pnpm exec ghost`, after installing dependencies), not by opening the files.

- Before building UI or writing user-facing copy, run `pnpm exec ghost gather "<task>"`, then `pnpm exec ghost pull <ids>` with every id that applies.
- Before opening a PR that changes UI or user-facing copy, run `pnpm exec ghost review --base origin/main` and fix what breaks the guidance.
- After editing `.ghost/`, run `pnpm exec ghost validate`.

The ghost skill has the details. Install it with `pnpm exec ghost skill install --agent claude` (or `--agent codex`); it installs outside the repository.
