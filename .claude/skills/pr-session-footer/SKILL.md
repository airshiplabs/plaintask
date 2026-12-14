---
name: pr-session-footer
description: Append the agent harness session id (Claude Code, Codex) as the last line of a pull request body. Load this skill before you run gh pr create or gh pr edit --body, or write any PR description.
---

# PR session footer

Write the whole PR body to a scratch file, attribution lines included. Pipe it through the script as the last step, and pass its output to `gh pr create --body-file` or `gh pr edit --body-file`:

```sh
node .claude/skills/pr-session-footer/session-footer.mjs < body.md > body-final.md
```

If it finds no session id, do not invent one: tell the user the PR has no session footer and why. CI (`scripts/check-pr.mjs`) fails an agent's PR whose body does not end in the footer.

Check the final body before you open or edit the pull request, in a command of its own. Use `--number 0` until the pull request exists:

```sh
node scripts/check-pr.mjs --number <N> --base origin/main --head-ref <branch> < body-final.md
```
