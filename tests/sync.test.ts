// sync.test.ts - the Pro sync engine against an in-memory server, with a fake clock.
//   node --experimental-strip-types --test tests/sync.test.ts
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setImmediate as eventLoopTurn } from 'node:timers/promises';
import { classify, type TreeEntry } from '../packages/core/src/catalog.ts';
import { syncServer, type SocketMaker } from '../packages/core/src/sync-server.ts';
import { DAY, fakeClock, memoryMac, memoryServer, offlineEdits, settle, trackedCrypto, twoMacs, type MemoryServer } from './sync-memory.ts';

process.env.TZ = 'UTC';

const A = '- [ ] Call mom\n';
const B = '- [ ] Call mum\n';
const C = '- [ ] Call mom at 6\n';

async function syncedMac(clock: ReturnType<typeof fakeClock>, server: MemoryServer, files: Record<string, string>) {
  const mac = await memoryMac(server, { name: 'mac-a', files });
  await mac.start();
  await clock.advance(15000);
  assert.deepEqual(await server.paths(), files, 'precondition: the first sync did not upload the files');
  await mac.stop();
  return mac;
}

const tree = (files: Record<string, string>): TreeEntry[] => Object.entries(files).map(([path, text]) => ({ path, kind: 'file', text }));

describe('waiting for sync work', () => {
  test('delayed crypto does not busy-poll the event loop and settles after it finishes', async t => {
    let release!: (value: ArrayBuffer) => void;
    const held = new Promise<ArrayBuffer>(resolve => { release = resolve; });
    t.mock.method(globalThis.crypto.subtle, 'digest', () => held);
    const immediate = t.mock.method(globalThis, 'setImmediate');
    const work = trackedCrypto.subtle.digest('SHA-256', new Uint8Array());
    let finished = false;
    const waiting = settle().then(() => { finished = true; });
    try {
      for (let turn = 0; turn < 20; turn++) await eventLoopTurn();
      assert.equal(finished, false, 'settle returned while crypto was still pending');
      assert.ok(immediate.mock.callCount() <= 3, 'waiting for pending crypto kept scheduling event-loop turns');
    } finally {
      release(new ArrayBuffer(0));
      await work;
      await waiting;
    }
    assert.equal(finished, true);
  });

  test('stuck work reaches a real deadline even when the sync clock is frozen', async t => {
    fakeClock(t);
    const frozen = Date.now();
    let release!: (value: ArrayBuffer) => void;
    const held = new Promise<ArrayBuffer>(resolve => { release = resolve; });
    t.mock.method(globalThis.crypto.subtle, 'digest', () => held);
    const work = trackedCrypto.subtle.digest('SHA-256', new Uint8Array());
    try {
      await assert.rejects(settle(10), /sync work did not settle within 10 ms/);
      assert.equal(Date.now(), frozen);
    } finally {
      release(new ArrayBuffer(0));
      await work;
      await settle();
    }
  });
});

