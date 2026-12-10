---
for: Any view containing text.
materials:
  - packages/design-system/tokens.json
  - packages/design-system/tokens.css
---

The style, tone, and typeface rules below are the brand owner's confirmed
answers. The other rules are starter guidance not yet reviewed; cite them as
provisional.

## Usage

Hierarchy is a closed vocabulary, not a size slider. Every piece of text
picks from a named set; anything outside the set is a broken primitive, not
a variant. Style names are jobs, as `tokens.json` lists them: view titles,
page and dialog titles, sheet titles, task titles and inputs, task meta,
section labels, tab labels, and tags as written in the Markdown file.

Tone is part of the message. Hierarchy starts with tone and weight before
size — a secondary note usually wants muted `body` or `callout`, not a smaller
custom font. If prose needs emphasis, improve the sentence before adding a
style.

The heading scale is editorial: it exists for pages composed outside the
text variants — heroes and editorial moments. Product UI never mixes the two
vocabularies in one view. A modal title is not a poster.

## Rules

- The text styles are exactly nine, from `tokens.json`: `large-title`,
  `view-title`, `title`, `headline`, `body`, `callout`, `caption`,
  `tab-label`, `tag`.
- Text takes its color from the color tokens: `ink`, `muted`, `accent`,
  `warn`, `danger`, and `on-accent` or `on-danger` on a fill.
- Status tones appear only when the words carry that state meaning.
- Balanced text is for headings and compact statements, never long body
  copy.
- The typeface is the platform's system UI font, `--font-sans` (`system-ui`,
  `-apple-system`, then each platform's own UI face). Its mono partner is
  `--font-mono` (`ui-monospace`, `"SF Mono"`, then each platform's mono),
  used for tags as they are written in the Markdown file and for keyboard
  hints. Body text is 14px (`--text-body`); view titles are 30px
  (`view-title`) on desktop and 32px (`large-title`) on mobile.

## Never

- Never fake hierarchy with arbitrary font sizes — choose the style that
  matches the job.
- Never color words `warn` or `danger` when they do not carry that state
  meaning — use `ink` or `muted` instead.
- Never add a second display face to make a view feel branded — brand
  expression comes from the one voice, scale, and composition.
