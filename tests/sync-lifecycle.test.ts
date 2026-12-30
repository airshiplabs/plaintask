import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSyncStatus, syncStatusLine } from '../packages/core/src/sync-status.ts';
import { fakeClock, memoryMac, memoryServer, settle } from './sync-memory.ts';

test('a shorter upload window still starts at the first edit', async (t) => {
  const clock = fakeClock(t),
    server = memoryServer();
  const phone = await memoryMac(server, { name: 'phone', windowMs: 1500 });
  await phone.start();
  await phone.edit('Inbox.md', 'first');
  await clock.advance(1499);
  await phone.edit('Inbox.md', 'second');
  assert.equal(server.uploads.length, 0);
  await clock.advance(1);
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'second' });
  await phone.stop();
});

test('flush awaits pending and unreported edits, including deletion, once', async (t) => {
  const clock = fakeClock(t),
    server = memoryServer();
  const phone = await memoryMac(server, { name: 'phone' });
  await phone.start();
  const engine = phone.engine;
  await phone.edit('Inbox.md', 'one');
  await Promise.all([engine.flush(), engine.flush()]);
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'one' });
  phone.folder.drop('Inbox.md');
  await engine.flush();
  assert.deepEqual(await server.paths(), {});
  await engine.flush();
  await clock.advance(6000);
  assert.equal(server.uploads.length, 2);
  await phone.stop();
  phone.folder.set('Inbox.md', 'stopped');
  engine.resume();
  await engine.flush();
  assert.equal(server.socketsOf(phone.device), 0);
  assert.deepEqual(await server.paths(), {});
});

test('flush runs after a busy scan and reads the latest edit', async (t) => {
  fakeClock(t);
  const server = memoryServer(),
    phone = await memoryMac(server, { name: 'phone' });
  await phone.start();
  const release = phone.folder.holdNextRead('Inbox.md');
  phone.folder.set('Inbox.md', 'first');
  phone.engine.changed();
  const flushed = phone.engine.flush();
  phone.folder.set('Inbox.md', 'second');
  release();
  await flushed;
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'second' });
  await phone.stop();
});

test('a flush during upload waits for the next edit to reach the server', async (t) => {
  fakeClock(t);
  const server = memoryServer();
  const phone = await memoryMac(server, { name: 'phone' });
  await phone.start();
  let entered!: () => void;
  let release!: () => void;
  const uploading = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const upload = server.client.upload;
  t.mock.method(
    server.client,
    'upload',
    async (...args: Parameters<typeof upload>) => {
      entered();
      await held;
      return upload(...args);
    },
    { times: 1 },
  );
  await phone.edit('Inbox.md', 'first');
  const first = phone.engine.flush();
  await uploading;
  phone.folder.set('Inbox.md', 'second');
  const second = phone.engine.flush();
  release();
  await second;
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'second' });
  assert.equal(server.uploads.length, 2);
  await first;
  await phone.stop();
});

test('resume cancels backoff, reconnects and pulls immediately, even after offline flush', async (t) => {
  const clock = fakeClock(t),
    server = memoryServer();
  const phone = await memoryMac(server, { name: 'phone' });
  await phone.start();
  server.offline();
  await clock.advance(3100);
  const offline = phone.status();
  assert.equal(offline?.state, 'offline');
  const count = phone.statuses.length;
  const calls = (['notices', 'pull', 'upload'] as const).map((name) => t.mock.method(server.client, name));
  phone.folder.set('Inbox.md', 'local');
  await phone.engine.flush();
  assert.deepEqual(
    calls.map((call) => call.mock.callCount()),
    [0, 0, 0],
  );
  assert.deepEqual(phone.status(), offline);
  assert.equal(phone.statuses.length, count);
  await server.storeAs('other', 'Tasks.md', 'remote');
  server.online();
  phone.engine.resume();
  await settle();
  assert.equal(server.socketsOf(phone.device), 1);
  assert.equal(phone.folder.text('Tasks.md'), 'remote');
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'local', 'Tasks.md': 'remote' });
  await phone.stop();
});

test('a failed connection reports the service error only with an online signal', async (t) => {
  fakeClock(t);
  const server = memoryServer();
  server.offline();
  for (const online of [true, false, undefined]) {
    const phone = await memoryMac(server, { name: 'phone', ...(online !== undefined && { isOnline: () => online }) });
    await phone.start();
    assert.equal(phone.status()?.state, online ? 'error' : 'offline');
    if (online) assert.equal(phone.status()?.message, "We couldn't reach Pro sync. We'll try again.");
    await phone.stop();
  }
});

test('neither resume nor flush restarts a halted engine', async (t) => {
  fakeClock(t);
  const server = memoryServer(),
    phone = await memoryMac(server, { name: 'phone', taskFolder: '/Other' });
  await phone.start();
  assert.equal(phone.status()?.state, 'error');
  phone.engine.resume();
  await phone.engine.flush();
  assert.equal(server.socketsOf(phone.device), 0);
  assert.equal(server.uploads.length, 0);
  await phone.stop();
});

test('both generations of signed-out records remain readable after the heartbeat expires', () => {
  for (const message of [
    'This Mac was signed out of Pro sync. Sign in again in Settings.',
    'This device was signed out of Pro sync. Sign in again.',
  ]) {
    const status = parseSyncStatus(
      JSON.stringify({ v: 1, state: 'error', message, folder: 'old', since: 0, updated: 0, synced: 0 }),
    );
    assert.equal(syncStatusLine(status, 600000, 'new'), 'Sync error: ' + message);
  }
});

test('an unconfirmed recovery key blocks all transfers until a fresh boot after confirmation', async (t) => {
  const clock = fakeClock(t);
  const server = memoryServer();
  const phone = await memoryMac(server, { name: 'phone', files: { 'Inbox.md': 'pending' } });
  const calls = (['notices', 'nameDevice', 'pull', 'upload'] as const).map((name) =>
    t.mock.method(server.client, name),
  );
  const confirmed = phone.store.records.get('device.json')!;
  const words = Array(24).fill('word');
  await phone.store.write('device.json', JSON.stringify({ ...JSON.parse(confirmed), words }));
  await phone.start();
  phone.engine.resume();
  await phone.engine.flush();
  phone.engine.changed();
  await clock.advance(6000);
  assert.deepEqual(
    calls.map((call) => call.mock.callCount()),
    [0, 0, 0, 0],
  );
  assert.equal(phone.statuses.length, 0);
  await phone.stop();

  await phone.store.write('device.json', confirmed);
  await phone.start();
  await phone.engine.flush();
  await settle();
  assert.ok(calls.every((call) => call.mock.callCount() > 0));
  assert.deepEqual(await server.paths(), { 'Inbox.md': 'pending' });
  await phone.stop();
});
