---
for: Laying out any view.
materials:
  - packages/design-system/tokens.json
  - packages/design-system/tokens.css
---

The gap and radius rules below are the brand owner's confirmed answers. The
other rules are starter guidance not yet reviewed; cite them as provisional.

## Usage

All layout is stacks. Rhythm comes from relationships between siblings, not
from isolated margins pasted onto whichever element was last touched. Choose
the gap that states the relationship; do not tune by single pixels to make a
screenshot pass. The default is column, medium gap. Columns are for almost
everything — forms, cards, modal bodies, settings, page sections. Rows are
conditional: controls, metadata lines, paired label/value moments. If a row
wraps awkwardly, it wanted to be a column.

Surface is the only way an element gets a background, border, radius, or
shadow. The default surface is flat — no border, no shadow. We do not
outline everything to prove layout exists. Elevation implies hierarchy — a
card sits in flow, a popover floats above it, a modal interrupts the task.

Borders are structural — inputs and overlays — not decorative frames around
ordinary text. Use space, tone, and type hierarchy instead.

## Rules

- The gap steps are exactly six: `--space-1` (4px) through `--space-6`
  (32px).
- The surface vocabulary is closed: role, padding, radius, border,
  elevation.
- The elevation tiers are exactly three: card, popover, modal. Pick the
  tier that matches the interaction.
- The radius tokens are exactly five. Controls take `--radius-md` (10px):
  buttons, inputs, task rows, nav items. Containers take `--radius-lg`
  (14px): the composer card and toasts. Icon buttons and the focus outline
  take `--radius-sm` (6px); the mobile bottom sheet's top corners take
  `--radius-sheet` (20px); tags, the checkbox and the floating add button
  take `--radius-pill`.

## Never

- Never add ad-hoc margins between siblings — they hide the rhythm; change
  the stack gap or split the stack.
- Never add a custom shadow because a composition feels flat, and never give
  modal gravity to a routine card — component shadows belong to the
  primitives that own them.
- Never apply one radius everywhere by reflex — the control and surface
  roles exist to differ.
