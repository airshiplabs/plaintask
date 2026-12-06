# TabBar
The mobile app's four tabs on iOS and Android: Inbox, Today, Upcoming, Browse.

- Browse holds Anytime, Someday, Completed, Trash and every project; opening one pushes it with a back button ("‹ Browse") and keeps Browse current in the tab bar.
- A `nav` with `role="tablist"` named "Tabs"; each tab is a `button` with `role="tab"`, and the current one has `aria-selected="true"`, so a screen reader says which tab is selected.
- Current tab: `accent` icon and label, the icon lifts 1px and grows 8% on `--ease-spring`. Others `muted`.
- `size-icon-lg` (24px) icons, `tab-label` text. Bottom padding is `inset-bottom` (the iOS home indicator, Android gesture bar), at least 8px.
- Android (`data-platform="android"`): the current tab's icon sits in an `accent-soft` pill, as Android's navigation bar does; the icon does not lift. Tabs are at least `size-target` tall on touch screens.
- The four tabs sit in one row while each gets `size-tab-min` (3.75rem, room for "Upcoming"). With larger text they sit in two rows of two, then in one column. A label never shrinks and is never cut.
