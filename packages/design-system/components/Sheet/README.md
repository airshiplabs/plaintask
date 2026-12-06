# Sheet
The mobile bottom sheet that holds the Composer, on iOS and Android.

- Put the sheet inside a `pt-sheet-host` that covers the screen. `Plaintask.openSheet(host)` removes `inert` and focuses the first field; `closeSheet(host)` puts it back. Tapping the scrim, Cancel, Escape or Android's system back closes it. On Android, back closes the sheet before it leaves the view.
- One sheet at a time. Never stack a sheet on a sheet.
