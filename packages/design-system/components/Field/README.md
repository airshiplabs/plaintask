# Field
A labelled text input or select. The label wraps the control and sits above it.

- Label `callout` in `muted`; control `body` in `ink` on `surface`, `line` border, `radius-md`.
- Select: the `chevron` icon turned down, 16px, in `muted`, as far in from the right edge as the text is from the left. Not the platform's own arrow.
- Focus: `accent` border plus a 3px `accent-soft` halo. Invalid: `aria-invalid="true"` turns the border `danger`; put the message in a `pt-error` paragraph below with `aria-live="polite"`.
- Hint: the input's placeholder, in `muted`. On iOS and Android, where text follows the reader's text size, a hint wider than its field is not drawn in the field: it stands under the field, `body` in `muted`, and wraps. Give the label a last child `<span class="pt-field__hint" aria-hidden="true">` that holds the hint, and set `data-hint-under` on the label while the hint is wider than the field. The placeholder stays, so a screen reader still reads the hint once.
- Errors say what to do: "Give the task a name first." Clear the error as soon as the person types.
