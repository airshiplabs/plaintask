# Checkbox
The round checkbox that completes a task: the most-used control in the app and its one moment of celebration.

- A `button` with `role="checkbox"` and `aria-checked`; its label reads "Complete: <task title>".
- Ticking it pops the circle, draws the tick and bursts six dots: use `Plaintask.complete(row)` to run the whole sequence on a TaskRow.
- Row padding gives it a 40px+ target; never shrink the row padding.
