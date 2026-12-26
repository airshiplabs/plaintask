# The MCP server

Part of [Plaintask CLI principles](README.md).

`plaintask-mcp` serves the CLI's jobs to an agent app over MCP, on stdin and stdout. The agent app starts it; a person never runs it. Every principle in the [other sections](README.md) holds for its tools, with a tool for a command:

- Seven tools, so an agent app sends few definitions with each turn: `view`, `capture`, `plan` (one `action` for each edit that does not tick a task off), `done`, `projects`, `find` and `sync_status`. `tests/mcp.test.mjs` holds their size to a budget. The task folder is not a tool: it is set with `plaintask folder` or in the app before the agent connects.
- A tool that worked says the line the CLI prints, and leaves the same bytes. An empty view says the app's empty state, such as `Inbox zero`.
- A tool that cannot do the job writes nothing and answers `isError` with the next call to make (15), never a protocol error, so the agent reads why.
- No tool is destructive: each action of `plan` has an action that takes it back, and `done` is taken back with `plan` action `reopen`. There is no tool to empty the Trash, which cannot be undone (see the exception in [Two guiding rules](two-guiding-rules.md)).
- The task folder is found on each call, as each CLI command finds it, so a folder set in the CLI or the app while the server runs is used.
- Calls run one at a time, in the order they came, so two changes an agent sends at once do not save over each other.
- Its text answers carry no structured copy: the same data twice would cost the agent twice the tokens.
