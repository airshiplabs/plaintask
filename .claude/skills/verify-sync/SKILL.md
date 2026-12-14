---
name: verify-sync
description: Run Pro sync end to end on this machine - a stand-in sync server speaking docs/sync-protocol.md over real HTTP and WebSocket, and two desktop pages ("Mac A", "Mac B") that sign in through their Settings windows and sync one task folder. Load before you prove a Pro sync change works, reproduce a sync bug, or change the sync protocol, the sign-in steps or the Settings window's Pro sync row.
---

# Verify Pro sync between two Macs

```sh
node .claude/skills/verify-sync/scripts/control-sync.mjs help
```

`up` starts three things under one run id: the server, and the desktop page runs `<id>-a` and `<id>-b`. Each Mac has its own task folder, sync records, status file and Chrome. Drive a Mac with `control-desktop.mjs --run <id>-a`, and its Settings window with `--window settings` (the `verify-desktop` skill has the commands). The page, the sync engine, the encryption and the network calls are the app's own; only the Rust commands and the server are stand-ins.

## A run

```sh
S=.claude/skills/verify-sync/scripts/control-sync.mjs; D=.claude/skills/verify-desktop/scripts/control-desktop.mjs
node $S up --run s1
node $S sign-in a --run s1      # email, code, 24 recovery words, tick
node $S sign-in b --run s1      # email, code, types the words
node $S same --run s1           # exit 0 once both folders hold the same bytes
node $D press n --run s1-a && node $D type "Order floor tiles" --run s1-a && node $D press Enter --run s1-a
node $D wait --run s1-b --selector 'li[data-row$=":Order floor tiles"]' --timeout 30000
node $S down --run s1
```

`sign-in` clicks and types in the Settings window as a person does, and prints each step. Sign in by hand, one `control-desktop` command per step, when the sign-in itself is what changed. `code` prints the code the email would carry.

## Recipes

| To prove | Do |
| --- | --- |
| A change on one Mac reaches the other | Change it on A with real input, `wait` for it on B, then `same`, then `file --run <id>-b \| cmp` |
| The server cannot read a task | `server dump \| grep -c '<a title, a file name>'` prints 0 |
| Edits made offline | `server offline`; change both Macs (`external --from <file>` replaces `Inbox.md` as another editor does); `text --selector '[data-sync-status]'` says `Offline since …`; `server online`; `same --timeout 60000`; `files a` lists a conflict copy when both changed one task |
| A Mac signed out from another | On A: `reload --window settings`, then `click --window settings --role button --name "Sign out" --nth <n>` for B's row. On B: `wait --text "Sync error: This Mac was signed out of Pro sync. Sign in again in Settings."` |
| A refused sign-in | `fill` an email that is not `--email`: `no_customer`. A wrong code five times: the code stops working. `server log` shows each answer |
| The status an agent reads | `control-cli.mjs launch --run <id>-cli --folder-of <id>-b`, then `run -- sync-status` and `mcp call sync_status`: both print the line the sidebar shows |
| Pulls in pages | `up --page-bytes 200`: every pull with more than one upload comes in pages |

## Timing

The engine scans the folder every 5 seconds and waits up to 5 seconds before an upload, so a change takes up to 10 seconds to reach the other Mac. After `server online` the engine's next try can be 30 seconds away. Use `wait --timeout 30000` and `same --timeout 60000`; never `sleep`.

## Proof standards

- `same` compares bytes on disk. A row on Mac B's screen is a second, separate claim: `wait` for it too.
- Snapshots of a Mac start with a `sync:` line: the device id, the status file's state and message. It never prints the token or the account key, and neither does the transcript.
- Each Mac's `transcript.log` has the sync commands its page called (`sync_write Inbox.md 68 bytes`). The run's own `evidence/server.log` has every request and its status.
- `down` after every run, a failed one included. It stops only what `up` started.

## What this does not prove

- The real server. The Worker in `plaintask-internal` is not run; this server is written from `docs/sync-protocol.md`, and `sync-server.test.mjs` holds it to the app's own client. A change to the protocol document changes both.
- A subscription check, the sign-in email, and the hourly limits on codes. The server has one `--email` with a subscription and sends nothing.
- The Rust sync commands (`sync_files.rs`, `sync_store.rs`): their rules are copied into `control-desktop.mjs`. `pnpm --filter @plaintask/desktop check:rust` tests the Rust.
- The app's content security policy. The page here is served over HTTP and may call any origin.
- More than the newest version of each file. The server keeps one box per file, not twenty.
