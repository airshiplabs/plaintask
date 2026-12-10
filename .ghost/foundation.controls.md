---
for: Any view with actions or inputs.
materials:
  - packages/design-system/components/bundle.css
---

The ladder and button rules below are the brand owner's confirmed answers.
The other rules are starter guidance not yet reviewed; cite them as
provisional.

## Usage

The control ladder is default, primary, ghost, and danger, plus the
icon-only size. There is no outline or link style. Primary is for the action
the screen exists to complete; everything else steps down the ladder. How
many primaries a view may hold is a composition rule — see the composition
foundation: one.

Danger is rare. It names the destructive act directly, such as Delete
forever, and it is never borrowed for urgency, emphasis, or brand heat.

Fields are quiet until active. The focus ring is guidance, not decoration.

## Rules

- Every action picks a style from the ladder; no invented emphasis levels.
- Fields render with a hairline border, muted placeholder, clear label, and
  a focus ring when the user engages.
- Errors state facts next to the field that caused them — never hidden in
  modals, toasts, or generic banners when the user needs to fix one input.
- Controls take `--radius-md`; icon buttons take `--radius-sm`. See the
  layout foundation.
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
- Never put a color on a control beyond the four button styles — pick a
  style from the ladder instead.