describe('one engine does what each decision-table row says', () => {
  test('unchanged | unchanged: nothing is written or uploaded', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    const writes = mac.folder.writes.length, uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': A });
    assert.equal(mac.folder.writes.length, writes, 'a file was written');
    assert.equal(server.uploads.length, uploads, 'a file was uploaded');
  });

  test('unchanged | text: the server text is written, and nothing is uploaded', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await server.storeAs('mac-b', 'Inbox.md', B);
    const uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': B });
    assert.equal(server.uploads.length, uploads, 'the written text was uploaded back');
  });

  test('unchanged | removed: the file is removed, and nothing is uploaded', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A, 'Home.md': C });
    await server.storeAs('mac-b', 'Home.md', null);
    const uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': A });
    assert.equal(server.uploads.length, uploads, 'the removal was uploaded back');
    assert.equal(await server.versionOf('Home.md'), 2);
  });

  test('unchanged | removed with no file and no base: there is nothing to remove or upload', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeAs('mac-b', 'Inbox.md', A);
    await server.storeAs('mac-b', 'Home.md', C);
    await server.storeAs('mac-b', 'Home.md', null);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': A });
    assert.deepEqual(mac.folder.writes, ['Inbox.md']);
    assert.equal(server.uploads.length, 0);
  });

  test('new | unchanged: a file the server never had goes up as version 1', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Tasks.md': A } });
    await mac.start();
    await clock.advance(15000);
    assert.equal(await server.textOf('Tasks.md'), A);
    assert.equal(await server.versionOf('Tasks.md'), 1);
  });

  test('new | removed: the file stays and goes up on top of the removal', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeAs('mac-b', 'Tasks.md', B);
    await server.storeAs('mac-b', 'Tasks.md', null);
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Tasks.md': C } });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Tasks.md': C });
    assert.equal(await server.textOf('Tasks.md'), C);
    assert.equal(await server.versionOf('Tasks.md'), 3);
  });

  test('changed | unchanged: the edit goes up on top of the base', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    mac.folder.set('Inbox.md', C);
    await mac.start();
    await clock.advance(15000);
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.equal(await server.versionOf('Inbox.md'), 2);
  });

  test('changed | removed: the edit stays and goes up on top of the removal', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A, 'Home.md': A });
    mac.folder.set('Home.md', C);
    await server.storeAs('mac-b', 'Home.md', null);
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Home.md'), C);
    assert.equal(await server.textOf('Home.md'), C);
    assert.equal(await server.versionOf('Home.md'), 3);
  });

  test('removed | unchanged: the removal goes up', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A, 'Home.md': C });
    mac.folder.drop('Home.md');
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': A });
    assert.equal(await server.textOf('Home.md'), null);
    assert.equal(await server.versionOf('Home.md'), 2);
  });

  test('removed | text: the server text is written back', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A, 'Home.md': A });
    mac.folder.drop('Home.md');
    await server.storeAs('mac-b', 'Home.md', C);
    const uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Home.md'), C);
    assert.equal(server.uploads.length, uploads, 'the removal went up over the edit');
  });

  test('removed | removed: nothing is written or uploaded', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A, 'Home.md': C });
    mac.folder.drop('Home.md');
    await server.storeAs('mac-b', 'Home.md', null);
    const writes = mac.folder.writes.length, uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': A });
    assert.equal(mac.folder.writes.length, writes, 'a file was written');
    assert.equal(server.uploads.length, uploads, 'a file was uploaded');
  });

  test('the same text on both sides is checked first: it only becomes the base, so a later edit goes up', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    mac.folder.set('Inbox.md', B);
    await server.storeAs('mac-b', 'Inbox.md', B);
    const uploads = server.uploads.length;
    await mac.start();
    await clock.advance(15000);
    assert.equal(server.uploads.length, uploads, 'the same text was uploaded again');
    await mac.edit('Inbox.md', C);
    await clock.advance(15000);
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.equal(await server.versionOf('Inbox.md'), 3);
  });

  test('an empty first Mac uploads nothing until a file is made', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.equal(server.uploads.length, 0);
    await mac.edit('Inbox.md', A);
    await clock.advance(15000);
    assert.equal(server.uploads.length, 1);
    assert.equal(server.uploads[0]!.files.length, 1);
  });

  test('an empty second Mac writes every file the server has and uploads nothing', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeAs('mac-b', 'Inbox.md', A);
    await server.storeAs('mac-b', 'Tasks.md', B);
    await server.storeAs('mac-b', 'Work/Clients/Acme.md', C);
    await server.storeAs('mac-b', '.plaintask/order', 'Work/\n');
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { '.plaintask/order': 'Work/\n', 'Inbox.md': A, 'Tasks.md': B, 'Work/Clients/Acme.md': C });
    assert.equal(server.uploads.length, 0);
  });

  test('changed | removed and removed | text keep the edit: a whole-file rename here and an edit there leave the file at both paths', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Home.md': A });
    mac.folder.drop('Home.md');
    mac.folder.set('House.md', A);
    await server.storeAs('mac-b', 'Home.md', C);
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Home.md': C, 'House.md': A });
    assert.deepEqual(await server.paths(), { 'Home.md': C, 'House.md': A });
  });

  test('a project file two folders deep and .plaintask/order sync; notes.txt and files in other hidden folders do not', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, {
      name: 'mac-a',
      files: { 'Work/Clients/Acme.md': A, '.plaintask/order': 'Work/\n', 'notes.txt': 'call the bank', '.hidden/a.md': B, 'Work/.drafts/b.md': C },
    });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(await server.paths(), { '.plaintask/order': 'Work/\n', 'Work/Clients/Acme.md': A });
  });

  test('a pulled version this Mac uploaded becomes its base with no write, so a later edit goes up with no copy', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await server.storeAs('mac-a', 'Inbox.md', B);
    mac.folder.set('Inbox.md', C);
    const writes = mac.folder.writes.length;
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.writes.length, writes, 'the version this Mac uploaded was written over its file');
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': C });
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.equal(await server.versionOf('Inbox.md'), 3);
  });

  test('a notice that arrives twice writes the new version once', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await mac.start();
    await clock.advance(15000);
    const writes = mac.folder.writes.length;
    await server.storeAs('mac-b', 'Inbox.md', B);
    await clock.advance(1000);
    server.notify('mac-a');
    await clock.advance(1000);
    assert.equal(mac.folder.text('Inbox.md'), B);
    assert.equal(mac.folder.writes.length - writes, 1);
  });

  test('a pulled box with an absolute path is not written', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeBox('mac-b', { path: '/Users/test/evil.md', version: 1, text: A });
    await server.storeAs('mac-b', 'Tasks.md', B);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Tasks.md': B });
  });

  test('a pulled box whose path holds .. is not written', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeBox('mac-b', { path: '../evil.md', version: 1, text: A });
    await server.storeBox('mac-b', { path: 'Work/../../evil.md', version: 1, text: A });
    await server.storeAs('mac-b', 'Tasks.md', B);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Tasks.md': B });
  });

  test('a pulled box whose path holds a hidden part other than .plaintask/ is not written', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeBox('mac-b', { path: '.git/hooks.md', version: 1, text: A });
    await server.storeBox('mac-b', { path: 'Work/.hidden/a.md', version: 1, text: A });
    await server.storeAs('mac-b', 'Tasks.md', B);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Tasks.md': B });
  });

  test('a pulled box that fails its seal is not written', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeBox('mac-b', { path: 'Inbox.md', version: 1, box: 'AQcHBwcHBwcHBwcHB' + 'A'.repeat(64) });
    await server.storeAs('mac-b', 'Tasks.md', B);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Tasks.md': B });
  });

  test('a pulled box with a version older than one this Mac has seen is not written', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await server.storeAs('mac-b', 'Inbox.md', B);
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), B, 'precondition: version 2 did not reach this Mac');
    await server.storeBox('mac-b', { path: 'Inbox.md', version: 1, text: C });
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), B);
  });
});

