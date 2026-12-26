# A. The interface is small and says only what the person means

Part of [Plaintask CLI principles](README.md).

### 1. A command is a whole job

`plaintask capture "Call the tiler"` is complete. The person never names a file, an id, a line or today's date.

- Why: a person who must know two commands to finish one job has to learn how the CLI works inside.
- Check: no command needs a second command to finish its job.

### 2. Hide the folder's layout

`Inbox.md`, `Tasks.md`, ids, line endings, the order files are written in and how a failed save is put back never appear in arguments or in the output of a command that worked.

- Why: the layout will grow (projects, areas, Trash). A command that does not name it does not change when it grows.
- Tested: `tests/cli.test.mjs` (13) fails when the usage text names a `.md` file or an id. An error may name a file the person must fix.

### 3. One way to do each thing

No aliases. No short and long form of one command. No flag that repeats a command.

One exception: `plaintask-mcp` and `plaintask mcp` both start the MCP server. `plaintask-mcp` is the one Settings, `plaintask connect` and the documentation give, because an agent app config then needs no arguments. `plaintask mcp` stays because configs people saved before it run that.

- Why: two spellings of one job are two things to learn, document, test and keep working.
- Tested: `tests/repo-rules.test.mjs` (3, 4).

### 4. The common case takes no flags

A flag exists only where the CLI cannot decide for the person. Each new flag needs its reason written in the pull request.

- Why: every flag is a decision handed to every user of the command.
- Tested: `tests/repo-rules.test.mjs` (3, 4) holds the flags to `--folder`, `--help`, `--version`, `capture --to` and `view --json`. A pull request that adds one says why the CLI could not decide.

### 5. Use the app's words

The views are Inbox, Today, Upcoming and Anytime. Output uses the wording of the desktop app's messages: `Completed: Call the tiler`.

- Why: one vocabulary across the app, the CLI and the MCP server means what a person learns in one works in the others.
- Check: no word for a view or an action that the desktop app does not show.
