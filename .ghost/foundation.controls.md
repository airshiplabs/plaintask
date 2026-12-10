---
for: Any view with actions or inputs.
materials:
  - packages/design-system/components/bundle.css
---

The button rule below is a proposed answer awaiting the brand owner's review.
The other rules are starter guidance not yet reviewed; cite all of it as
provisional.

## Usage

The control emphasis ladder is exactly five rungs: primary, secondary,
outline, ghost, link. Primary is for the action the screen exists to
complete; everything else steps down the ladder. How many primaries a view
may hold is a composition rule — see the composition foundation: one.

Destructive is a meaning, not a rung. It is rare, it names the destructive
act directly, and it is never borrowed for urgency, emphasis, or brand heat.

Fields are quiet until active. The focus ring is guidance, not decoration.

## Rules

- Every action picks a rung from the five-rung ladder; no invented emphasis
  levels.
- Fields render with a hairline border, muted placeholder, clear label, and
  a focus ring when the user engages.
- Errors state facts next to the field that caused them — never hidden in
  modals, toasts, or generic banners when the user needs to fix one input.
- Controls take the control radius; see the layout foundation for the two
  radius roles.
- Buttons come in four styles: default (`surface-2` fill, `ink` label),
  primary (`accent` fill, `on-accent` label), ghost (no fill, `muted` label,
  `accent-soft` on hover) and danger (`danger` fill, `on-danger` label), plus
  an icon-only size. Focus shows a 2px `accent` outline offset 2px. A focused
  input shows an `accent` border and a 3px `accent-soft` ring; an invalid
  input shows a `danger` border.

## Never

- Never render two competing primary buttons — step one down the ladder.
- Never use destructive styling as attention-getting — destructive names a
  destructive act, nothing else.
- Never put expression color on a control — what you click stays on the
  base roles everywhere.