test('five changes inside 5 seconds make one upload', async t => {
  const clock = fakeClock(t), server = memoryServer();
  const mac = await memoryMac(server, { name: 'mac-a' });
  await mac.start();
  await clock.advance(10000);
  assert.equal(server.uploads.length, 0, 'precondition: an empty folder uploaded something');

  await mac.edit('Inbox.md', '- [ ] One\n');
  await clock.advance(1000);
  await mac.edit('Inbox.md', '- [ ] One\n- [ ] Two\n');
  await clock.advance(1000);
  await mac.edit('Inbox.md', '- [ ] One\n- [ ] Two\n- [ ] Three\n');
  await clock.advance(1000);
  await mac.edit('Inbox.md', '- [ ] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n');
  await clock.advance(1900);
  await mac.edit('Inbox.md', '- [ ] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n- [ ] Five\n');
  assert.equal(server.uploads.length, 0, 'an upload went before the 5-second window closed');
  await clock.advance(100);
  assert.equal(server.uploads.length, 1, 'the window did not close at 5 s with one upload');
  assert.equal(await server.textOf('Inbox.md'), '- [ ] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n- [ ] Five\n');

  await clock.advance(100);
  await mac.edit('Inbox.md', '- [ ] Six\n');
  await clock.advance(4900);
  assert.equal(server.uploads.length, 1, 'the change at 5.1 s went up before its own window closed');
  await clock.advance(100);
  assert.equal(server.uploads.length, 2, 'the change at 5.1 s did not open a window of its own');
  assert.equal(await server.textOf('Inbox.md'), '- [ ] Six\n');
});

