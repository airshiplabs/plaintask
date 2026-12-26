# Core principle: people and their agents

Plaintask is for people who want their agents to work with their tasks. A person uses the app; an agent uses the CLI, the MCP server or the files. A feature is not done until both can use it: before you build, answer how a person will use it and how an agent will. If either has no answer, change the design. Ship each feature in the app, the CLI and MCP in one PR, with its row in the Parity table of `docs/cli-principles/parity.md`; read the principles in `docs/cli-principles/` before you change a CLI command.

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

# Verification

Prove a change end to end before you open a pull request: the `verify-change` skill. A hook (`.claude/hooks/require-proof.mjs`) blocks `gh pr create` until `.verify/proofs/` holds a proof for the files as they are.

```sh
V=.claude/skills/verify-change/scripts/verify.mjs
node $V doctor   # the dev environment, with the fix for each failing line
node $V plan     # the surfaces this change touches, the skill that drives each, the gates
node $V gates    # tests, typecheck, Rust, specs, changelog, brand
node $V up       # start every planned surface; drive each, and record each claim with `assert`
node $V proof    # after `down`: write the proof, or print what is missing
```

| Surface | Skill | Runs |
| --- | --- | --- |
| Desktop page | `verify-desktop` | The page in headless Chrome, real mouse and keys, stand-in Rust commands |
| Built Mac app | `verify-desktop-app` | The sandboxed app, headless, through its verification channel (cargo feature `verify`, never in a release) |
| Command and MCP | `verify-cli` | `plaintask` and `plaintask mcp`, alone or on a desktop run's task folder |
| Pro sync | `verify-sync` | Two Macs and a local stand-in for the sync server |
| iPhone and iPad | `verify-mobile` | The page on a touch screen, and the app in the iOS Simulator |

UI verification is headless: the person is using this Mac. Never open a window on their screen, bring an app to the front, or take the mouse or keyboard to verify a change. Every surface above runs without a visible window; don't open Simulator.app or a headed browser.

What needs macOS itself (the folder panel, a drag, the Dock, an update) stays with `checking-desktop-app`, which takes the person's screen. List those checks as not verified, and run them only after the person says yes to that run. Evidence stays under `.verify/` and is never committed.

A test file under `.claude/skills/<skill>/scripts/` runs only when the root `package.json` `test` script holds that folder's glob. A file a test runs or reads without importing takes a `RUNS` or `READS` row in `scripts/select-tests.mjs`. Each new row changes the expected lists in `tests/select-tests.test.mjs`: update them in the same commit.
