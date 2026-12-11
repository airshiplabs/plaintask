// lock.test.mjs - the flock: two writers, the busy line, a killed holder, and many writers.
// The thousand-round run is scripts/lock-stress.mjs.
//   node --experimental-strip-types --test tests/lock.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tryLockExclusive } from '../apps/cli/node_modules/@deepseek-ai/node-addon-system/lib/flock.js';
import { LEASE_MS } from '../packages/core/src/claim.ts';
import { FileBusy, fsStorage, fnv1a, realHome, writeLockPath } from '../apps/cli/src/storage.ts';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const built = mkdtempSync(join(tmpdir(), 'plaintask-lock-build-'));
const BIN = join(built, 'plaintask.mjs');
symlinkSync(path('../apps/cli/node_modules'), join(built, 'node_modules'), 'dir');
const made = [built];
const locks = [];
before(() => { execFileSync(process.execPath, [path('../apps/cli/build.mjs'), BIN]); });
after(async () => {
  for (const lock of locks) await rm(lock, { force: true }).catch(() => undefined);
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function folder(inbox) {
  const root = mkdtempSync(join(tmpdir(), 'plaintask-lock-'));
  made.push(root);
  const tasks = join(root, 'Tasks'), home = join(root, 'home');
  mkdirSync(tasks);
  mkdirSync(home);
  if (inbox !== undefined) writeFileSync(join(tasks, 'Inbox.md'), inbox);
  const env = { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), PATH: process.env.PATH };
  const run = (args, extra = {}) => new Promise(resolve => {
    const child = spawn(process.execPath, [BIN, '--folder', tasks, ...args], { env: { ...env, ...extra } });
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.on('close', code => resolve({ code, out, err }));
  });
  const file = () => readFileSync(join(tasks, 'Inbox.md'), 'utf8');
  return { tasks, home, env, run, file };
}

async function hold(lock) {
  await mkdir(dirname(lock), { recursive: true });
  const file = await open(lock, 'a+');
  await tryLockExclusive(file.fd);
  await file.truncate(0);
  await file.writeFile('v1 ada\n');
  locks.push(lock);
  return file;
}

test('a downloaded file reads without the lock package, and a save says how to install it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-bare-'));
  made.push(dir);
  const bin = join(dir, 'plaintask.mjs');
  execFileSync(process.execPath, [path('../apps/cli/build.mjs'), bin]);
  assert.match(execFileSync(process.execPath, [bin, '--version'], { encoding: 'utf8' }), /^\d+\.\d+\.\d+\n$/);
  assert.match(execFileSync(process.execPath, [bin, '--help'], { encoding: 'utf8' }), /plaintask capture/);
  const root = mkdtempSync(join(tmpdir(), 'plaintask-bare-tasks-'));
  made.push(root);
  const tasks = join(root, 'Tasks');
  mkdirSync(tasks);
  writeFileSync(join(tasks, 'Inbox.md'), '- [ ] Buy milk\n');
  const listed = spawnSync(process.execPath, [bin, '--folder', tasks, 'view', 'inbox'], { encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /Buy milk/);
  const saved = spawnSync(process.execPath, [bin, '--folder', tasks, 'capture', 'Bread'], { encoding: 'utf8' });
  assert.notEqual(saved.status, 0);
  assert.match(saved.stderr, /npm install --global plaintask/);
  assert.equal(readFileSync(join(tasks, 'Inbox.md'), 'utf8'), '- [ ] Buy milk\n');
});

test('fnv1a matches the desktop lock path', () => {
  assert.equal(fnv1a(Buffer.from('hello')), 'a430d84680aabd0b');
  assert.equal(fnv1a(Buffer.from('/tmp/Tasks')), '5a8a25dc9c70020e');
});

