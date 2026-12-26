# Connect an agent

An agent app starts the Plaintask MCP server from one command in its config, `plaintask-mcp`. The Settings window (`⌘,`) shows the install command and the config under `Connect an agent`, with a copy button for each. From a terminal, `plaintask connect` prints the same config and `plaintask connect codex` the one for Codex. Both read the text from `packages/core/src/connect.ts`. Nothing is written: the person pastes the config into their agent app.

## Sub-features

- `connect-shown` — the row has three steps: install, paste, restart. Covered by: desktop-app.test.mjs "Settings shows how to connect an agent app"
- `connect-copy` — `Copy command` and `Copy configuration` copy the text shown, and the row says `Copied.` Covered by: desktop-app.test.mjs "Settings shows how to connect an agent app" (the page; the Mac's clipboard is the built app only)
- `connect-codex` — `I'm using Codex` shows the config for `~/.codex/config.toml`, and `I'm using another app` goes back. Covered by: desktop-app.test.mjs "Settings shows how to connect an agent app"
- `connect-copy-failed` — a refused copy says `Could not copy. Select the text and press ⌘C.`, and the text can be selected. Covered by: desktop-app.test.mjs "a copy in Settings that fails says to select the text"
- `connect-fits` — every row shows without scrolling when Pro sync is off. Covered by: desktop-app.test.mjs "the Settings window shows every row without scrolling"
- `connect-cli` — `plaintask connect` prints the config alone, with no task folder set, and refuses flags and other words. Covered by: cli.test.mjs "connect prints the config for an agent app"; cli.test.mjs "connect refuses any other argument"
- `connect-server` — `plaintask-mcp` with no arguments answers as the MCP server; `--folder` fixes the folder. Covered by: mcp.test.mjs "plaintask-mcp with no arguments is the MCP server"; mcp.test.mjs "plaintask-mcp takes only --folder"

## Gotchas

- `plaintask-mcp` ships in the first CLI release after 0.7.0. npm `plaintask@0.7.0` ships only the `plaintask` command. With 0.7.0 or an older package installed, step 1 updates it.
- The agent works on the `Command line` row's folder, or on the task folder when the command has none.
- The app does not check that `plaintask-mcp` is installed: the sandbox hides the person's `PATH` from it.
