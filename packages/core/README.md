# Plaintask core

The task rules the desktop app, the CLI and the MCP server share: one copy of each rule, so every app reads and writes a task folder the same way. [docs/file-format.md](../../docs/file-format.md) is the spec; `src/index.ts` is the API.

It touches no file system, process or network (`tests/repo-rules.test.mjs`): a caller gives it a `Storage` (`read(file)`, `write(file, text)`) and today's date.
