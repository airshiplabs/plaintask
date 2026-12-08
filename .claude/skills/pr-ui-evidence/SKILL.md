---
name: pr-ui-evidence
description: UI changes need before/after screenshots in a Visual evidence section, and interactions or animations need a short demo screencast. Load before you run gh pr create or gh pr edit --body on a branch that changes what a person sees, or when asked what proof a UI PR needs.
---

# Show the UI change in the PR

UI changes need before/after screenshots, and interactions or animations need a short demo screencast. Capture them and attach them in `## Visual evidence` before you open the pull request. Never commit the files.

A reviewer must see the change without building the branch. CI (`scripts/check-pr.mjs`) fails a PR that touches its `UI_PATHS` unless the `## Visual evidence` section holds an image or a video link, or the box `N/A: no UI change` is ticked there with a reason of a few words. It cannot tell a still from a flow, so a screenshot or a video link passes the check. A picture elsewhere in the body does not count, and a line starting `No UI evidence:` does not count. It cannot see every visible change, such as a message a Rust command returns: when unsure, treat it as UI.

## Pick and capture

- A state that stays on screen (layout, colour, text, an icon, copy, spacing): before/after screenshots. A tweak to copy, spacing, or colour still needs one. Desktop and mobile widths when both are affected. Light and dark (`launch --theme dark`) when colour or theme is relevant.
- An interaction or an animation, or anything that depends on order or timing: a short demo screencast (a screen recording or a video, a subtitled `demo.mp4`), as well as the before/after screenshots.
- Take the "before" picture before your first UI edit. If you missed it, run the same recipe from a worktree of `origin/main`.
- Never use the person's own task folder or the installed app.

Screenshots: the `verify-desktop` skill (`control-desktop.mjs launch`, `screenshot`, `cleanup`). Video: build with `node apps/desktop/build.mjs`, then script a run with `openApp` from `.claude/skills/exploratory-qa/scripts/session.mjs`; its header shows the API. Write `OUT` outside the repo.

- Call `say()` after the action it describes. Each subtitle says what the viewer sees, in the person's terms, not the code's.
- `say()` reads `Inbox.md` when called: after a click that saves, wait for the save first.
- `openApp` writes `Inbox.md` only; write any other file the demo needs first.
- Look buttons up with `exact: true` inside their region: a role lookup also finds the closed new-task form's buttons.
- Release Command after a shortcut (`page.keyboard.up('Meta')`), or the sidebar keeps showing key hints.
- Video needs Playwright's own ffmpeg at the version its error names (`playwright-cli install ffmpeg`). Ask the user before the download. A video joined from stills shows no animation: say so in the PR.

A change only the built app shows (WKWebView rendering, the sandbox, the folder panel, the Dock, the About window) is shot in the real window: the `checking-desktop-app` skill. With computer use, pass `save_to_disk: true` to the batch that zooms or screenshots the window; its result names each saved file.

## Check every picture

Open every picture. Watch the video as a contact sheet, `ffmpeg -v error -i demo.mp4 -vf "fps=1/3,scale=600:-1,tile=3x2" -frames:v 1 sheet.png`, and check each tile shows its subtitle's claim. Recapture if the change is cut off, under a toast, or off screen. Drop any claim in the PR body the evidence does not show.

## Attach

Put every screenshot and screencast in the `## Visual evidence` section of the pull request description. Drag the files onto the pull request, or paste an uploaded link. Never commit them to a branch.

Name each picture by what it shows ("Before: ...", "After: ..."). Write placeholders in braces: a body with a word in angle brackets is awkward to upload later. An open box blocks merge, so delete the `N/A: no UI change` line once a screenshot or a screencast is attached. Run `pr-session-footer` after the last edit to the body.

A tool that writes a `## Screenshots` heading does not satisfy the check. Move those links under `## Visual evidence`. If this host cannot upload, send the files to the person to drag on. Do not commit them, and do not open the PR with neither a link nor a reason.

If you cannot capture the change, tick `N/A: no UI change` in that section, write the reason after the box, and tell the user.
