import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const helper = join(root, '.claude/skills/verify-desktop/scripts/control-desktop.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const commandOf = pid => { try { return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }); } catch { return ''; } };
const skip = process.platform === 'win32' && 'the daemon stops Chrome through a POSIX shell';

// Chrome can leave a new file after the profile was listed. Retry the recursive removal
// so it lists the directory again instead of retrying only the final rmdir.
async function removeFolder(dir, remove = rmSync) {
  const deadline = performance.now() + 10000;
  for (;;) {
    try { return remove(dir, { recursive: true, force: true }); }
    catch (error) {
      if (error.code !== 'ENOTEMPTY' || performance.now() >= deadline) throw error;
      await sleep(100);
    }
  }
}

async function startDaemon(t, env = {}, { mobile = false, concurrentWrites = false } = {}) {
  const run = 'teardown-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  const dir = join(root, '.verify', run), scratch = join(dir, 'scratch'), profile = join(scratch, 'chrome-profile');
  for (const folder of [join(scratch, 'dist'), join(scratch, 'Tasks'), join(dir, 'evidence')]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(scratch, 'dist/index.html'), mobile
    ? '<!doctype html><div data-list><div>Task</div></div><script>__TAURI_INTERNALS__.invoke("folder")</script>'
    : '<!doctype html><script>__TAURI_INTERNALS__.invoke("ready")</script>');
  const page = mobile ? { app: 'mobile', width: 402, height: 874, bodyPx: 17, insets: { top: 0, right: 0, bottom: 0, left: 0 } } : undefined;
  writeFileSync(join(scratch, 'launch.json'), JSON.stringify({ run, chosen: true, panel: 'pick', theme: 'light', build: { sha: 'test' }, page }));
  const imports = [];
  if (concurrentWrites) {
    const preload = join(scratch, 'concurrent-writes.mjs');
    writeFileSync(preload, `import fsp from 'node:fs/promises';
import { basename } from 'node:path';
const rename = fsp.rename;
let arrivals = 0, release;
const ready = new Promise(resolve => { release = resolve; });
fsp.rename = async (from, to) => {
  if (basename(to) === 'Inbox.md') {
    if (++arrivals === 2) release();
    await ready;
  }
  return rename(from, to);
};
`);
    imports.push('--import', preload);
  }
  const daemon = spawn(process.execPath, [...imports, helper, '__daemon', join(scratch, 'launch.json')], { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
  let chromePid = 0;
  t.after(async () => {
    if (daemon.exitCode === null && !daemon.signalCode) { daemon.kill('SIGKILL'); await once(daemon, 'exit'); }
    const recordedPid = join(scratch, 'chrome.pid');
    const ownedChrome = chromePid || (existsSync(recordedPid) ? Number(readFileSync(recordedPid, 'utf8')) : 0);
    if (ownedChrome && commandOf(ownedChrome).includes(profile)) {
      process.kill(ownedChrome, 'SIGKILL');
      assert.deepEqual(await stillRunning([ownedChrome]), [], 'the owned Chrome must stop before its profile is removed');
    }
    await removeFolder(dir);
  });
  const runFile = join(scratch, 'run.json');
  for (const end = Date.now() + 40000; !existsSync(runFile) && Date.now() < end && daemon.exitCode === null; await sleep(50));
  const info = JSON.parse(readFileSync(runFile, 'utf8'));
  assert.equal(info.error, undefined);
  chromePid = info.chromePid;
  assert.ok(commandOf(chromePid).includes(profile), 'Chrome ' + chromePid + ' does not use the run\'s profile');
  return { daemon, chromePid, dir, info };
}

async function stillRunning(pids) {
  const end = Date.now() + 10000;
  while (pids.some(alive) && Date.now() < end) await sleep(100);
  return pids.filter(alive);
}

test('the cleanup retries the whole removal when a file appears before rmdir', { skip }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-teardown-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let attempts = 0;
  await removeFolder(dir, (path, options) => {
    if (++attempts === 1) {
      // Reproduce the final rmdir on a directory that was empty when listed.
      assert.deepEqual(readdirSync(path), []);
      writeFileSync(join(path, 'late'), '');
      return rmdirSync(path);
    }
    rmSync(path, options);
  });
  assert.equal(attempts, 2);
  assert.equal(existsSync(dir), false);
});

test('a verify-desktop run that gets no command for the idle time stops its daemon and Chrome', { skip }, async t => {
  const { daemon, chromePid } = await startDaemon(t, { VERIFY_IDLE_MS: '1500' });
  assert.deepEqual(await stillRunning([daemon.pid, chromePid]), []);
});

test('a verify-desktop daemon that is killed takes its Chrome with it', { skip }, async t => {
  const { daemon, chromePid } = await startDaemon(t);
  daemon.kill('SIGKILL');
  await once(daemon, 'exit');
  assert.deepEqual(await stillRunning([chromePid]), []);
});

test('a verify-desktop daemon publishes concurrent sync statuses as complete private files', { skip }, async t => {
  const { dir, info } = await startDaemon(t);
  const statuses = [
    JSON.stringify({ v: 1, state: 'syncing', message: 'a'.repeat(1024 * 1024), updated: 1 }),
    JSON.stringify({ v: 1, state: 'synced', message: 'b'.repeat(1024 * 1024 + 32), updated: 2 }),
  ];
  const answers = await Promise.all(statuses.map(async text => {
    const response = await fetch(info.url + '__tauri/publish_sync_status', {
      method: 'POST', body: JSON.stringify({ generation: 0, text }),
    });
    return response.json();
  }));
  assert.deepEqual(answers, [{ ok: true, value: null }, { ok: true, value: null }], 'both status publishes must succeed');
  const config = join(dir, 'scratch/config/plaintask'), file = join(config, 'sync-status');
  assert.ok(statuses.includes(readFileSync(file, 'utf8')), 'the saved status must be one complete publish');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(config), ['sync-status'], 'a publish must leave no temporary files');
});

test('a failed sync status publish leaves no temporary files', { skip }, async t => {
  const { dir, info } = await startDaemon(t);
  const config = join(dir, 'scratch/config/plaintask');
  mkdirSync(join(config, 'sync-status'), { recursive: true });
  for (let i = 0; i < 3; i++) {
    const response = await fetch(info.url + '__tauri/publish_sync_status', {
      method: 'POST', body: JSON.stringify({ generation: 0, text: JSON.stringify({ v: 1, state: 'synced', updated: 1 }) }),
    });
    const answer = await response.json();
    assert.equal(answer.ok, false);
    assert.match(answer.error, /rename/);
  }
  assert.deepEqual(readdirSync(config), ['sync-status']);
});

for (const mobile of [false, true]) test('the ' + (mobile ? 'mobile' : 'desktop') + ' driver saves concurrent task writes as complete files', { skip, timeout: 45000 }, async t => {
  const { dir, info } = await startDaemon(t, {}, { mobile, concurrentWrites: true });
  const documents = ['- [ ] ' + 'a'.repeat(1024 * 1024) + '\n', '- [ ] ' + 'b'.repeat(1024 * 1024 + 32) + '\n'];
  const answers = await Promise.all(documents.map(async text => {
    const response = await fetch(info.url + '__tauri/write_inbox', { method: 'POST', body: JSON.stringify({ text }) });
    return response.json();
  }));
  assert.ok(answers.every(answer => answer.ok), JSON.stringify(answers));
  const folder = join(dir, 'scratch/Tasks');
  assert.ok(documents.includes(readFileSync(join(folder, 'Inbox.md'), 'utf8')), 'the saved task file must be one complete write');
  assert.deepEqual(readdirSync(folder), ['Inbox.md'], 'a task write must leave no temporary files');
});
