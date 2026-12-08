// lock.test.mjs - two writers of one task folder, the busy line, and a stale lock.
//   node --experimental-strip-types --test tests/lock.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LEASE_MS } from '../packages/core/src/claim.ts';
import { FileBusy, fsStorage, fnv1a, writeLockPath } from '../apps/cli/src/storage.ts';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const BIN = join(tmpdir(), 'plaintask-lock-' + process.pid + '.mjs');
const made = [];
before(() => { execFileSync(process.execPath, [path('../apps/cli/build.mjs'), BIN]); });
after(() => { rmSync(BIN, { force: true }); for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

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

function deadPid() {
  for (let pid = 1_000_000; pid > 2; pid -= 1) {
    try { process.kill(pid, 0); }
    catch (e) { if (e.code === 'ESRCH') return pid; }
  }
  throw new Error('no unused pid');
}

test('fnv1a matches the desktop lock path', () => {
  assert.equal(fnv1a(Buffer.from('hello')), 'a430d84680aabd0b');
  assert.equal(fnv1a(Buffer.from('/tmp/Tasks')), '5a8a25dc9c70020e');
});

test('the lock path is the formula the desktop app uses', async () => {
  const { tasks, home } = folder();
  const real = await realpath(tasks);
  const lock = await writeLockPath(tasks, home);
  assert.equal(lock, join(home, '.config', 'plaintask', 'locks', fnv1a(Buffer.from(real, 'utf8')), 'write.lock'));
});

test('two local edits of one file both land', async () => {
  const { tasks } = folder('- [ ] Buy milk\n- [ ] Call the tiler\n');
  const storage = fsStorage(tasks, { agent: 'ada' });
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
  assert.equal(await readFile(await writeLockPath(tasks), 'utf8').catch(e => e.code), 'ENOENT', 'the lock is gone');
});

test('two agents claiming one task on one machine leave one owner', async () => {
  const { run, file } = folder('- [ ] Buy milk\n');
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
  const { tasks, home, run, file } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks, home);
  await mkdir(dirname(lock), { recursive: true });
  await writeFile(lock, 'v1 ada ' + process.pid + ' ' + Date.now() + '\n');
  const result = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  assert.notEqual(result.code, 0);
  assert.equal(result.out, '');
  assert.match(result.err, /tasks\.md is busy \(held by ada\), retrying…/);
  assert.match(result.err, /tasks\.md is busy \(held by ada\)\. Try again: plaintask claim milk/);
  assert.equal(file(), '- [ ] Buy milk\n');
  await rm(lock, { force: true });
});

test('a stale lock is cleared and the clear is logged', async () => {
  const { tasks, home, run, file } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks, home);
  await mkdir(dirname(lock), { recursive: true });
  const pid = deadPid();
  await writeFile(lock, 'v1 ada ' + pid + ' 0\n');
  const result = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  assert.equal(result.code, 0, result.err);
  assert.match(result.err, new RegExp('cleared a stale lock on tasks\\.md \\(held by ada, pid ' + pid + ' is gone\\)\\.'));
  assert.match(file(), /claimed:bee@/);
});

test('a dead lock is stale after a second, and a live one is not', async () => {
  const pid = deadPid();
  const { tasks } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks);
  await mkdir(dirname(lock), { recursive: true });
  const young = fsStorage(tasks, { agent: 'bee', giveUpMs: 400, busyAfterMs: 10_000 });
  await writeFile(lock, 'v1 ada ' + pid + ' ' + Date.now() + '\n');
  await assert.rejects(() => young.lock(async () => {}), FileBusy);
  await writeFile(lock, 'v1 ada ' + pid + ' ' + (Date.now() - 2_000) + '\n');
  let ran = false;
  await young.lock(async () => { ran = true; });
  assert.equal(ran, true, 'a dead lock a second old is cleared inside the command\'s wait');
  await writeFile(lock, 'v1 ada ' + process.pid + ' ' + (Date.now() - 90_000) + '\n');
  await assert.rejects(() => fsStorage(tasks, { agent: 'bee', giveUpMs: 300, busyAfterMs: 10_000 }).lock(async () => {}), FileBusy);
  await rm(lock, { force: true });
});

