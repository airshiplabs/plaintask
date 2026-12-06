# Core principle: people and their agents

Plaintask is for people who want their agents to work with their tasks. A person uses the app; an agent uses the CLI, the MCP server or the files. A feature is not done until both can use it: before you build, answer how a person will use it and how an agent will. If either has no answer, change the design. Ship each feature in the app, the CLI and MCP in one PR, with its row in the Parity table of `docs/cli-principles.md`; read that file's principles before you change a CLI command.

# Rules no check catches

* `docs/file-format.md` decides which list a task shows in and which file holds it. A change to either is a product decision: ask the user, with each reading of the change, before you write code or edit the spec
* A dialog about one task heads with that task's title; what it sets is a label under the heading
* Ask each question in the UI once: one control per choice, not presets beside a custom form for the same value
* A new or changed UI control goes into `packages/design-system` in the same PR, and the app uses that component instead of its own styles. A control the design system specifies that the request did not name is the user's choice: name it, and what it changes, before you build it
* A change to what a person sees in the desktop app is checked in the built app's window (`checking-desktop-app` skill) before its PR is ready; build and measure commands are in `apps/desktop/README.md`. When you add, remove or change a feature, update its file in `docs/feature-map`
* `pnpm test` takes several minutes: give it a 10-minute timeout. Run all of it, not a subset, before each push