describe('the engine publishes the status each event leads to', () => {
  test('syncing while a window is open, then synced once it goes up', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(10000);
    await mac.edit('Inbox.md', A);
    assert.equal(mac.status()?.state, 'syncing');
    await clock.advance(10000);
    assert.equal(mac.status()?.state, 'synced');
  });

  test('synced after a round with nothing unsent and the socket open, on an empty first Mac', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(10000);
    assert.equal(mac.status()?.state, 'synced');
    assert.equal(server.socketsOf('mac-a'), 1);
  });

  test('offline after a network failure, with tries at 1, 2, 4 and up to 60 seconds apart, and one socket once it is back', async t => {
    const clock = fakeClock(t), server = memoryServer();
    server.offline();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(190000);
    assert.equal(mac.status()?.state, 'offline');
    const tries = server.attemptTimes();
    assert.deepEqual(tries.slice(1, 9).map((at, i) => at - tries[i]!), [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    server.online();
    await clock.advance(61000);
    assert.equal(mac.status()?.state, 'synced');
    assert.equal(server.socketsOf('mac-a'), 1);
  });

  test('an error that says the server has a problem after three 5xx answers in a row, then a try each minute', async t => {
    const clock = fakeClock(t), server = memoryServer();
    server.failWith(503);
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(140000);
    assert.equal(mac.status()?.state, 'error');
    assert.match(mac.status()!.message, /server/);
    const tries = server.attemptTimes();
    assert.equal(tries[3]! - tries[2]!, 60000);
    assert.equal(tries[4]! - tries[3]!, 60000);
    server.recover();
    await clock.advance(61000);
    assert.equal(mac.status()?.state, 'synced');
  });

  test('an error that names a skipped local file, while the other files still sync', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Good.md': A, 'Bad.md': B } });
    mac.folder.skip('Bad.md', 'not-utf8');
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.status()?.state, 'error');
    assert.match(mac.status()!.message, /Bad\.md/);
    assert.deepEqual(await server.paths(), { 'Good.md': A });
  });

  test('an error for a pulled box this Mac refused', async t => {
    const clock = fakeClock(t), server = memoryServer();
    await server.storeBox('mac-b', { path: '../evil.md', version: 1, text: A });
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.status()?.state, 'error');
    assert.notEqual(mac.status()!.message, '');
  });

  test('a folder that cannot be found is an error until it is back, then the engine syncs again', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Inbox.md': A } });
    await mac.start();
    await clock.advance(15000);
    mac.folder.gone = true;
    await clock.advance(6000);
    assert.equal(mac.status()?.state, 'error');
    assert.equal(mac.status()?.message, 'Your task folder cannot be found.');
    mac.folder.gone = false;
    await clock.advance(6000);
    assert.equal(mac.status()?.state, 'synced');
  });

  test('a .plaintask/format above 1 stops the engine with a newer-format error', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { '.plaintask/format': '2\n', 'Inbox.md': A } });
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.status()?.state, 'error');
    assert.equal(mac.status()?.message, 'This task folder uses a newer format. Update Plaintask to sync it.');
    assert.equal(server.uploads.length, 0);
  });

  test('a task folder other than the one signed in stops the engine and says how to sync it', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Inbox.md': A }, folder: '/Users/test/Tasks', taskFolder: '/Users/test/Other' });
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.status()?.state, 'error');
    assert.equal(mac.status()?.message, 'Pro sync syncs /Users/test/Tasks. To sync this folder, sign out of Pro sync in Settings, then sign in again.');
    assert.equal(server.uploads.length, 0);
  });

  test('the status is written again every 60 seconds', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(10000);
    const published = mac.statuses.length;
    await clock.advance(60000);
    assert.equal(mac.statuses.length, published + 1);
    assert.equal(mac.status()?.state, 'synced');
  });
});

