import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { classify, type TreeEntry } from '../packages/core/src/catalog.ts';
import { DAY, fakeClock, memoryMac, memoryServer, offlineEdits, twoMacs } from './sync-memory.ts';

process.env.TZ = 'UTC';

const A = '- [ ] Call mom\n';
const B = '- [ ] Call mum\n';
const C = '- [ ] Call mom at 6\n';

const tree = (files: Record<string, string>): TreeEntry[] =>
  Object.entries(files).map(([path, text]) => ({ path, kind: 'file', text }));

describe('two devices that both changed one file end equal, with each lost change in a conflict copy classify reads', () => {
  test("the same task line edited on both: the server's line stays, and this Mac's text goes to a copy named after it", async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': A },
      a: { 'Inbox.md': C },
      b: { 'Inbox.md': B },
      first: 'b',
    });
    const expected = { ['Inbox (mac-a conflicted copy ' + DAY + ').md']: C, 'Inbox.md': B };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
    assert.deepEqual(classify(tree(end.a)).projects, [], 'classify read the copy as a project');
  });

  test('edits to different tasks made offline both stay, with no copy', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n' },
      a: { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy milk\n' },
      b: { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy oat milk\n' },
      first: 'b',
    });
    assert.deepEqual(end.a, { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy oat milk\n' });
    assert.deepEqual(end.b, end.a);
  });

  test('a copy of the server text is named after the Mac that uploaded it', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: {
        'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n',
        'Trash.md': '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n',
      },
      a: {
        'Inbox.md': '- [ ] Buy milk\n',
        'Trash.md':
          '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n- [ ] Call mom from:Inbox.md deleted:' +
          DAY +
          ' ^aaa111\n',
      },
      b: { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy milk\n' },
      first: 'b',
    });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: '- [ ] Call mom at 6\n- [ ] Buy milk\n',
      'Inbox.md': '- [ ] Buy milk\n',
      'Trash.md':
        '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n- [ ] Call mom from:Inbox.md deleted:' +
        DAY +
        ' ^aaa111\n',
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
    assert.deepEqual(classify(tree(end.a)).projects, [], 'classify read the copy as a project');
  });

  test('an unreadable device name falls back to another device', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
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
    assert.equal(
      a.folder.text('Inbox (another device conflicted copy ' + DAY + ').md'),
      '- [ ] Call mom at 6\n- [ ] Buy milk\n',
    );
    assert.equal(a.folder.text('Inbox.md'), '- [ ] Buy milk\n');
  });

  test('a second copy of one file on one day takes 2', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': A },
      a: { 'Inbox.md': C },
      b: { 'Inbox.md': B },
      first: 'b',
    });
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

  test("a device name with characters a file name cannot hold gives - in the copy's name", async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
    const end = await offlineEdits(clock, server, {
      base: { 'Inbox.md': A },
      a: { 'Inbox.md': C },
      b: { 'Inbox.md': B },
      first: 'b',
      names: ['Ada:Mac/2', 'mac-b'],
    });
    assert.equal(end.a['Inbox (Ada-Mac-2 conflicted copy ' + DAY + ').md'], C);
  });

  test('an upload refused with 409 pulls, merges and goes up again sealed for the new version', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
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
    assert.equal(await server.versionOf('Inbox.md'), 2, "precondition: the other Mac's edit did not go up");
    await a.edit('Inbox.md', '- [ ] Call mom at 6\n- [ ] Buy milk\n');
    await clock.advance(10000);
    assert.equal(await server.versionOf('Inbox.md'), 3);
    assert.equal(await server.textOf('Inbox.md'), '- [ ] Call mom at 6\n- [ ] Buy oat milk\n');
  });

  test('three 409s in one round wait for the next round', async (t) => {
    const clock = fakeClock(t),
      server = memoryServer();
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
