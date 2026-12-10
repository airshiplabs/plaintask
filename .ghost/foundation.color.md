---
for: Choosing or applying color.
materials:
  - packages/design-system/tokens.json
  - packages/design-system/tokens.css
---

The palette rule below is a proposed answer awaiting the brand owner's review.
The other rules are starter guidance not yet reviewed; cite all of it as
provisional.

## Usage

Color is assigned by role, not by taste. The roles are the source of truth;
raw color values are implementation detail, never product language. If a
container needs a color, it first needs a role. Richness beyond the base
spine comes from a closed expression set, used at the volume the situation
allows — a marketing page may turn it up; a settings form stays quiet.

The status roles exist only when meaning demands them. None of them are
brand accents.

## Rules

- Every colored element uses a named role: `background`, `foreground`,
  `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `border`,
  `input`, `ring`, or a status role.
- Status roles carry their meaning exactly: destructive means destructive or
  error, success means success, warning warns, info informs.
- When a status color is present, the rest of the view stays on the base
  roles. One view does not perform a color palette.
- Expression color comes only from the closed `--expression-*` set, at the
  volume the situation allows.
- The palette is one quiet neutral spine and one accent, in light and dark
  themes, from `packages/design-system/tokens.json`. Spine: `bg` (`#eef0f3`
  light, `#0b0c0e` dark), `surface` (`#ffffff`, `#17181a`), `surface-2`
  (`#e2e5ea`, `#222326`), `line` (`#0b0c0e17`, `#eef0f31a`), `ink`
  (`#0b0c0e`, `#eef0f3`), `muted` (`#5d6470`, `#9a9ca1`). Accent: `accent`,
  cobalt (`#1f2de6` light, `#8a93ff` dark), the one action color, with
  `on-accent` for text on it and `accent-soft` for the tint behind accent
  text. Status: `warn` (`#a4400d`, `#f0a267`) for due-soon and overdue dates
  only; `danger` (`#b42318`, `#ff8a80`) for validation errors, invalid input
  borders and the Delete forever fill. A color change edits `tokens.json`
  and regenerates `tokens.css` with `build-tokens.mjs`.

## Never

- Never use status colors as atmosphere, in any context — status color
  appears only where its meaning applies.
- Never put expression color on what you click. Buttons, inputs, and links
  stay on the base roles everywhere; a colored control is a different design
  system.
- Never use a one-off hex value — if a color has no role, it has no place;
  give it a role or delete it.
