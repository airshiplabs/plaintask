// sync-merge.test.ts - the three-way merge of one file both devices changed, and tasks both devices moved.
//   node --experimental-strip-types --test tests/sync-merge.test.ts
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LEASE_MS } from '../packages/core/src/claim.ts';
import { mergeFile as mergeFileNow } from '../packages/core/src/merge.ts';
import { mergeSyncFile } from '../packages/core/src/sync-merge.ts';
import { DAY, fakeClock, memoryServer, offlineEdits } from './sync-memory.ts';

process.env.TZ = 'UTC';

type MergeFile = (local: string, remote: string, nowMs: number, base: string | undefined, trashed: boolean) => { readonly text: string; readonly lost: { readonly local: boolean; readonly remote: boolean } };
const mergeFile = mergeFileNow as unknown as MergeFile;

const NOW = 1_700_000_000_000;
const LIVE = NOW + LEASE_MS;
const LATER = NOW + 1_000;

describe('merging one file both devices changed gives the table\'s result and conflict copy', () => {
  test('a task only this Mac added goes to the end of the server\'s file, with the lines under it', () => {
    const merged = mergeFile('- [ ] Call mum\n', '- [ ] Water plants\n  - [ ] fern\n- [ ] Call mom\n', NOW, '- [ ] Call mom\n', false);
    assert.equal(merged.text, '- [ ] Call mum\n- [ ] Water plants\n  - [ ] fern\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('a task only the server added stays where the server has it', () => {
    const merged = mergeFile('- [ ] Pay rent\n- [ ] Call mom\n', '- [ ] Call mom at 6\n', NOW, '- [ ] Call mom\n', false);
    assert.equal(merged.text, '- [ ] Pay rent\n- [ ] Call mom at 6\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('two captures with one title make one task, with no copy', () => {
    const merged = mergeFile('- [ ] Call mom\n- [ ] Buy bread\n', '- [ ] Call mom\n- [ ] Buy bread\n', NOW, '- [ ] Call mom\n', false);
    assert.equal(merged.text, '- [ ] Call mom\n- [ ] Buy bread\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('a task both added with a part that differs keeps the server\'s, and this Mac\'s text goes to a copy', () => {
    const merged = mergeFile('- [ ] Call mom\n- [ ] Buy bread\n', '- [ ] Call mom\n- [ ] Buy bread\n  - [ ] rye\n', NOW, '- [ ] Call mom\n', false);
    assert.equal(merged.text, '- [ ] Call mom\n- [ ] Buy bread\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('a task both changed takes each part from the side that changed it: a completion here and a note edit there both survive', () => {
    const merged = mergeFile(
      '- [ ] Call mom\n  ask about Sunday lunch\n',
      '- [x] Call mom done:2026-12-10\n  ask about Sunday\n',
      NOW, '- [ ] Call mom\n  ask about Sunday\n', false,
    );
    assert.equal(merged.text, '- [x] Call mom done:2026-12-10\n  ask about Sunday lunch\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('one part both changed differently keeps the server\'s, and this Mac\'s text goes to a copy', () => {
    const merged = mergeFile('- [ ] Call mum\n', '- [ ] Call mom today\n', NOW, '- [ ] Call mom\n', false);
    assert.equal(merged.text, '- [ ] Call mum\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('a task the server deleted is gone, and this Mac\'s edit of it goes to a copy', () => {
    const merged = mergeFile('- [ ] Buy milk\n', '- [ ] Call mom at 6\n- [ ] Buy milk\n', NOW, '- [ ] Call mom\n- [ ] Buy milk\n', false);
    assert.equal(merged.text, '- [ ] Buy milk\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('a task this Mac deleted is gone, and the server\'s edit of it goes to a copy', () => {
    const merged = mergeFile('- [ ] Call mom at 6\n- [ ] Buy milk\n', '- [ ] Buy milk\n', NOW, '- [ ] Call mom\n- [ ] Buy milk\n', false);
    assert.equal(merged.text, '- [ ] Buy milk\n');
    assert.deepEqual(merged.lost, { local: true, remote: false });
  });

  test('a task both deleted is gone, with no copy', () => {
    const merged = mergeFile('- [ ] Buy milk\n- [ ] Pay rent\n', '- [ ] Buy milk\n', NOW, '- [ ] Call mom\n- [ ] Buy milk\n', false);
    assert.equal(merged.text, '- [ ] Buy milk\n- [ ] Pay rent\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('a claim here, which adds an id, and a rename there both survive', () => {
    const claimed = '- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + ' ^a1b2c3\n';
    const merged = mergeFile('- [ ] Call the plumber\n', claimed, NOW, '- [ ] Call the tiler\n', false);
    assert.equal(merged.text, '- [ ] Call the plumber claimed:ada@' + NOW + '.0/' + LIVE + ' ^a1b2c3\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('a rename here and a claim there, which adds an id, both survive', () => {
    const claimed = '- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + ' ^a1b2c3\n';
    const merged = mergeFile(claimed, '- [ ] Call the plumber\n', NOW, '- [ ] Call the tiler\n', false);
    assert.equal(merged.text, '- [ ] Call the plumber claimed:ada@' + NOW + '.0/' + LIVE + ' ^a1b2c3\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('the earlier claim stamp wins, and a claim makes no copy', () => {
    const merged = mergeFile(
      '- [ ] Call the tiler claimed:bee@' + LATER + '.0/' + LIVE + ' ^t1t1t1\n',
      '- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + ' ^t1t1t1\n',
      NOW, '- [ ] Call the tiler ^t1t1t1\n', false,
    );
    assert.equal(merged.text, '- [ ] Call the tiler claimed:ada@' + NOW + '.0/' + LIVE + ' ^t1t1t1\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('a heading added on this Mac during a concurrent edit makes a copy, and the server\'s lines stay', () => {
    const merged = mergeFile('# Inbox\n\n- [ ] Call mum\n', '# Inbox\n\n## Calls\n- [ ] Call mom\n', NOW, '# Inbox\n\n- [ ] Call mom\n', false);
    assert.equal(merged.text, '# Inbox\n\n- [ ] Call mum\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('with no base, two unrelated tasks on each side of Inbox.md all stay, with no copy', () => {
    const merged = mergeFile('- [ ] Pay rent\n- [ ] Book flights\n', '- [ ] Call mom\n- [ ] Buy milk\n', NOW, undefined, false);
    assert.equal(merged.text, '- [ ] Pay rent\n- [ ] Book flights\n- [ ] Call mom\n- [ ] Buy milk\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('with no base, two unrelated tasks on each side of Trash.md all stay, with no copy', () => {
    const merged = mergeFile(
      '- [ ] Pay rent from:Tasks.md deleted:2026-12-08 ^p1p1p1\n- [ ] Book flights from:Tasks.md deleted:2026-12-08 ^q1q1q1\n',
      '- [ ] Call mom from:Inbox.md deleted:2026-12-09 ^r1r1r1\n- [ ] Buy milk from:Inbox.md deleted:2026-12-09 ^s1s1s1\n',
      NOW, undefined, true,
    );
    assert.equal(merged.text,
      '- [ ] Pay rent from:Tasks.md deleted:2026-12-08 ^p1p1p1\n- [ ] Book flights from:Tasks.md deleted:2026-12-08 ^q1q1q1\n' +
      '- [ ] Call mom from:Inbox.md deleted:2026-12-09 ^r1r1r1\n- [ ] Buy milk from:Inbox.md deleted:2026-12-09 ^s1s1s1\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('with no base, two unrelated tasks on each side of a project file all stay, with no copy', () => {
    const merged = mergeFile('---\ntitle: Home\n---\n- [ ] Fix the gate\n- [ ] Paint the fence\n', '---\ntitle: Home\n---\n- [ ] Mow the lawn\n- [ ] Clean the gutters\n', NOW, undefined, false);
    assert.equal(merged.text, '---\ntitle: Home\n---\n- [ ] Fix the gate\n- [ ] Paint the fence\n- [ ] Mow the lawn\n- [ ] Clean the gutters\n');
    assert.deepEqual(merged.lost, { local: false, remote: false });
  });

  test('with no base, a task on both sides with a part that differs keeps the server\'s, and this Mac\'s text goes to a copy', () => {
    const merged = mergeFile('- [ ] Call mom\n', '- [ ] Call mom\n  at 6\n', NOW, undefined, false);
    assert.equal(merged.text, '- [ ] Call mom\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('an add and a removal on this Mac that are not a move read as a rename, so the server\'s edit of the removed task stays and this Mac\'s text goes to a copy', () => {
    const merged = mergeFile('- [ ] Call mom\n- [ ] Buy oat milk\n', '- [ ] Call mom\n- [ ] Pay rent\n', NOW, '- [ ] Call mom\n- [ ] Buy milk\n', false);
    assert.equal(merged.text, '- [ ] Call mom\n- [ ] Buy oat milk\n');
    assert.deepEqual(merged.lost, { local: false, remote: true });
  });

  test('.plaintask/format keeps the higher number, whichever side has it', () => {
    assert.equal(mergeSyncFile('.plaintask/format', '1\n', '2\n', '1\n', NOW).text, '2\n');
    assert.equal(mergeSyncFile('.plaintask/format', '1\n', '1\n', '2\n', NOW).text, '2\n');
  });

  test('.plaintask/order keeps this Mac\'s lines, drops the lines the server removed and adds the lines it added', () => {
    const merged = mergeSyncFile('.plaintask/order', 'Work/\nHome.md\n', 'Work/\nHome.md\nGarden.md\n', 'Work/\nErrands.md\n', NOW);
    assert.equal(merged.text, 'Work/\nGarden.md\nErrands.md\n');
  });
});
