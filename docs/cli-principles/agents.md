# D. Built for people and agents alike

Part of [Plaintask CLI principles](README.md).

### 13. An agent can learn the whole CLI from `plaintask --help`

One screen: every command with an example, the rule for naming a task, and the exit codes. No per-command help pages.

- Why: an agent reads the help once per session. A person reads it once per month. Both need all of it in one place.
- Tested: `tests/cli.test.mjs` (13): each command, the matching rule and the three exit codes, in 40 lines or fewer.
- When a new command would take the help past 40 lines, it takes the place of one example: remove the example whose form another example or the Rules line already shows, and name the removed line in the PR body.

### 14. Every result reads well to a person and parses for a program

Default output is one plain line per result. `view --json` gives the same tasks as data. Two runs with the same folder and the same day print the same bytes.

- Tested: `tests/cli.test.mjs` (14).

### 15. An error gives the next call

An error holds the exact command to run, or the exact titles that matched, so the caller can try again without reading documentation. With [principle 9](complexity.md), trying again is always safe.

- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (15).
