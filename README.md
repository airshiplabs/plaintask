# Plaintask

[![M8ven Score](https://m8ven.ai/badge/mcp/airshiplabs-plaintask-exq2wy?v=0cd4ae1e4ddfc4467362f7bff126432e)](https://m8ven.ai/mcp/airshiplabs-plaintask-exq2wy?s=readme)

**Your tasks, open to your agents.** Plaintask is for people who want their agents to work with their tasks. You use the app; your agents use the `plaintask` command, its MCP server or the Markdown files. Every feature works both ways.

Plaintask is a to-do list and a todo list kept in plain Markdown files, in a folder you pick. The Mac app, the `plaintask` command and the MCP server are free and open source under the [MIT License](LICENSE).

## Install the Mac app

Install with Homebrew on macOS on Apple Silicon:

```bash
brew install --cask airshiplabs/tap/plaintask
```

Or download the DMG from [plaintask.app/download](https://plaintask.app/download), open it and drag Plaintask to Applications. The app runs on macOS on Apple Silicon. It checks this repo's [releases](https://github.com/airshiplabs/plaintask/releases) for updates.

On first launch, pick the folder that holds your tasks. Plaintask keeps `Inbox.md`, `Tasks.md` and `Trash.md` there. How those files are written is in the [file format spec](docs/file-format.md).

## Install the command and the MCP server

The `plaintask` command and its MCP server are one npm package, and need Node 22 or later. Run it without installing:

```bash
npx plaintask view today
```

Or install it with Homebrew or npm:

```bash
brew install airshiplabs/tap/plaintask-cli
```

```bash
npm install --global plaintask
```

After installing, run `plaintask connect` and paste the result into your agent app's MCP configuration. For Codex, run `plaintask connect codex` and paste the result into `~/.codex/config.toml`. Both configurations are also in Settings under `Connect an agent`.

```json
{
  "mcpServers": {
    "plaintask": {
      "command": "plaintask-mcp"
    }
  }
}
```

The first CLI release after 0.7.0 includes `plaintask-mcp`. Existing configurations that run `plaintask mcp` or `npx -y plaintask mcp` keep working.

The MCP server is listed in the official MCP Registry as `io.github.airshiplabs/plaintask`. It has seven tools: `view`, `capture`, `plan`, `done`, `projects`, `find` and `sync_status`. The 1.0 stability promise ([ADR 0001](docs/decisions/0001-one-point-zero-version-policy.md)) covers six of them: `view`, `capture`, `plan`, `done`, `projects` and `find`. `sync_status` is outside it. Every command and tool is in the [CLI README](apps/cli/README.md).

A downloaded `plaintask.mjs` from a `cli-v` release can show `--help` and `--version` and can read a view; a save needs the lock package that the npm install includes.

## What's here

| Path | What |
| --- | --- |
| `apps/desktop` | The desktop app (Tauri 2, macOS first). Build, test and release commands are in its [README](apps/desktop/README.md) |
| `apps/cli` | The `plaintask` command, for people and agents, and `plaintask-mcp`, its MCP server for agent apps. Commands and tools are in its [README](apps/cli/README.md) |
| `apps/mobile` | The iPhone and iPad app (Tauri 2). A test build; see its [README](apps/mobile/README.md) |
| `packages/core` | The task rules every app shares: what the files mean, which view a task is in, how a change is saved. |
| `packages/design-system` | Tokens and components the apps draw with |
| `specs` | TLA+ models of the app's state machines, and the tests that compare the code with them |
| `GLOSSARY.md` | The domain terms to use in all code and documentation (the ubiquitous language), and the agreed public API names |
| `docs/cli-principles/` | The rules every CLI command follows, and the table of which features the app, the CLI and the MCP server have |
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
