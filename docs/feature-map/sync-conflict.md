# Sync conflict copies

A file a sync tool wrote beside its original — Dropbox, iCloud Drive, Google Drive or Syncthing (`docs/file-format.md` 4.4) — shows a banner under the list's title. The banner names the copy. Merge appends each task line the original does not already have, under the same heading, and moves the copy into `.plaintask/conflicts/` (`docs/file-format.md` 4.5). Keep separate writes a `!keep` line for that file in `.plaintask/ignore`, and the banner goes. A copy whose original is not in the folder, and a file already listed under `!keep`, show no banner. The same warning is on the iPhone and iPad, and `plaintask list` names the copies.

## Sub-features

- `conflict-banner` — with `Inbox 2.md` beside `Inbox.md`, a banner names `Inbox 2.md` and offers Merge and Keep separate. Covered by: desktop-app.test.mjs "a sync conflict copy shows a warning"; mobile-app.test.mjs "a sync conflict copy on iPhone"; mobile-app.test.mjs "a sync conflict copy on iPad"
- `conflict-merge` — Merge keeps every task line of both files, adds no id, and moves the copy into `.plaintask/conflicts/`. Covered by: conflicts.test.ts "a merge keeps every task line"; desktop-app.test.mjs "a sync conflict copy shows a warning"; cli.test.mjs "merge keeps every task line"
- `conflict-keep` — Keep separate writes `!keep <name>` into `.plaintask/ignore` and leaves the file where it is. Covered by: desktop-app.test.mjs "a sync conflict copy shows a warning"; cli.test.mjs "keep writes a !keep line"
- `conflict-kept` — a file listed under `!keep` gets no banner and no warning. Covered by: conflicts.test.ts "a file listed under !keep"; desktop-app.test.mjs "a sync conflict copy shows a warning"; cli.test.mjs "keep writes a !keep line"
- `conflict-missing-original` — a copy whose original is not in the folder is not a conflict copy. Covered by: conflicts.test.ts "an iCloud Drive conflict copy"; cli.test.mjs "list names each sync conflict copy"
- `conflict-tools` — one case each for Dropbox, iCloud Drive, Google Drive and Syncthing. Covered by: conflicts.test.ts "a Dropbox conflict copy"; conflicts.test.ts "an iCloud Drive conflict copy"; conflicts.test.ts "a Google Drive conflict copy"; conflicts.test.ts "a Syncthing conflict copy"; cli.test.mjs "list names each sync conflict copy"

## Driving it

`control-desktop <command>` stands for `.claude/skills/verify-desktop/scripts/control-desktop.mjs <command> --run conflict`. The page tier. The iPhone and iPad simulator is the `verify-mobile` skill; the page tier of that app is `control-desktop launch --app mobile`.

```sh
mkdir -p .verify
printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n' > .verify/conflict-inbox.md
printf '# Inbox\n\n- [ ] Buy milk\n- [ ] From the other phone\n' > .verify/conflict-copy.md
control-desktop launch --inbox .verify/conflict-inbox.md
DIR=$(dirname "$(control-desktop file --path)")
cp .verify/conflict-copy.md "$DIR/Inbox 2.md"
control-desktop refocus
control-desktop wait --text "Inbox 2.md is a sync conflict copy of Inbox.md."
control-desktop click --selector '[data-conflict="Inbox 2.md"] .pt-btn--primary'
control-desktop wait --selector '[data-conflict]' --gone
control-desktop file | cmp - <(printf '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n- [ ] From the other phone\n')
```

Keep separate is the other button, `[data-conflict="Inbox 2.md"] .pt-btn--ghost`. The file stays, and `.plaintask/ignore` gains `!keep Inbox 2.md`. An agent runs `plaintask merge` or `plaintask keep`, and `plaintask list inbox` names the copies on its error output.

## Gotchas

- The banner is read again when the window regains focus. A copy written while the window is in front shows after `refocus`.
- Merge moves the copy. It does not delete it. The bytes are in `.plaintask/conflicts/`.
- The page tier answers the file commands. That the desktop and iPhone Rust layers move the file is `inbox_file.rs` and `apps/mobile/src-tauri/src/lib.rs`, run with each app's `check:rust`.
