# C. Output is plain, exact and safe for scripts

Part of [Plaintask CLI principles](README.md).

### 10. Say the result, or what to do

A command that worked prints one line: the result and the task. A command that failed prints, on stderr, what is wrong and what to do. A command that reads tasks and worked may also print a warning on stderr, when a file beside the ones it read holds tasks it did not show.

- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (10). A new error gets its own assertion there.

### 11. Fail loudly, change nothing

A failed command writes nothing. Exit 0: done. Exit 1: could not do it. Exit 2: wrong usage.

- Why: a half-made change is worse than none, and a script must be able to tell the three apart.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (11). A new test of a failure asserts that the folder's bytes are unchanged.

### 12. Never ask a question

No prompts, no pager, no colour. stdout holds only the result, so `plaintask view today | wc -l` is right.

- Why: a prompt stops a script and an agent. Colour codes corrupt a pipe.
- Tested: `tests/cli.test.mjs` and `tests/mcp.test.mjs` (12).
- A command that cannot be undone asks nothing either, and takes no flag to confirm it: `plaintask empty-trash`. Its safety is the step before it, which can be undone: `delete` moves a task to the Trash, and `restore` brings it back.
