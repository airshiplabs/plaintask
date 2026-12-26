# Plaintask content brief

Written for [#189](https://github.com/airshiplabs/plaintask/issues/189), deliverable 8, from Greg's plan in [#188](https://github.com/airshiplabs/plaintask/issues/188). Due Dec 16, 2026. Owner: Mark. Every piece has a funnel stage (attention, lead magnet, customer) and one metric with a decision attached.

## Baseline (Greg, #188)

- 0 search clicks. Search Console impressions over the three sites: 44 (plaintask.app 20, plaintask.sh 19, plaintask.ai 5).
- The only queries are "plaintasks" and "plain task". Nobody searches for the product category yet, so the first job is to be found for the problem, not the brand.
- 32 DMG downloads over 9 releases, 1 star, 0 paying users. No keyword-volume data is connected, so the targets below are guesses to recalibrate on Dec 23 (Greg's review date).

## Rules

- Say only what the app does today: macOS, Apple Silicon only, never "desktop and mobile". No Pro sync promise until [#178](https://github.com/airshiplabs/plaintask/issues/178) is settled. Tool names follow [GLOSSARY.md](../GLOSSARY.md#mcp-tools): `view`, `capture`, `plan`, `done`, `projects`, `find` and `sync_status`. The 1.0 stability promise ([ADR 0001](decisions/0001-one-point-zero-version-policy.md)) covers the six tools other than `sync_status`.
- Each piece is help first. A product mention comes after the answer, with disclosure.
- SEO and AEO structure (schema, sitemap) is Devin's [#195](https://github.com/airshiplabs/plaintask/issues/195). These pieces are the words.
- Metrics need `/download` clicks counted per page ([#193](https://github.com/airshiplabs/plaintask/issues/193), Dec 16). Until then the metric is impressions and clicks from Search Console.

## The plan: 30 / 60 / 90 days

| # | Piece | Funnel stage | Metric (the decision it feeds) | Target (guess) | Ship by |
| --- | --- | --- | --- | --- | --- |
| 1 | "A Markdown to-do app vs Things" (comparison, honest about what Things does better) | Attention | Search Console clicks on the page. If under 10 by day 60, change the title and the first 100 words | 10 clicks, 100 impressions | Dec 23 |
| 2 | "todo.txt vs Markdown tasks" | Attention | Search Console impressions for the page's queries. If under 50 by day 30, fold it into piece 1 | 50 impressions | Dec 30 |
| 3 | "Let Claude Code or Cursor edit your task list over MCP" (6-step setup) | Attention | `/download` clicks that start on the page. If none by day 60, move the install steps above the explanation | 5 download clicks | Jan 6 |
| 4 | "A to-do list in your terminal" (CLI how-to, plaintask.sh) | Attention | Search Console impressions for terminal-todo queries; keep if it beats piece 2 | 50 impressions | Jan 13 |
| 5 | Starter folder: `Inbox.md`, `Tasks.md`, `Trash.md` and five agent prompts that work on them, as a free download | Lead magnet | Starter downloads, and how many of those people then click `/download`. If the second number is under 20%, rewrite the prompts, not the offer | 20 starter downloads by day 60 | Jan 20 |
| 6 | MCP setup cheat sheet for Claude Code, Cursor, Codex and Claude Desktop (one page, checked against each client's docs) | Lead magnet | Cheat sheet visits and the MCP registry referrals (Greg's listings, Dec 23). Keep the clients that send visits | 30 visits by day 60 | Jan 27 |
| 7 | The download page: one step, Apple Silicon note, "what you get" (Devin builds it in #193; I write the words) | Customer | Visit-to-download rate, counted. If under 10%, test the headline | 10% of visits | Dec 16 |
| 8 | "First week with Plaintask": a short guide for new users, linked from the app | Customer | Users who download twice in the first month, or reply. Without a way to count the second, ask five customers | 5 customer replies by day 90 | Feb 10 |
| 9 | Customer story from the first five customer conversations (deliverable 7 in #189) | Customer | Replies and shares of the story. Keep the format if it beats a normal post | 1 story, 3 replies | Mar 3 |
| 10 | X: one post a day on average from the channel kit, one help-first reply a day | Attention | Profile visits and link clicks per week (X analytics, not connected yet). Drop the post type with the fewest clicks each month | 50 link clicks a month | Weekly from Dec 14 |

Stage mix: 5 attention, 2 lead magnet, 3 customer, so the work does not only chase search.

## Order of work

1. Dec 16: this brief, plus the download page copy (piece 7).
2. Dec 17 to Jan 13: pieces 1 to 4, one a week, each with a changelog line and a Search Console check two weeks after it ships.
3. Jan 20 and Jan 27: the two lead magnets, after the pieces that point to them.
4. Feb and March: customer pieces, after the five conversations.

## How we read it

- Weekly: Greg's scorecard ([#188](https://github.com/airshiplabs/plaintask/issues/188)) carries clicks, impressions and counted downloads. My weekly section links it and says which piece to change.
- Dec 23: recalibrate every target against two weeks of counted downloads.
- A piece with no movement after 60 days gets rewritten once, then dropped.

## Guesses and gaps

- All targets are guesses. No keyword volumes are connected, and X analytics are not connected.
- Piece 5 and 6 need a place to host the downloads and a way to count them. Free option: a file in the repo's releases, counted by GitHub asset downloads, plus the `/download` redirect for the rest.
- Topic 3 depends on the MCP setup working on a clean Mac. Verify before publishing.
