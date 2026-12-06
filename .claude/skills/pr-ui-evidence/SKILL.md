---
name: pr-ui-evidence
description: Show a UI change in its pull request with screenshots, a subtitled demo.mp4, or both. Load this skill before you run gh pr create or gh pr edit --body on a branch that changes what a person sees in the desktop app, or when someone asks what proof a UI pull request needs.
---

# Show the UI change in the PR

Every PR that changes the UI shows the change: screenshots, a subtitled `demo.mp4`, or both. A reviewer must see the change without building the branch.

## 1. Does the branch change the UI?

Run `git diff --name-only origin/main...`. The branch changes the UI when it touches:

- `apps/desktop/src/**`: the page's HTML, CSS and any TypeScript that changes what is drawn or what text is shown
- window settings in `apps/desktop/src-tauri/tauri.conf.json` (size, title, decorations)
- Rust code whose result a person sees: a message, a badge, a menu, the Dock

Tests, docs, CI and Rust logic with no visible result are not UI. When unsure, treat it as UI.

## 2. Pick the evidence

| The change | Evidence |
| --- | --- |
| A state that stays on screen: layout, colour, text, an icon | Screenshots. Before and after when it changes UI that already exists |
| A flow, an animation, or anything that depends on order or timing | `demo.mp4` with subtitles |
| A flow that ends in a state worth a still | Both |

- A new or changed interaction or control (what a click, key or tap does; a picker, popover or fold) is a flow: it needs `demo.mp4`, not screenshots alone.

Take the "before" picture before your first UI edit. If you missed it, run the same recipe from a worktree of `origin/main`.

## 3. Capture it

Never use the person's own task folder or the installed app.

**Screenshots** (page tier, load the `verify-desktop` skill for the full command list):

```sh
.claude/skills/verify-desktop/scripts/control-desktop.mjs launch --run ui
.claude/skills/verify-desktop/scripts/control-desktop.mjs screenshot after --run ui   # .verify/ui/evidence/after.png
.claude/skills/verify-desktop/scripts/control-desktop.mjs cleanup --run ui
```

Add `--theme dark` to `launch` for a dark-mode picture when the change touches colour.

**Subtitled `demo.mp4`** (needs Playwright and ffmpeg). Build first with `node apps/desktop/build.mjs`, then run a script that uses the `exploratory-qa` session:

```js
import { openApp } from '<repo>/.claude/skills/exploratory-qa/scripts/session.mjs';

const app = await openApp({ folder: OUT + '/tasks', inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n',
  evidence: { dir: OUT + '/evidence', video: 'demo' } });
await app.say('Two open tasks.');
await app.check('Buy milk').click();
await app.say('Tick "Buy milk". It leaves the list and the file says done.');
await app.shot('after');           // optional still
await app.close();                 // writes $OUT/evidence/demo.mp4
```

`OUT` is a folder outside the repo. Call `say()` after the action it describes. Each subtitle states what the viewer sees, in the person's terms.

- The recording needs Playwright's own recorder, not the system `ffmpeg`: `playwright-cli install ffmpeg` downloads it. Without it `openApp` fails with "Executable doesn't exist ... ffmpeg". Ask the user before the download. A video joined from `shot()` stills shows no animation: say so in the PR. The version must be the one the Playwright that `session.mjs` loads asks for (its error names it, such as `ffmpeg-1013`), so a cached older `ffmpeg-<n>` does not count. Install it with that same Playwright's CLI; the install also removes older cached browsers, and the session then falls back to the installed Chrome.
- `openApp` writes `Inbox.md` only. Write any other file the demo needs, such as `Tasks.md`, into the folder before you call it.
- A lookup by role matches part of a name and also finds buttons in the closed new-task form. Pass `exact: true`, and look inside the region that holds the button.
- After a key pressed with Command, release it with `page.keyboard.up('Meta')`, or the sidebar goes on showing its key hints.
- Run the script without cutting its output: a failed lookup prints its reason at the top of the error.
- `say()` reads Inbox.md when it is called. After a click that saves, wait for the save (`await page.waitForTimeout(600)`, or poll the file) before `say()`, or the strip shows the old file under the new subtitle.

**Real window.** A change only the built app shows (WKWebView rendering, the sandbox, the folder panel, the Dock, the About window) needs the `checking-desktop-app` skill. Screenshot the real window there.

## 4. Check it

Open every picture and watch the video once. Drop any claim in the PR body that the evidence does not show. Recapture if the change is cut off, hidden behind a toast, or not on screen.

An agent watches the video as a contact sheet: `ffmpeg -v error -i demo.mp4 -vf "fps=1/3,scale=600:-1,tile=3x2" -frames:v 1 sheet.png`, then open `sheet.png`. Each tile must show the subtitle's claim.

## 5. Attach it

- Before you open the PR, check that the upload can run: `gh api graphql -f query='{viewer{login}}'`. The attach skill needs GitHub GraphQL, and some hosts, such as Claude Code cloud sessions, refuse it with HTTP 403. When it is refused, ask the user once, before the PR opens, which route to take: commit the files to the PR branch and link them, or send them to the user to drag into the PR. Do not open the PR without evidence and report the gap afterwards.
- The commit route: put the files in `.github/pr-evidence/{n}/` in one commit, link each as `https://github.com/{owner}/{repo}/blob/{sha}/{path}?raw=true` (images in an `<img width>`, the video as a link), then remove the files in a second commit. The removal only clears the branch's tree: the files stay in the repository's history, and the links depend on that, so commit nothing private (§3 never captures the person's own task folder). Check each link returns 200. A rebase changes `{sha}`: re-point every link after it. `gh pr edit` needs GraphQL, so edit the body over REST as the `pr-session-footer` skill's step 3 shows: wrap it in JSON with `jq`, then `gh api -X PATCH repos/{owner}/{repo}/pulls/{n} --input body.json`.

Use the `bostonaholic:attaching-pr-screenshots` skill to upload the files into one `## Screenshots` section of the PR body. Name each picture by what it shows ("Before: ...", "After: ..."). Do not add a `- [ ]` box for the evidence.

- The attach step adds `## Screenshots` at the end of the body. Pipe the body through the `pr-session-footer` script after it. The script moves the footer and the attribution line above it back to the end.
- The attach step refuses a body that holds a word in angle brackets, a code span included. Write a placeholder in braces in a PR body: `when:{today}`.
- To replace evidence after a later UI change, first remove the whole `## Screenshots` section from the body with `gh pr edit --body-file`, then attach every current file in one run, then run `pr-session-footer` again. The attach step will not replace a section with fewer files, or one holding an image it did not write. Upload only after its check exits 0.

If you cannot capture the change (no screen access for the real window, a tool missing), write why as a plain bullet in the PR body and tell the user. Do not leave a UI PR without evidence silently.
