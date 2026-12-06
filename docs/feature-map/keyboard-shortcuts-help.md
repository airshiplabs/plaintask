# Keyboard shortcuts list

`?` (Shift-`/` on a US keyboard), with the keyboard outside a text field, opens the dialog `Keyboard shortcuts`: a search field `Search shortcuts` and 14 shortcuts in two columns under `General`, `Moving between tasks`, `On the focused task` and `Lists`. The keys a form takes (Return to add or save, Escape to close) are left out on purpose, so `escape` finds nothing. Escape, the Close (×) button or a click on the dimmed area closes it; no button or menu item opens it. It reads and writes no file. The list is `GROUPS` in `apps/desktop/src/shortcuts.ts`; the keys are handled in `apps/desktop/src/app.ts`; a new shortcut needs a line in both and in the table of [Keyboard navigation](./keyboard-navigation.md).

## Sub-features

- `keys-open` — `?` opens the dialog with all 14 shortcuts and the keyboard in the empty search field. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them"
- `keys-search` — typing narrows the list: every word must be in the keys, description or group title, any case; empty groups are hidden. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them"; shortcuts.test.ts "every word of a search must be in the shortcut"; shortcuts.test.ts "a group with no match is left out"
- `keys-no-match` — `No shortcuts match "<text>"` replaces the list. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them"
- `keys-close` — Escape closes the dialog whatever the field holds and gives the keyboard back to where it was. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them"
- `keys-close-button` — the button `Close` closes it and gives the keyboard back; on opening the search field, not the button, has the keyboard. Covered by: desktop-app.test.mjs "the Close button closes the keyboard shortcuts"
- `keys-close-outside` — a click on the dimmed area closes it. Covered by: desktop-app.test.mjs "while the keyboard shortcuts are open no other shortcut acts"
- `keys-search-cleared` — the field is empty each time the dialog opens. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts, a search narrows them"
- `keys-in-field` — `?` typed in the `Task` field, a rename field or the search field is text. Covered by: desktop-app.test.mjs "while the keyboard shortcuts are open no other shortcut acts, and ? in the Task field is text"
- `keys-modifiers-ignored` — `?` with Command, Control or Option held does nothing. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts while no folder is chosen" (Command). No test for Control and Option: drive it: `press '?' --mod ctrl`, `press '?' --mod alt`; `wait --selector 'dialog[open]' --gone --timeout 500` exits 0.
- `keys-others-wait` — while the dialog is open no other shortcut acts: `N`, `j`, Command-2. Covered by: desktop-app.test.mjs "while the keyboard shortcuts are open no other shortcut acts"
- `keys-on-notice` — `?` opens the dialog over a notice such as `Choose a folder for your tasks`. Covered by: desktop-app.test.mjs "? opens the keyboard shortcuts while no folder is chosen"

## Gotchas

- The search matches text, not meaning: `today` finds `T` and `⌘2` because their descriptions name Today, not `j` and `k`, which also work in Today.
- While the dialog is open the rest of the window is inert, so `control-desktop` targets outside it do not match. `click` hits an element's centre, so it cannot click the dimmed area: `keys-close-outside` has no drive recipe.
- `control-desktop press '?'` needs no `--mod shift`.
- The dialog keeps its size whatever the search finds, and the Close button sits out of the title line's flow, so the search field never moves. `showModal` would focus the first button; `openKeys` moves the keyboard to the search field.
- The `<dialog>` element and `?` in WKWebView need the real window.