test('the lock path uses the real home, not $HOME', async () => {
  const { tasks } = folder();
  const real = await realpath(tasks);
  const previous = process.env.HOME;
  process.env.HOME = '/not/the/real/home';
  const lock = await writeLockPath(tasks);
  process.env.HOME = previous;
  assert.equal(lock, join(realHome(), '.config', 'plaintask', 'locks', fnv1a(Buffer.from(real, 'utf8')), 'write.lock'));
  assert.equal(realHome(), userInfo().homedir);
  assert.ok(!lock.startsWith('/not/the/real/home'));
});

test('two local edits of one file both land', async () => {
  const { tasks } = folder('- [ ] Buy milk\n- [ ] Call the tiler\n');
  const storage = fsStorage(tasks, { agent: 'ada' });
  locks.push(await writeLockPath(tasks));
  let release = () => {};
  const gate = new Promise(resolve => { release = resolve; });
  let opened = () => {};
  const inside = new Promise(resolve => { opened = resolve; });
  const first = storage.lock(async () => {
    const text = await storage.read('inbox');
    opened();
    await gate;
    await storage.write('inbox', text.replace('Buy milk', 'Buy oat milk'));
  });
  await inside;
  const second = storage.lock(async () => {
    const text = await storage.read('inbox');
    assert.match(text, /Buy oat milk/, 'the second writer re-read after the lock');
    assert.match(text, /Call the tiler/);
    await storage.write('inbox', text.replace('Call the tiler', 'Call the plumber'));
  });
  await new Promise(resolve => setTimeout(resolve, 50));
  release();
  await first;
  await second;
  const text = await readFile(join(tasks, 'Inbox.md'), 'utf8');
  assert.match(text, /Buy oat milk/);
  assert.match(text, /Call the plumber/);
  assert.match(await readFile(await writeLockPath(tasks), 'utf8'), /^v1 ada\n$/, 'the lock file stays, and names the writer');
});

test('two agents claiming one task on one machine leave one owner', async () => {
  const { tasks, run, file } = folder('- [ ] Buy milk\n');
  locks.push(await writeLockPath(tasks));
  const [ada, bee] = await Promise.all([
    run(['claim', 'milk'], { PLAINTASK_AGENT: 'ada' }),
    run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' }),
  ]);
  const results = [ada, bee];
  assert.deepEqual(results.map(result => result.code).sort(), [0, 1]);
  const winner = results.find(result => result.code === 0);
  const loser = results.find(result => result.code === 1);
  assert.equal(winner.out, 'Claimed: Buy milk\n');
  assert.match(loser.err, /Buy milk is claimed by (ada|bee)/);
  assert.equal(loser.out, '');
  const claims = file().match(/claimed:[a-z]+@/g);
  assert.deepEqual(claims, ['claimed:' + (winner === ada ? 'ada' : 'bee') + '@']);
});

test('a lock held past two seconds is named, and the command writes nothing', { timeout: 20000 }, async () => {
  const { tasks, run, file } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks);
  const held = await hold(lock);
  const result = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  await held.close();
  assert.notEqual(result.code, 0);
  assert.equal(result.out, '');
  assert.match(result.err, /tasks\.md is busy \(held by ada\), retrying…/);
  assert.match(result.err, /tasks\.md is busy \(held by ada\)\. Try again: plaintask claim milk/);
  assert.equal(file(), '- [ ] Buy milk\n');
});

test('a claim stamped 300 ms ahead is not replaced', async () => {
  const { tasks, run, file } = folder();
  locks.push(await writeLockPath(tasks));
  const now = Date.now();
  const stamp = now + 300;
  const text = '- [ ] Buy milk claimed:ada@' + stamp + '.0/' + (stamp + LEASE_MS) + '\n';
  await writeFile(join(tasks, 'Inbox.md'), text);
  const result = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.err, /claimed by ada/);
  assert.equal(file(), text);
});