describe('two devices that both changed one file end equal, with each lost change in a conflict copy classify reads', () => {
  test('the same task line edited on both: the server\'s line stays, and this Mac\'s text goes to a copy named after it', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const end = await offlineEdits(clock, server, { base: { 'Inbox.md': A }, a: { 'Inbox.md': C }, b: { 'Inbox.md': B }, first: 'b' });
    const expected = { ['Inbox (mac-a conflicted copy ' + DAY + ').md']: C, 'Inbox.md': B };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
    assert.deepEqual(classify(tree(end.a)).projects, [], 'classify read the copy as a project');
  });

  test('edits to different tasks made offline both stay, with no copy', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n' },
      a: { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy milk\n' },
      b: { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy oat milk\n' },
      first: 'b',
    });
    assert.deepEqual(end.a, { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy oat milk\n' });
    assert.deepEqual(end.b, end.a);
  });

  test('a copy of the server text is named after the Mac that uploaded it', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n', 'Trash.md': '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n' },
      a: { 'Inbox.md': '- [ ] Buy milk\n', 'Trash.md': '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^aaa111\n' },
      b: { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy milk\n' },
      first: 'b',
    });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: '- [ ] Call mom at 6\n- [ ] Buy milk\n',
      'Inbox.md': '- [ ] Buy milk\n',
      'Trash.md': '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^aaa111\n',
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
    assert.deepEqual(classify(tree(end.a)).projects, [], 'classify read the copy as a project');
  });

  test('a copy of the server text is named another Mac when the uploading Mac\'s name cannot be read', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const { a, b } = await twoMacs(clock, server, { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n' });
    await a.stop();
    await b.stop();
    a.folder.set('Inbox.md', '- [ ] Buy milk\n');
    a.folder.set('Trash.md', '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^aaa111\n');
    b.folder.set('Inbox.md', '- [ ] Call mom at 6\n- [ ] Buy milk\n');
    await b.start();
    await clock.advance(15000);
    server.forgetName('mac-b');
    await a.start();
    await clock.advance(30000);
    assert.equal(a.folder.text('Inbox (another Mac conflicted copy ' + DAY + ').md'), '- [ ] Call mom at 6\n- [ ] Buy milk\n');
    assert.equal(a.folder.text('Inbox.md'), '- [ ] Buy milk\n');
  });

  test('a second copy of one file on one day takes 2', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const end = await offlineEdits(clock, server, { base: { 'Inbox.md': A }, a: { 'Inbox.md': C }, b: { 'Inbox.md': B }, first: 'b' });
    const { a, b } = end.macs;
    await a.stop();
    await b.stop();
    a.folder.set('Inbox.md', '- [ ] Call mum today\n');
    b.folder.set('Inbox.md', '- [ ] Call mum tonight\n');
    await b.start();
    await clock.advance(15000);
    await a.start();
    await clock.advance(30000);
    const expected = {
      ['Inbox (mac-a conflicted copy ' + DAY + ' 2).md']: '- [ ] Call mum today\n',
      ['Inbox (mac-a conflicted copy ' + DAY + ').md']: C,
      'Inbox.md': '- [ ] Call mum tonight\n',
    };
    assert.deepEqual(a.folder.files(), expected);
    assert.deepEqual(b.folder.files(), expected);
  });

  test('a device name with characters a file name cannot hold gives - in the copy\'s name', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const end = await offlineEdits(clock, server, { base: { 'Inbox.md': A }, a: { 'Inbox.md': C }, b: { 'Inbox.md': B }, first: 'b', names: ['Ada:Mac/2', 'mac-b'] });
    assert.equal(end.a['Inbox (Ada-Mac-2 conflicted copy ' + DAY + ').md'], C);
  });

  test('an upload refused with 409 pulls, merges and goes up again sealed for the new version', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const base = { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n' };
    const a = await memoryMac(server, { name: 'mac-a', files: base });
    await a.start();
    await clock.advance(15000);
    const b = await memoryMac(server, { name: 'mac-b' });
    await b.start();
    await clock.advance(15000);
    server.mute('mac-a');
    await b.edit('Inbox.md', '- [ ] Call mom\n- [ ] Buy oat milk\n');
    await clock.advance(10000);
    assert.equal(await server.versionOf('Inbox.md'), 2, 'precondition: the other Mac\'s edit did not go up');
    await a.edit('Inbox.md', '- [ ] Call mom at 6\n- [ ] Buy milk\n');
    await clock.advance(10000);
    assert.equal(await server.versionOf('Inbox.md'), 3);
    assert.equal(await server.textOf('Inbox.md'), '- [ ] Call mom at 6\n- [ ] Buy oat milk\n');
  });

  test('three 409s in one round wait for the next round', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'Inbox.md': A } });
    await mac.start();
    await clock.advance(15000);
    server.refuseUploads(3);
    const calls = server.uploadCalls.length;
    await mac.edit('Inbox.md', C);
    await clock.advance(5000);
    assert.equal(server.uploadCalls.length - calls, 3, 'the round did not stop after three 409s');
    assert.equal(await server.textOf('Inbox.md'), A);
    await clock.advance(15000);
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.ok(server.uploadCalls.at(-1)!.at > server.uploadCalls.at(-2)!.at, 'the fourth try went in the same round');
  });
});

