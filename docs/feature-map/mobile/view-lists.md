# View the views

The app shows one of five views. In the phone layout `Inbox`, `Today` and `Upcoming` are tabs, and the tab `Browse` opens `Anytime` and `Trash`, each with `Back to Browse` over its title. In the sidebar layout all five are sidebar items. Which task is in which view is the desktop's: [View the Inbox](../view-inbox.md), [View Today](../view-today.md), [View Upcoming](../view-upcoming.md), [View Anytime](../view-anytime.md), [View Trash and restore](../view-trash.md). Command-1 to Command-5 are in [Hardware keyboard](./hardware-keyboard.md).

## Sub-features

- `lists-inbox` — the app opens on Inbox with the open tasks of `Inbox.md` in file order; a ticked task has no row. Covered by: desktop-app.test.mjs "the list is the file's open tasks, in file order"; mobile-app.test.mjs "a phone shows a tab bar in place of the sidebar"

  ```sh
  control-mobile wait --role switch --name "Complete: Buy milk"
  control-mobile wait --role switch --name "Complete: Call mum"
  control-mobile wait --role switch --name "Complete: Water plants"
  control-mobile wait --role switch --name "Complete: Done already" --gone --timeout 500
  ```

- `lists-today` — Today shows the tasks of `Tasks.md` planned for today or earlier. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line, and Today, Upcoming and Anytime are the tasks of Tasks.md"

  ```sh
  control-mobile tap --role button --contains "Today"
  control-mobile wait --role switch --name "Complete: Pay rent"
  ```

- `lists-tab-counts` — in the phone layout the tabs `Inbox` and `Today` show the counts the sidebar shows, blank at zero, as the end of their names (`Inbox 3`, `Today`), 4 points after the name on its line, or on the next line when the tab has no room; at no text size does a count cover the name or leave its tab, the four names share one top, and the bar grows only by the line a wrapped count needs. Covered by: mobile-app.test.mjs "the tab bar counts the Inbox and Today as the sidebar does, blank at zero"; mobile-app.test.mjs "at each of the 12 system text sizes, a tab's count covers no part of its name and stays inside its tab, the four names share one top, and the bar is no taller than its tallest tab needs"

  ```sh
  control-mobile wait --role button --name "Inbox 3"
  control-mobile wait --role button --name "Today 1"
  ```

- `lists-upcoming` — Upcoming shows the tasks planned for a later day. Covered by: desktop-app.test.mjs "the Inbox is Inbox.md line for line, and Today, Upcoming and Anytime are the tasks of Tasks.md"

  ```sh
  control-mobile tap --role button --name "Upcoming"
  control-mobile wait --role switch --name "Complete: Book flights"
  ```

- `lists-anytime` — Anytime shows the tasks with no day; in the phone layout it opens from Browse. Covered by: mobile-app.test.mjs "Browse opens Anytime and Trash, each with a back button to Browse". In the sidebar layout leave out the first two commands:

  ```sh
  control-mobile tap --role button --name "Browse"
  control-mobile wait --role button --name "Anytime"
  control-mobile tap --role button --name "Anytime"
  control-mobile wait --role switch --name "Complete: Paint the fence"
  ```

- `lists-trash` — Trash shows every task of `Trash.md`, each with `Restore: <title>`; in the phone layout it opens from Browse. Covered by: mobile-app.test.mjs "Browse opens Anytime and Trash, each with a back button to Browse"; desktop-app.test.mjs "Trash shows the deleted tasks under one heading per day". In the sidebar layout leave out the first two commands:

  ```sh
  control-mobile tap --role button --name "Browse"
  control-mobile wait --role button --name "Trash"
  control-mobile tap --role button --name "Trash"
  control-mobile wait --role button --name "Restore: Rake the leaves"
  control-mobile wait --role button --name "Restore: Old rope"
  ```

- `lists-no-write` — changing views writes nothing. No test: after the five views above,

  ```sh
  control-mobile file | cmp - .verify/mobile/Inbox.md
  control-mobile file --tasks | cmp - .verify/mobile/Tasks.md
  control-mobile file --trash | cmp - .verify/mobile/Trash.md
  ```