test('mcp logs a stale lock it clears, and the log is not on stdout', async () => {
  const { tasks, home } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks, home);
  await mkdir(dirname(lock), { recursive: true });
  const pid = deadPid();
  await writeFile(lock, 'v1 ada ' + pid + ' ' + (Date.now() - 90_000) + '\n');
  const child = spawn(process.execPath, [BIN, 'mcp', '--folder', tasks], { env: { ...process.env, HOME: home, PLAINTASK_AGENT: 'bee' } });
  let out = '', err = '';
  child.stdout.on('data', chunk => { out += chunk; });
  child.stderr.on('data', chunk => { err += chunk; });
  const send = message => { child.stdin.write(JSON.stringify(message) + '\n'); };
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'add_task', arguments: { title: 'Eggs' } } });
  const line = await new Promise(resolve => {
    const wait = () => {
      const rows = out.split('\n').filter(Boolean);
      if (rows.length >= 2) resolve(JSON.parse(rows[1]));
      else setTimeout(wait, 20);
    };
    wait();
  });
  child.kill();
  assert.equal(line.result.isError, undefined);
  assert.match(line.result.content[0].text, /Added to Inbox: Eggs/);
  assert.match(err, new RegExp('cleared a stale lock on tasks\\.md \\(held by ada, pid ' + pid + ' is gone\\)\\.'));
  assert.doesNotMatch(out, /cleared a stale lock/);
});

test('a claim stamped 300 ms ahead is not replaced', async () => {
  const { tasks, run, file } = folder();
  const now = Date.now();
  const stamp = now + 300;
  const text = '- [ ] Buy milk claimed:ada@' + stamp + '.0/' + (stamp + LEASE_MS) + '\n';
  await writeFile(join(tasks, 'Inbox.md'), text);
  const result = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  assert.equal(result.code, 1, result.out + result.err);
  assert.match(result.err, /claimed by ada/);
  assert.equal(file(), text);
});

test('a dead cleaner\'s guard does not block, and a live guard still names the holder', async () => {
  const pid = deadPid();
  const { tasks, home, run, file } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks, home);
  await mkdir(dirname(lock), { recursive: true });
  await writeFile(lock, 'v1 ada ' + pid + ' 0\n');
  await writeFile(lock + '.clean', 'v1 ' + pid + ' ' + (Date.now() - 2_000) + '\n');
  const cleared = await run(['claim', 'milk'], { PLAINTASK_AGENT: 'bee' });
  assert.equal(cleared.code, 0, cleared.err);
  assert.match(file(), /claimed:bee@/);

  const held = folder('- [ ] Buy milk\n');
  const live = await writeLockPath(held.tasks);
  await mkdir(dirname(live), { recursive: true });
  await writeFile(live, 'v1 ada ' + process.pid + ' ' + Date.now() + '\n');
  await writeFile(live + '.clean', 'v1 ' + process.pid + ' ' + Date.now() + '\n');
  await assert.rejects(
    () => fsStorage(held.tasks, { agent: 'bee', giveUpMs: 250, busyAfterMs: 10_000 }).lock(async () => {}),
    error => error instanceof FileBusy && error.agent === 'ada',
  );
  await rm(live, { force: true });
  await rm(live + '.clean', { force: true });
});

async function mcpClaim(tasks, home, agent) {
  const child = spawn(process.execPath, [BIN, 'mcp', '--folder', tasks], { env: { ...process.env, HOME: home, PLAINTASK_AGENT: agent } });
  let out = '';
  child.stdout.on('data', chunk => { out += chunk; });
  const send = message => { child.stdin.write(JSON.stringify(message) + '\n'); };
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'change_task', arguments: { task: 'milk', action: 'claim' } } });
  const line = await new Promise(resolve => {
    const wait = () => {
      const rows = out.split('\n').filter(Boolean);
      if (rows.length >= 2) resolve(JSON.parse(rows[1]));
      else setTimeout(wait, 15);
    };
    wait();
  });
  child.kill();
  return line;
}

test('one of six or twelve simultaneous claims owns the task', { timeout: 600_000 }, async () => {
  for (const n of [6, 12]) {
    for (let round = 0; round < 30; round++) {
      const { home, run, file } = folder('- [ ] Buy milk\n');
      const results = await Promise.all(Array.from({ length: n }, (_, i) => run(['claim', 'milk'], { PLAINTASK_AGENT: 'c' + i })));
      const won = results.filter(result => result.code === 0);
      assert.equal(won.length, 1, 'cli n=' + n + ' round=' + round + '\n' + results.map(result => result.code + ' ' + result.err.trim()).join('\n'));
      assert.equal(file().match(/claimed:/g)?.length, 1, 'cli n=' + n + ' round=' + round);
      const { tasks } = folder('- [ ] Buy milk\n');
      const lines = await Promise.all(Array.from({ length: n }, (_, i) => mcpClaim(tasks, home, 'm' + i)));
      const mcpWon = lines.filter(line => line.result && line.result.isError !== true);
      assert.equal(mcpWon.length, 1, 'mcp n=' + n + ' round=' + round + '\n' + JSON.stringify(lines.map(line => line.result)));
    }
  }
});