test('a settle write that fails ends the round with no upload, and the next round settles again', async t => {
  const clock = fakeClock(t), server = memoryServer();
  const base = { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n' };
  const end = await offlineEdits(clock, server, { base, a: {}, b: {}, first: 'b' });
  const { a, b } = end.macs;
  await a.stop();
  await b.stop();
  const aTrash = base['Trash.md'] + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^aaa111\n';
  a.folder.set('Inbox.md', '- [ ] Buy milk\n');
  a.folder.set('Trash.md', aTrash);
  b.folder.set('Inbox.md', '- [ ] Buy milk\n');
  b.folder.set('Tasks.md', '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n');
  await b.start();
  await clock.advance(15000);
  a.folder.failNextWrite('Trash.md');
  await a.start();
  assert.equal(a.folder.text('Trash (mac-a conflicted copy ' + DAY + ').md'), aTrash, 'precondition: the copy was not written before the list file');
  assert.equal(a.folder.text('Trash.md'), aTrash, 'precondition: the list file write did not fail');
  await clock.advance(30000);
  const expected = {
    'Inbox.md': '- [ ] Buy milk\n',
    'Tasks.md': '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n',
    ['Trash (mac-a conflicted copy ' + DAY + ' 2).md']: aTrash,
    ['Trash (mac-a conflicted copy ' + DAY + ').md']: aTrash,
    'Trash.md': base['Trash.md'],
  };
  assert.deepEqual(a.folder.files(), expected);
  assert.deepEqual(b.folder.files(), expected);
});

describe('a round keeps every local text when a write races, fails or crashes', () => {
  test('a file the CLI writes after the decision is skipped this round and synced the next', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n' });
    await server.storeAs('mac-b', 'Inbox.md', '- [ ] Call mom at 6\n- [ ] Buy milk\n');
    mac.folder.beforeNextLock(() => mac.folder.set('Inbox.md', '- [ ] Call mom\n- [ ] Buy oat milk\n'));
    await mac.start();
    assert.equal(mac.folder.text('Inbox.md'), '- [ ] Call mom\n- [ ] Buy oat milk\n', 'the round wrote over the CLI\'s text');
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), '- [ ] Call mom at 6\n- [ ] Buy oat milk\n');
    assert.equal(await server.textOf('Inbox.md'), '- [ ] Call mom at 6\n- [ ] Buy oat milk\n');
  });

  test('the server moved X between two unchanged files and the CLI wrote the file X left: X is in both lists after the round, and in one after the next', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n' });
    await server.storeAs('mac-b', 'Inbox.md', '- [ ] Buy milk\n');
    await server.storeAs('mac-b', 'Tasks.md', '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n');
    mac.folder.beforeNextLock(() => mac.folder.set('Inbox.md', '- [ ] Call mom\n- [ ] Buy milk\n- [ ] Pay rent\n'));
    await mac.start();
    assert.equal(mac.folder.text('Inbox.md'), '- [ ] Call mom\n- [ ] Buy milk\n- [ ] Pay rent\n');
    assert.equal(mac.folder.text('Tasks.md'), '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n');
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), '- [ ] Buy milk\n- [ ] Pay rent\n');
    assert.equal(mac.folder.text('Tasks.md'), '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n');
  });

  test('the server moved X and the CLI wrote the file X went to: after the next round X is in one list, and no text is lost', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n' });
    await server.storeAs('mac-b', 'Inbox.md', '- [ ] Buy milk\n');
    await server.storeAs('mac-b', 'Tasks.md', '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n');
    mac.folder.beforeNextLock(() => mac.folder.set('Tasks.md', '- [ ] Sort the shed\n- [ ] Pay rent\n'));
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), '- [ ] Buy milk\n');
    assert.equal(mac.folder.text('Tasks.md'), '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n- [ ] Pay rent\n');
  });

  test('a write that fails keeps its base, and the next round tries again', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await server.storeAs('mac-b', 'Inbox.md', B);
    mac.folder.failNextWrite('Inbox.md');
    await mac.start();
    assert.equal(mac.folder.text('Inbox.md'), A, 'precondition: the write did not fail');
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), B);
    assert.equal(await server.versionOf('Inbox.md'), 2, 'the old text went up over the server\'s');
  });

  test('a crash during a pull writes nothing, and the next start pulls from the saved sequence number', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await server.storeAs('mac-b', 'Inbox.md', B);
    server.failNextPull();
    await mac.start();
    await mac.stop();
    assert.equal(mac.folder.text('Inbox.md'), A);
    await mac.start();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), B);
  });

  test('a crash after the server stores an upload and before state.json is saved makes that version the base, so a later edit goes up with no copy', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await mac.start();
    await clock.advance(15000);
    mac.store.failWrites(true);
    await mac.edit('Inbox.md', B);
    await clock.advance(15000);
    assert.equal(await server.versionOf('Inbox.md'), 2, 'precondition: the edit did not go up');
    await mac.stop();
    mac.store.failWrites(false);
    mac.folder.set('Inbox.md', C);
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Inbox.md': C });
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.equal(await server.versionOf('Inbox.md'), 3);
  });
});

