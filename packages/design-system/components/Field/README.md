# Field
A labelled text input or select. The label wraps the control and sits above it.

- A select draws the design system's `chevron`, not the platform's own arrow.
- Invalid: set `invalid`, which writes `aria-invalid="true"`; put the message in a `pt-error` paragraph below with `aria-live="polite"`.
- Errors say what to do: "Give the task a name first." Clear the error as soon as the person types.
