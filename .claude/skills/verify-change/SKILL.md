---
name: verify-change
description: Prove a change works end to end before a pull request - find the surfaces it touches, run the gates, drive each surface as a person or an agent would, and record a proof for the exact files. Load before you open a pull request, when a hook blocks `gh pr create` for want of a proof, or when asked to verify, prove or check a change.
---

# Verify a change

A change is done when it is proven on every surface it can break, and the proof is on disk for the files as they are. `verify.mjs` finds the surfaces, runs the gates, records each claim with the command that proves it, and writes the proof. A hook (`.claude/hooks/require-proof.mjs`) blocks `gh pr create` until that proof says proven.

```sh
node .claude/skills/verify-change/scripts/verify.mjs help
```

## The pass

1. `verify.mjs doctor`. Fix each `FAIL` line with the fix it prints.
2. `verify.mjs plan`. It lists the surfaces, the skill that drives each, and the gates.
3. `verify.mjs gates`. Fix what fails and run it again; a gate that passed on this tree is kept. Run it before `up` or after `down`: the tests and a driver's `launch` both rebuild `apps/desktop/dist`. A full run takes 5 to 8 minutes: start it in the background and read its result when it ends.
4. `verify.mjs up`. It starts the driver of each planned surface under one run id (`--run`, default `change`): `<run>-desktop`, `<run>-mobile`, `<run>-cli`, `<run>-sync`, `<run>-app`, `<run>-sim`.
5. Load each surface's skill and drive the change the way its user does. Record every claim:

   ```sh
   node .claude/skills/verify-change/scripts/verify.mjs assert --surface cli "capture adds the task to Inbox.md" \
     -- 'node .claude/skills/verify-cli/scripts/control-cli.mjs file --run change-cli | grep -qx -- "- \[ \] Call the tiler"'
   ```

6. `verify.mjs down`, then `verify.mjs proof`. It prints what is missing until nothing is.
7. Put the output of `verify.mjs pr-body` in the pull request description. UI evidence still goes under `## Screenshots` (the `pr-ui-evidence` skill). Commit first, then run `verify.mjs proof` once more before `pr-body`: the proof names the commit it was written at.

A test that fails in `gates` and passes alone fails under the suite's load.

Before you lengthen a wait, reproduce it: run the tests gate's command in the background as load, drive the surface in a loop under a run id of its own, and keep the transcripts of the first failure.

This is the one time a driver runs beside the tests; record no claim during it.

## Surfaces

| Surface | Skill | What a run proves |
| --- | --- | --- |
| `desktop-page` | `verify-desktop` | The desktop page in headless Chrome, real mouse and key events, the files' bytes |
| `mobile-page` | `verify-mobile` (its page tier) | The mobile page on a touch screen in headless Chrome |
| `cli` | `verify-cli` | The `plaintask` command and its MCP server on a disposable task folder, alone or on a desktop run's folder |
| `sync` | `verify-sync` | Pro sync between two Macs through a local sync server |
| `desktop-app` | `verify-desktop-app` | The built Mac app, headless: WKWebView, the Rust file layer, the App Sandbox |
| `mobile-simulator` | `verify-mobile` | The iPhone app in the iOS Simulator |

A change to `packages/core` selects the app and the command: a feature is in the app, the CLI and MCP, or it is not done. A change to a driver selects the surface it drives. A change that touches no surface is proven by its gates.

## What counts as a claim

- One claim is one sentence a reviewer can check, and one command whose exit status decides it: a `cmp` of a file's bytes, a `wait` for a row, a `grep -x` of a printed line. `true`, `echo` and a command that cannot fail prove nothing.
- A claim's command reads only files in the repository or under `.verify/`. An expected file kept elsewhere cannot be rerun by a reviewer, and its path goes into the pull request.
- `assert` records a claim only while `up` has its surface running. A surface is proven only when at least one passing claim's command runs that surface's driver; a claim that reads a build or a file without the driver is kept beside it. No check can tell whether a claim means anything: the proof prints every claim with its command so a reviewer can.
- Assert what the change does, in the words of the person or agent who uses it. Then assert what must not happen: the file's bytes unchanged after a refused save, a row gone.
- Prove each way in separately: the key, the button, the CLI command and the MCP tool are four claims.
- See each claim fail once. Before the fix, or with the expected text changed, the same command must exit non-zero. A check that never failed has not been tested.
- A failed assertion stays in the proof until the same claim passes. Fix the product, not the claim.
- An assertion counts only while the surface's sources are as they were when it ran. Edit the app after driving it and its claims are asked for again. A change to a document does not undo them.
- After an edit, `verify.mjs proof` lists each surface whose claims it asks for again. `verify.mjs up --surface <name>` (repeat the flag) starts only those; the other surfaces' claims still count.

## What the proof is

`.verify/proofs/<tree>.json` and `.md`: the tree, the commit, each gate with its exit status and its log's hash, each claim with its command, exit status and output, and each evidence file with its hash. `<tree>` is the git tree of the working folder, so the proof holds through `git commit` and ends with the next edit. `.verify/` is never committed.

A surface that cannot run here takes a waiver, and the proof says so in the pull request: `verify.mjs proof --waive 'mobile-simulator=no Xcode on this host; the iOS job covers it'`. A waiver is for a surface that cannot run, not for one that takes long.
