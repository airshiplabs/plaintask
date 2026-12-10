# Open a task's card

A tap on a task row opens the task's card in place of the row, in both layouts, with nothing focused: the title in a field named `Rename: <title>`, a chip for each of the task's plan, due day and repeat with its ×, and an icon for each it has not. A tap on the title field brings the keyboard. A tap outside the card, or Return in the title field, saves a changed title and closes it. On a touch screen each chip, × and icon is 48 points tall, each × and icon 48 points wide with its icon in the middle, and a chip has a fill. What a rename, a day and a repeat write is the desktop's: [Open a task's card](../task-card.md), [Rename a task](../rename-task.md), [Set a task's dates](../set-dates.md), [Repeat a task](../repeat-task.md). Return on a selected row is in [Hardware keyboard](./hardware-keyboard.md).

## Sub-features

- `card-open-tap` — a tap on a title opens its card with nothing focused and no keyboard; a tap on the title field gives it the keyboard; a tap outside closes the card and writes nothing; a tap on another task, above the card or under it, opens that one's. Covered by: mobile-app.test.mjs "on an iPhone a tap opens a card with nothing focused"; mobile-app.test.mjs "on an iPad a tap opens a card with nothing focused"; mobile-app.test.mjs "by touch, a tap on a task under an open card opens that task's card"

  ```sh
  control-mobile tap --role staticText --name "Buy milk"
  control-mobile wait --role textField --name "Rename: Buy milk"
  control-mobile page "document.activeElement.getAttribute('aria-label') ?? document.activeElement.tagName"
  control-mobile tap --role textField --name "Rename: Buy milk"
  control-mobile page "document.activeElement.getAttribute('aria-label') ?? document.activeElement.tagName"
  control-mobile tap --role staticText --name "Inbox"
  control-mobile wait --role textField --name "Rename: Buy milk" --gone
  control-mobile file | cmp - .verify/mobile/Inbox.md
  ```

  The first `page` prints `"BODY"`, the second `"Rename: Buy milk"`.

- `card-open-after-rename` — a tap on another task after the title was changed saves the title and opens the tapped task's card with nothing focused. Covered by: mobile-app.test.mjs "by touch, a tap on another task after a title was changed saves the title and opens that task's card"
- `card-scroll` — a drag on the list scrolls it and leaves the open card open. Covered by: mobile-app.test.mjs "by touch, a drag on the list with a card open scrolls it and keeps the card open"
- `card-in-view` — a tap on the last task above the tab bar opens its card above the tab bar. Covered by: mobile-app.test.mjs "on an iPhone a tap on the last task above the tab bar opens its card above the tab bar"
- `card-no-zoom` — a tap on the title field brings the keyboard and the page stays at its scale; once the field lets the keyboard go, or the card closes with it focused (Return, Escape, a switch of tab), a pinch zooms the page again. Covered by: mobile-app.test.mjs "by touch, the page cannot zoom while a text field has the keyboard"; mobile-app.test.mjs "by touch, the page can zoom again once Return closes the card while its title field has the keyboard"; mobile-app.test.mjs "by touch, the page can zoom again once Escape closes the card while its title field has the keyboard"; mobile-app.test.mjs "by touch, the page can zoom again once a switch of tab closes the card while its title field has the keyboard". No test on the simulator of the scale itself:

  ```sh
  control-mobile tap --role staticText --name "Buy milk"
  control-mobile tap --role textField --name "Rename: Buy milk"
  control-mobile page "visualViewport.scale"
  ```

  `page` prints `1`.

- `card-drag-zoom` — a drag that starts on the title field gives it no keyboard, and a pinch zooms the page after it, whether the drag scrolls the list or not and wherever the finger lifts. Covered by: mobile-app.test.mjs "by touch, a drag that starts on the card's title field leaves it unfocused and the page can still zoom"; mobile-app.test.mjs "by touch, a drag that starts on the card's title field and scrolls nothing lets the page zoom once the finger lifts"; mobile-app.test.mjs "by touch, a sideways drag along the card's title field that lifts inside it leaves it unfocused and the page can still zoom"; mobile-app.test.mjs "by touch, a short drag inside the card's title field that lifts inside it leaves it unfocused and the page can still zoom"
- `card-rename` — text typed in the title field is saved on a tap outside or on Return; a `#tag` typed there is written as a tag, and a tag deleted there leaves the file. Covered by: mobile-app.test.mjs "by touch, the card's title field renames a task and a tag deleted in it leaves the file"

  ```sh
  control-mobile tap --role staticText --name "Call mum"
  control-mobile tap --role textField --name "Rename: Call mum"
  control-mobile page "document.activeElement.select()"
  control-mobile type "Call mum #phone"
  control-mobile press Enter
  control-mobile wait --role textField --name "Rename: Call mum" --gone
  control-mobile file | cmp - <(sed 's/^- \[ \] Call mum$/- [ ] Call mum #phone/' .verify/mobile/Inbox.md)
  ```

- `card-pick-day` — the When icon opens a day picker; `Today` moves an Inbox task to Today with the toast `Moved to Today: <title>` and `Undo`; the title field does not take the keyboard, nor when a swipe closes the picker, even if the field had it before; when the field had the keyboard, the picker stays open under its button as the keyboard leaves. Covered by: mobile-app.test.mjs "by touch, Today in the card's When picker plans an Inbox task and Undo puts it back"; mobile-app.test.mjs "by touch, a swipe that closes the card's day picker gives the title field no keyboard"; mobile-app.test.mjs "by touch, the card's day picker stays open under its button when the page scrolls back as the keyboard leaves"

  ```sh
  control-mobile tap --role staticText --name "Water plants"
  control-mobile tap --role button --name "When"
  control-mobile tap --role switch --name "Today"
  control-mobile wait --role switch --name "Complete: Water plants" --gone
  control-mobile file --tasks | sed -E 's/ \^[a-z0-9]{6}$//' | cmp - <(cat .verify/mobile/Tasks.md; printf -- "- [ ] Water plants when:$D\n")
  ```

- `card-clear` — the × on a chip removes its field: `Remove plan` on a task planned for today or a later day asks `Change When from <day> to none and move to Anytime?`, then moves it to Anytime and toasts `Moved to Anytime: <title>`. Covered by: mobile-app.test.mjs "by touch, Today in the card's When picker plans an Inbox task and Undo puts it back, and the × on a When chip removes a plan"; mobile-app.test.mjs "on a phone, the × on an Upcoming task's When chip asks to move it to Anytime, moves it there and the toast says so"

  ```sh
  control-mobile tap --role button --contains "Today"
  control-mobile tap --role staticText --name "Pay rent"
  control-mobile tap --role button --name "Remove plan"
  control-mobile wait --role switch --name "Complete: Pay rent" --gone
  control-mobile file --tasks | head -1 | cmp - <(printf -- '- [ ] Pay rent\n')
  ```

- `card-repeat` — the Repeat icon or chip opens the Repeat dialog headed with the task's title; `OK` writes the rule, its ends and `Stop repeating` write the repeat field. Covered by: mobile-app.test.mjs "on an iPad by touch, the card's Repeat opens the Repeat dialog headed with the task". On an iPhone the dialog is a full-height sheet with `OK` on screen: mobile-windows.test.mjs "under 600 wide or 500 tall, Repeat opens as a full-height sheet: the heading and the buttons stay put and every line of the form can be scrolled whole between them, in every mode with days added". A tap on that `OK` on the iPhone simulator is not driven. On an iPad:

  ```sh
  control-mobile tap --role staticText --name "Call mum"
  control-mobile tap --role button --name "Repeat"
  control-mobile tap --role button --name "OK"
  control-mobile wait --role button --name "OK" --gone
  control-mobile file | cmp - <(sed 's/^- \[ \] Call mum$/- [ ] Call mum repeat:weekly/' .verify/mobile/Inbox.md)
  ```

- `card-targets` — each chip, × and icon is 48 points tall, each × and icon 48 points wide with its icon in the middle, and each chip has the `surface-2` fill, so its × reads as part of it. Covered by: mobile-app.test.mjs "on an iPhone's touch screen each control of a task's card is a finger's size"; mobile-app.test.mjs "on an iPad's touch screen each control of a task's card is a finger's size"; mobile-app.test.mjs "at the largest text size each × on a task's card stays a finger's size". No test on the simulator: `control-mobile snapshot --save card` with a card open, and read the frames of `When`, `Due day`, `Repeat` and the chips.
- `card-no-trash` — a tap on a Trash row opens no card and keeps `Restore: <title>`. Covered by: mobile-app.test.mjs "by touch, a Trash row opens no card and keeps Restore"
- `card-no-menu` — a secondary click on a row, with a pointer on an iPad, selects the row and opens no menu and no card. Covered by: mobile-app.test.mjs "on an iPad a secondary click on a row selects it and opens no menu and no card"

## Gotchas

- `Today` in the When picker is a `switch`, not a button.
- A tap on the title field puts the caret where the tap lands, at the start of a short title, and `press a --mod meta` does not select it: select it with `page "document.activeElement.select()"` before `type`. On a fresh launch `page` can time out: run it again until it answers, or `type` puts the text before the title.
- The Repeat dialog opens with its menu open: the first tap on `OK` closes the menu; tap `OK` again.
- A tap on the list heading closes the card and does nothing else, so the recipes use it as the tap outside.
- With a card open and nothing focused, Escape on a hardware keyboard closes it as from the title field.
