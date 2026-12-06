# Chip
A field a task has, shown on the task's open card: its plan, its due day, its repeat. The chip's words open the field's picker or dialog; its × removes the field.

- `ink` words at `font-weight` 500 with a 14px `muted` icon; `warn` words and icon for a due day that is soon or past. `size-chip` tall, `radius-sm`.
- The chip fills with `accent-soft` on hover or keyboard focus, and its × shows then. On a touch screen (no hover) the × always shows.
- On a touch screen the chip's words and its × are `size-target` tall, and the × is as wide, so each takes a finger. The card's icon buttons are `size-target` square there too.
- Words read as the row reads the field: "Tomorrow", "Due soon · Mon", "Every 2 weeks". Give `name` where the words alone do not say which field: "When: Tomorrow", "Repeat: Every 2 weeks".
- The × names what it does, verb first: "Remove plan", "Remove due day", "Stop repeating".
- Chips stack one per line at the start of the card. A field the task has not is not a chip: it is a ghost icon button at the card's end (`Button` with `iconOnly`), named "When", "Due day", "Repeat".

Provide: `key` (set as `data-chip`, so the app can tell chips apart), `label`, `clear`, and optional `name`, `icon` (an icon name) and `soon`.
