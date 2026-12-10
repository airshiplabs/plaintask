import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const helper = join(root, '.claude/skills/verify-desktop/scripts/control-desktop.mjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const commandOf = pid => { try { return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }); } catch { return ''; } };
const skip = process.platform === 'win32' && 'the daemon stops Chrome through a POSIX shell';

async function startDaemon(t, env = {}) {
  const run = 'teardown-' + process.pid + '-' + Math.random().toString(36).slice(2, 8);
  const dir = join(root, '.verify', run), scratch = join(dir, 'scratch'), profile = join(scratch, 'chrome-profile');
  for (const folder of [join(scratch, 'dist'), join(scratch, 'Tasks'), join(dir, 'evidence')]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(scratch, 'dist/index.html'), '<!doctype html><script>__TAURI_INTERNALS__.invoke("ready")</script>');
  writeFileSync(join(scratch, 'launch.json'), JSON.stringify({ run, chosen: true, panel: 'pick', theme: 'light', build: { sha: 'test' } }));
  const daemon = spawn(process.execPath, [helper, '__daemon', join(scratch, 'launch.json')], { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
  let chromePid = 0;
  t.after(async () => {
    if (daemon.exitCode === null && !daemon.signalCode) { daemon.kill('SIGKILL'); await once(daemon, 'exit'); }
    if (chromePid && commandOf(chromePid).includes(profile)) process.kill(chromePid, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const runFile = join(scratch, 'run.json');
  for (const end = Date.now() + 40000; !existsSync(runFile) && Date.now() < end && daemon.exitCode === null; await sleep(50));
  const info = JSON.parse(readFileSync(runFile, 'utf8'));
  assert.equal(info.error, undefined);
  chromePid = info.chromePid;
  assert.ok(commandOf(chromePid).includes(profile), 'Chrome ' + chromePid + ' does not use the run\'s profile');
  return { daemon, chromePid };
}

async function stillRunning(pids) {
  const end = Date.now() + 10000;
  while (pids.some(alive) && Date.now() < end) await sleep(100);
  return pids.filter(alive);
}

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