describe('a large folder syncs in pages and parts', () => {
  test('the engine reads every page of a pull before it writes any file', async t => {
    const clock = fakeClock(t), server = memoryServer({ pageBytes: 1 });
    await server.storeAs('mac-b', 'Inbox.md', A);
    await server.storeAs('mac-b', 'Tasks.md', B);
    await server.storeAs('mac-b', 'Home.md', C);
    const mac = await memoryMac(server, { name: 'mac-a' });
    const writesAtEachPage: number[] = [];
    server.onPull(() => { writesAtEachPage.push(mac.folder.writes.length); });
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.folder.files(), { 'Home.md': C, 'Inbox.md': A, 'Tasks.md': B });
    assert.deepEqual(writesAtEachPage.slice(0, 3), [0, 0, 0]);
  });

  test('a set over 8 MiB goes up as several uploads of at most 8 MiB each', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const big = (title: string) => '- [ ] ' + title + '\n  ' + 'x'.repeat(3 * 1024 * 1024) + '\n';
    const mac = await memoryMac(server, { name: 'mac-a', files: { 'One.md': big('One'), 'Two.md': big('Two'), 'Three.md': big('Three') } });
    await mac.start();
    await clock.advance(15000);
    assert.equal(server.fileCount(), 3);
    assert.ok(server.uploads.length >= 2, 'one upload carried ' + server.uploads[0]?.bytes + ' bytes');
    assert.ok(server.uploads.every(upload => upload.bytes <= 8 * 1024 * 1024), 'an upload was over 8 MiB: ' + server.uploads.map(upload => upload.bytes).join(', '));
  });

  test('10,000 files sync, and the 10,001st stops the engine with an error status', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const files = Object.fromEntries(Array.from({ length: 10000 }, (_, i) => ['Projects/P' + i + '.md', '- [ ] Task ' + i + '\n']));
    const mac = await memoryMac(server, { name: 'mac-a', files });
    await mac.start();
    await clock.advance(15000);
    assert.equal(server.fileCount(), 10000);
    await mac.edit('Projects/P10000.md', '- [ ] One too many\n');
    await clock.advance(15000);
    assert.equal(mac.status()?.state, 'error');
    assert.equal(server.fileCount(), 10000);
  });
});

describe('the engine publishes the status each event leads to', () => {
  test('a 401 signed_out stops the engine and signs this Mac out with the reason revoked', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(10000);
    server.revoke('mac-a');
    await clock.advance(15000);
    assert.deepEqual(mac.signOuts, ['revoked']);
    const requests = server.requests.length;
    await mac.edit('Inbox.md', A);
    await clock.advance(120000);
    assert.equal(server.requests.length, requests, 'the engine kept calling the server after its token was revoked');
    assert.deepEqual(mac.signOuts, ['revoked']);
  });

  test('a Mac signed out while it was not running signs itself out when it starts, though its socket only fails to open', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await memoryMac(server, { name: 'mac-a' });
    await mac.start();
    await clock.advance(10000);
    await mac.stop();
    server.revoke('mac-a');
    await mac.start();
    await clock.advance(15000);
    assert.deepEqual(mac.signOuts, ['revoked']);
    assert.notEqual(mac.status()?.state, 'offline', 'a signed-out Mac said it was offline');
  });
});

test('a signed_out message on the notice socket closes it and reports 4401 at once, and once', async () => {
  type Listener = (event: { readonly code?: number; readonly data?: unknown }) => void;
  const sockets: { emit(type: string, event?: { readonly code?: number; readonly data?: unknown }): void; closes: number }[] = [];
  class StubSocket {
    readonly listeners = new Map<string, Listener[]>();
    closes = 0;
    constructor() { sockets.push(this); }
    addEventListener(type: string, listener: Listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
    close() { this.closes += 1; }
    emit(type: string, event = {}) { for (const listener of this.listeners.get(type) ?? []) listener(event); }
  }
  const server = syncServer('https://sync.test', { fetch: () => Promise.reject(new Error('no request expected')), WebSocket: StubSocket as unknown as SocketMaker });
  const seqs: number[] = [], codes: number[] = [];
  const opening = server.notices('pt1.cus_a.secret', seq => { seqs.push(seq); }, code => { codes.push(code); });
  sockets[0]!.emit('open');
  await opening;

  sockets[0]!.emit('message', { data: JSON.stringify({ error: 'signed_out', message: 'This Mac is signed out of Pro sync.' }) });
  assert.deepEqual(codes, [4401], 'the signed_out message did not report 4401 before the socket closed');
  assert.equal(sockets[0]!.closes, 1, 'the signed_out message left the socket open');
  sockets[0]!.emit('close', { code: 4401 });
  assert.deepEqual(codes, [4401], 'the close after the signed_out message was reported again');
  assert.deepEqual(seqs, []);
});

describe('a round and a scan act only while their engine runs, one at a time', () => {
  test('an engine stopped during a round, as picking another task folder stops it, uploads, writes and says nothing more', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const files = { 'Inbox.md': A, 'Tasks.md': '- [ ] Sort the shed\n' };
    const mac = await syncedMac(clock, server, files);
    await mac.start();
    await clock.advance(15000);
    const uploads = server.uploads.length, statuses = mac.statuses.length;
    const other = { 'Notes.md': '- [ ] In the other folder\n' };
    let picked = false;
    server.onPull(() => {
      if (picked) return;
      picked = true;
      void mac.stop();
      for (const path of Object.keys(mac.folder.files())) mac.folder.drop(path);
      for (const [path, text] of Object.entries(other)) mac.folder.set(path, text);
    });
    await mac.edit('Inbox.md', B);
    await clock.advance(15000);
    assert.ok(picked, 'precondition: no round pulled after the edit');
    assert.equal(server.uploads.length, uploads, 'the stopped round uploaded the other folder\'s files');
    assert.deepEqual(await server.paths(), files);
    assert.deepEqual(mac.folder.files(), other, 'the stopped round wrote to the other folder');
    assert.equal(mac.statuses.length, statuses + 1, 'the stopped round published a status after the window opened');
  });

  test('a scan whose read answers after a round wrote that file keeps the round\'s version, so the next edit goes up', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const mac = await syncedMac(clock, server, { 'Inbox.md': A });
    await mac.start();
    await clock.advance(15000);
    const release = mac.folder.holdNextRead('Inbox.md');
    await mac.edit('Inbox.md', A);
    await server.storeAs('mac-b', 'Inbox.md', B);
    await clock.advance(1000);
    release();
    await clock.advance(15000);
    assert.equal(mac.folder.text('Inbox.md'), B);
    await mac.edit('Inbox.md', C);
    await clock.advance(15000);
    assert.equal(await server.textOf('Inbox.md'), C);
    assert.equal(await server.versionOf('Inbox.md'), 3);
    assert.equal(server.uploadCalls.length, server.uploads.length, 'an upload went up on an old base and was refused');
    assert.equal(mac.status()?.state, 'synced');
  });
});

