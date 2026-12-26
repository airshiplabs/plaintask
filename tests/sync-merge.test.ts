// sync-merge.test.ts - the three-way merge of one file both devices changed, and tasks both devices moved.
//   node --experimental-strip-types --test tests/sync-merge.test.ts
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LEASE_MS } from '../packages/core/src/claim.ts';
import { mergeFile as mergeFileNow } from '../packages/core/src/merge.ts';
import { conflictCopyName, mergeSyncFile } from '../packages/core/src/sync-merge.ts';
import { DAY, fakeClock, memoryServer, offlineEdits } from './sync-memory.ts';

process.env.TZ = 'UTC';

type MergeFile = (local: string, remote: string, nowMs: number, base: string | undefined, trashed: boolean) => { readonly text: string; readonly lost: { readonly local: boolean; readonly remote: boolean } };
const mergeFile = mergeFileNow as unknown as MergeFile;

test('merging keeps claim-like title words and quoted Trash paths', () => {
  for (const [line, trashed] of [
    ['- [ ] Keep claimed:ada@1.0/2oops ^abc123\n', false],
    ['- [ ] Keep claimed:ada@1.0/9007199254740993 ^abc123\n', false],
    ['- [ ] Keep from:"Work claimed:ada@1.0/2 project.md" ^abc123\n', true],
  ] as const) {
    const merged = mergeFile(line, line, NOW, line, trashed);
    assert.equal(merged.text, line);
    assert.deepEqual(merged.lost, { local: false, remote: false });
  }
});

test('merging a quoted or tab-separated claim keeps one claim and one id', () => {
  const claim = 'ada@' + NOW + '.0/' + LIVE;
  const expected = '- [ ] Call claimed:' + claim + ' ^abc123\n';
  for (const line of [
    '- [ ] Call claimed:"' + claim + '" ^abc123\n',
    '- [ ] Call\tclaimed:' + claim + '\t^abc123\n',
    '- [ ] Call claimed:' + claim + ' ^abc123  \n',
  ]) {
    const merged = mergeFile(line, line, NOW, line, false);
    assert.equal(merged.text, expected);
    assert.equal(mergeFile(merged.text, merged.text, NOW, merged.text, false).text, expected);
    assert.deepEqual(merged.lost, { local: false, remote: false });
  }
});

test('merging keeps a second claim token as title text', () => {
  const first = 'ada@' + NOW + '.0/' + (NOW + 1000);
  const second = 'bee@' + (NOW + 1) + '.0/' + LIVE;
  const line = '- [ ] Call claimed:' + first + ' claimed:' + second + ' ^abc123\n';
  assert.equal(mergeFile(line, line, NOW, line, false).text, line);
  assert.equal(mergeFile(line, line, NOW + 1000, line, false).text, line);
});

test('an expired claim does not turn a title word into an id', () => {
  const line = '- [ ] Keep ^abc123 claimed:ada@1.0/2\n';
  assert.equal(mergeFile(line, line, NOW, line, false).text, line);
});

test('an expired title-protecting claim is selected in a fixed order', () => {
  const first = '- [ ] Keep ^w claimed:ada@1.0/2\n';
  const second = '- [ ] Keep ^w claimed:ada@1.0/3\n';
  for (const [local, remote] of [[first, second], [second, first]] as const) {
    assert.deepEqual(mergeFile(local, remote, NOW, first, false), {
      text: first, lost: { local: false, remote: false },
    });
  }
});

test('a claim after the matched task id keeps a concurrent rename without a conflict copy', () => {
  const claim = 'ada@' + NOW + '.0/' + LIVE;
  const base = '- [ ] Call ^abc123\n';
  const claimed = '- [ ] Call ^abc123 claimed:' + claim + '\n';
  const renamed = '- [ ] Call Bob ^abc123\n';
  for (const [local, remote] of [[claimed, renamed], [renamed, claimed]] as const) {
    assert.deepEqual(mergeFile(local, remote, NOW, base, false), {
      text: '- [ ] Call Bob claimed:' + claim + ' ^abc123\n', lost: { local: false, remote: false },
    });
  }
});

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

