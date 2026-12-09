# View Trash, restore and empty it

Trash lists every task of `Trash.md`. `Restore: <title>` on a row moves the task back to the end of the file its `from:` names, without `from:` and `deleted:` and with its id. `Empty Trash`, under the large title in the phone layout and in the header in the sidebar layout, asks `Delete <n> tasks forever?` with `Cancel` and `Delete forever`; `Delete forever` cannot be undone. The CLI's path is `plaintask empty-trash`; MCP has none. Day headings, order and each file a task returns to are in [View Trash and restore](../view-trash.md).

## Sub-features

Each recipe starts with Trash on screen (`lists-trash` in [View the views](./view-lists.md)) and follows the one before it.

- `trash-restore` — `Restore` moves the task back. Covered by: desktop-app.test.mjs "Restore moves a task to the end of the list it was deleted from"

  ```sh
  control-mobile tap --role button --name "Restore: Rake the leaves"
  control-mobile wait --role button --name "Restore: Rake the leaves" --gone
  control-mobile file | cmp - <(cat .verify/mobile/Inbox.md; printf -- '- [ ] Rake the leaves ^k3x9ab\n')
  control-mobile file --trash | cmp - <(printf -- "# Trash\n\n- [ ] Old rope from:Tasks.md deleted:2026-11-30 ^ghi789\n")
  ```

- `trash-empty-ask` — `Empty Trash` asks first and writes nothing. Covered by: mobile-app.test.mjs "a phone's Trash shows Empty Trash under its title, and it asks first"; desktop-app.test.mjs "Empty Trash asks in the header first"

  ```sh
  control-mobile tap --role button --name "Empty Trash"
  control-mobile wait --role staticText --name "Delete 1 task forever?"
  control-mobile file --trash | cmp - <(printf -- "# Trash\n\n- [ ] Old rope from:Tasks.md deleted:2026-11-30 ^ghi789\n")
  ```

- `trash-empty-forever` — `Delete forever` leaves `Trash.md` as its heading and a blank line, and the list shows `Trash is empty`. Covered by: desktop-app.test.mjs "Empty Trash asks in the header first, Cancel and Escape take the question away, and Delete forever removes every task"

  ```sh
  control-mobile tap --role button --name "Delete forever"
  control-mobile wait --role staticText --name "Trash is empty"
  control-mobile file --trash | cmp - <(printf -- "# Trash\n\n")
  control-mobile file --tasks | cmp - .verify/mobile/Tasks.md
  ```
