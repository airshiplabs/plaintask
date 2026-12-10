---
for: Any transition, animation, or hover treatment.
materials:
  - packages/design-system/components/bundle.css
  - apps/desktop/src/app.css
---

The vocabulary, celebration, duration, and curve rules below are the brand
owner's confirmed answers. The other rules are starter guidance not yet
reviewed; cite them as provisional.

## Usage

Motion is evidence of a state change. It confirms hover, press, reveal,
collapse, entrance, exit, and spatial movement. It does not entertain, with
one exception: finishing a task is the one moment the app celebrates
(`pt-pop`, `pt-burst`), plus the badge bump (`pt-bump`). Prefer opacity and
small transforms.

In editorial and marketing contexts, entrances may be staged — scroll
reveals and section transitions are part of editorial rhythm, still built
from the three durations and the named curves. In product UI the same
staging is decoration.

## Rules

- The entire vocabulary is three durations and three named curves. Other
  durations are allowed only inside the `pt-pop`, `pt-burst`, and `pt-bump`
  animations. Other durations in `bundle.css` and `app.css` (toasts, the new
  row entrance, the shake, the task card) are legacy; do not copy them.
- Fast is for hover and press. Normal is for reveals, fades, and small
  state changes. Slow is reserved for spatial transitions where the user
  needs to understand movement.
- The durations are `--d-1` 120ms, `--d-2` 220ms and `--d-3` 380ms. The
  curves are `--ease-out` (`cubic-bezier(.2, .8, .2, 1)`), the default;
  `--card-ease` (`cubic-bezier(.22, 1.08, .36, 1)`), for the task card's
  open and close only; and `--ease-spring` (`cubic-bezier(.34, 1.56, .64,
  1)`), which overshoots, for the checkbox, count badges, the floating add
  button, the sidebar's active-item indicator, tab icons and toasts. Under
  `prefers-reduced-motion: reduce`, every animation and transition in
  `.pt-root` runs in 1ms.

## Never

- Never loop anything except explicit loading states — decorative pulsing,
  floating, glowing, and attention-seeking keyframes are off-language.
- Never reach for a novelty easing because a surface feels static — fix
  spacing, copy, and hierarchy first.
- Never keep an animation whose removal would not reduce comprehension — it
  was decoration.
