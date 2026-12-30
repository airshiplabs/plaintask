# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- P and D on a hardware keyboard open the focused task's When and Due day pickers ([#241])
- A test build of the iPhone and iPad app that opens a task folder from the Files app ([#97])
- An iPhone layout: a tab bar, Browse for Anytime and Trash, and a sheet for new tasks ([#97])
- Text follows the iOS text size setting ([#97])
- Tap a task to open its card: rename it, plan it for today or set its repeat ([#125])
- A phone can set a task's when and due days: tap the task, then its When or Due icon. ([#128])
- The app shows changes to its files when it comes back to the front ([#114])
- The Inbox and Today tabs show how many tasks each holds ([#115])
- Inbox and Today widgets for the home screen and the lock screen; a tap opens that view ([#233])
- Plaintask in the share sheet captures shared text or a link to the Inbox ([#233])
- An Apple Watch app: see the Inbox and Today, complete or capture a task, and a Today complication ([#233])
- A typed due:today, due:tomorrow, or weekday is that date and leaves the title ([#244])
- Upcoming groups tasks under headings: by day for a week, by month for a year, then by year ([#249])
- Typing a task marks when:, due:, repeat: and #tags, and suggests days, rules and your tags ([#263])
- Find, from the header search button, finds tasks by words, #tag, when: and due: ([#263])
- Sync tasks between your iPhone, iPad and Mac from Browse or the sidebar ([#358])

### Changed

- Toasts name the action without the task's title, such as Moved to Trash ([#236])
- The app keeps its task files on the device and no longer asks for a folder ([#114])
- Changing a When, Due day, Repeat, Done or Cancelled that already has a value asks first ([#155])
- A task card's chips, their × and its icons are a finger's size on a touch screen ([#115])
- A tap on a task opens its card without the keyboard; a tap on its title brings it ([#115])
- VoiceOver reads the tab bar as tabs and says which one is selected ([#115])
- Under 600 points wide or 500 tall, Repeat is a full-height sheet with its title and buttons in view ([#115])
- Clearing a When that moves the task to Anytime says so when it asks first ([#115])
- Swipe a task left, or tap Move to Trash on the open task, to delete it; rows show no bin ([#235])
- The shortcuts field says Find shortcuts, and the sidebar says Views ([#295])
- Empty Today now says only “All clear for today” ([#328])
- The app icon uses Liquid Glass on iPhone, iPad and Apple Watch ([#353])

### Fixed

- The next copy of a repeating task no longer inherits the completed task’s claim ([#281])
- Unknown when and due words stay in task titles instead of becoming invalid dates ([#276])
- Card actions no longer change a neighboring task when a rename changes the task’s position ([#279])
- Typing a new when, due or repeat into a task replaces the one it has ([#148])
- A read-only task file is left as it is, and the app says so ([#114])
- A message about a save that failed shows whole, with no toast saying the change worked ([#114])
- A tap that lands after a reread of the files acts on the task it went down on, or on nothing ([#114])
- The first tap after a start lands: the files are read again only on a return to the app ([#114])
- A delete refused by a read-only file no longer leaves an empty Trash.md behind ([#114])
- A new task with a when leaves the Inbox for the list that day belongs to ([#161])
- A title made only of when: tokens is refused, the same as one when: token ([#172])
- Renaming a task with when:tomorrow sets its day and moves it to Upcoming ([#209])
- A view's large title stays at one height when you switch views, with a date or back button or not ([#216])
- Tapping a text field no longer zooms the page in, and pinch zoom still works outside a field ([#115])
- A card opened on the last task above the tab bar shows above it ([#115])
- At the largest text sizes a card's × buttons stay a finger's size and its title is not cut off ([#115])
- A tap on another task just after changing a task's title opens that task's card ([#115])
- A swipe that closes a card's day picker no longer brings up the keyboard ([#115])
- Pinch zoom works after any drag on a card's title that leaves the keyboard down ([#115])
- A card's day picker opened while typing its title stays open as the keyboard leaves ([#115])
- At large text sizes a tab's count no longer covers the tab's name ([#115])
- Pinch zoom works again after Return, Escape or a tab closes a card while its title has the keyboard ([#115])
- When a tab's count wraps under its name, all four tab names stay on one line ([#115])
- Folding, unfolding or turning the screen keeps a half-typed title, the open list and open dialogs ([#115])
- The closed iPhone Duo keeps the tabs, the add button and the form clear of its clock ([#115])
- The new-task form stays above the keyboard after the screen turns, folds or unfolds ([#115])
- An iPhone or a closed iPhone Duo on its side keeps the lists clear of the camera ([#115])
- Cancel and Add task stay above the bar iOS draws over the keyboard ([#115])
- A list scrolled to its end keeps its end through fast folds and unfolds ([#115])
- A task's open day picker stays open under its button through a fold or a turn ([#115])
- The closed new-task sheet no longer shows above the keyboard while a task's card has it ([#115])
- A task's day picker stays clear of the closed iPhone Duo's clock ([#115])
- On an iPhone on its side a task's card keeps When, Due day and Repeat above the keyboard's bar ([#115])
- A task's day picker opened low in the list stays in sight with its When button after a turn ([#115])
- A task's day picker on a phone stays clear of the tab bar and the home indicator ([#115])
- A task's day picker stays open when the half-open iPhone Duo turns with its list at its end ([#115])
- With a hardware keyboard a task's card stays above the bar iOS shows, on the last row too ([#115])
- At the largest text sizes no label is cut off and no screen scrolls sideways ([#115])
- Text follows a text size change while the app is open ([#115])
- Tabs, sidebar items, back buttons, new-task and Repeat fields, menus, toasts: 48 points or taller ([#115])
- A row's checkbox, Move to Trash and Restore and a toast's Undo take a 48 by 48 point touch ([#115])
- A task's card, its chips and its day picker grow with the text size and cut nothing off ([#115])
- Toasts, dialogs and the Trash question fit every iPad window size ([#115])
- R opens the Repeat dialog with no menu open, and the dialog fits a narrow or a short window ([#115])
- A task's day picker stays clear of the screen's edges on a phone on its side ([#115])
- With Reduce Motion on, a list scrolled to its end stays still, and a tap on its last task opens it ([#115])
- In the Repeat sheet, Tab or a field taking focus brings the control into view above the buttons ([#115])
- At a large text size, tasks are no longer cut short after the iPad window changes width ([#115])
- With a keyboard, Tab reaches the weekday buttons, Cancel and OK of Repeat, and Return applies it ([#115])
- A confirmed date or repeat change is kept when a rename moves the task to another view ([#324])
- Repeat now shows one dialog at a time and keeps your choices when you cancel a change ([#328])
- Find stays in place while Today shows Saving… on a phone ([#328])
- Dates before year 0100 keep their year in the day picker and repeats ([#280])

[Unreleased]: https://github.com/airshiplabs/plaintask/commits/HEAD/apps/mobile
[#97]: https://github.com/airshiplabs/plaintask/pull/97
[#114]: https://github.com/airshiplabs/plaintask/pull/114
[#115]: https://github.com/airshiplabs/plaintask/pull/115
[#125]: https://github.com/airshiplabs/plaintask/pull/125
[#128]: https://github.com/airshiplabs/plaintask/pull/128
[#148]: https://github.com/airshiplabs/plaintask/pull/148
[#155]: https://github.com/airshiplabs/plaintask/pull/155
[#161]: https://github.com/airshiplabs/plaintask/pull/161
[#172]: https://github.com/airshiplabs/plaintask/pull/172
[#209]: https://github.com/airshiplabs/plaintask/pull/209
[#216]: https://github.com/airshiplabs/plaintask/pull/216
[#233]: https://github.com/airshiplabs/plaintask/pull/233
[#235]: https://github.com/airshiplabs/plaintask/pull/235
[#236]: https://github.com/airshiplabs/plaintask/pull/236
[#241]: https://github.com/airshiplabs/plaintask/pull/241
[#244]: https://github.com/airshiplabs/plaintask/pull/244
[#249]: https://github.com/airshiplabs/plaintask/pull/249
[#263]: https://github.com/airshiplabs/plaintask/pull/263
[#276]: https://github.com/airshiplabs/plaintask/pull/276
[#279]: https://github.com/airshiplabs/plaintask/pull/279
[#280]: https://github.com/airshiplabs/plaintask/pull/280
[#281]: https://github.com/airshiplabs/plaintask/pull/281
[#295]: https://github.com/airshiplabs/plaintask/pull/295
[#324]: https://github.com/airshiplabs/plaintask/pull/324
[#328]: https://github.com/airshiplabs/plaintask/pull/328
[#353]: https://github.com/airshiplabs/plaintask/pull/353
[#358]: https://github.com/airshiplabs/plaintask/pull/358
