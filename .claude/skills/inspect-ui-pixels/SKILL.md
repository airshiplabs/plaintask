---
name: inspect-ui-pixels
description: Measure a change to what the desktop app shows (apps/desktop/src, packages/design-system) to the pixel. Load after any edit to the page's HTML, CSS or drawn text, before you call it done or run pr-ui-evidence, or when asked if a screen aligns.
---

# Inspect a UI change to the pixel

A UI change is done when the numbers say it is aligned and a close look agrees. A screenshot at full size does not show a 1px miss. Run `node .claude/skills/inspect-ui-pixels/scripts/inspect-ui.mjs` with no arguments for its commands; the checks and what each finds are in `scripts/pixels.mjs`. It runs on a page-tier run of the `verify-desktop` skill (`launch`, the drive commands, `cleanup`). Run from the repo root.

## Steps

1. **List the states the change touches**, each with its list, theme and how to reach it: at rest, keyboard focus (`press Tab`), selected, the form open (`press n`), an error, the empty state, a long wrapping title, tags and dates, and dark theme (`launch --theme dark`, a second run). Launch on `seeds/Inbox.md` in this skill: it holds each kind of row, with dates in 2031 so the text does not change by day.
2. **Capture before**, before your first UI edit: `launch --run before --inbox .claude/skills/inspect-ui-pixels/seeds/Inbox.md`, then `inspect-ui.mjs capture <state> --run before` for each state, then `cleanup --run before`. If you already edited, capture from a worktree of `origin/main`.
3. **Capture after**: the same seed, theme, states, names and way of reaching each state, in a run named `after`. Anything else moves rows, and the diff reports those moves.
4. **Diff each pair** and read every section. Each `LAYOUT` line is a change you meant, a consequence of one, or a bug. Each new finding is a bug or needs a reason. Find the cause of each `UNEXPLAINED` region before you go on.
5. **Look at every changed region enlarged**, and every element you added, with `crop`. Open the crop and `<after>.diff.png` (changed pixels in magenta). Numbers measure boxes, not ink. Check:
   - a glyph or icon sits in the middle of its box: count the pixels each side;
   - text of two sizes on one line shares a baseline (`row` skips that pair);
   - no text, focus ring or shadow is cut off by its box or a neighbour;
   - the icon's stroke is as heavy as the icons beside it;
   - spacing looks even where the boxes are even but the ink is not (a capital beside a round icon);
   - in the dark capture, no edge vanished and no fill glares.
6. **Compare the lists** when the change touches the header, the sidebar or anything every list shares: capture each list in one run, all empty or all on one seed, and `compare` them. Fix each jump, or state why that list differs on purpose.
7. **Fix and repeat.** A run serves the build it was launched with: launch a new one after each fix. Stop when `diff` and `compare` exit 0 for every state, or each line left has a one-sentence reason.
8. **Report** one row per state: the diff's counts, what you saw in the crops, and each finding left with its reason. Name every `OLD GRID` and `motion` finding and offer to fix them. Say what was not inspected (Limits). A finding you could not fix is open; do not word it as fine.

A new screen has no before. Run `audit` on its capture and keep the findings whose path holds the new screen's class names: each is a bug or needs a reason.

## Findings the app already has

`diff` separates findings the before capture has too. Do not fix them in a change about something else, except `TOUCHED` ones on elements your change moved or restyled. Tell the person which you saw: a blurred icon or a mark that never holds still is a bug a person sees, even when your change did not make it.

To change what a check finds, change `scripts/pixels.mjs` and add a test in `scripts/pixels.test.mjs`.

## Limits

- The page runs in Chrome at 880 x 620 px. WKWebView draws text with other glyph shapes and widths: for a change to type or to anything sized by its text, check the real window too (`checking-desktop-app`).
- A narrower or shorter window (the app allows 640 x 400) is not captured.
- A hover look is captured only after a `click` leaves the mouse on the element.
- Margins are not checked against the tokens: an `auto` margin computes to any length.
- Elements match between captures by their place in the page, so a row added above one makes every row below read as changed.
- `compare` checks tops and heights only: compare lists on the same seed, or empty.
