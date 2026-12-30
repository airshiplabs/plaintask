# Distribute the Mac app directly

## Status
Accepted

## Context

The sandboxed Mac app [links the CLI to the task folder](../../apps/desktop/src-tauri/src/link.rs) so a person and their agent work on the same files. Its [entitlements](../../apps/desktop/src-tauri/Entitlements.plist) allow writes to `~/.config/plaintask/` and access to Sparkle’s installer services. A Mac App Store build would need its own update path, a review of those sandbox exceptions and a decision about in-app purchases for Pro sync.

## Decision

Ship one Mac build outside the Mac App Store. Sign it with Developer ID, notarize the app and DMG, and deliver updates through [Sparkle 2](../../apps/desktop/src-tauri/src/update.rs). The [planned Homebrew tap](https://github.com/airshiplabs/plaintask/issues/194) will install the same DMG. Distribute the iPhone and iPad app through the App Store.

## Consequences

People can download the Mac app directly and keep using the CLI and MCP server with their chosen task folder. We give up Mac App Store discovery and maintain signing, notarization, checksums and the update feed ourselves. The latest GitHub release must remain a desktop release because [the app reads its feed there](../../apps/desktop/src-tauri/Info.plist). Pro sync billing on the Mac stays separate from App Store purchases.
