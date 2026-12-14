// require-proof.test.mjs - the Claude Code PreToolUse hook .claude/hooks/require-proof.mjs, fed tool calls on stdin
// against throwaway git repos: it blocks a pull request (exit 2) unless verify.mjs has a proof for the files as they
// are, and allows every other command (exit 0).
//   node --test tests/require-proof.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { snapshot } from '../.claude/skills/verify-change/scripts/verify.mjs';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const HOOK = path('../.claude/hooks/require-proof.mjs');
const VERIFY = '.claude/skills/verify-change/scripts/verify.mjs';

function repo(t, { withSkill }) {
  const root = mkdtempSync(join(tmpdir(), 'require-proof-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(root, '.empty-gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { env, encoding: 'utf8' });
  const write = (file, text) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  git('init', '-q');
  write('.gitignore', '.verify/\n');
  write('README.md', 'one\n');
  if (withSkill) { mkdirSync(dirname(join(root, VERIFY)), { recursive: true }); copyFileSync(path('../' + VERIFY), join(root, VERIFY)); }
  git('add', '-A');
  git('commit', '-q', '-m', 'chore: start');
  const prove = (proven, missing = []) => write(`.verify/proofs/${snapshot(root).tree}.json`, JSON.stringify({ proven, missing }));
  const hook = (tool_name, tool_input, cwd = root) => spawnSync(process.execPath, [HOOK], { env, input: JSON.stringify({ cwd, hook_event_name: 'PreToolUse', tool_name, tool_input }), encoding: 'utf8' });
  return { root, git, write, prove, hook, bash: (command, cwd) => hook('Bash', { command }, cwd) };
}

test('a repo with no verify-change skill opens pull requests as before', t => {
  const { bash } = repo(t, { withSkill: false });
  assert.equal(bash('gh pr create --fill').status, 0);
});

test('a pull request is blocked until the files as they are have a proof that says proven', t => {
  const { root, git, write, prove, bash, hook } = repo(t, { withSkill: true });
  const blocked = (ran, why) => { assert.equal(ran.status, 2, ran.stderr); assert.match(ran.stderr, why); assert.match(ran.stderr, /verify-change skill/); };

  for (const command of ['gh pr create --fill', 'git push -u origin HEAD && gh pr create --draft --title "feat: x"', 'GH_TOKEN=x gh pr create']) blocked(bash(command), /no proof for tree/);
  for (const command of ["bash -c 'gh pr create --fill'", 'sh -lc "cd docs && gh pr create"', 'env GH_TOKEN=x gh pr create', 'command gh pr create', '/opt/homebrew/bin/gh pr create',
    'echo $(gh pr create --fill)', '(gh pr create)', 'echo `gh pr create`', 'git branch --show-current | xargs -I{} gh pr create --head {}', 'gh pr new --fill']) blocked(bash(command), /no proof for tree/);
  blocked(hook('mcp__GitHub__create_pull_request', { title: 'feat: x' }), /no proof for tree/);
  for (const command of ['gh pr view 12', 'gh pr list --state open', 'git log --grep "gh pr create"', 'echo "then run gh pr create"', 'gh pr checkout 12', 'ls']) assert.equal(bash(command).status, 0, command);
  assert.equal(hook('mcp__GitHub__list_pull_requests', {}).status, 0);

  prove(false, ['gate tests failed (exit 1): read the log']);
  blocked(bash('gh pr create --fill'), /says not proven: gate tests failed/);

  prove(true);
  assert.equal(bash('gh pr create --fill').status, 0);
  assert.equal(hook('mcp__GitHub__create_pull_request', { title: 'feat: x' }).status, 0);
  mkdirSync(join(root, 'docs'));
  assert.equal(bash('gh pr create --fill', join(root, 'docs')).status, 0, 'a folder inside the repo did not find the proof');

  write('README.md', 'two\n');
  blocked(bash('gh pr create --fill'), /no proof for tree/);
  prove(true);
  git('commit', '-q', '-am', 'docs: two');
  assert.equal(bash('gh pr create --fill').status, 0, 'the commit of the proven files lost the proof');
});
