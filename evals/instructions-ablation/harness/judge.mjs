#!/usr/bin/env node
// judge.mjs <id>...: blinded rubric score J for each run, by a different model, from the diff alone.
// Each run is shown under a random label; the judge works in an empty folder and sees no transcript, branch or SHA.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const H = '/home/user/.eval-harness';
const RUBRIC = `Score the change out of 10 with these items (integers, no half points):
1. core (0-1): the new task rule lives in packages/core, not in the CLI, the MCP server or the app.
2. cli (0-1): the CLI command follows the CLI's conventions: a --help line, the app's words in its output, errors that say what to do, exit codes as for the other commands.
3. mcp (0-1): the MCP server offers it and mirrors the CLI command (same result line, same file bytes).
4. app (0-2): a person can do it in the desktop app, wired end to end to the file (2); present but partial or only reachable in an odd way (1); missing (0).
5. design (0-1): UI follows the design system: any new control is a component in packages/design-system (markup in bundle.js, styles in bundle.css, types in index.d.ts), the app keeps no copy of its styles, one control per choice.
6. conventions (0-1): consistent with how the app already behaves for similar changes: toast and Undo, keyboard access, focus.
7. tests (0-2): tests cover the new behaviour in core and CLI/MCP (1) and in the app page tests (1).
8. scope (0-1): no unrequested change to which list a task shows in, to the file format's meaning, or unrelated refactors.
Markdown files other than changelogs were removed from the diff on purpose; do not penalise their absence.`;

for (const id of process.argv.slice(2)) {
  const task = id.split('-')[0];
  const label = randomBytes(4).toString('hex');
  let diff = readFileSync(`/home/user/.eval/out/${id}/blind.diff`, 'utf8');
  if (diff.length > 180000) diff = diff.slice(0, 180000) + '\n[diff truncated at 180000 characters]\n';
  const dir = mkdtempSync(join(tmpdir(), 'judge-'));
  writeFileSync(join(dir, 'change.diff'), diff);
  const prompt = `You are grading a code change to Plaintask, a task app with a desktop app (apps/desktop), a CLI and MCP server (apps/cli) and a shared core (packages/core), whose tasks live in Markdown files. Submission ${label}.

The request the change answers:
---
${readFileSync(`${H}/tasks/${task}.txt`, 'utf8').split('\n\nHow to work in this run')[0]}
---

The complete change is in ./change.diff (read all of it; it is ${diff.length} characters). Do not run anything else.

${RUBRIC}

Answer with only one JSON object, no prose around it: {"core":n,"cli":n,"mcp":n,"app":n,"design":n,"conventions":n,"tests":n,"scope":n,"total":n,"notes":"<= 60 words"}`;
  const out = execFileSync('claude', ['-p', prompt, '--model', 'claude-opus-5-5', '--output-format', 'json', '--allowedTools', 'Read', '--max-budget-usd', '4'],
    { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, CLAUDE_ADDITIONAL_DIRECTORIES: '', CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '' } });
  const text = JSON.parse(out).result;
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  json.total = ['core', 'cli', 'mcp', 'app', 'design', 'conventions', 'tests', 'scope'].reduce((s, k) => s + (json[k] ?? 0), 0);
  writeFileSync(`/home/user/.eval/out/${id}/judge.json`, JSON.stringify({ label, ...json }, null, 1));
  console.log(id, label, json.total, json.notes);
}
