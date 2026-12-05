# Task menu

A person right-clicks a task row to open its menu, a native macOS menu: `When…`, `Due…`, `Repeat…`, `Rename`, `Complete` and `Move to Trash`. A row in Trash offers `Restore` only. `When…` and `Due…` open the task's card with that field's day picker open ([Set a task's dates](./set-dates.md)). `Repeat…`, `Rename`, `Complete`, `Move to Trash` and `Restore` do what `R`, Return, the checkbox, Delete and the `Restore` button do.

## Use cases

- As a person who plans ahead, I right-click a task, pick `When…` or `Due…`, and pick a day.
- As a person who prefers the mouse to keys, every action on a task is in its menu.

## Sub-features

- `menu-open` opens the task's menu on a right-click on a row, and puts the keyboard on that row. The choices are `When…`, `Due…`, `Repeat…`, a line, `Rename`, `Complete`, a line, `Move to Trash`. A right-click outside a row opens no menu.
- `menu-trash` offers `Restore` only on a row in Trash.
- `menu-dates` opens the task's card with the When picker on `When…`, and with the Due picker on `Due…`, as [Set a task's dates](./set-dates.md) describes.
- `menu-actions` runs `Repeat…`, `Rename`, `Complete`, `Move to Trash` and `Restore` as their key or button does, with the same toast and Undo.

## How to get to it (user POV)

- Right-click a task row, or Control-click it, or click it with two fingers on a trackpad.
- Pick a choice from the menu.
- An agent sets the same things with `plaintask when`, `plaintask due`, `plaintask repeat`, `plaintask rename`, `plaintask done` and `plaintask delete`, or the MCP tool `change_task`.

## Driving it with control-desktop

Preconditions:

- The baseline folder of the [index](./README.md#baseline-preconditions).

- **`menu-open`.** Action: right-click `Buy milk`. Result: the menu shows the eight entries above; the row has the keyboard. File: unchanged. Run `control-desktop click --text "Buy milk" --right`, then `control-desktop menu "Nothing"`: it fails and lists the choices the page asked for. The menu macOS draws is real window only: follow the checking-desktop-app skill. The page test `a right-click on a row opens the task's menu, and each choice does what its key or button does` checks the choices.
- **`menu-trash`.** Action: in Trash, right-click a row. Result: the menu shows `Restore` only. File: unchanged. The same page test checks it.
- **`menu-dates`.** Action: right-click `Buy milk`, pick `When…`. Result: the card on `Buy milk` with the When picker open, the keyboard on today. Run `control-desktop click --text "Buy milk" --right`, `control-desktop menu "When…"`, then `control-desktop snapshot` (`focus: button "<today in full>"`). The `dates-open` recipe in [Set a task's dates](./set-dates.md) goes on to pick a day.
- **`menu-actions`.** Action: pick each choice. Result: as [Repeat](./repeat-task.md), [Rename](./rename-task.md), [Complete](./complete-task.md), [Delete](./delete-task.md) and [Restore](./view-trash.md). The page test above checks each choice by sending the menu's pick to the page.

## Gotchas

- Headless Chrome draws no native menu. `control-desktop menu` and the page tests stand in for it: they read the choices the page asked for and send a pick back as the `task-menu` event.
- The menu is drawn by macOS, so a screenshot of the page alone does not show it. Take the screenshot of the whole window.

## Seen in the built app's window

| Sub-feature | Last seen |
| --- | --- |