test('a leftover stale guard and parallel adds lose nothing, and only one writer logs the clear', { timeout: 300_000 }, async () => {
  const pid = deadPid();
  for (const kind of ['line', 'empty']) {
    for (const n of [6, 20]) {
      for (let round = 0; round < 30; round++) {
        const { tasks, home, run, file } = folder();
        const lock = await writeLockPath(tasks, home);
        await mkdir(dirname(lock), { recursive: true });
        await writeFile(lock, 'v1 ada ' + pid + ' ' + (Date.now() - 90_000) + '\n');
        const guard = lock + '.clean';
        if (kind === 'empty') {
          await writeFile(guard, '');
          const old = new Date(Date.now() - 31_000);
          await utimes(guard, old, old);
        } else {
          await writeFile(guard, 'v1 ' + pid + ' ' + (Date.now() - 2_000) + '\n');
        }
        const results = await Promise.all(Array.from({ length: n }, (_, i) => run(['add', 'job' + i])));
        const failed = results.filter(result => result.code !== 0).map(result => result.err);
        assert.deepEqual(failed, [], kind + ' n=' + n + ' round=' + round);
        const clears = results.reduce((count, result) => count + (result.err.match(/cleared a stale lock/g)?.length ?? 0), 0);
        assert.ok(clears <= 1, kind + ' n=' + n + ' round=' + round + ' logged the clear ' + clears + ' times');
        for (let i = 0; i < n; i++) assert.ok(file().includes('job' + i), kind + ' n=' + n + ' round=' + round + ' lost job' + i);
      }
    }
  }
});

test('a stale lock and parallel adds lose nothing', { timeout: 600_000 }, async () => {
  const pid = deadPid();
  for (const n of [2, 3, 6, 20]) {
    for (let round = 0; round < 25; round++) {
      const { tasks, home, run, file } = folder();
      const lock = await writeLockPath(tasks, home);
      await mkdir(dirname(lock), { recursive: true });
      await writeFile(lock, 'v1 ada ' + pid + ' ' + (Date.now() - 90_000) + '\n');
      const results = await Promise.all(Array.from({ length: n }, (_, i) => run(['add', 'job' + i])));
      const text = file();
      const missing = results.filter(result => result.code !== 0).map(result => result.err);
      assert.deepEqual(missing, [], 'n=' + n + ' round=' + round);
      for (let i = 0; i < n; i++) assert.ok(text.includes('job' + i), 'n=' + n + ' round=' + round + ' lost job' + i + '\n' + text);
    }
  }
});

test('mcp says file busy and writes nothing when the lock is held', { timeout: 20000 }, async () => {
  const { tasks, home } = folder('- [ ] Buy milk\n');
  const lock = await writeLockPath(tasks, home);
  await mkdir(dirname(lock), { recursive: true });
  await writeFile(lock, 'v1 ada ' + process.pid + ' ' + Date.now() + '\n');
  const child = spawn(process.execPath, [BIN, 'mcp', '--folder', tasks], { env: { ...process.env, HOME: home, PLAINTASK_AGENT: 'bee' } });
  let out = '';
  child.stdout.on('data', chunk => { out += chunk; });
  const send = message => { child.stdin.write(JSON.stringify(message) + '\n'); };
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'change_task', arguments: { task: 'milk', action: 'claim' } } });
  const line = await new Promise(resolve => {
    const wait = () => {
      const rows = out.split('\n').filter(Boolean);
      if (rows.length >= 2) resolve(JSON.parse(rows[1]));
      else setTimeout(wait, 50);
    };
    wait();
  });
  child.kill();
  assert.equal(line.result.isError, true);
  assert.match(line.result.content[0].text, /^file busy: tasks\.md is busy \(held by ada\)\. Try again\./);
  assert.equal(readFileSync(join(tasks, 'Inbox.md'), 'utf8'), '- [ ] Buy milk\n');
  await rm(lock, { force: true });
});
