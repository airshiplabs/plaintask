# Plaintask desktop

The desktop app, built with Tauri 2: five views, Inbox, Today, Upcoming, Anytime and Trash, read from `Inbox.md`, `Tasks.md` and `Trash.md` in a folder the person picks. A Rust layer owns the folder, the file and updates; a page draws the list with the design system's own `tokens.css`, `bundle.css` and `bundle.js` (`packages/design-system`). macOS first: the sandbox entitlements, the folder bookmark, Sparkle's updates and the window's traffic lights are the macOS-specific parts.

Open source under the MIT License. The agent log is not started.

## What it does

[`docs/feature-map/README.md`](../../docs/feature-map/README.md) lists each feature a person uses, with its entry points and a drive recipe; `tests/desktop-app.test.mjs` checks them on the built page. What a task file means, and which list a task shows in, is [`docs/file-format.md`](../../docs/file-format.md); `packages/core` implements it for the app and the CLI. Each file under `src/`, `src-tauri/src/` and `scripts/` says in its first lines what it holds.

Not built yet: Someday, a projects or areas view in the app, a control that moves a task back to the Inbox, saved searches, deleting a completed task, reordering, a view of completed tasks, a live file watcher.

## Commands

The scripts are in `scripts` in `apps/desktop/package.json`; run them from the repo root with `pnpm --filter @plaintask/desktop <script>`. What they do not say:

- Run `pnpm install --frozen-lockfile` first in a new git worktree: `apps/desktop/node_modules` is absent there, and the page build fails with `Could not resolve "@tauri-apps/api/core"`. The install creates it even when it prints "Already up to date".
- `PLAINTASK_ROOT=~/Tasks pnpm --filter @plaintask/desktop tauri dev` runs the app from source on that folder, with no folder panel and no sandbox.
- `pnpm --filter @plaintask/desktop app` builds `src-tauri/target/release/bundle/macos/Plaintask.app`: sandboxed, ad-hoc signed without the hardened runtime (Developer ID and hardened runtime with `APPLE_SIGNING_IDENTITY`), Sparkle's nested code signed again afterwards. Use it, not `tauri build`, for any app that must install an update.
- `pnpm --filter @plaintask/desktop measure` times launches of the built app (see Speed budgets). `pnpm test:perf`, at the repo root, runs the other budgets one test file at a time.
- `check:rust` runs clippy with warnings as errors, then the Rust tests. CI runs it on macOS when `src-tauri/` changes.
- `node .claude/skills/release/scripts/release.mjs build --version <V> --adhoc` builds an ad-hoc-signed `dist/release/<V>-adhoc/Plaintask_<V>_aarch64.dmg` to rehearse a release. The `release` skill makes the signed, notarized one.

On Linux, `tests/desktop-app.test.mjs` and `control-desktop` need `CHROME` set: they default to the macOS Chrome path. Where they run as root, as in a cloud container, Chromium will not start without `--no-sandbox`, so point `CHROME` at a two-line script that runs the Chromium binary with `--no-sandbox "$@"`. The feature-map recipes write dates with BSD `date -v+7d`; GNU `date` takes `-d +7days`.

## Sandbox

The app runs in the macOS App Sandbox (`src-tauri/Entitlements.plist`). `com.apple.security.network.client` is there because WKWebView loads no page without it inside the sandbox, the app's own bundled page included; Sparkle also reads the feed and downloads updates through it. The app makes no other network requests. Two `mach-lookup` exceptions, `<bundle id>-spks` and `<bundle id>-spki`, let it reach Sparkle's Installer.xpc, which installs an update from outside the sandbox (https://sparkle-project.org/documentation/sandboxing/). One `home-relative-path.read-write` exception, `/.config/plaintask/`, lets it write the two files that link it to the `plaintask` command (`src-tauri/src/link.rs`); the Mac App Store does not accept this exception. A build under another identifier gets its own folder, such as `~/.config/plaintask.dev/` for `com.airshiplabs.plaintask.dev`: `scripts/build-app.mjs` writes it into the entitlement, so a check of that build leaves the person's own link alone.

Launch a build through Launch Services: `open -g -W -n --env PLAINTASK_MEASURE_LAUNCH=1 --stdout <file> Plaintask.app`. With that variable set the app is headless: it never comes to the front, and its window is transparent. Executing `Contents/MacOS/plaintask` directly starts the process, but the window stays blank. A Developer ID signed build never prints "ready". An ad-hoc-signed build runs its page, so its accessibility tree and its files change, but nothing is drawn in the window (seen 2026-12-01 with the window in the background). `scripts/measure-launch.mjs` and the `checking-desktop-app` skill's `test-copy.mjs` launch through `open`.

## Speed budgets

Launch: measured 2026-11-21 on an M-series Mac at a load average of 6 to 8, sandboxed release build, screen unlocked. The other three: measured 2026-11-22 on the same Mac at a load average of about 65, by `pnpm test:perf`, which runs one test file at a time: run beside the other test files, the p95 measures the other files, not this code. The launch row compares a hidden launch with a visible one. The 483 ms was a visible window. `measure` now times a hidden one: the app stays in the background and its window is transparent, so a new result is not a before-and-after of that 483 ms.

| Budget | Threshold | Measured | Met | Command |
| --- | --- | --- | --- | --- |
| Launch to first painted frame, median of 10, folder chosen | 400 ms | 483 ms | No | `pnpm --filter @plaintask/desktop measure` |
| Parse + tick + serialize, 10,000 lines, p95 | 5 ms | 2.8 ms (median 1.6 ms) | Yes | `pnpm test:perf` |
| Add a task, 10,000 tasks, key press to row drawn, median | 16 ms | 6.0 ms | Yes | same |
| Tick a task, 10,000 tasks, click to row changed, median | 16 ms | 1.0 ms | Yes | same |

Where the launch time goes, same machine and minute:

| Launch | Median first frame |
| --- | --- |
| A bare AppKit window (no web view) | 132 ms |
| Plaintask, no folder chosen: Tauri, WKWebView and the page, no bookmark and no file read | 417 ms |
| Plaintask, folder chosen: the above plus resolving the bookmark and reading `Inbox.md` | 483 ms |
| Plaintask outside the sandbox, folder from `PLAINTASK_ROOT`: no bookmark, file read | 432 ms |

About 285 ms of the launch is the web view starting, which this stack cannot avoid. Resolving the security-scoped bookmark costs about 50 ms; it runs after the page loads and could run beside it.

`measure` reports two milestones per launch, in ms from the start of `open`: `ready` (the page has drawn itself and asked for its window) and `first-frame` (the page's second animation frame). A sleeping display has no refresh, so that frame does not run and only `ready` is reported. A locked screen used to do the same, because macOS called the window occluded and WebKit stopped its frames. A timed launch reports the window in view, so a lock no longer stops the frame that way.
