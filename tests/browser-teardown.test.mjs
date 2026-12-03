import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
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

test('a Chrome started through tests/browser.mjs stops when its test process is killed', { skip: process.platform === 'win32' }, async t => {
  const run = spawn(process.execPath, [fixture, '--hold'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => run.kill('SIGKILL'));
  let out = '';
  run.stdout.on('data', d => { out += d; });
  while (!out.includes('chrome up')) {
    assert.equal(run.exitCode, null, 'the fixture exited before Chrome was up');
    await sleep(50);
  }
  const chromes = execFileSync('pgrep', ['-P', String(run.pid)], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number)
    .filter(pid => execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).includes('--headless'));
  assert.equal(chromes.length, 1);
  run.kill('SIGKILL');
  await once(run, 'exit');
  const end = Date.now() + 10000;
  while (alive(chromes[0]) && Date.now() < end) await sleep(100);
  assert.equal(alive(chromes[0]), false, 'Chrome ' + chromes[0] + ' still runs after its test process was killed');
});
