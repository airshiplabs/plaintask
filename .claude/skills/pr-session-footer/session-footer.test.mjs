// session-footer.test.mjs - harness detection, footer placement, and the CLI contract.
//   node --test session-footer.test.mjs     (run from the skill directory)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { appendFooter, sessionFooter } from './session-footer.mjs';

const cliPath = fileURLToPath(new URL('./session-footer.mjs', import.meta.url));
const runCli = (env, input) =>
  spawnSync(process.execPath, [cliPath], { env: { PATH: process.env.PATH, ...env }, input, encoding: 'utf8' });

test('sessionFooter names the harness whose session id is set', () => {
  assert.equal(sessionFooter({ CLAUDE_CODE_SESSION_ID: 'abc' }), 'Claude Code session: abc');
  assert.equal(sessionFooter({ CODEX_THREAD_ID: 'xyz' }), 'Codex session: xyz');
});

test('sessionFooter returns null when no id is set or the id is blank', () => {
  assert.equal(sessionFooter({}), null);
  assert.equal(sessionFooter({ CLAUDE_CODE_SESSION_ID: '  ' }), null);
});

test('appendFooter puts the footer last, after one blank line', () => {
  assert.equal(appendFooter('Summary\n\n🤖 Generated\n\n', 'Codex session: x'), 'Summary\n\n🤖 Generated\n\nCodex session: x\n');
  assert.equal(appendFooter('', 'Codex session: x'), 'Codex session: x\n');
});

test('appendFooter does not add the same footer twice', () => {
  const body = 'Summary\n\nCodex session: x\n';
  assert.equal(appendFooter(body, 'Codex session: x'), body);
});

test('appendFooter moves a footer from the middle of the body to the end', () => {
  const body = 'Summary\n\nCodex session: x\n\n## Screenshots\n\n![After](a.png)\n';
  assert.equal(appendFooter(body, 'Codex session: x'), 'Summary\n\n## Screenshots\n\n![After](a.png)\n\nCodex session: x\n');
});

test('appendFooter moves the attribution line directly above the old footer with it', () => {
  const body = 'Summary\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nClaude Code session: abc\n\n## Screenshots\n\n![After](a.png)\n';
  assert.equal(
    appendFooter(body, 'Claude Code session: abc'),
    'Summary\n\n## Screenshots\n\n![After](a.png)\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nClaude Code session: abc\n',
  );
});

test('appendFooter leaves a line above the old footer that is not an attribution line in place', () => {
  const body = 'Summary\n\nCodex session: x\n\n## Screenshots\n';
  assert.equal(appendFooter(body, 'Codex session: x'), 'Summary\n\n## Screenshots\n\nCodex session: x\n');
});

test('appendFooter keeps one footer and one attribution line when the body holds the footer twice', () => {
  const attribution = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
  const body = `Summary\n\n${attribution}\n\nCodex session: x\n\n## Screenshots\n\n${attribution}\n\nCodex session: x\n\n## Notes\n`;
  assert.equal(appendFooter(body, 'Codex session: x'), `Summary\n\n## Screenshots\n\n## Notes\n\n${attribution}\n\nCodex session: x\n`);
});

test('appendFooter returns a body whose last line is the footer unchanged', () => {
  const body = 'Summary\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\nClaude Code session: abc\n';
  assert.equal(appendFooter(body, 'Claude Code session: abc'), body);
});

test('CLI writes the body with the footer and exits 0', () => {
  const result = runCli({ CLAUDE_CODE_SESSION_ID: 'abc' }, 'Summary\n');
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'Summary\n\nClaude Code session: abc\n');
});

test('CLI exits 1 with nothing on stdout when no session id is set', () => {
  const result = runCli({}, 'Summary\n');
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /CLAUDE_CODE_SESSION_ID, CODEX_THREAD_ID/);
});

test('CLI given a file name exits 2 at once and says to pipe the body in', () => {
  const result = spawnSync(process.execPath, [cliPath, 'body.md'], {
    env: { PATH: process.env.PATH, CLAUDE_CODE_SESSION_ID: 'abc' },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.error, undefined, 'the CLI must not wait on stdin');
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /takes no arguments.*< body\.md/);
});
