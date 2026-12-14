#!/usr/bin/env node
// require-proof.mjs - Claude Code PreToolUse hook: lets a pull request open only when the change has a proof.
//   Claude Code runs it with the tool call as JSON on stdin ({ cwd, tool_name, tool_input }).
// It blocks `gh pr create` (or `gh pr new`) in Bash, and the GitHub connector's create_pull_request, unless
// .claude/skills/verify-change/scripts/verify.mjs has written a proof that says proven for the working folder as it is.
// A folder with no verify-change skill is another repo, and is allowed.
// It reads the command's text: it finds the call after `env`, in `bash -c '...'` and in `$(...)`, and not inside a script file.
// Exit 0: allow. Exit 2: block; the reason on stderr goes back to Claude.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const EXIT_BLOCK = 2;
const VERIFY = '.claude/skills/verify-change/scripts/verify.mjs';
const CONNECTOR_TOOL = /^mcp__.*__create_pull_request$/;
const COMMAND_BREAK = /&&|\|\||\$\(|[;|\n(){}`]/;
const WRAPPER = String.raw`(?:\w+=\S*\s+|(?:env|command|exec|eval|time|nohup|sudo|xargs)\s+(?:-\S+\s+)*|(?:\S*\/)?(?:ba|z|da|k)?sh\s+(?:-\S+\s+)*|["'])`;
const GH_PR_CREATE = new RegExp(String.raw`^\s*${WRAPPER}*(?:\S*\/)?gh\s+pr\s+(?:create|new)\b`);

const input = JSON.parse(readFileSync(0, 'utf8'));
const cwd = input.cwd ?? process.cwd();
const opensPullRequest = input.tool_name === 'Bash'
  ? (input.tool_input?.command ?? '').split(COMMAND_BREAK).some(segment => GH_PR_CREATE.test(segment))
  : CONNECTOR_TOOL.test(input.tool_name ?? '');
if (!opensPullRequest) process.exit(0);

const top = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
const root = top.status === 0 ? top.stdout.trim() : null;
if (!root || !existsSync(join(root, VERIFY))) process.exit(0);

const { checkProof } = await import(pathToFileURL(join(root, VERIFY)).href);
const checked = checkProof(root);
if (!checked.ok) {
  process.stderr.write(`Blocked: ${checked.why}. A pull request opens only after the change is proven end to end. Load the verify-change skill, then run \`node ${VERIFY} plan\`, drive each surface it names, and run \`node ${VERIFY} proof\`. Put the output of \`node ${VERIFY} pr-body\` in the pull request description.\n`);
  process.exit(EXIT_BLOCK);
}
