# Chip
A field a task has, shown on the task's open card: its plan, its due day, its repeat. The chip's words open the field's picker or dialog; its × removes the field.

- Set `soon` for a due day that is soon or past: the chip turns `warn`.
- The × shows on hover or keyboard focus, and always on a touch screen (no hover).
- Words read as the row reads the field: "Tomorrow", "Due soon · Mon", "Every 2 weeks". Give `name` where the words alone do not say which field: "When: Tomorrow", "Repeat: Every 2 weeks".
- The × names what it does, verb first: "Remove plan", "Remove due day", "Stop repeating".
- Chips stack one per line at the start of the card. A field the task has not is not a chip: it is a ghost icon button at the card's end (`Button` with `iconOnly`), named "When", "Due day", "Repeat".
- `key` is set as `data-chip`, so the app can tell chips apart.
