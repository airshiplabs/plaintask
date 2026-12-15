import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixture = join(root, 'tests/fixtures/open-chrome.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function codeSignCopies() {
  const x = join(dirname(execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).trim()), 'X');
  const list = dir => { try { return readdirSync(dir); } catch { return []; } };
  return new Set(list(x).filter(d => d.endsWith('.code_sign_clone')).flatMap(d => list(join(x, d)).map(e => join(d, e))));
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a Chrome started through tests/browser.mjs leaves no copy of its app bundle behind', { skip: process.platform !== 'darwin' && 'Chrome copies its app bundle only on macOS' }, async () => {
  let left;
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = codeSignCopies();
    execFileSync(process.execPath, [fixture], { cwd: root, stdio: 'ignore' });
    left = [...codeSignCopies()].filter(e => !before.has(e));
    if (left.length === 0) return;
  }
  assert.deepEqual(left, [], 'other programs launch Chrome too, so a copy counts only when every one of 3 runs left one');
});

const childrenIn = out => out.match(/children (\d+(?: \d+)*)\n/)?.[1].split(' ').map(Number) ?? [];
const commandOf = pid => execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
async function stillRunning(pids) {
  const end = Date.now() + 10000;
  while (pids.some(alive) && Date.now() < end) await sleep(100);
  return pids.filter(alive).map(pid => pid + ' ' + commandOf(pid).trim());
}

test('a Chrome and a server started through tests/browser.mjs stop when their test process is killed', { skip: process.platform === 'win32' }, async t => {
  const run = spawn(process.execPath, [fixture, '--hold'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => run.kill('SIGKILL'));
  let out = '';
  run.stdout.on('data', d => { out += d; });
  while (childrenIn(out).length === 0) {
    assert.ok(run.exitCode === null && !run.signalCode, 'the fixture exited before Chrome was up');
    await sleep(50);
  }
  const children = childrenIn(out), commands = children.map(commandOf);
  assert.equal(commands.filter(c => c.includes('--headless')).length, 1);
  assert.equal(commands.filter(c => c.includes('scripts/serve.mjs')).length, 1);
  run.kill('SIGKILL');
  await once(run, 'exit');
  assert.deepEqual(await stillRunning(children), []);
});

for (const [mode, ends] of [['--fail', 'fails'], ['--exit', 'exits before its after hooks run']]) {
  test('a Chrome and a server started through tests/browser.mjs stop when their test ' + ends, { skip: process.platform === 'win32' }, async () => {
    const { stdout, status } = spawnSync(process.execPath, [fixture, mode], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(status, 1);
    const children = childrenIn(stdout);
    assert.ok(children.length >= 2, 'the fixture reported no Chrome and server: ' + stdout);
    assert.deepEqual(await stillRunning(children), []);
  });
}

test('a failed browser context cleanup still stops Chrome and the server', { skip: process.platform === 'win32' }, async () => {
  const { stdout, status, error } = spawnSync(process.execPath, [fixture, '--cleanup-fail'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000, killSignal: 'SIGKILL',
  });
  const children = childrenIn(stdout);
  assert.ok(children.length >= 2, 'the fixture reported no Chrome and server: ' + stdout);
  assert.deepEqual(await stillRunning(children), []);
  assert.equal(error, undefined, 'the fixture did not exit after cleanup failed: ' + stdout);
  assert.equal(status, 1);
  assert.match(stdout, /simulated context cleanup failure/);
});
