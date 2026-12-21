# Plaintask

[![M8ven Score](https://m8ven.ai/badge/mcp/airshiplabs-plaintask-exq2wy?v=0cd4ae1e4ddfc4467362f7bff126432e)](https://m8ven.ai/mcp/airshiplabs-plaintask-exq2wy?s=readme)

**Your tasks, open to your agents.** Plaintask is for people who want their agents to work with their tasks. You use the app; your agents use the `plaintask` command, its MCP server or the Markdown files. Every feature works both ways.

Plaintask is a to-do list and a todo list kept in plain Markdown files.

A task app that keeps your tasks in plain Markdown files, in a folder you pick. The app is free.

Plaintask Pro adds sync across devices. Sync is a paid service; the app itself stays free. Matthew decided on Dec 21, 2026 that the app's source is closed, the task folder format stays open, and paid plans cover only services that cost us money to run, starting with sync. The plan is in `docs/free-app-paid-services.md` in the private repo airshiplabs/plaintask-internal.

## Download

The macOS app is on the [releases page](https://github.com/airshiplabs/plaintask/releases). The app checks this repo's releases for updates.

The `plaintask` command needs Node 22 or later: `npm install --global plaintask`. A downloaded `plaintask.mjs` from a `cli-v` release can show `--help` and `--version` and can read a view; a save needs the lock package that the npm install includes. See its [README](apps/cli/README.md).

## What's here

| Path | What |
| --- | --- |
| `apps/desktop` | The desktop app (Tauri 2, macOS first). Build, test and release commands are in its [README](apps/desktop/README.md) |
| `apps/cli` | The `plaintask` command, for people and agents, and `plaintask mcp`, its MCP server for agent apps. Commands and tools are in its [README](apps/cli/README.md) |
| `apps/mobile` | The iPhone and iPad app (Tauri 2). A test build; see its [README](apps/mobile/README.md) |
| `packages/core` | The task rules every app shares: what the files mean, which view a task is in, how a change is saved. |
| `packages/design-system` | Tokens and components the apps draw with |
| `specs` | TLA+ models of the app's state machines, and the tests that compare the code with them |
| `GLOSSARY.md` | The domain terms to use in all code and documentation (the ubiquitous language), and the agreed public API names |
| `docs/cli-principles.md` | The rules every CLI command follows, and the table of which features the app, the CLI and the MCP server have |
| `docs/file-format.md` | How tasks, projects and areas are stored in the task folder |
| `docs/feature-map` | Each user-facing feature, where it lives in the code, and how to drive it in a test |
| `.claude/skills` | Agent skills for releases, changelogs, commit messages and checking the app |

## Develop

Needs Node 22, pnpm 10, Rust (for the desktop app's native layer), Java 11+ (for `check:specs` and the TLA+ spec tests, which `pnpm test` skips without it) and Google Chrome (for the browser tests).

```bash
pnpm install
pnpm test
pnpm -r typecheck
pnpm --filter @plaintask/desktop check:rust
pnpm check:specs
```

`pnpm install` installs the repo's git hooks: commit messages must follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). UI changes need before/after screenshots in the pull request's Screenshots section, including a tweak to copy, spacing, or colour, and interactions or animations need a short demo screencast. Never commit those files.
