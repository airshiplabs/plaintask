# Sidebar
The desktop list of lists on macOS, Windows and Linux: the six views, then areas with their projects.

- Order is fixed: Inbox, Today, Upcoming, Anytime, Someday, Completed, Trash; then one uppercase `caption` header per area (Home, Work, Health) with its projects.
- The current item has `aria-current="true"`, `accent` text and icon. The `accent-soft` indicator behind it slides to the new item on `--ease-spring`: call `Plaintask.moveIndicator(nav)` after every change.
- An item with `kbd` carries its key, such as `Plaintask.shortcut('1')`. The key is hidden. It is set in `--font-sans`, not the mono face of other key labels, so on macOS the ⌘ is the system font's own Command glyph (U+2318). While the nav has the class `is-hinting`, each key shows in place of the item's count, 300 ms after the class is set, so a quick shortcut does not flash it. The app sets the class while the shortcut's modifier is held.
- Counts (Badge) on Inbox and Today only. `size-sidebar` wide on a mix of `surface-2` and `surface`, with a `line` divider.
