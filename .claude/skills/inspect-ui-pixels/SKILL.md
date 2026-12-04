---
name: inspect-ui-pixels
description: Inspect a change to what a person sees in the desktop app or the mobile app's page (apps/desktop/src, apps/mobile/src, packages/design-system) to the pixel - measure every element's box and style before and after, list misaligned edges, off-token sizes and colours, blurred edges, animations that never stop, elements that sit at another height in one list, and pixels that changed where nothing should have, then look at each changed region enlarged. Load this skill after any edit to the page's HTML, CSS or drawn text and before you call the change done, before pr-ui-evidence, or when someone asks whether a screen is aligned or consistent.
---

# Inspect a UI change to the pixel

A UI change is done when the numbers say it is aligned and a close look agrees. A screenshot read at full size does not show a 1px miss. This skill measures the page, compares it with the page before the change, and enlarges what changed.

It runs on the page tier of the `verify-desktop` skill: load that skill for `launch`, the drive commands and `cleanup`. Run every command from the repo root.

## What is inspected

| Rule | Meaning | Found by |
| --- | --- | --- |
| Shared edges | Marks stacked in a column have the same left edge, and the same right edge. Not 1px apart: the same | `column` |
| Shared centres | Marks side by side in one row have the same centre line | `row` |
| Same things match | Siblings of one kind have the same padding, type and radius, and equal gaps between them | `sibling` |
| Tokens only | Every padding, gap, radius, font size and colour is a value of `packages/design-system/tokens.css` | `token` |
| Sharp edges | Icons and painted boxes start and end on a half pixel, so they draw sharp on a 2x screen | `grid` |
| Nothing else moved | Pixels change only where the layout or a style changed | `diff`, `UNEXPLAINED` |
| Holds still | Nothing loops without end: a mark that never stops moving reads as a bug | `motion` |
| Same in every list | The header, the sidebar and the top of the list sit at the same height in every list, so switching lists moves nothing | `compare` |
| Looks right enlarged | What numbers do not measure: see step 5 | `crop` and your eyes |

A mark is what a person sees: a run of text, an icon, a box with a fill, a border or a shadow.

## Steps

1. **List the states the change touches.** One line each: the list, the theme, and how to reach it. Include every one of these that the changed element has: at rest, keyboard focus (`press Tab`), selected, the form open (`press n`), an error, the empty state, a long title that wraps, tags and dates, and dark theme (`launch --theme dark`, a second run). `seeds/Inbox.md` in this skill holds a short title, a wrapping title, tags, dates and a long word with no space; its dates are in 2031, so the row text is the same on any day.

2. **Capture before.** Before your first UI edit:

   ```sh
   .claude/skills/verify-desktop/scripts/control-desktop.mjs launch --run before --inbox .claude/skills/inspect-ui-pixels/seeds/Inbox.md
   .claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs capture inbox --run before
   ```

   Drive to each state on your list and capture it under its own name. Then `cleanup --run before`: the captures stay in `.verify/before/evidence/`. If you have already edited, capture from a worktree of `origin/main` and pass that checkout's capture paths to `diff`.

3. **Capture after.** The same seed, theme, states and names, in a run named `after`. A different seed or a state reached another way moves rows, and the diff then reports those moves.

4. **Diff each pair.**

   ```sh
   .claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs diff .verify/before/evidence/inbox .verify/after/evidence/inbox
   ```

   Read every part:
   - `LAYOUT`: every element whose box or style changed, style changes first. Each line is a change you meant, a consequence of one, or a bug.
   - `FINDINGS`: findings the after capture has and the before capture does not. Each is a bug or needs a reason.
   - `TOUCHED`: old `grid` findings on elements in `LAYOUT`. Your change moved or restyled them, so fix them in it.
   - `OLD GRID`: the other old `grid` findings. Name each in your report.
   - `PIXELS`: each region of changed pixels and the element it lies in. `UNEXPLAINED` means no element there changed its box or a measured style: find the cause before you go on.

5. **Look at every region enlarged.** Numbers measure boxes, not ink. For each region in `PIXELS`, and each element you added:

   ```sh
   .claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs crop .verify/after/evidence/inbox 236 60 320 60   # x y w h in px
   ```

   Open the printed file, and `<after>.diff.png` for the whole window with changed pixels in magenta. One px of the page is 8 pixels wide in a crop. Check:
   - A glyph or icon sits in the middle of its box: count the pixels on each side.
   - Text of two sizes on one line shares a baseline. `row` skips that pair.
   - No text, focus ring or shadow is cut off by its box or by a neighbour.
   - The icon's stroke is as heavy as the icons beside it.
   - The spacing looks even where the boxes are even but the ink is not (a capital letter beside a round icon).
   - The same crop in the dark capture: no edge that vanished, no fill that glares.

6. **Compare the lists.** When the change touches the header, the sidebar or what every list shares, capture each list in one run, all empty or all on the same seed, and compare them:

   ```sh
   .claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs compare .verify/after/evidence/inbox .verify/after/evidence/today .verify/after/evidence/upcoming .verify/after/evidence/anytime .verify/after/evidence/trash
   ```

   Each line is an element that every list holds at another top or height in one of them: a jump a person sees on switching lists. Fix it, or state why that list differs on purpose. An element placed by a transform, such as the sidebar's selection marker, is skipped.

7. **Fix and repeat.** Fix each bug in the source, launch a new run (a run serves the build it was launched with), capture and diff again. Stop when `diff` and `compare` exit 0 for every state, or each line left has a reason you can state in one sentence.

