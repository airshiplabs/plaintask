# Instructions ablation: what agent-facing text earns its context

This report has two parts. First, an audit of the repo's agent-facing text: each rule a check could enforce became a check, and the prose it replaced was deleted. Then a blinded ablation eval, registered before any run, decided which of the remaining text to keep. The rule, tasks and scoring are in `PREREGISTRATION.md`, with its sha256 in `prereg.sha256`, taken before the first run. `DEVIATIONS.md` lists the two departures from it.

## Result

| | `main` | This branch |
|---|---|---|
| Root instructions (`AGENTS.md`), loaded every turn | 5,744 B | 532 B |
| Skills, feature map, READMEs, CLI principles | 573 KB | 204 KB |

The kept set is **C**, the core principle alone. Neither the domain rules (B) nor the full text (A) scored the 2 points above C that the rule asks for, under either scoring.

| Median S (0–20), 6 runs each | A full | B domain | C minimal | Decision |
|---|---|---|---|---|
| As registered | 18.29 | 18.79 | 18.29 | B < C+2 → W1 = C; A < C+2 → keep **C** |
| Corrected (re-run cancel-A-3, drop someday probe 5) | 19 | 19 | 18.62 | same: keep **C** |

The per-run scorecard is in `scorecard.md`. Each run's automated grade, judge verdict and probe log is in `results/`.

## Setup in brief

There were two tasks: add cancelling a task, and add `when … someday`. Each needed a change in core, the CLI, MCP and the desktop app. Each task ran 3 times under each condition. Each run was a fresh clone with a one-commit history, no remote and a stub `gh`, so no condition's text could leak through git.

The score was S = P + J:
- **P (0–10)** came from hidden probe tests plus three gates: typecheck, the full `pnpm test`, and valid commits.
- **J (0–10)** came from a different model judging a blinded diff (no markdown, no SHAs, no branch, random ids).

The subjects used `claude-sonnet-5-5` and the judge `claude-opus-5-5`.

The transcript audit (`results/audit.json`) found no leaks and no skill invoked in any of the 19 runs.

## What was never opened

No A run invoked a skill, and none opened these in-scope files:
- `verify-desktop`, `checking-desktop-app` and `inspect-ui-pixels`
- `apps/desktop/README.md`, `specs/README.md`, `packages/core/README.md`
- every design-system README
- 11 of the 18 feature-map files

What runs did open:

| File | Opened by |
|---|---|
| `docs/cli-principles.md` (now `docs/cli-principles/`) | 6 of 6 A runs |
| `docs/file-format.md` | 5 of 6 A runs |
| feature-map README and the feature files the task touched | A runs |
| the `keep-a-changelog` skill | 3 of 6 A runs, read as a file, not invoked |

## Where text helped and where it hurt

- **Cancel:** all conditions tied on probes (12/12). The judge gave A 8, 9, 8 and B and C 9 each, so the extra text bought nothing here.
- **Someday:** A beat C by 0.3–2 points a run, mostly from the judge. C twice drew a raw checkbox in `app.ts`, which the design-system READMEs would have warned against, and copied the `someday` rule into both the CLI and MCP. A was not safe either: `someday-A-3` broke the Inbox rule in `docs/file-format.md` 6.1 (probe 7), with that spec in its context.
- **Cost and length:** roughly the same in every condition, $0.42–0.80 and 20–38 turns a run.

## Failure modes turned into checks

The registered rule turns a failure seen in 2 or more runs into a test or lint, not new prose.

| Failure | Runs | Check |
|---|---|---|
| Running `when "Learn Italian" <day>` twice changed `Learn Italian verbs` (a bug already on `main`) | every someday run | Core matches the whole title across changed and unchanged tasks; `tests/cli.test.mjs` "a second run names the task the first changed" |
| The `when`/`due`/`repeat` word rule was copied into both the CLI and MCP, and the copies drifted: MCP's repeat refusal left out monthly and yearly | 5 of 9 someday runs, plus the drift already on `main` | `valueOf` and `VALUE_WORDS` in core; a repo rule fails any `apps/cli/src` file that reads the words itself |
| A raw `<input>` or `<button>` in the app instead of a design-system component | 3 (every C someday run) | A repo rule: each control in `apps/desktop/src` has a `pt-` class (the three older ones are listed, and the list is closed) |
| A shortcut with no control a mouse can use (cancel only on `X`) | 7 of 10 cancel runs | Each shortcut in `shortcuts.ts` names its control, and the app test finds it on screen |
| MCP's "needs date" hint left out `someday` | 4 | It now comes from `VALUE_WORDS`, the same text the refusal uses |

## Deleted, and kept anyway

**Deleted, per the rule:**
- the `AGENTS.md` rules section
- the `inspect-ui-pixels` SKILL.md (its scripts and their tests stay, as they did in C)
- `packages/core/README.md` and `specs/README.md`
- every design-system README

**Kept, though in scope.** Each is read by a skill kept outside the eval's scope, or cited by code. The eval could not exercise those paths, so deleting them would break what it never measured:

| Kept | Read by |
|---|---|
| `docs/feature-map` prose | the `release` QA brief and checklist, `exploratory-qa`, `maintain-verify-desktop` |
| `apps/desktop/README.md` | `release` briefs, `exploratory-qa` |
| `verify-desktop` and `checking-desktop-app` | `release` QA, `pr-ui-evidence`, `exploratory-qa`, `maintain-verify-desktop` |
| `docs/cli-principles/` principle prose | cited by number in `packages/core` and `apps/cli` source and in tests |

**Kept outside the eval's scope**, as registered: `release`, `exploratory-qa`, `maintain-verify-desktop`, `conventional-commits`, `keep-a-changelog`, `pr-session-footer`, `pr-ui-evidence`. Each costs one description line until it is invoked.

## Limits

- **Small sample:** n = 3 per cell, one subject model, two tasks. A 2-point bar on the median is coarse: someday's A-over-C gap of about 2 points sits at the threshold.
- **Not measured:** the desktop window. The app was judged from its diff and page-tier tests. Also unmeasured: asking the user (runs were told no one would answer), releases, and PR evidence.
- **Condition C was not text-free:** it kept data that code parses, namely the parity table and stub feature-map IDs. C runs opened them.
- **The new checks are structural:** a shortcut can name an unrelated control and pass, and a `pt-` class proves a design-system class, not the right component.
- **Isolation is not a sandbox:** each subject runs with `--dangerously-skip-permissions`. Its fresh clone keeps git history out of reach, but not the rest of the machine. These runs used a disposable cloud container that held no credentials worth taking, and any re-run should too.
- **Re-running:** the harness is in `harness/` with the paths it ran under (`/home/user/.eval*`). Its probes are named `*.probe.mjs` so `pnpm test` does not run them. Exclude `evals/` from any future condition tree, or subjects can read the probes.
