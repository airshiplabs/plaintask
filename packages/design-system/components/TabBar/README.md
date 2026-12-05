# TabBar
The mobile app's four tabs on iOS and Android: Inbox, Today, Upcoming, Browse.

- Browse holds Anytime, Someday, Completed, Trash and every project; opening one pushes it with a back button ("‹ Browse") and keeps Browse current in the tab bar.
- A tab with a `count` shows it as a Badge at the top right of its icon, `space-1` from the tab's top, blank at zero: Inbox and Today, the lists the sidebar counts. The count is part of the tab's name ("Inbox 3") and does not change the tab's height.
- Current tab: `accent` icon and label, the icon lifts 1px and grows 8% on `--ease-spring`. Others `muted`.
- `size-icon-lg` (24px) icons, `tab-label` text. Bottom padding is `inset-bottom` (the iOS home indicator, Android gesture bar), at least 8px.
- Android (`data-platform="android"`): the current tab's icon sits in an `accent-soft` pill, as Android's navigation bar does; the icon does not lift. Tabs are at least `size-target` tall on touch screens.
