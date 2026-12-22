# A bad desktop release

Use this when a published desktop release should stop reaching installed Macs. Draft releases still use "Undo a stage" in `recovery.md`. This file starts after `gh release edit <tag> --draft=false` has succeeded.

Checked 22 Dec 2026, without changing any release or tag:

- `gh release view desktop-v0.10.0 --json isImmutable` is true. `cli-v0.7.0` is true as well.
- `https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml` redirects to `releases/download/desktop-v0.10.0/appcast.xml`. The body is one `<item>`, `sparkle:version` 0.10.0, and no `sparkle:phasedRolloutInterval`.
- `GET /repos/airshiplabs/plaintask/immutable-releases` was not re-checked. This token received 403. [#313](https://github.com/airshiplabs/plaintask/issues/313) records an earlier result of `{"enabled":true}`. The per-release `isImmutable` flag above is the check this document relies on.

## What the feed is

Installed copies read `SUFeedURL` (`apps/desktop/src-tauri/Info.plist` lines 6–7):

`https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml`

GitHub documents `/releases/latest/download/<asset>` as the manually uploaded asset on the release marked latest ([Linking to releases](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)). The app checks at launch and every 24 hours (`apps/desktop/src-tauri/src/update.rs` lines 5–8 and 18) and offers a newer `sparkle:version`. Sparkle compares that element with `CFBundleVersion` ([SUStandardVersionComparator](https://sparkle-project.org/documentation/api-reference/Classes/SUStandardVersionComparator.html)). A person already on a version newer than every item in the feed is not offered an update (`SPUNoUpdateFoundReasonOnNewerThanLatestVersion`, [SPUNoUpdateFoundReason](https://sparkle-project.org/documentation/api-reference/Enums/SPUNoUpdateFoundReason.html)). Sparkle does not move a Mac backward.

Each desktop appcast is one item, written by `appcastXml` in `.claude/skills/release/scripts/artifact.mjs` (lines 245–260). The enclosure URL points at that release's DMG. There is no second feed.

## What a published release allows

GitHub's immutable-release docs ([Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases), and the editing note in [Managing releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)):

- The git tag cannot be moved, and it cannot be deleted while the release exists. Deleting the release allows deleting the tag, and that tag name cannot be reused.
- Assets cannot be added, replaced, or deleted. `appcast.xml` on the bad release cannot be edited. A "fixed appcast" cannot be uploaded onto that release. `gh release upload --clobber` is not available for this case.
- The title, the notes, the pre-release mark, and whether the release is latest can still be edited.

The REST field is `make_latest`: `true`, `false`, or `legacy` ([Update a release](https://docs.github.com/en/rest/releases/releases#update-a-release)). `gh release edit <tag> --latest` sets it true. `legacy` picks a latest release from the creation date and the higher semantic version. This plan does not use `legacy`, and it does not use `--latest=false` on the bad release alone. That fallback was not observed here, because no release was edited. Set latest on the previous desktop release explicitly.

A CLI release has no `appcast.xml`. `publishCli` in `release.mjs` fails if GitHub marks a `cli-v*` tag latest, and the app's check would read that release and find no feed. Never mark a `cli-v*` release latest while recovering.

## Who decides

Preston (Product) decides to stop offering a published desktop release, and decides to publish the patch. Remy (Release Engineer) runs the commands.

Remy does not wait when the release can corrupt or drop tasks, or when the app will not launch. Installed copies check at launch. Remy points latest at the previous `desktop-v*` release immediately, then tells Preston and Charles (Chief of Staff). Any other fault waits for Preston.

The patch is a normal release through the release skill. Preston's answers at its two stops are the approval to publish. [#310](https://github.com/airshiplabs/plaintask/issues/310) sends those stops to Preston.

## Stop the bad release

1. Name the bad tag `desktop-v<bad>` and the previous good desktop tag `desktop-v<good>`. `<good>` is the desktop release installed copies should stay on. It is never a `cli-v*` tag.
2. Point the feed at the good release:

   ```sh
   gh release edit desktop-v<good> --repo airshiplabs/plaintask --latest
   ```

3. Read the feed back. The redirect must land on `desktop-v<good>`, and `sparkle:version` must be `<good>`:

   ```sh
   curl -fsSL -o /tmp/appcast.xml -D - "https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml"
   grep -o '<sparkle:version>[^<]*' /tmp/appcast.xml
   ```

4. Add one line to the bad release's notes, which immutable releases still allow: this build is bad, do not install the DMG, the update feed no longer offers it. Do not change the title into a different version number.

   ```sh
   gh release edit desktop-v<bad> --repo airshiplabs/plaintask --notes-file <notes>
   ```

5. Confirm `gh release view --json tagName` on the default latest is `desktop-v<good>`, and that `cli-v*` is not latest.

What this does. Macs that have not installed `<bad>` are offered `<good>` at the next check, or nothing if they are already on `<good>`. Macs that already installed `<bad>` are newer than the feed, so Sparkle offers them nothing until a higher version exists. The bad DMG stays downloadable at its release URL, because the asset cannot be deleted. The notes are the warning.

Do not delete the release or the tag. Do not mark a CLI release latest. Do not edit `appcast.xml` on the bad tag.

## Roll forward

Ship the next patch, `<bad>` plus a patch bump (1.0.0 becomes 1.0.1). Build it with the same Sparkle EdDSA key the installed app trusts (`SUPublicEDKey`, `references/setup.md` under `sparkle-key`). Sign and notarize it with the Developer ID certificate. Let `appcastXml` write the usual one-item appcast. That item is only the patch, so the bad version is not in the feed the app reads once this release is latest.

Publish with the release skill. `publish` marks the desktop release latest (`release.mjs` uses `--latest` for desktop). Then repeat the curl in step 3. `sparkle:version` must be the patch. Macs on `<bad>` and Macs on `<good>` both see a higher version.

The patch release's own asset is the fixed appcast. There is no supported way to splice that XML into the bad release.

A bad CLI or MCP publish is not this feed. npm versions are never replaced (`recovery.md`, the CLI publish row): deprecate the bad version and ship the next patch. Do not mark that GitHub release latest.

## Phased rollout

Do not use Sparkle phased rollout for 1.0 or for later desktop releases.

Sparkle's publishing docs ([Phased group rollouts](https://sparkle-project.org/documentation/publishing/)) require `sparkle:phasedRolloutInterval` in seconds plus a `pubDate`. Sparkle uses 7 groups. A manual check skips the phases. A critical update skips them too. Plaintask's Check for Updates path calls `check_for_updates` (`update.rs` lines 106–120), which opens Sparkle's window. That is a manual check. The generator never emits the interval (`artifact.mjs` lines 245–260), and the live 0.10.0 appcast has none.

A phased item is still the update. After the last group it is offered to everyone. It does not take a bad build off the feed. [#310](https://github.com/airshiplabs/plaintask/issues/310) adds no feature in 1.0, and emitting the element would be one. Revisit it only in a later change that adds the element and rehearses it on a local feed.

Assumption: this document does not confirm, from Sparkle's headers, whether the launch check `check_for_update_information` (`update.rs` lines 91–103) counts as a manual check. The decision stands either way, because a manual check skips the phases and a finished rollout still offers the bad build.

## Rehearsal

This change did not rehearse the plan. The host is not a Mac, and this work must not create a release or a tag on `airshiplabs/plaintask`. Remy runs the rehearsal on a test copy, then links the result from [#313](https://github.com/airshiplabs/plaintask/issues/313).

Use the local feed in `docs/feature-map/check-for-updates.md` under "A real install". Throwaway EdDSA key, `SUFeedURL` on `127.0.0.1`, two builds, then put the plist back. Do not point a test app at the production feed.

1. Serve an appcast whose only item is the higher "bad" version. Open the older build. It offers the bad version.
2. Serve an appcast whose only item is the older version. The older build is no longer offered the bad version. A build already on the bad version reports no update (newer than the feed).
3. Serve an appcast whose only item is a still higher patch, signed with the same throwaway key. Both the original build and the bad build offer the patch.
4. Write down the three results and the Sparkle version bundled in the build. Link that note from #313.

The GitHub latest move is not part of that local rehearsal. Do not practice `--latest` on `airshiplabs/plaintask`. A throwaway repository is the only place to watch `gh release edit <good> --latest` change `releases/latest/download/appcast.xml`. That half of the rehearsal has not been run.

Assumption: Sparkle's docs cited here do not say whether a DMG already downloaded still installs after the feed drops that item. Treat a Mac that already clicked Update as able to install the bad build. Say so in the notes.

## Lost Sparkle key or Developer ID certificate

[#311](https://github.com/airshiplabs/plaintask/issues/311) is the check that the backups exist. Do not paste either secret into an issue, a log, or this file. `references/setup.md` is the backup procedure: the Developer ID identity as a `.p12` in a password manager, and the Sparkle private key as the 1Password item "Plaintask Sparkle EdDSA key".

Sparkle key missing. `setup.md` under `sparkle-key`: lose the private half and no installed copy can update again. People download the next version by hand. Do not run `generate_keys` a second time on the release Mac. A new key pair only helps copies that were built with the new `SUPublicEDKey` and installed by hand. Later Sparkle updates then work for those copies. Copies that still have the old public key stay on manual downloads until they are replaced by hand. If #311 finds the 1Password item, import it with `generate_keys -f` as `setup.md` says, and do not mint a new key.

Developer ID certificate missing. `setup.md` under `signing-identity`: the private key exists only in the keychain that created it, and a lost key means a new certificate. The Account Holder creates the new Developer ID Application certificate, exports a new `.p12`, and notarizes new builds with it. Gatekeeper and notarization follow that new certificate. The Sparkle check on an already installed copy is the EdDSA key, which `setup.md` states separately.

Assumption: these docs do not say whether Sparkle will install an update whose Developer ID certificate is a different certificate from the one that signed the installed app, when the EdDSA signature still matches `SUPublicEDKey`. Do not plan on that working, and do not plan on it failing. If the certificate is lost and the EdDSA key is not, ship the patch both ways that are already known: a Sparkle update signed with the existing EdDSA key, and a hand download for anyone the update does not reach. Confirm the certificate backup through #311 before the 1.0 cut so this branch is unused.
