# Plaintask design system

The design language for the Plaintask desktop apps (macOS, Windows, Linux) and mobile apps (iOS, Android), from prototype 1 (sidebar and lists). Files: `tokens.json` (source of every token), `tokens.css`, `PlaintaskTokens.swift` and `PlaintaskTokens.kt` (generated: `node packages/design-system/build-tokens.mjs`), `components/` (`bundle.css`, `bundle.js` as `window.Plaintask`, `index.d.ts`, and per component a `README.md` and a `preview.html` that expects tokens.css, bundle.css and bundle.js preloaded), `assets/` (icons, logo mark). A browsable copy lives at https://claude.ai/artifact/N2X9Ng1gCdJKKHXNP8Xd6G (private).

Plaintask is a personal task manager whose tasks live as plain Markdown files in a folder the person owns. The apps on all five platforms share one design language: a sidebar of lists on desktop, a tab bar on mobile, and the same task row, checkbox, form and feedback everywhere. The look is quiet cool grey with one cobalt accent; the life comes from small, quick motion when work gets done.

## Principles

- **The list is the product.** Chrome stays out of the way: one ground (`bg`/`surface`), hairlines (`line`) instead of boxes, no cards around rows. The one exception is the task open for editing, which rises into a card in its place.
- **One accent, one meaning.** `accent` (cobalt) marks what you can act on or what is current: the primary button, the checked checkbox, the current list, focus, tags. Never use it for decoration.
- **Reward the tick.** Completing a task is the moment that gets the most motion: spring pop, tick drawn, six-dot burst, title struck through, row folds away. Everything else moves less.
- **Show what happened.** Every change that moves a task out of view answers with a toast ("Completed: Order floor tiles · Undo", "Moved to Trash: Rake the leaves · Undo", "Added to Upcoming · Show").
- **One language, native manners.** Every platform gets the same colors, type scale, components and motion. Each platform keeps its own conventions where people expect them: system font, shortcut modifier, back navigation, window controls, touch target size.

## Platforms

| | Shell | Adapts to the platform |
| --- | --- | --- |
| macOS | Sidebar, inline Composer | SF Pro; ⌘ shortcuts; traffic lights over the sidebar's top-left |
| Windows | Sidebar, inline Composer | Segoe UI Variable; Ctrl shortcuts; caption buttons top-right; contrast themes |
| Linux | Sidebar, inline Composer | The desktop's UI font (Adwaita Sans or Cantarell on GNOME, Noto Sans on KDE); Ctrl shortcuts; window controls on the side the desktop puts them |
| iOS | TabBar + Browse, Fab, Sheet | SF Pro; "‹ Browse" back button; home-indicator inset |
| Android | TabBar + Browse, Fab, Sheet | Roboto; arrow back button and the system back gesture; pill behind the current tab; 48dp targets |

- Set `data-platform` on `.pt-root` to `macos`, `windows`, `linux`, `ios` or `android`. The app knows its platform; `Plaintask.platform()` guesses from the user agent for web builds and previews.
- The colors and the cobalt accent stay the same on every platform. Do not take the system accent color.
- A window narrower than `breakpoint-compact` (600px) is compact and gets the mobile shell, on any platform. A media query cannot read a custom property: write `600px` there and name the token in a comment.
- Touch screens (phones, and touch laptops on Windows and Linux) get `size-target` (48px) rows, tabs and back buttons through `@media (pointer: coarse)`.
- Under Windows contrast themes and other forced-colors modes, the checkbox, current list and tags switch to system colors (`Highlight`, `ButtonText`, `CanvasText`), so state stays visible.
- Dark theme follows the system setting on all five (`prefers-color-scheme`); `data-theme` overrides it.

## Content

