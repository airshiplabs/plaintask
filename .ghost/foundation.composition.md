---
for: Assembling any view.
materials:
  - packages/design-system/tokens.json
---

The view title rule below is a proposed answer awaiting the brand owner's review.
The other rules are starter guidance not yet reviewed; cite all of it as
provisional.

## Usage

Composition is the layer above layout: layout gives the stacks and gaps;
composition decides what dominates, what recedes, and what comes last.
Primacy comes from scale, position, and space. Actions land last — the user
reads, then decides.

## Rules

- Every view has exactly one focal point — one element at the largest scale.
  If two elements compete for primacy, demote or delete one.
- One primary action per view: the action the view exists to complete.
  Everything else steps down the control ladder (see the controls
  foundation).
- Calls to action render at the end of reading order.
- Separation escalates: whitespace first, then a divider, then a container —
  in that order, never skipping a step.
- In a list view the view title (Today, Inbox) is the largest element, set
  in `view-title` on desktop and `large-title` on mobile. A window narrower
  than 600px (`--breakpoint-compact`) gets the mobile shell: a tab bar, a
  floating add button and sheets, in place of the sidebar, the inline
  composer and dialogs.

## Never

- Never fake a focal point with decoration — primacy comes from scale,
  position, and space.
- Never promote a second action to primary because something wants
  emphasis — step the other one down instead.
- Never separate with a container when whitespace would do.
