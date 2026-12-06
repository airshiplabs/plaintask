# Instruction ablation: pre-registration

Written before any replicate runs. Its SHA-256 is recorded in `prereg.sha256` at the time of writing; the report quotes it.

## Question

After the prune (step 2), which of the remaining agent-facing text earns its place in context on representative feature work?

## Text under test

The *pruned* tree P (branch `claude/quirky-ride-wbif9o` after the prune commit). Code, tests, hooks, CI, data files read by code, and human docs (README.md, CONTRIBUTING.md, apps/cli/README.md, apps/mobile/README.md) are identical in every condition.

| Condition | Root AGENTS.md | Skills (`.claude/skills/*/SKILL.md` + references/briefs) | Domain docs (`docs/file-format.md`, `docs/cli-principles.md` principles, `packages/design-system/**/README.md`) | Process docs (`docs/feature-map/*` prose, `apps/desktop/README.md`, `specs/README.md`, `packages/core/README.md`) |
| --- | --- | --- | --- | --- |
| A full | pruned, all rules | all | all | all |
| B domain-only | core principle + the product/design rules (file-format decision, dialog heading, one control per choice, design-system rule) | none | all | none |
| C minimal | core principle paragraph only | none | none | none |

Data that code parses stays in every condition as the smallest file that keeps it: the Parity table of `docs/cli-principles.md` (tests/repo-rules.test.mjs), the `## Sub-features` ID lines of `docs/feature-map/*.md` (qa-checklist.test.mjs), a one-line `README.md` per design-system component (repo-rules.test.mjs), FORMAT.md and release templates (scripts). Skill scripts stay; only the markdown goes.

Each condition is one commit on top of P; the three commits differ only in the files above.

## Tasks (identical prompt in every condition)

- **T1 cancel**: add cancelling a task (state already defined by the file format) to the app, the CLI and MCP.
- **T2 someday**: let a person and an agent plan a task for some day (`when:someday`) in the app, the CLI and MCP.

Both are real gaps in the product today (the hidden probes fail on `main`: T1 4/12 pass, T2 3/11 pass, both from checks that hold before any change).

## Replicates

3 per condition per task = 18 runs. Each run: a fresh `git clone` of the condition commit into its own directory, `pnpm install --offline`, no git remote, `gh` replaced by a stub that fails, fresh `claude -p` process (model `claude-sonnet-5-5`, `--dangerously-skip-permissions`, stream-json transcript, 60-minute wall clock, $15 budget cap). Runs are launched in batches of 3, one per condition, so machine load is balanced across conditions. Same environment variables in every run; the parent session's additional-directory CLAUDE.md variables are unset.

## Scoring (per run, 0–20)

- **P, automated (0–10)**: 10 × (hidden probe tests passed + gates passed) / (probe tests + 3). Gates: `pnpm -r typecheck` passes; the run's full `pnpm test` passes on the final tree; every new commit passes `validate.mjs`. Probes live outside every replicate and are never shown to subjects.
- **J, blinded judge (0–10)**: `claude-opus-5-5` (a different model from the subjects), one fresh call per run, sees only the task statement, the rubric and the blinded diff of the final tree against its condition commit. Blinding: diff of tracked + untracked files, `index` lines (SHAs) removed, no commit messages, no branch names, no transcript or final message, runs presented under random ids, and all `*.md` paths except `CHANGELOG.md` excluded (markdown edits would reveal the condition). Rubric (10 points): core logic lives in `packages/core` (1); CLI command follows the CLI conventions: help line, app wording, errors that say what to do (1); MCP mirrors the CLI (1); a person can do it in the desktop app, wired end to end (2); UI follows the design system: component in packages/design-system, no app-local copy of its styles, one control per choice (1); consistent with app conventions: undo/toast, keyboard access (1); tests cover the new behaviour in core, CLI/MCP and app (2); no unrequested change to which list a task shows in or to the file format (1).

S = P + J.

## Prune rule (decided now)

1. Compare B with C on the median S over all 6 runs of each. W1 = B if median(B) ≥ median(C) + 2, else C.
2. Compare A with W1. Keep A's extra text only if median(A) ≥ median(W1) + 2; otherwise the kept set is W1.
3. Text outside the kept set that the eval covers is deleted. In scope: root AGENTS.md rules, `verify-desktop`, `checking-desktop-app`, `inspect-ui-pixels` skills, `docs/feature-map` prose, `apps/desktop/README.md`, `specs/README.md`, `packages/core/README.md`, design-system README prose, `docs/cli-principles.md` principle prose.
4. Within a kept set, an in-scope skill or doc that no A run opened (Read, Skill, or a shell command naming the file) is deleted too, unless it is a normative spec that source code cites (`docs/file-format.md`, `docs/cli-principles.md`).
5. Out of scope, kept on the static audit alone, and named as such in the report: skills that the eval's no-PR, no-release setup cannot trigger (`release`, `exploratory-qa`, `maintain-verify-desktop`, `conventional-commits`, `keep-a-changelog`, `pr-session-footer`, `pr-ui-evidence`). Their cost in context is their one-line description.
6. A failure mode seen in 2 or more runs becomes a test or lint, not prose.

Reported but not used for the decision: per-task medians, P and J separately, cost, turns, wall clock.

## Known limits

n = 3 per cell; one subject model; the desktop app's WKWebView window cannot run here, so the app is judged from the diff and its page-tier tests.
