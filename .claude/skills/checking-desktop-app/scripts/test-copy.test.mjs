// test-copy.test.mjs - what test-copy.mjs refuses before it copies or launches anything, where it keeps a copy,
// and that stop waits for a late quit before it looks for another app. The wait is stubbed, so it runs where lsappinfo does not.
//   node --test test-copy.test.mjs     (run from this directory)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { identifierProblem, layout, stopVerdict } from './test-copy.mjs';

const cliPath = fileURLToPath(new URL('./test-copy.mjs', import.meta.url));

function fakeBuild(identifier) {
  const root = mkdtempSync(join(tmpdir(), 'test-copy-'));
  const app = join(root, 'Plaintask.app');
  mkdirSync(join(app, 'Contents'), { recursive: true });
  writeFileSync(join(app, 'Contents/Info.plist'), `<?xml version="1.0"?>\n<plist version="1.0"><dict>\n<key>CFBundleIdentifier</key>\n<string>${identifier}</string>\n</dict></plist>\n`);
  const inbox = join(root, 'Inbox.md');
  writeFileSync(inbox, '- [ ] one\n');
  const home = join(root, 'home');
  mkdirSync(home);
  return { app, inbox, home };
}

const cli = (args, home) => spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home } });

/** A clock the wait can poll without sleeping, so a 10 s quit bound finishes in this test at once. */
function manualClock() {
  let now = 0;
  return { now: () => now, sleep: async (ms) => { now += ms; }, at: () => now };
}

test('a test identifier is the installed one plus a suffix', () => {
  assert.equal(identifierProblem('com.airshiplabs.plaintask.dev'), null);
  assert.equal(identifierProblem('com.airshiplabs.plaintask.about-box'), null);
  assert.match(identifierProblem('com.airshiplabs.plaintask'), /installed app's identifier/);
  assert.match(identifierProblem('com.airshiplabs.plaintaskdev'), /not a test identifier/);
  assert.match(identifierProblem('com.airshiplabs.plaintask.'), /not a test identifier/);
  assert.match(identifierProblem('com.airshiplabs.plaintask.a/../b'), /not a test identifier/);
  assert.match(identifierProblem(undefined), /not a test identifier/);
});

test('the copy lives outside the repo and its tasks inside its own container', () => {
  const paths = layout('/Users/me', 'com.airshiplabs.plaintask.dev');
  assert.equal(paths.container, '/Users/me/Library/Containers/com.airshiplabs.plaintask.dev');
  assert.equal(paths.folder, '/Users/me/Library/Containers/com.airshiplabs.plaintask.dev/Data/tmp/tasks');
  assert.equal(paths.binary, '/Users/me/Library/Caches/plaintask-test-copies/com.airshiplabs.plaintask.dev/Plaintask.app/Contents/MacOS/plaintask');
});

test('start refuses a build under the installed identifier and copies nothing', () => {
  const { app, inbox, home } = fakeBuild('com.airshiplabs.plaintask');
  const result = cli(['start', '--app', app, inbox], home);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /installed app's identifier/);
  assert.equal(result.stdout, '');
  assert.equal(existsSync(join(home, 'Library')), false);
});

test('start refuses a build whose identifier is not a test identifier', () => {
  const { app, inbox, home } = fakeBuild('com.example.other');
  const result = cli(['start', '--app', app, inbox], home);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not a test identifier/);
  assert.equal(existsSync(join(home, 'Library')), false);
});

test('start refuses a missing build', () => {
  const { inbox, home } = fakeBuild('com.airshiplabs.plaintask.dev');
  const result = cli(['start', '--app', join(home, 'Nothing.app'), inbox], home);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no build at/);
});

test('start needs files to seed, each a file with its own name', () => {
  const { app, inbox, home } = fakeBuild('com.airshiplabs.plaintask.dev');
  assert.equal(cli(['start', '--app', app], home).status, 2);
  assert.equal(cli(['start', '--app', app, home], home).status, 2);
  const twice = cli(['start', '--app', app, inbox, inbox], home);
  assert.equal(twice.status, 2);
  assert.match(twice.stderr, /two files are named Inbox\.md/);
});

test('start takes --env NAME=VALUE and refuses anything else after --env', () => {
  const { app, inbox, home } = fakeBuild('com.airshiplabs.plaintask.dev');
  for (const bad of [['--env'], ['--env', 'no-equals-sign'], ['--env', '=value'], ['--env', 'lower=case']]) {
    const result = cli(['start', '--app', app, ...bad, inbox], home);
    assert.equal(result.status, 2, bad.join(' '));
    assert.match(result.stderr, /--env needs NAME=VALUE/);
  }
});

test('stop refuses the installed identifier and deletes nothing', () => {
  const { home } = fakeBuild('com.airshiplabs.plaintask.dev');
  const container = join(home, 'Library/Containers/com.airshiplabs.plaintask');
  mkdirSync(container, { recursive: true });
  const result = cli(['stop', 'com.airshiplabs.plaintask'], home);
  assert.equal(result.status, 1);
  assert.equal(existsSync(container), true);
});

test('stop refuses an identifier it started no copy under and deletes nothing', () => {
  const { home } = fakeBuild('com.airshiplabs.plaintask.dev');
  const container = join(home, 'Library/Containers/com.airshiplabs.plaintask.other');
  mkdirSync(container, { recursive: true });
  const result = cli(['stop', 'com.airshiplabs.plaintask.other'], home);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no copy under com\.airshiplabs\.plaintask\.other was started/);
  assert.equal(existsSync(container), true);
});

test('an unknown command or a stop with no identifier is a usage error', () => {
  const { home } = fakeBuild('com.airshiplabs.plaintask.dev');
  assert.equal(cli(['launch'], home).status, 2);
  assert.equal(cli(['stop'], home).status, 2);
});

test('a quit that finishes late is not another app, so the first stop can delete', async () => {
  const seen = [];
  let polls = 0;
  const clock = manualClock();
  const outcome = await stopVerdict({
    processRunning: () => {
      polls += 1;
      const running = polls < 4;
      seen.push(running ? 'running' : 'exited');
      return running;
    },
    otherAppRunning: () => {
      seen.push('other');
      return false;
    },
    pollMs: 200,
    now: clock.now,
    sleep: clock.sleep,
  });
  assert.equal(outcome, 'clear');
  assert.deepEqual(seen, ['running', 'running', 'running', 'exited', 'other']);
  assert.ok(clock.at() < 10_000, `a late quit of a few polls took ${clock.at()} ms`);
});

test('a copy still running when the quit timeout ends is not reported as another app', async () => {
  let others = 0;
  const clock = manualClock();
  const outcome = await stopVerdict({
    processRunning: () => true,
    otherAppRunning: () => { others += 1; return true; },
    pollMs: 200,
    now: clock.now,
    sleep: clock.sleep,
  });
  assert.equal(outcome, 'still-running');
  assert.equal(others, 0);
  assert.equal(clock.at(), 10_000);
});

test('once the copy has exited, another app under the identifier keeps the container', async () => {
  const outcome = await stopVerdict({
    processRunning: () => false,
    otherAppRunning: () => true,
    now: () => 0,
    sleep: async () => { throw new Error('stop waited after the copy had already exited'); },
  });
  assert.equal(outcome, 'other-app');
});