test('a note merged into a task keeps its own line when the server copy has no final line ending', () => {
  const cases = [
    {
      base: '- [ ] Call mom\n- [ ] Buy milk', mine: '- [ ] Call mom\n- [ ] Buy milk\n  oat, not dairy', server: '- [ ] Pay rent\n- [ ] Call mom\n- [ ] Buy milk',
      text: '- [ ] Pay rent\n- [ ] Call mom\n- [ ] Buy milk\n  oat, not dairy',
    },
    {
      base: '- [ ] Buy milk', mine: '- [ ] Buy milk\n  oat, not dairy', server: '- [ ] Buy milk\n- [ ] Pay rent',
      text: '- [ ] Buy milk\n  oat, not dairy\n- [ ] Pay rent',
    },
  ];
  for (const { base, mine, server, text } of cases) {
    const merged = mergeSyncFile('Inbox.md', base, mine, server, NOW);
    assert.equal(merged.text, text);
    assert.deepEqual(merged.lost, { mine: false, server: false });
  }
});

const OLD_TRASH = '- [ ] Old shoes from:Tasks.md deleted:2026-12-01 ^old111\n';
const BASE = { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
const BASE_WITH_ID = { 'Inbox.md': '- [ ] Call mom ^x1y2z3\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
const BASE_WITH_PROJECT = { ...BASE, 'Home.md': '- [ ] Fix the gate\n' };

const X_DELETED_BY_A = { 'Inbox.md': '- [ ] Buy milk\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^aaa111\n' };
const X_DELETED_BY_B = { 'Inbox.md': '- [ ] Buy milk\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^bbb222\n' };
const X_DELETED_BY_A_A_DAY_EARLIER = { 'Inbox.md': '- [ ] Buy milk\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:2026-12-09 ^aaa111\n' };
const X_PLANNED_BY_A = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^aaa111\n' };
const X_PLANNED_BY_B = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^bbb222\n' };
const X_WITH_ID_DELETED = { 'Inbox.md': '- [ ] Buy milk\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^x1y2z3\n' };
const X_WITH_ID_PLANNED = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^x1y2z3\n' };
const X_MOVED_HOME_BY_A = { 'Inbox.md': '- [ ] Buy milk\n', 'Home.md': '- [ ] Fix the gate\n- [ ] Call mom ^aaa111\n' };
const X_MOVED_HOME_BY_B = { 'Inbox.md': '- [ ] Buy milk\n', 'Home.md': '- [ ] Fix the gate\n- [ ] Call mom ^bbb222\n' };
const X_PLANNED_AND_W_CAPTURED_BY_A = { 'Inbox.md': '- [ ] Buy milk\n- [ ] Water plants\n', 'Tasks.md': '- [ ] Sort the shed\n- [ ] Call mom when:' + DAY + ' ^aaa111\n' };
const Y_EDITED = { 'Inbox.md': '- [ ] Call mom\n- [ ] Buy oat milk\n' };
const X_EDITED = { 'Inbox.md': '- [ ] Call mom at 6\n- [ ] Buy milk\n' };
const X_PLANNED_THEN_UNDONE = { 'Inbox.md': '- [ ] Call mom ^aaa111\n- [ ] Buy milk\n' };

describe('settleMoves leaves each task moved on two devices in one place, in both upload orders', () => {
  test('a delete of X against an edit of Y, mac-a uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: Y_EDITED, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy oat milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a delete of X against an edit of Y, mac-b uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: Y_EDITED, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy oat milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a plan of X against an edit of Y, mac-a uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: Y_EDITED, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy oat milk\n', 'Tasks.md': X_PLANNED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a plan of X against an edit of Y, mac-b uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: Y_EDITED, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy oat milk\n', 'Tasks.md': X_PLANNED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a delete of X against an edit of X, mac-a uploading first: X is only in Trash.md, and the copy is named after the editing Mac', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_EDITED, first: 'a' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a delete of X against an edit of X, mac-b uploading first: X is only in Trash.md, and the copy is named after the editing Mac', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_EDITED, first: 'b' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a move of X against an edit of X, mac-a uploading first: X is only in Tasks.md, and the copy is named after the editing Mac', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: X_EDITED, first: 'a' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_PLANNED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH,
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a move of X against an edit of X, mac-b uploading first: X is only in Tasks.md, and the copy is named after the editing Mac', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: X_EDITED, first: 'b' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_PLANNED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH,
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a plan of X and a capture of W against an edit of X, mac-a uploading first: each task shows once', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_AND_W_CAPTURED_BY_A, b: X_EDITED, first: 'a' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n- [ ] Water plants\n', 'Tasks.md': X_PLANNED_AND_W_CAPTURED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH,
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a plan of X and a capture of W against an edit of X, mac-b uploading first: each task shows once', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_AND_W_CAPTURED_BY_A, b: X_EDITED, first: 'b' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: X_EDITED['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n- [ ] Water plants\n', 'Tasks.md': X_PLANNED_AND_W_CAPTURED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH,
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both plan X, which has no id, mac-a uploading first: X is once in Tasks.md with the first id, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: X_PLANNED_BY_B, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_PLANNED_BY_A['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both plan X, which has no id, mac-b uploading first: X is once in Tasks.md with the first id, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_BY_A, b: X_PLANNED_BY_B, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_PLANNED_BY_B['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X on one day, mac-a uploading first: X is once in Trash.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_DELETED_BY_B, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X on one day, mac-b uploading first: X is once in Trash.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_DELETED_BY_B, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_B['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X on two days, mac-a uploading first: the first deleted date stays, and mac-b\'s Trash.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A_A_DAY_EARLIER, b: X_DELETED_BY_B, first: 'a' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A_A_DAY_EARLIER['Trash.md'],
      ['Trash (mac-b conflicted copy ' + DAY + ').md']: X_DELETED_BY_B['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X on two days, mac-b uploading first: the first deleted date stays, and mac-a\'s Trash.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A_A_DAY_EARLIER, b: X_DELETED_BY_B, first: 'b' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_B['Trash.md'],
      ['Trash (mac-a conflicted copy ' + DAY + ').md']: X_DELETED_BY_A_A_DAY_EARLIER['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X and the other plans it, mac-a uploading first: X stays in Trash.md, and mac-b\'s Tasks.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_PLANNED_BY_B, first: 'a' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'],
      ['Tasks (mac-b conflicted copy ' + DAY + ').md']: X_PLANNED_BY_B['Tasks.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X and the other plans it, mac-b uploading first: X stays in Tasks.md, and mac-a\'s Trash.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_DELETED_BY_A, b: X_PLANNED_BY_B, first: 'b' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_PLANNED_BY_B['Tasks.md'], 'Trash.md': OLD_TRASH,
      ['Trash (mac-a conflicted copy ' + DAY + ').md']: X_DELETED_BY_A['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both plan X, which has an id in the base, mac-a uploading first: X is once in Tasks.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_PLANNED, b: X_WITH_ID_PLANNED, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_WITH_ID_PLANNED['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both plan X, which has an id in the base, mac-b uploading first: X is once in Tasks.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_PLANNED, b: X_WITH_ID_PLANNED, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_WITH_ID_PLANNED['Tasks.md'], 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X, which has an id in the base, on one day, mac-a uploading first: X is once in Trash.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_DELETED, b: X_WITH_ID_DELETED, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_WITH_ID_DELETED['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both delete X, which has an id in the base, on one day, mac-b uploading first: X is once in Trash.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_DELETED, b: X_WITH_ID_DELETED, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_WITH_ID_DELETED['Trash.md'] };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X, which has an id in the base, and the other plans it, mac-a uploading first: X stays in Trash.md, and mac-b\'s Tasks.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_DELETED, b: X_WITH_ID_PLANNED, first: 'a' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_WITH_ID_DELETED['Trash.md'],
      ['Tasks (mac-b conflicted copy ' + DAY + ').md']: X_WITH_ID_PLANNED['Tasks.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X, which has an id in the base, and the other plans it, mac-b uploading first: X stays in Tasks.md, and mac-a\'s Trash.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_ID, a: X_WITH_ID_DELETED, b: X_WITH_ID_PLANNED, first: 'b' });
    const expected = {
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': X_WITH_ID_PLANNED['Tasks.md'], 'Trash.md': OLD_TRASH,
      ['Trash (mac-a conflicted copy ' + DAY + ').md']: X_WITH_ID_DELETED['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both move X into a project file, mac-a uploading first: X is once in Home.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_PROJECT, a: X_MOVED_HOME_BY_A, b: X_MOVED_HOME_BY_B, first: 'a' });
    const expected = { 'Home.md': X_MOVED_HOME_BY_A['Home.md'], 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('both move X into a project file, mac-b uploading first: X is once in Home.md, and no copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_PROJECT, a: X_MOVED_HOME_BY_A, b: X_MOVED_HOME_BY_B, first: 'b' });
    const expected = { 'Home.md': X_MOVED_HOME_BY_B['Home.md'], 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X and the other moves it into a project file, mac-a uploading first: X stays in Trash.md, and mac-b\'s Home.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_PROJECT, a: X_DELETED_BY_A, b: X_MOVED_HOME_BY_B, first: 'a' });
    const expected = {
      'Home.md': '- [ ] Fix the gate\n', ['Home (mac-b conflicted copy ' + DAY + ').md']: X_MOVED_HOME_BY_B['Home.md'],
      'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': X_DELETED_BY_A['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('one deletes X and the other moves it into a project file, mac-b uploading first: X stays in Home.md, and mac-a\'s Trash.md goes to a copy', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE_WITH_PROJECT, a: X_DELETED_BY_A, b: X_MOVED_HOME_BY_B, first: 'b' });
    const expected = {
      'Home.md': X_MOVED_HOME_BY_B['Home.md'], 'Inbox.md': '- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH,
      ['Trash (mac-a conflicted copy ' + DAY + ').md']: X_DELETED_BY_A['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('an undone plan, back at its old place in Inbox.md, against an edit of another task, mac-a uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_THEN_UNDONE, b: Y_EDITED, first: 'a' });
    const expected = { 'Inbox.md': '- [ ] Call mom ^aaa111\n- [ ] Buy oat milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('an undone plan, back at its old place in Inbox.md, against an edit of another task, mac-b uploading first', async t => {
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base: BASE, a: X_PLANNED_THEN_UNDONE, b: Y_EDITED, first: 'b' });
    const expected = { 'Inbox.md': '- [ ] Call mom ^aaa111\n- [ ] Buy oat milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a task with an id deleted here while a new one with its title is captured, against an edit of the old one there, mac-b uploading first: the id is only in Trash.md, the capture keeps no id, and the edit goes to a copy', async t => {
    const base = { 'Inbox.md': '- [ ] Call mom ^a1b2c3\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    const deletedAndCaptured = { 'Inbox.md': '- [ ] Buy milk\n- [ ] Call mom\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^a1b2c3\n' };
    const edited = { 'Inbox.md': '- [ ] Call mom at 6 ^a1b2c3\n- [ ] Buy milk\n' };
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base, a: deletedAndCaptured, b: edited, first: 'b' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: edited['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n- [ ] Call mom\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': deletedAndCaptured['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });

  test('a task with an id deleted here while a new one with its title is captured, against an edit of the old one there, mac-a uploading first: the id is only in Trash.md, the capture keeps no id, and the edit goes to a copy', async t => {
    const base = { 'Inbox.md': '- [ ] Call mom ^a1b2c3\n- [ ] Buy milk\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': OLD_TRASH };
    const deletedAndCaptured = { 'Inbox.md': '- [ ] Buy milk\n- [ ] Call mom\n', 'Trash.md': OLD_TRASH + '- [ ] Call mom from:Inbox.md deleted:' + DAY + ' ^a1b2c3\n' };
    const edited = { 'Inbox.md': '- [ ] Call mom at 6 ^a1b2c3\n- [ ] Buy milk\n' };
    const end = await offlineEdits(fakeClock(t), memoryServer(), { base, a: deletedAndCaptured, b: edited, first: 'a' });
    const expected = {
      ['Inbox (mac-b conflicted copy ' + DAY + ').md']: edited['Inbox.md'],
      'Inbox.md': '- [ ] Buy milk\n- [ ] Call mom\n', 'Tasks.md': '- [ ] Sort the shed\n', 'Trash.md': deletedAndCaptured['Trash.md'],
    };
    assert.deepEqual(end.a, expected);
    assert.deepEqual(end.b, expected);
  });
});

describe('the conflict copy name', () => {
  test('drops the spaces and dots that end the device name', () => {
    assert.equal(conflictCopyName('Inbox.md', 'Ada’s Mac. . ', '2026-12-11', new Set()), 'Inbox (Ada’s Mac conflicted copy 2026-12-11).md');
  });

  test('a device name of many spaces before a letter takes linear time', () => {
    const started = performance.now();
    const copy = conflictCopyName('Inbox.md', ' '.repeat(100_000) + 'x', '2026-12-11', new Set());
    assert.ok(copy.endsWith('x conflicted copy 2026-12-11).md'));
    assert.ok(performance.now() - started < 1000);
  });
});
