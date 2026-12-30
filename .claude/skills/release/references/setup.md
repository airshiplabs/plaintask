# One-time setup for releases

A release is signed with a Developer ID Application certificate and notarized by Apple. Both need credentials in the login keychain of the Mac that builds. The person sets these up by hand once. The skill never reads or stores an Apple ID, a password, or a key file.

Check the result at any time:

```sh
node .claude/skills/release/scripts/release.mjs preflight
```

Each failing check prints its id, the reason, and the fix. The ids below match.

## `signing-identity`: Developer ID Application certificate

Needs an Apple Developer Program membership and the Account Holder role.

1. Open Xcode, then Settings, Accounts. Add the Apple ID if it is not listed.
2. Select the team, then Manage Certificates.
3. Click `+`, then Developer ID Application.

Xcode creates the private key in the login keychain and installs the certificate.

When Xcode answers "This operation can only be performed by the Account Holder" even though the signed-in Apple ID is the Account Holder, create the certificate on the web instead:

1. In Keychain Access, choose Keychain Access, Certificate Assistant, Request a Certificate From a Certificate Authority. Enter the Account Holder's email, choose Saved to disk. This puts the private key in the login keychain.
2. At developer.apple.com/account, signed in as the Account Holder, open Certificates and click `+`. Choose Developer ID Application, then the G2 Sub-CA profile, and upload the `.certSigningRequest` file.
3. Download the `.cer` file and double-click it. Choose the login keychain, not iCloud: the certificate pairs with its private key only in the keychain that holds the key.

A certificate that lives on another Mac: export it there from Keychain Access as a `.p12` file (certificate and private key together), then double-click the file on this Mac to import it.

Check:

```sh
security find-identity -v -p codesigning
```

One line must read `"Developer ID Application: <name> (<TEAMID>)"`. With two or more such lines, pass the SHA-1 hash of the one to use: `release.mjs build --identity <hash>`.

When `security find-identity -p codesigning` (without `-v`) lists the certificate but `-v` reports `0 valid identities found`, the intermediate certificate "Developer ID Certification Authority" (G2) is missing from the keychain. Download `DeveloperIDG2CA.cer` from apple.com/certificateauthority and double-click it.

Back up the identity once it is valid. The private key exists only in the keychain of the Mac that created it, and a lost key means a new certificate. Export the certificate and its key from Keychain Access as a `.p12` file, store the file and its password in a password manager, then delete the local `.p12`. The `.certSigningRequest` and `.cer` files hold no secret and can be deleted: the `.cer` downloads again from developer.apple.com.

## `signing-probe`: the key signs without a prompt

The first `codesign` with a new key opens a keychain dialog. Choose Always Allow. A release build runs `codesign` many times with nobody at the keyboard, so a dialog stops it.

Trigger the dialog now:

```sh
cp /usr/bin/true /tmp/probe && codesign --force --sign "Developer ID Application: <name> (<TEAMID>)" --timestamp --options runtime /tmp/probe
```

The probe also fails when Apple's timestamp server cannot be reached. Check the network, then run it again.

## `notary-profile`: notarization credentials

Store the credentials under the profile name `plaintask-notary`. `release.mjs` uses that name and no other.

With an Apple ID:

```sh
xcrun notarytool store-credentials "plaintask-notary" --apple-id "<apple id email>" --team-id "<TEAMID>"
```

The command asks for a password. Give an app-specific password, created at account.apple.com under Sign-In and Security, App-Specific Passwords. The Apple ID's own password is refused.

With an App Store Connect API key:

```sh
xcrun notarytool store-credentials "plaintask-notary" --key "<path to AuthKey_XXXX.p8>" --key-id "<key id>" --issuer "<issuer uuid>"
```

Check:

```sh
xcrun notarytool history --keychain-profile "plaintask-notary"
```

### One-time test submission

Preflight passes the `notary-profile` check with `warn: true` when that history is empty. A team's first submission can take hours, far longer than the wait `build` gives the notary service, so make it now and not during a release. Sign the probe from `signing-probe` above, then submit it:

```sh
ditto -c -k /tmp/probe /tmp/probe.zip
xcrun notarytool submit /tmp/probe.zip --keychain-profile "plaintask-notary" --wait
```

This uploads the probe, a signed copy of `/usr/bin/true`, to Apple. When `--wait` is interrupted or times out, the submission goes on: `xcrun notarytool history --keychain-profile "plaintask-notary"` shows its status. Start the release once the status is no longer `In Progress`; the warning stops as soon as the history lists the submission.

## `sparkle-key`: the updates' EdDSA key

Every installed copy checks `appcast.xml` on this repository's latest release and installs the DMG it names only when that DMG carries a signature by this key. The app holds the public half (`SUPublicEDKey`). Lose the private half and no installed copy can update again: people must download the next version by hand.

