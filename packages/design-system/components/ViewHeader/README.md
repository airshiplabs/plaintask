# ViewHeader
Names the list on screen and holds its one primary action.

- Desktop (macOS, Windows, Linux): the subtitle sits on the title's line, to its right, so every header is the same height (Today shows the date; a project shows "Area: Home · Deadline Sat 12 Dec · 21 days left"), "New task" primary button on the right.
- Mobile (`large: true`, iOS, Android): a pushed view adds a back button above the title. iOS shows a chevron and the parent's name ("‹ Browse"); Android shows an arrow with no label, and the system back gesture does the same thing.
- When the view changes, re-render the header and list with `pt-view-in` (desktop) or `pt-push-in` (mobile pushed view).
