# DayPicker
Picks one day for a task's plan (`when`) or due day. It opens from the field's chip or icon on the task's open card and floats under it.

- `label` heads it in `muted`: "When" or "Due". Then `Today` with the today icon, then the month: its name between previous and next arrows, the weekday initials, and its days, Monday first.
- Today's number is `accent` and bold. The chosen day is an `accent` circle with `on-accent` digits; a chosen `Today` row is an `accent` fill with a tick. Hover is `accent-soft`.
- It floats, so it is `surface` with a `line` border, `radius-lg` and `shadow-2`, `size-day-picker` wide. Days are `size-day` circles in tabular figures.
- One day takes Tab: the chosen day, else today, else the 1st. The app moves it: the arrow keys go a day or a week, PageUp and PageDown a month, into the next month when they must. Return or a click picks the day. Escape closes it and puts the keyboard back on the chip or icon that opened it. A press outside closes it.
- A picked day takes effect at once and the picker closes; there is no OK. A chip's × removes the day, so the picker has no Clear.

Provide: `label`, `month` (`YYYY-MM`), `today` and optional `chosen` (`YYYY-MM-DD`). Days have `data-pick="YYYY-MM-DD"`, the arrows `data-month-step="-1"` and `"1"`. Draw it again with the next `month` when an arrow is pressed.
