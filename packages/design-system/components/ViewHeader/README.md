# ViewHeader
Names the list on screen and holds its one primary action.

- Desktop (macOS, Windows, Linux): `view-title` (30px/650), subtitle in `muted` on the title's line, to its right, so every header is the same height (Today shows the date; a project shows "Area: Home · Deadline Sat 12 Dec · 21 days left"), "New task" primary button on the right.
- iPad in a window 600 to about 640 points wide (the mobile page with the sidebar): the header may wrap. Trash's `Delete N tasks forever?` question, `Cancel` and `Delete forever` go on a line of their own under the title when the title's line has no room for them, so that header is taller than the others.
- Mobile (`large: true`, iOS, Android): `large-title` (32px/700) bottom-aligned in a band at least `size-header-large` (92px) tall; a pushed view adds a back button above it. iOS shows a chevron and the parent's name ("‹ Browse"); Android shows an arrow with no label, and the system back gesture does the same thing.
- When the view changes, re-render the header and list with `pt-view-in` (desktop, rise 6px) or `pt-push-in` (mobile pushed view, slide 24px from the right).
