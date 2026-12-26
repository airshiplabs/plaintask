---
name: verify-cli
description: Run the `plaintask` command and its MCP server (apps/cli) as an agent does, on a disposable task folder with its own home folder, alone or on the task folder of a desktop page run, and capture proof - output, exit status, the JSON-RPC lines and the files' bytes. Load before you prove a CLI command or an MCP tool works, reproduce a CLI or MCP bug, or prove a feature is the same in the app, the CLI and MCP.
---

# Verify the command and its MCP server

An agent uses Plaintask through `plaintask` and through `plaintask mcp`. The helper builds the command, gives it a task folder and a home folder of its own, and runs it one step per shell command. An MCP session is a real `plaintask mcp` process spoken to in JSON-RPC over stdin and stdout, as an agent app speaks to it.

```sh
node .claude/skills/verify-cli/scripts/control-cli.mjs help
```

`docs/cli-principles/` says what each command must do; the Parity table in `docs/cli-principles/parity.md` names the app's way, the command and the tool for each feature.

## A run

1. `launch --run <id>`. It saves the task folder with `plaintask folder`, as a person does once, so later steps pass no `--folder`. `--no-folder` saves none, for what a first run says. `--now 2026-12-10T12:00:00Z` freezes the command's clock; without it, build expected files from `D="$(date +%F)"`.
2. `run -- <arguments>` is `plaintask <arguments>`. Its stdout, stderr and exit status are the command's own, so `run -- view inbox | grep -x -- '- Buy milk'` works.
3. `mcp start`, then `mcp tools`, `mcp call <tool> '<JSON>'` and `mcp request <method>`. `mcp call` exits 1 when the tool answered `isError`, and 2 on a protocol error, which no tool should give.
4. `file | cmp - <(printf '...')` after each change (`--tasks`, `--trash`, or `--name <path>` for a project). An absent file exits 3.
5. `doctor` when a step fails in a way you did not expect, then `cleanup`, a failed run included. `evidence/transcript.log` keeps every step, the files it changed and each JSON-RPC line.

## Proof standards

- A line printed does not show what was written. Compare the file's bytes after each change.
- Check what must not happen: after a refused command the exit status is not 0, stdout is empty, and the bytes are unchanged.
- A tool and its command are held to the same result: run the command on one run and the tool on another from the same seed, and `cmp` the two files. The words printed must match too.
- Run a change twice (principle 9): the second run changes no byte.
- `snapshot` shows `opened with the app:`. Anything there went to the stand-in `open`, not to the installed app. A command that should hand a folder to the app must show there.
- `--packed` runs the files `npm pack` ships. Use it for a claim about the released package.

## One task folder, three ways in

A feature is proven when the app, the command and the tool agree on one folder.

```sh
D=.claude/skills/verify-desktop/scripts/control-desktop.mjs; C=.claude/skills/verify-cli/scripts/control-cli.mjs
node $D launch --run x-desktop
node $C launch --run x-cli --folder-of x-desktop
node $C run --run x-cli -- capture "Typed by an agent"
node $D refocus --run x-desktop
node $D wait --run x-desktop --selector 'li[data-row="0:Typed by an agent"]'
node $D click --run x-desktop --role checkbox --name "Complete: Buy milk"
node $C run --run x-cli -- view inbox
node $C mcp start --run x-cli && node $C mcp call --run x-cli view '{"view":"inbox"}'
```

- `--folder-of` publishes the desktop run's folder as the app publishes its own (`app-folder` in the config folder), so the command finds it with no setup.
- The page has no file watcher: after the command writes, `refocus` the page, then `wait` for the row.
- Clean up the command's run before the desktop run. `cleanup` leaves the desktop run's folder alone.

## What this does not prove

- The write lock between the app and the command. The desktop page's stand-in takes no lock; `tests/lock.test.mjs` and the Rust tests cover it. The `verify-desktop-app` skill runs the app's own lock code, and a run here keeps its locks in its own home folder, so neither proves the two wait for each other.
- `plaintask link` and `plaintask folder` opening the real app: `open` is a stand-in here. The app's side is in `docs/feature-map/link-cli.md`.
- An agent app's own behaviour: which tool it picks and what it sends. `evals/` covers the instructions.
- The package installed from npm. `--packed` runs the packed files with this checkout's `node_modules`.
