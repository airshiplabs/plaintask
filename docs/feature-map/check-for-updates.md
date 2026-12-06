# Check for updates

Sparkle 2 (`apps/desktop/src-tauri/src/update.rs`) checks the release feed at launch and every 24 hours. A newer version shows a toast in the main window; `Update` opens Sparkle's update window, which downloads it, checks its EdDSA signature, replaces the app in place through its Installer.xpc (the App Sandbox does not let the app do it) and restarts. Sparkle never checks, downloads or installs on its own or on quit: `SUEnableAutomaticChecks` and `SUAllowsAutomaticUpdates` are off in `Info.plist`. Entry points: the toast, app menu `Plaintask` → `About Plaintask`, and `Plaintask` → `Check for Updates…`. No task file is read or written.

The page tests stand in for the Rust layer by sending the window its events: `node --test --test-name-pattern="update|About" tests/desktop-app.test.mjs`. `control-desktop` sends no update events, so the offer never shows there.

## Sub-features

- `check-scheduled` — a silent check once the main window is drawn, then every 24 hours; offline, up to date, or with Sparkle's window open, nothing shows. No test: real window only, follow the `checking-desktop-app` skill.
- `offer-toast` — a newer version shows `Plaintask <version> is available` with `Update` and a close button, until one is clicked; a second check for the same version adds no second toast. The window listens before it calls `ready`. Covered by: desktop-app.test.mjs "an update the check finds is offered in a toast that stays"
- `offer-closed` — the close button takes the toast away; the next check that finds the version offers it again. Covered by: desktop-app.test.mjs "a closed update toast comes back with the next check"
- `offer-update` — `Update` takes the toast away and opens Sparkle's window (version, release notes, `Install Update`, then `Install and Relaunch`). Covered by: desktop-app.test.mjs "an update the check finds is offered in a toast that stays" (the page's part; Sparkle's window is real window only)
- `restart-waits` — a restart Sparkle is ready for waits while the new-task form is open, until the task is added or the form cancelled. Covered by: desktop-app.test.mjs "an installed update restarts the app at once, or waits"
- `about-open` — `About Plaintask` opens a small window: icon, `Plaintask`, `Version <version>`, `Check for Updates`; it does not check by itself. Covered by: desktop-app.test.mjs "About shows the version, and Check for Updates opens the update window"; desktop-app.test.mjs "About fits its window"
- `check-now` — `Check for Updates…` and the About button open Sparkle's window, which checks at once and says what it found (`You're up to date!`, an update, or why the feed cannot be read). Covered by: desktop-app.test.mjs "About shows the version, and Check for Updates opens the update window"; desktop-app.test.mjs "About says why the update window could not open"

## A real install

Outside the repo, never on `/Applications/Plaintask.app`. The `checking-desktop-app` skill covers the test identifier and cleaning up.

1. Throwaway key: `openssl genpkey -algorithm ed25519 -out k.pem`, then `openssl pkey -in k.pem -outform DER | tail -c 32 | base64 > priv.b64` and `openssl pkey -in k.pem -pubout -outform DER | tail -c 32 | base64` for the public key.
2. In `apps/desktop/src-tauri/Info.plist`, for these builds only: `SUFeedURL` = `http://127.0.0.1:<port>/appcast.xml`, `SUPublicEDKey` = the public key, `NSAppTransportSecurity` → `NSAllowsLocalNetworking` = true. Put the file back afterwards.
3. Build the older and the newer version: `pnpm --filter @plaintask/desktop app --config '{"identifier":"com.airshiplabs.plaintask.dev","version":"<V>"}'`, copying the bundle out after each. Run `node apps/desktop/scripts/sparkle.mjs` first if `src-tauri/sparkle-bin` is missing.
4. Zip the newer one (`ditto -c -k --sequesterRsrc --keepParent Plaintask.app <file>.zip`) or put it in a DMG, sign it (`apps/desktop/src-tauri/sparkle-bin/sign_update --ed-key-file priv.b64 <file>`), and write an `appcast.xml` around what it prints (`appcastXml` in `.claude/skills/release/scripts/artifact.mjs`). Serve the folder on `127.0.0.1`.
5. Open the older copy with `open -n`, wait for the toast, click `Update`, `Install Update`, `Install and Relaunch`. Proof: the copy's `CFBundleShortVersionString` is the newer version, a new process runs, and `codesign -d --entitlements - <pid>` still lists `com.apple.security.app-sandbox`.

## Gotchas

- The feed is `appcast.xml` on the latest release of `airshiplabs/plaintask`; a draft or pre-release is never offered, and the repository must be public.
- Sparkle compares the appcast's `sparkle:version` with `CFBundleVersion`, so both are the release's version.
- A plain `tauri build` signs Sparkle's Installer.xpc with the app's sandbox entitlements: download and signature check pass, then the install fails with "An error occurred while launching the installer". `pnpm --filter @plaintask/desktop app` signs it again without them; `release.mjs verify` checks it (`app-sparkle-installer`).
- `tauri dev` runs no bundle, so Sparkle does not start and no check runs.
- Versions up to 0.2.1 have no updater: the first version with one is installed by hand.