test('killing the holder frees the lock at once and leaves the file whole', async () => {
  const { tasks } = folder('OLD\n');
  const lock = await writeLockPath(tasks);
  locks.push(lock);
  await mkdir(dirname(lock), { recursive: true });
  const holder = join(built, 'hold.mjs');
  writeFileSync(holder, `
import { tryLockExclusive } from '@deepseek-ai/node-addon-system/flock';
import { open, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
const [lock, inbox] = process.argv.slice(2);
const file = await open(lock, 'a+');
await tryLockExclusive(file.fd);
await writeFile(join(dirname(inbox), '.Inbox.md.' + process.pid + '.tmp'), 'TORN');
console.log('ready');
setInterval(() => {}, 1000);
`);
  const child = spawn(process.execPath, [holder, lock, join(tasks, 'Inbox.md')]);
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  await new Promise((resolve, reject) => {
    const wait = () => {
      if (out.includes('ready')) resolve();
      else if (child.exitCode !== null) reject(new Error(err || out || 'holder exited ' + child.exitCode));
      else setTimeout(wait, 10);
    };
    wait();
  });
  process.kill(child.pid, 'SIGKILL');
  await new Promise(resolve => child.on('close', resolve));
  assert.equal(await readFile(join(tasks, 'Inbox.md'), 'utf8'), 'OLD\n', 'a killed writer leaves the previous file');
  const storage = fsStorage(tasks, { agent: 'bee' });
  const start = Date.now();
  await storage.lock(async () => { await storage.write('inbox', 'NEXT\n'); });
  assert.ok(Date.now() - start < 500, 'the next writer waited ' + (Date.now() - start) + ' ms');
  assert.equal(await readFile(join(tasks, 'Inbox.md'), 'utf8'), 'NEXT\n');
});

test('forty writers lose nothing', async () => {
  const rounds = 25;
  const { tasks } = folder('0\n');
  locks.push(await writeLockPath(tasks));
  const storage = fsStorage(tasks, { agent: 'ada', giveUpMs: 60_000 });
  for (let round = 0; round < rounds; round++) {
    await Promise.all(Array.from({ length: 40 }, () => storage.lock(async () => {
      const cur = Number((await storage.read('inbox')).trim());
      await new Promise(resolve => setTimeout(resolve, 1));
      await storage.write('inbox', String(cur + 1) + '\n');
    })));
  }
  assert.equal(Number((await readFile(join(tasks, 'Inbox.md'), 'utf8')).trim()), 40 * rounds);
});

test('mcp says file busy and writes nothing when the lock is held', { timeout: 20000 }, async () => {
  const { tasks, home } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks);
  const held = await hold(lock);
  const child = spawn(process.execPath, [BIN, 'mcp', '--folder', tasks], { env: { ...process.env, HOME: home, PLAINTASK_AGENT: 'bee' } });
  let out = '';
  child.stdout.on('data', chunk => { out += chunk; });
  const send = message => { child.stdin.write(JSON.stringify(message) + '\n'); };
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'plan', arguments: { task: 'milk', action: 'claim' } } });
  const line = await new Promise(resolve => {
    const wait = () => {
      const rows = out.split('\n').filter(Boolean);
      if (rows.length >= 2) resolve(JSON.parse(rows[1]));
      else setTimeout(wait, 50);
    };
    wait();
  });
  child.kill();
  await held.close();
  assert.equal(line.result.isError, true);
  assert.match(line.result.content[0].text, /^file busy: tasks\.md is busy \(held by ada\)\. Try again\./);
  assert.equal(readFileSync(join(tasks, 'Inbox.md'), 'utf8'), '- [ ] Buy milk\n');
});

test('a short wait reports the holder', async () => {
  const { tasks } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks);
  const held = await hold(lock);
  await assert.rejects(
    () => fsStorage(tasks, { agent: 'bee', giveUpMs: 200, busyAfterMs: 10_000 }).lock(async () => {}),
    error => error instanceof FileBusy && error.agent === 'ada',
  );
  await held.close();
});