- Sentence case everywhere: "New task", "Add task", "Kitchen renovation".
- A card's icons name their field: "When", "Due day", "Repeat". A chip's × names what it does, verb first: "Remove plan", "Remove due day", "Stop repeating".
- Buttons start with a verb. Toasts name the task: "Completed: Rake the leaves".
- Errors say what to do, with no apology: "Give the task a name first."
- Empty states are a small reward and specific to the list: "All clear for today", "Nothing left on Today. Enjoy the evening."
- Dates are relative within a week ("Today", "Tomorrow", "Tue"), then short dates ("Sat 12 Dec"). Due dates read "Due Fri"; two days or less reads "Due soon · Mon" in `warn`.
- Tags keep their `#` and render in `font-mono`, as they are written in the file.
- The lists are always named Inbox, Today, Upcoming, Anytime, Someday, Completed, Trash.
- Shortcut labels use the platform's modifier: ⌘K on macOS, Ctrl+K on Windows and Linux (`Plaintask.shortcut('K')`). Single-letter shortcuts ("N") read the same everywhere.
- No emoji, no exclamation marks.

## Color

- Ground: `bg` for the desktop window and page; `surface` for the content pane, the mobile screen, sheets and the composer card; `surface-2` for default buttons, kbd hints and hover.
- Text: `ink` for titles and body, `muted` for meta, dates, counts and labels. Both reach 4.5:1 on `bg`, `surface` and `surface-2` in light and dark.
- `accent` with `on-accent` on top for fills (primary button, checked checkbox, FAB). `accent-soft` behind accent text (tags), for the current sidebar item, row hover, chip and day hover, and the add flash. The chosen day in the DayPicker is an `accent` fill.
- `warn` only for due soon and overdue. `danger` only for validation errors and the confirm step of Empty Trash.
- Dark theme lightens `accent` to `#8a93ff`, so `on-accent` turns near-black there. Never hard-code white on accent.
- `line` is ink at 9% (10% in dark): pane dividers, tab bar border, input borders.

## Type

