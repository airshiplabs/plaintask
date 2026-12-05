# Toast
A short status line after an action, with at most one action button.

- Completing a task always shows "Completed: <title>" with Undo. Adding a task outside the view shows "Added to <list>" with Show.
- `ink` ground with `bg` text (inverted in both themes), `radius-lg`, `shadow-2`. Rises in on `--ease-spring`, stays 5 s, falls out over 200ms. Toasts stack, newest at the bottom; none is removed early, so each Undo lasts its full 5 s.
- A long message ends in an ellipsis on desktop. On iOS and Android, where text follows the reader's text size, it wraps onto more lines and the action stays beside it.
- On touch screens the toast is at least `size-target` tall and its action takes touches on a `size-target` box.
- Place the toast host bottom-centre of the window or screen with `aria-live="polite"`. Over a tab bar with an add button, its bottom edge is `size-fab` + `space-6` + `space-2` above the tab bar, so a toast covers neither at any text size.