8. **Report.** One row per state: the diff's counts, what you saw in the crops, and each finding you left with its reason. List each `OLD GRID` finding and each `motion` finding by name, and offer to fix them. State what was not inspected (see Limits). A finding you could not fix is reported as open. Do not word it as fine.

A new screen has no before. Run `audit` on its capture and keep the findings whose path holds one of the new screen's class names (`audit <capture> | grep -E 'app__<screen>'`): each is a bug or needs a reason. The rest are the app's own, as below.

## The mobile app's page

The same steps run on the mobile app's page (`apps/mobile`): launch the run with `--app mobile` and the size, safe-area insets, text size and theme of the screen you inspect. `verify-desktop`'s section "The mobile app's page" has the flags.

```sh
.claude/skills/verify-desktop/scripts/control-desktop.mjs launch --app mobile --insets 62,0,34,0 --run before --inbox .claude/skills/inspect-ui-pixels/seeds/Inbox.md
.claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs capture inbox --run before
```

`capture` prints the page it measured, as in `402 x 874 px, light theme, mobile page, touch, insets 62,0,34,0, root 16px`, and keeps it in the layout file. On such a capture the `token` check also knows the inset, size and breakpoint tokens:

| Token | A finding when |
| --- | --- |
| `inset-top`, `-right`, `-bottom`, `-left` | A padding is not a space token, its own side's inset, or the two added. A `34px` bottom padding under a 34px bottom inset is no finding; the same `34px` with no inset is, and so is a `34px` left padding |
| `text-*` | A font size is not a step of the type scale at the page's root size: at `--text-size accessibility-extra-extra-extra-large` the root is 49.88px and `text-body` is 43.645px |
| `size-target` | A control (a button, a link, a field, a checkbox, a tab) is under 48px wide or tall on a touch screen. A control inside another control is not counted |
| `size-icon`, `size-icon-lg` and the other `size-icon-*` | An icon's own width or height, before a transform scales it, is none of them |
| `breakpoint-compact` | A style sheet's media query changes the layout at a width that is not a breakpoint token: `(max-width: 599px)` and `(min-width: 600px)` are at 600px, `(max-width: 640px)` is at 641px |

Capture the phone shell and the sidebar layout (`--viewport 1032x1376 --insets 32,0,20,0`), each in light and in dark, and one capture at the largest text size. A desktop capture holds no page, and `audit` and `diff` judge it as before.

## Findings the app already has

`audit` on today's Inbox lists findings that were there before your change, such as the 9px row padding the design system names. `diff` counts those apart and exits on new ones, and on old `grid` findings on elements your change moved or restyled (`TOUCHED`). Do not fix another old finding in a change that is about something else: tell the person which you saw. Name every `OLD GRID` and `motion` finding: a blurred icon or a mark that never holds still is a bug a person sees, even when your change did not make it.

## Limits

- The page runs in Chrome at 880 x 620 px. The app's WKWebView draws text with other glyph shapes and widths. For a change to type or to anything sized by its text, look at the real window too: the `checking-desktop-app` skill.
- A narrower or shorter window (the app allows 640 x 400) is not captured.
- The mobile page is measured in Chrome with stand-ins for the safe-area insets and the iOS text size. Only five text sizes were measured in the app, in the iOS Simulator: `extra-small` (root 13.18px), `large` (root 16px), `accessibility-medium` (root 26.35px), `accessibility-extra-large` (root 37.65px) and `accessibility-extra-extra-extra-large` (root 49.88px); the other sizes use iOS's published body sizes. The on-screen keyboard is not there, so the sheet above it is not captured: use the `verify-mobile` skill's simulator tier.
- A hover look is captured only after a `click` leaves the mouse on the element. There is no hover without a click.
- Margins are not checked against the tokens: an `auto` margin computes to any length.
- An element is matched between captures by its place in the page (`li.pt-collapse:2`). Adding a row above it makes every row below read as changed.
- A looping animation differs from one capture to the next. `capture` prints a note when one runs, and `audit` lists it as a `motion` finding.
- `compare` checks tops and heights only. A list whose rows differ from another's in number or wrapping moves every row below them: compare lists on the same seed, or empty.

## Helper

`.claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs`. Needs Node and a launched `verify-desktop` run. It reads the page through the run's DevTools port and sends it no input. `<capture>` is a capture's path without its ending.

| Command | Does | Exit |
| --- | --- | --- |
| `capture <name> --run <id>` | Waits up to 5 s for animations to end. Writes `.verify/<id>/evidence/<name>.layout.json` (every visible element's box, text box and computed style) and `<name>.png` at 2 device pixels per px. Refuses a name that exists | 0 |
| `audit <capture>` | Lists the capture's findings | 1 when there is one |
| `diff <before> <after>` | Prints `LAYOUT`, `FINDINGS`, `TOUCHED`, `OLD GRID` and `PIXELS`. Writes `<after>.diff.png` | 1 on a new finding, a touched old grid finding or an unexplained region |
| `compare <capture> <capture>...` | Prints each element every capture holds at another top or height in one of them | 1 when there is one |
| `crop <capture> <x> <y> <w> <h>` | Writes that part of the picture, each device pixel 4 wide, and prints its path | 0 |

Exit 2 means the helper itself failed. The checks are in `scripts/pixels.mjs`, with tests in `scripts/pixels.test.mjs`; `pnpm test` runs them. To change what a check finds, change it there and add a test.
