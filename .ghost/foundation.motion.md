---
for: Any transition, animation, or hover treatment.
materials:
  - packages/design-system/components/bundle.css
  - apps/desktop/src/app.css
---

The duration and ease rule below is a proposed answer awaiting the brand owner's review.
The other rules are starter guidance not yet reviewed; cite all of it as
provisional.

## Usage

Motion is evidence of a state change. It confirms hover, press, reveal,
collapse, entrance, exit, and spatial movement. It does not entertain.
Prefer opacity and small transforms.

In editorial and marketing contexts, entrances may be staged — scroll
reveals and section transitions are part of editorial rhythm, still built
from the three durations and the one ease. In product UI the same staging is
decoration.

## Rules

- The entire vocabulary is three duration roles and one ease.
- Fast is for hover and press. Normal is for reveals, fades, and small
  state changes. Slow is reserved for spatial transitions where the user
  needs to understand movement.
- The durations are `--d-1` 120ms, `--d-2` 220ms and `--d-3` 380ms. The
  curves are `--ease-out` (`cubic-bezier(.2, .8, .2, 1)`) for most moves, and
  `--ease-spring` (`cubic-bezier(.34, 1.56, .64, 1)`), which overshoots, for
  the checkbox, count badges, the floating add button, the sidebar's
  active-item indicator, tab icons and toasts. Under `prefers-reduced-motion: reduce`, every
  animation and transition in `.pt-root` runs in 1ms.

## Never

- Never loop anything except explicit loading states — decorative pulsing,
  floating, glowing, and attention-seeking keyframes are off-language.
- Never reach for a novelty easing because a surface feels static — fix
  spacing, copy, and hierarchy first.
- Never keep an animation whose removal would not reduce comprehension — it
  was decoration.
