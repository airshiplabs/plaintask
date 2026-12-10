---
for: Any view containing text.
materials:
  - packages/design-system/tokens.json
  - packages/design-system/tokens.css
---

The typeface rule below is a proposed answer awaiting the brand owner's review.
The other rules are starter guidance not yet reviewed; cite all of it as
provisional.

## Usage

Hierarchy is a closed vocabulary, not a size slider. Every piece of text
picks from a named set; anything outside the set is a broken primitive, not
a variant. Variant names are jobs: display leads a rare editorial moment,
headline names a section, title anchors a card, dialog, or compact region,
body carries reading, label names structure — field labels, category tags,
metadata, compact status — and mono carries code and machine detail.

Tone is part of the message. Hierarchy starts with tone and weight before
size — a secondary note usually wants muted body or label, not a smaller
custom font. If prose needs emphasis, improve the sentence before adding a
style.

The heading scale is editorial: it exists for pages composed outside the
text variants — heroes and editorial moments. Product UI never mixes the two
vocabularies in one view. A modal title is not a poster.

## Rules

- The text variants are exactly six: display, headline, title, body, label,
  mono.
- The tones are exactly seven: default, muted, inverse, success, warning,
  info, destructive.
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

- Never fake hierarchy with arbitrary font sizes — choose the variant that
  matches the job.
- Never apply a status tone to words that do not carry that state meaning —
  use default or muted instead.
- Never add a second display face to make a view feel branded — brand
  expression comes from the one voice, scale, and composition.