test('an edit undone before its upload window closes ends synced, with no upload', async t => {
  const clock = fakeClock(t), server = memoryServer();
  const mac = await syncedMac(clock, server, { 'Inbox.md': A });
  await mac.start();
  await clock.advance(15000);
  const uploads = server.uploads.length;
  await mac.edit('Inbox.md', B);
  assert.equal(mac.status()?.state, 'syncing');
  await clock.advance(1000);
  await mac.edit('Inbox.md', A);
  await clock.advance(120000);
  assert.equal(server.uploads.length, uploads);
  assert.equal(mac.status()?.state, 'synced');
});

describe('a file Pro sync leaves out is named in the status and never removed or written on either Mac', () => {
  test('a folder that becomes a symbolic link: its files stay on the other Mac, edits to them wait, and the other files sync', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const { a, b } = await twoMacs(clock, server, { 'Inbox.md': A, 'Work/Plan.md': '- [ ] Draft the plan\n' });
    b.folder.link('Work');
    await b.edit('Inbox.md', B);
    await clock.advance(15000);
    assert.equal(b.status()?.state, 'error');
    assert.match(b.status()!.message, /^Work is a symbolic link/);
    await a.edit('Work/Plan.md', '- [ ] Send the plan\n');
    await clock.advance(15000);
    assert.deepEqual(a.folder.files(), { 'Inbox.md': B, 'Work/Plan.md': '- [ ] Send the plan\n' });
    assert.equal(b.folder.text('Work/Plan.md'), '- [ ] Draft the plan\n', 'a write went through the link');
    assert.equal(b.status()?.state, 'error');
    b.folder.unlink('Work');
    await a.edit('Inbox.md', C);
    await clock.advance(15000);
    assert.deepEqual(b.folder.files(), a.folder.files());
    assert.equal(b.status()?.state, 'synced');
  });

  test('a folder that becomes a dangling symbolic link: no removal goes up, and the status names it', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const { a, b } = await twoMacs(clock, server, { 'Inbox.md': A, 'Work/Plan.md': '- [ ] Draft the plan\n' });
    b.folder.drop('Work/Plan.md');
    b.folder.link('Work');
    await b.edit('Inbox.md', B);
    await clock.advance(15000);
    assert.equal(b.status()?.state, 'error');
    assert.match(b.status()!.message, /^Work is a symbolic link/);
    assert.equal(await server.textOf('Work/Plan.md'), '- [ ] Draft the plan\n', 'a removal went up');
    assert.deepEqual(a.folder.files(), { 'Inbox.md': B, 'Work/Plan.md': '- [ ] Draft the plan\n' });
  });

  test('a file that becomes too large stays on the other Mac', async t => {
    const clock = fakeClock(t), server = memoryServer();
    const { a, b } = await twoMacs(clock, server, { 'Inbox.md': A, 'Log.md': '- [ ] Read the log\n' });
    b.folder.skip('Log.md', 'too-large');
    await b.edit('Inbox.md', B);
    await clock.advance(15000);
    assert.match(b.status()!.message, /^Log\.md is larger than 4 MB/);
    assert.deepEqual(a.folder.files(), { 'Inbox.md': B, 'Log.md': '- [ ] Read the log\n' });
  });
});