- One family: the system sans (`font-sans` resolves to SF Pro on macOS and iOS, Segoe UI Variable on Windows, Roboto on Android, the desktop's UI font on Linux). `font-mono` only for tags and kbd hints.
- Titles: `large-title` (mobile view title), `view-title` (desktop view title), `title`, `headline` (sheet title, empty-state headline).
- Text: `body` for task titles, nav, inputs and buttons; `callout` for task meta, field labels, toasts and group headers; `caption` for uppercase sidebar area headers; `tab-label` under tab bar icons.
- Numbers that line up (badges) use tabular figures.
- Each style's size is also a custom property, `--text-<style>` (`--text-body`, `--text-callout`), written in rem: `tokens.json` gives the size in px at the default text size and `build-tokens.mjs` divides by 16. A component sets `font-size: var(--text-callout)`, never a number, so text grows where the root follows the reader's text size, such as Dynamic Type on iOS.

## Space, shape, depth

- Spacing steps `space-1` to `space-6` (4 to 32px). Task rows pad 9px × `space-3` with a mouse, 13px on touch screens to reach `size-target`.
- Radius: `radius-sm` icon buttons, chips and focus corners, `radius-md` buttons, inputs, rows and nav items, `radius-lg` composer card, the open task's card, the DayPicker and toasts, `radius-sheet` sheet tops, `radius-pill` checkbox, tags, FAB, DayPicker days.
- Sizes: `size-check`, `size-target`, `size-sidebar`, `size-fab`, `size-icon`, `size-chip` (a chip's height), `size-day` (a DayPicker day) and `size-day-picker` (its width); on mobile also `size-icon-lg` (tab bar icons, Android's back arrow), `size-icon-fab`, `size-icon-back`, `size-header-large` (the large-title header's least height) and `size-grabber` (the sheet's handle).
- Safe areas: `inset-top`, `inset-right`, `inset-bottom` and `inset-left` are the space a phone keeps for its status bar, notch and home indicator, and 0 elsewhere. Pad by them; do not write `env(safe-area-inset-…)` in a component.
- Shadows only on things that float: `shadow-1` resting, `shadow-2` composer, toasts and the DayPicker, `shadow-3` sheets and windows. Rows and the sidebar have none.

## Tokens in Swift and Kotlin

Native views (watch apps, widgets, share extensions) cannot read `tokens.css`, so `build-tokens.mjs` also writes `PlaintaskTokens.swift` and `PlaintaskTokens.kt` from `tokens.json`. All three files are generated and checked in. After you edit `tokens.json`, run `node packages/design-system/build-tokens.mjs` and commit what it writes; never edit a generated file by hand. `tests/design-system.test.mjs` fails when one differs from the generator's output, and `.github/workflows/design-tokens.yml` compiles the Swift and the Kotlin file and runs `tests/design-tokens-swiftui.swift`, which checks `color(for:)` and `fontTextStyle`.

| Tokens | `PlaintaskTokens.swift` | `PlaintaskTokens.kt` |
| --- | --- | --- |
| Colors, each in light and dark | `PlaintaskTokens.onAccent.light` and `.dark`, a `UInt32` written `0xRRGGBBAA`. In SwiftUI: `PlaintaskTokens.onAccent.color(for: colorScheme)` | `PlaintaskTokens.onAccent.light` and `.dark`, a `Long` written `0xAARRGGBB` |
| Spacing, radius, sizes | `PlaintaskTokens.space3`, points as a `Double` | `PlaintaskTokens.space3`, dp as a `Double` |
| Type sizes | `PlaintaskTokens.textBody.points`, the size at the default text size, and `.scalesWith`, a text style. In SwiftUI: `.plaintaskFont(PlaintaskTokens.textBody)` sets the system font at that size, scaled with Dynamic Type | `PlaintaskTokens.textBody`, sp as a `Double` |

- A name is the token's name in camel case: `surface-2` is `surface2`, `radius-sm` is `radiusSm`. A type size has the `text` prefix it has in CSS: `--text-large-title` is `textLargeTitle`.
- CSS only, in neither file: `inset-top`, `inset-right`, `inset-bottom` and `inset-left` (native code reads its own safe areas), `shadow-1` to `shadow-3` (CSS shadow lists), `font-sans` and `font-mono` (CSS family stacks; native views use the system font) and `breakpoint-compact`. Each file's header lists them.
- Also in neither file: a type style's line height, weight, letter spacing and family. Only its size is.
- In Swift, a type size scales with the Apple text style whose default size is nearest to it; a tie goes to the larger style. So `large-title` scales as `largeTitle` and `body` as `subheadline`. A new type size also needs its entry in the fixed map of the test `each type size in Swift scales with the Apple text style nearest to it, and a tie goes to the larger style` in `tests/design-system.test.mjs`: that map lists each type size with its text style by hand, so the test fails until the new one is added.
- The SwiftUI helpers in the Swift file need iOS 14 or watchOS 7; the workflow type-checks the file for iOS 17 and watchOS 10. Without SwiftUI, as on Linux, the values alone compile. The Kotlin file uses the standard library only; its package is `com.airshiplabs.plaintask.tokens`.
- A color with no dark value has its light value as its dark value in both files, as in `tokens.css`.
- The generator stops on a token the two files cannot hold: a color that is not `#rrggbb` or `#rrggbbaa`, a spacing, radius, size or type size that is not a number of px, two tokens with the same name in camel case (`space-1` and `space1`), or a new family that `build-tokens.mjs` lists as neither native nor CSS only.
- The generator also stops when the themes in `tokens.json` are anything other than `light` and `dark`, in that order, because the two files hold a light and a dark value only. A third theme stops it.
- A generator that stops writes none of the three files, `tokens.css` included.
- The generator does not stop on a token whose name Swift or Kotlin cannot take: a keyword, such as `default` or `in`, or a name that is not an identifier in camel case, such as `space-1.5`, which becomes `space1.5`. It writes a file that does not compile, and `.github/workflows/design-tokens.yml` fails on it.

## Motion

Motion has three durations and two curves, defined in `components/bundle.css`: `--d-1` 120ms (press), `--d-2` 220ms (hover, colour), `--d-3` 380ms (layout: sheet, collapse, tick); `--ease-out` for things settling, `--ease-spring` for things that should feel alive (checkbox pop, sidebar indicator, FAB, badge bump, toast in). The same values run on every platform.

- Complete: pop 1.18× → tick draws → 6-dot burst (520ms) → title struck left to right → hold 620ms → row folds to zero height (380ms).
- Move to Trash: the row folds away at once (380ms), with no tick or strike.
- Add: the new row drops 8px into place on an `accent-soft` flash (460ms), on every device that shows it.
- Navigate: the sidebar indicator slides to the new item; the list rises 6px into view (desktop) or slides 24px in from the right for a pushed view (mobile).
- Count change: the badge grows 1.35× and flashes accent once.
- Error: the form shakes 4px twice (320ms).
- Empty state: the tick mark floats 4px on a 3.2s loop.
- Under `prefers-reduced-motion` (on Linux, also GNOME's "Reduce animation"), every animation and transition drops to 1ms; state still changes.

## Interaction

- Desktop keys (macOS, Windows, Linux): `N` new task, Return or Enter adds, Escape cancels, `j`/`k` or arrows move between rows, Space completes the focused row, Delete or Backspace moves it to Trash.
- After completing or trashing with the keyboard, focus moves to the neighbouring row.
- Mobile back (iOS edge swipe, Android back gesture or button) closes an open sheet first, then leaves a pushed view.
- Focus ring: 2px solid `accent`, 2px offset (5.7:1 or more on every surface in both themes).
- Hidden UI (closed composer, closed sheet) is `inert`, so Tab never lands in it.
- A task opens into a card in its row: Return on the focused row, a double-click on its title, or a tap on a phone. The title becomes a field. Under it, a Chip for each of the task's plan, due day and repeat that it has; at the card's end, a ghost icon button for each it has not. A chip's words or an icon open the field's editor; a chip's × removes the field. Return, or the keyboard leaving the card, saves the title; Escape keeps it.
- Editors on the card act at once and close the card: a picked day is written, with a toast and Undo. A changed title is saved first.
- Dates are picked in a DayPicker that floats under its chip or icon, not in a dialog. One day in it takes Tab; arrows move a day or a week, PageUp and PageDown a month, Escape returns to the chip or icon. The page's own keys do nothing while it has the keyboard.
- A control shows no key hint where the same thing has a shortcut on the focused row (`T`, `R`); `?` lists them.
- Every completion and every move to Trash offers Undo for 5 s.
- Haptics on mobile: a light tap when a task completes (iOS light impact, Android click). Nothing else vibrates.

## Trash

- Moving a task to Trash takes it out of every list and puts it in Trash, newest first, grouped by the day it was deleted.
- Each row's "Move to Trash" button shows on hover or keyboard focus with a mouse, and stays visible on touch screens.
- Trash rows have no checkbox; Restore puts the task back where it was.
- The Trash view's header action is "Empty Trash" (ghost). It asks first in place, "Delete 3 tasks forever?", with a `danger` "Delete forever" button and Cancel. This is the one action without Undo.
- Trash never empties on its own; nothing counts down. Tasks leave Trash only through Restore or Empty Trash.
- Trash has no count badge.

## Iconography

- 20×20 stroke icons, 1.7 stroke, round caps and joins, drawn at 16px (24px in the tab bar). In the app they come from `Plaintask.icon(name)` and draw in `currentColor`; the files in Assets › Icons are the same paths in `muted`.
- One icon per list: inbox, today, upcoming, anytime, someday, completed, trash; `folder` for projects; plus, chevron, back (iOS), arrow-back (Android), repeat, close, search, tick, restore for actions.
- The same icons on every platform. No emoji, no filled icons.

## Logo

The mark is three ink circles and one cobalt square (Assets › Logos › `plaintask-mark.svg`, from the plaintask.app favicon). Its circles are fixed `#0b0c0e`, so place it on light grounds only. There is no wordmark file: set "Plaintask" in the system sans.

## Using the components

Load `tokens.css`, `components/bundle.css`, then `components/bundle.js`; it defines `window.Plaintask` with no framework needed. Wrap each screen in `class="pt-root"` with its `data-platform`. Components are functions that return HTML strings (`Plaintask.TaskRow(task)`), and the behaviours animate the elements they made (`Plaintask.complete(row, commit)`, `Plaintask.trash(row, commit)`, `Plaintask.toast(host, message, 'Undo', undo)`). Pass display-ready text in (dates already formatted); keep data and state in the app.
