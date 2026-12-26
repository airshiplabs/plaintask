# Two guiding rules

Part of [Plaintask CLI principles](README.md).

**Plaintask is AI-native.** A person and an agent are equal users of the CLI. Every principle in the [other sections](README.md) must hold for both.

**The app, the CLI and the MCP server have the same features in every commit to `main`.** A pull request that adds, changes or removes a feature in one does the same in the others, in that pull request, and updates the [parity table](parity.md). `packages/core` holds each rule once, so each of the three is: take input, call the core, show the result.

**One exception: the MCP server cannot empty the Trash.** Emptying it deletes tasks for good, so a person does it, in the app or with `plaintask empty-trash`. An agent can move a task to the Trash and restore it, which can be undone. `tests/mcp.test.mjs` fails if `apps/cli/src/mcp.ts` names `emptyTrashIn`, `empty_trash` or a destructive tool.