1. Put Sparkle's tools in place: `node apps/desktop/scripts/sparkle.mjs`.
2. Create the key in the login Keychain: `apps/desktop/src-tauri/sparkle-bin/generate_keys`. It prints the public key. Run it once, ever: a second run on a Mac that has the key prints the same key.
3. Back it up: `apps/desktop/src-tauri/sparkle-bin/generate_keys -x sparkle-private-key.txt`. Store the file's contents in 1Password as "Plaintask Sparkle EdDSA key", then delete the file. On another Mac, `generate_keys -f <file>` imports it.

The first `sign_update` with the key opens a Keychain dialog. Choose Always Allow.

Check: `apps/desktop/src-tauri/sparkle-bin/generate_keys -p` prints the public key.

## `sparkle-pubkey`: the app trusts that key

Put the printed public key in `apps/desktop/src-tauri/Info.plist` at `SUPublicEDKey`, in its own pull request, before the release is cut. The check also wants `SUFeedURL` to be `https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml`.

## `public-repo`: the feed is readable

The app reads the release with no credentials, so `airshiplabs/plaintask` must be public. A private repository fails the check: the app could not see its own updates.

## `git-signing`: signed commits and tags

The release commit and the release tag must carry a valid signature. `git config --get commit.gpgsign` must print `true`, and `user.signingkey` must be set. With `gpg.format = ssh`, `gpg.ssh.allowedSignersFile` must name a file that lists the signing key: `git tag -v` cannot verify a tag without it.

## `git-hooks`: the commit-msg and pre-commit hooks

```sh
pnpm run prepare
```

This copies `.githooks/commit-msg` and `.githooks/pre-commit` into the shared `.git/hooks/`. The first checks the release commit's message; the second checks the changelog the release commit stages. `core.hooksPath` must be unset.

## `tools` and `host`

Xcode supplies `codesign`, `notarytool`, `stapler`, `hdiutil`, `spctl`, and `syspolicy_check` (macOS 14 or later). The build needs `node` 22 or later, `pnpm`, `cargo`, and `gh`. A CLI release needs only `git`, `gh`, `pnpm`, `npm`, `tar` and `node` 22 or later, and no npm sign-in, on any machine: its `host` check does not run. `rustc -vV` must report `host: aarch64-apple-darwin`: a release is built on an Apple Silicon Mac, for Apple Silicon Macs.

## `publish-workflow`: publishing the CLI

Only a CLI release (`--component cli`) runs this check. The CLI ships as `plaintask` on npm. No one signs in to npm on this Mac: `publish` runs `.github/workflows/publish-cli.yml` on the release tag, which downloads the tarball from the draft release, checks it against the SHA-256 of the verified build that `publish` passes it from `build.json`, and publishes it with npm trusted publishing. After npm publish, the job checks out the `cli-v` tag, installs pinned `mcp-publisher`, waits until npm shows that version, then runs `mcp-publisher validate`, `mcp-publisher login github-oidc`, and `mcp-publisher publish apps/cli/server.json`. GitHub Actions proves its identity to npm and to the MCP Registry for that run, so no npm token and no registry secret are stored anywhere. The check passes when the workflow is active on `main`.

Once, an owner of `plaintask` on npmjs.com opens the package's Settings, Trusted Publisher, chooses GitHub Actions, and enters:

| Field | Value |
| --- | --- |
| Organization or user | `airshiplabs` |
| Repository | `plaintask` |
| Workflow filename | `publish-cli.yml` |
| Environment | `npm` |

Then, on the same page, set Publishing access to "Require two-factor authentication and disallow tokens", so only the workflow can publish. To make a person approve each publish, add required reviewers to the `npm` environment in the repository's Settings, Environments.

A failed run stops `publish` with the run's link. Fix the cause, rerun it with `gh run rerun <id>`, then run `publish` again: it waits for a run in progress and never starts a second one for the same tag.

## `github`

```sh
gh auth login
```

The signed-in user must be able to push tags and create releases on `airshiplabs/plaintask`.

## `homebrew-tap`: updating the Homebrew tap

Both desktop and CLI releases push a signed bump commit directly to `airshiplabs/homebrew-tap` `main` using HTTPS git credentials (with `GIT_TERMINAL_PROMPT=0` so missing credentials fail fast instead of hanging). The signed-in `gh` user needs push access to `airshiplabs/homebrew-tap`, and git must use `gh` as its HTTPS credential helper:

```sh
gh api repos/airshiplabs/homebrew-tap --jq .permissions.push
gh auth setup-git
```

The first command must print `true`. See `git-signing` above for commit signing requirements.

## `clean-tree`, `head-at-main`, `manifests`, `ci-main`

These describe the checkout, not the machine.

| Check | Fix |
| --- | --- |
| `clean-tree` | Commit or remove changes and untracked files. |
| `head-at-main` | `git switch --detach origin/main`. The quality gates must test the code being released. |
| `manifests` | The four version files on `origin/main` disagree. Fix them in a pull request. |
| `ci-main` | The `test` check on `origin/main` is failing or still running. Wait, or fix it in a pull request. |
