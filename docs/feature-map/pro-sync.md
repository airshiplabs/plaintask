# Pro sync

Pro sync keeps the task folder the same on a person's Macs, end-to-end encrypted. The Settings window (app menu `Plaintask` → `Settings…`, or `⌘,`) has a `Pro sync` row: `Off` and `Sign in…` until this Mac signs in. Sign-in asks for the email the person paid with, then the 6-digit sign-in code sent to it. The first Mac of an account then shows the 24-word recovery key until the person ticks `I wrote these words down`. Every later Mac asks for those words. From then on the main window syncs in the background and re-reads its lists after each sync write. The page tests open `settings.html` on a stand-in with a stub server (`node --test --test-name-pattern="Pro sync|sync write" tests/desktop-app.test.mjs`). The engine, the server and the two-Mac test are in `packages/core/src/sync.ts`, `docs/sync-protocol.md` and the private sync repo.

## Sub-features

- `sync-sign-in` — `Sign in…` asks for the email, then `Send code` asks for the sign-in code, then `Sign in` signs this Mac in. With no task folder chosen, `Sign in…` says `Choose a task folder first.` and sends nothing. Covered by: desktop-app.test.mjs "Settings signs this Mac in to Pro sync"
- `sync-recovery-key` — the first Mac stores its sealed account key, then shows 24 words with a warning and `I wrote these words down`. The words stay in `device.json` until the tick, so a window closed early shows them again. A later Mac, or one that lost the race to store a key, asks for the words and names a wrong word by its place. Covered by: desktop-app.test.mjs "Settings signs this Mac in to Pro sync"
- `sync-status-line` — the foot of the sidebar and the `Pro sync` row show one line: `Syncing…`, `Synced at 2026-12-10 14:02.`, `Offline since …`, or `Sync error: …` with the reason. The main window writes the status file `sync-status` in the command's config folder on each change and every 60 seconds. Covered by: desktop-app.test.mjs "the sidebar foot and Settings show the sync status line"; sync.test.ts "the engine publishes the status each event leads to"
- `sync-status-agent` — `plaintask sync-status` and the MCP tool `sync_status` say the same line. A status more than 120 seconds old says the app is not running; a status for another folder names the folder Pro sync syncs. Covered by: cli.test.mjs "sync-status prints the line the app's status file gives"; mcp.test.mjs "each tool says the line its CLI command prints and leaves the same bytes"
- `sync-merge` — a file both Macs changed merges task by task. A change the merge cannot keep goes to a conflict copy beside the file, `Inbox (<Mac> conflicted copy <day>).md`, named after the Mac whose text it holds. Covered by: sync-merge.test.ts "merging one file both devices changed gives the table's result and conflict copy"; sync.test.ts "two devices that both changed one file end equal, with each lost change in a conflict copy classify reads"
- `sync-reread` — a file Pro sync writes shows in the window at once. During a rename the window waits, then re-reads when the rename ends. Covered by: desktop-app.test.mjs "a sync write re-reads the window"

## Gotchas

- The build talks to `PLAINTASK_SYNC_ORIGIN`, by default `https://sync.plaintask.app`. A local or staging build sets it for `build.mjs`, and widens the CSP `connect-src` with `tauri build --config`.
- `device.json` and `state.json` live in the app's data folder under `sync/`, mode 600. Delete both to sign this Mac out by hand.
- Real window: build under an identifier of your own, never `.dev`, which other sessions share.
