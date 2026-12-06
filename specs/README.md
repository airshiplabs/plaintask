# specs

TLA+ models of the state machines in the code, checked with TLC, and the tests that fail when the code and a model disagree.

Each `.tla` file's header says what it models; `CHECKS` in `check.mjs` lists the configs TLC runs, and `tests/repo-rules.test.mjs` fails when a spec is missing from it.

## Commands

Run from the repo root. Java 11 or later must be on `PATH`. The first run downloads TLA+ Tools 1.7.4 (`tla2tools.jar`) into `~/.cache/plaintask-tla` and checks its SHA-256; `TLA_CACHE` sets another folder.

`pnpm check:specs` model-checks every config; CI's `test` job runs it before the tests when a change can affect a spec (`scripts/select-tests.mjs`). The conformance tests are `tests/spec-*.test.mjs`, which `pnpm test` runs with the rest.

## How a conformance test works

TLC dumps the state graph it explored (`tlc.mjs` reads it). The code's machine is pure: a state with the spec's variable names and values, and the step that moves it. For every edge of the graph the test takes the step in the code and compares where it lands with where the spec lands (`conform.mjs` for `session.ts`). For the person's actions it also checks that the code refuses exactly what the spec refuses. A rule changed on one side only fails the test, naming the state and the action.

What the tests do not prove: that `app.ts` sends `session.ts` the right event at the right time, or that `release.mjs`'s commands make the checks `ReleasePhases.tla` gives them. The browser tests in `tests/desktop-app.test.mjs` and `.claude/skills/release/scripts/release.test.mjs` cover those.

## Adding a machine

1. Make the state machine a pure table or function in the code, with its states named as the spec names them.
2. Write `specs/<Name>.tla` and `specs/<Name>.cfg`, and add the config to `CHECKS` in `check.mjs`.
3. Write `tests/spec-<name>.test.mjs`: run `check('<Name>')` and compare every edge with the code.
4. Change the code by hand once and watch the test fail.
