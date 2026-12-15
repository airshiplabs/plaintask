---
name: pr-ui-evidence
description: UI changes need before/after screenshots, and interactions or animations need a short demo screencast. Load before you run gh pr create or gh pr edit --body on a branch that changes what a person sees, and attach them before the pull request opens.
---

# Show the UI change in the PR

UI changes need before/after screenshots, and interactions or animations need a short demo screencast. A tweak to copy, spacing, or colour is still a UI change. Capture them and attach them in `## Screenshots` before you open the pull request. Never commit the files.

A reviewer must see the change without building the branch. CI (`scripts/check-pr.mjs`) fails a PR that touches its `UI_PATHS` unless `## Screenshots` holds two screenshots a person can see, or a line starting `No UI evidence: ` says why. Pictures in comments, fences, indented code, and inline code do not count. A `### Before` or `### After` heading stays inside the section. When the diff adds animation or motion (a CSS transition, animation, or @keyframes, a motion utility, or a file whose name contains anim, motion, or transition), the same section also needs a video link or a video tag. It cannot see every visible change, such as a message a Rust command returns: when unsure, treat it as UI.

## Pick and capture

- A state that stays on screen (layout, colour, text, an icon, copy, spacing): before/after screenshots. A tweak to copy, spacing, or colour still needs them. Add a dark-mode shot (`launch --theme dark`) when it touches colour.
- An interaction or an animation, or anything that depends on order or timing: a short demo screencast (a screen recording or a video, a subtitled `demo.mp4`), as well as the before/after screenshots. The screencast is mandatory for that change.
- Take the "before" picture before your first UI edit. If you missed it, run the same recipe from a worktree of `origin/main`.
- Never use the person's own task folder or the installed app.

Screenshots: the `verify-desktop` skill (`control-desktop.mjs launch`, `screenshot`, `cleanup`). Video: build with `node apps/desktop/build.mjs`, then script a run with `openApp` from `.claude/skills/exploratory-qa/scripts/session.mjs`; its header shows the API. Write `OUT` outside the repo. A recording shows each key press and typed text in the strip under the app (⌘N, ↩, Buy bread), so a keyboard step needs no subtitle to name the key.

- Call `say(text)` before the action. The subtitle says what the viewer is about to see, in the person's terms, not the code's.
- Call `hold()` after the result, once the save has landed. It reads `Inbox.md` then, so the strip shows the file the action wrote.
- `openApp` writes `Inbox.md` only; write any other file the demo needs first.
- Look buttons up with `exact: true` inside their region: a role lookup also finds the closed new-task form's buttons.
- Release Command after a shortcut (`page.keyboard.up('Meta')`), or the sidebar keeps showing key hints.
- Video needs Playwright's own ffmpeg at the version its error names (`playwright-cli install ffmpeg`). Ask the user before the download. A video joined from stills shows no animation: say so in the PR.

## Pace

The times are the `PACE` block in `.claude/skills/exploratory-qa/scripts/session.mjs`. A recording applies them only when `evidence.video` is set. Record at 1×. Never speed the file up afterwards. Pass `pace: 1.25` when a watch at 1× cannot be followed, or `pace: 0.8` when the viewer is waiting.

1. Show the subtitle, wait about 1 s, move a visible cursor, then act.
2. Leave about 0.4 s between chained actions. Pause fully when the goal or the screen changes.
3. Type like a person, 80–180 ms per character. Keep a burst under about 3.5 s by shortening the text, never by going under 80 ms.
4. After a result settles, hold = clamp(1 + 0.35 x words, 1.5, 6) s. The words are the toast message; its button is not counted. End on the final state for 3 s.
5. No dead air over 4 s. Aim for 20–40 s per demo, and never past 90 s. Split a bigger change into several demos.
6. If a teammate cannot say what changed after one watch at 1×, slow it down. If they are waiting, tighten it.

The passport toast "Moved to Upcoming · Wed, Dec 16: Renew passport" is 8 words under that formula, so the hold is 3.8 s. "Show" on the toast is not one of those words. Pacing applies only when `evidence.video` is set. While a video is recording, that toast's 5 s timer does not run, so Show stays clickable through the hold and the paced click that follows. A click on the button still closes the toast. The hold is not shortened. A real-window capture follows the same rules; that path has no recorder of its own.

NN/g, 1 s limit (KLM mental step is 1.35 s): https://www.nngroup.com/articles/response-times-3-important-limits
NN/g, feedback motion 100–500 ms: https://www.nngroup.com/articles/animation-duration
BBC subtitles, 160–180 words per minute: https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles/
Dhakal et al., CHI 2018, 239 ms mean (KLM is 0.12–0.20 s per key): https://userinterfaces.aalto.fi/136Mkeystrokes
Netflix timed text, at most 2 lines of 42 characters: https://partnerhelp.netflixstudios.com/hc/en-us/articles/215758617-Timed-Text-Style-Guide-General-Requirements

A change only WKWebView shows, and the Settings and About windows, are shot headless: `screenshot` in the `verify-desktop-app` skill. What macOS itself draws (the folder panel, the Dock, a title bar) is shot in the real window, which takes the person's screen: the `checking-desktop-app` skill, after they say yes. With computer use, pass `save_to_disk: true` to the batch that zooms or screenshots the window; its result names each saved file.

## Check every picture

Open every picture. Watch the video as a contact sheet, `ffmpeg -v error -i demo.mp4 -vf "fps=1/3,scale=600:-1,tile=3x2" -frames:v 1 sheet.png`, and check each tile shows its subtitle's claim. Recapture if the change is cut off, under a toast, or off screen. Watch once at 1×: if you cannot say what changed, re-record with `pace: 1.25`; if you are waiting, `pace: 0.8`. Drop any claim in the PR body the evidence does not show.

## Attach

Put the before and after screenshots, and the screencast when the change is an interaction or an animation, in the `## Screenshots` section. Drag the files onto the pull request, or paste an uploaded link. Never commit them to a branch.

Name each picture by what it shows ("Before: ...", "After: ..."). A `### Before` or `### After` heading stays inside the section. Write placeholders in braces. Run `pr-session-footer` after the last edit to the body.

A picture inside a comment, a fenced sample, or inline code does not count. If this host cannot upload, send the files to the person to drag on. Do not commit them, and do not open the PR with neither the screenshots nor a reason.

If you cannot capture the change, say why in a `No UI evidence: ` line and tell the user.
