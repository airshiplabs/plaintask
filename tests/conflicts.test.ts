// conflicts.test.ts - sync conflict copies (docs/file-format.md 4.4, 4.5).
//   node --experimental-strip-types --test tests/conflicts.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  conflictArchiveName, conflictCopies, conflictOf, keptPaths, mergeConflictText, taskLineBytes, withKeep,
} from '../packages/core/src/conflicts.ts';

const names = (...extra: string[]) => ['Inbox.md', 'Tasks.md', 'Trash.md', ...extra];

test('a Dropbox conflict copy is a copy only when its original is in the folder', () => {
  const copy = "Inbox (Ada's MacBook Pro's conflicted copy 2026-12-01).md";
  assert.equal(conflictOf(copy)?.tool, 'dropbox');
  assert.deepEqual(conflictCopies(names(copy)).map(item => item.name), [copy]);
  assert.equal(conflictCopies([copy]).length, 0, 'no original, so it is not a copy');
});

test('an iCloud Drive conflict copy is a name, a space and a number 2 or higher', () => {
  assert.equal(conflictOf('Inbox 2.md')?.tool, 'icloud');
  assert.equal(conflictOf('Phase 2.md')?.base, 'Phase', 'Phase 2.md beside Phase.md matches: the pattern is a guess');
  assert.equal(conflictOf('Inbox 10.md')?.base, 'Inbox');
  assert.equal(conflictOf('Inbox 1.md'), null, '1 is the file itself, not a copy');
  assert.equal(conflictOf('Inbox 02.md'), null, 'a leading zero is not how iCloud writes the number');
  assert.deepEqual(conflictCopies(names('Inbox 2.md', 'Inbox 3.md')).map(item => item.original), ['Inbox.md', 'Inbox.md']);
  assert.equal(conflictCopies(['Phase 2.md']).length, 0, 'no Phase.md, so Phase 2.md is not a copy');
});

test('a Google Drive conflict copy is a name and a number in parentheses', () => {
  assert.equal(conflictOf('Inbox (1).md')?.tool, 'google');
  assert.equal(conflictOf('Tasks (2).md')?.base, 'Tasks');
  assert.equal(conflictOf('Inbox (0).md'), null);
  assert.equal(conflictOf('Inbox (02).md'), null);
  assert.deepEqual(conflictCopies(['Tasks.md', 'Tasks (1).md']).map(item => [item.name, item.original]), [['Tasks (1).md', 'Tasks.md']]);
  assert.equal(conflictCopies(['Tasks (1).md']).length, 0, 'no Tasks.md, so it is not a copy');
});

test('a Syncthing conflict copy is a name, sync-conflict, a date, a time and a device', () => {
  const copy = 'Inbox.sync-conflict-20261209-164400-ABCDEFG.md';
  assert.equal(conflictOf(copy)?.tool, 'syncthing');
  assert.equal(conflictOf(copy)?.base, 'Inbox');
  assert.equal(conflictOf('My.Notes.sync-conflict-20260101-120000-ABC1234.md')?.base, 'My.Notes');
  assert.equal(conflictOf('Inbox.sync-conflict-2026-164400-ABCDEFG.md'), null, 'the date is eight digits and the time is six');
  assert.deepEqual(conflictCopies(names(copy)).map(item => item.original), ['Inbox.md']);
  assert.equal(conflictCopies([copy]).length, 0, 'no Inbox.md, so it is not a copy');
});

test('a copy whose original differs only by letter case still matches that file', () => {
  assert.deepEqual(conflictCopies(['inbox.md', 'Inbox 2.md']), [{ name: 'Inbox 2.md', original: 'inbox.md', tool: 'icloud' }]);
});

test('a file listed under !keep is not a conflict copy', () => {
  const ignore = '# leave this project\n\n!keep Phase 2.md\n!keep Inbox 2.md\n';
  assert.deepEqual(keptPaths(ignore), ['Phase 2.md', 'Inbox 2.md']);
  assert.deepEqual(keptPaths('# comment\n\nPhase 2.md\n'), [], 'a path without !keep is not a keep');
  const found = conflictCopies(['Phase.md', 'Phase 2.md', 'Inbox.md', 'Inbox 2.md'], keptPaths(ignore));
  assert.deepEqual(found.map(item => item.name), [], 'both kept files are left alone');
  assert.deepEqual(conflictCopies(['Phase.md', 'Phase 2.md'], keptPaths('!keep Other.md')).map(item => item.name), ['Phase 2.md']);
});

test('a hidden name is not a conflict copy', () => {
  assert.equal(conflictOf('.Inbox 2.md'), null);
  assert.equal(conflictCopies(['Inbox.md', '.Inbox 2.md']).length, 0);
});

test('withKeep adds one !keep line and leaves the file unchanged when the line is already there', () => {
  assert.equal(withKeep('', 'Inbox 2.md'), '!keep Inbox 2.md\n');
  const existing = '# notes\n!keep Inbox 2.md\n';
  assert.equal(withKeep(existing, 'Inbox 2.md'), existing);
  assert.equal(withKeep('!keep Phase 2.md', 'Inbox 2.md'), '!keep Phase 2.md\n!keep Inbox 2.md\n');
  assert.equal(withKeep('!keep Phase 2.md\r\n', 'Inbox 2.md'), '!keep Phase 2.md\r\n!keep Inbox 2.md\r\n');
});

const ORIGINAL = '# Inbox\n\n## Soon\n- [ ] Buy milk\n\n## Later\n- [ ] Call mum\n';
const COPY = '# Inbox\n\n## Soon\n- [ ] Buy milk\n- [ ] From the copy\n  - [ ] a step\n\n## Later\n- [ ] Call mum\n\n## Added\n- [ ] Only in the copy\n';

test('a merge keeps every task line of both files, under the copy\'s heading, and adds no id', () => {
  const merged = mergeConflictText(ORIGINAL, COPY);
  const before = [...taskLineBytes(ORIGINAL), ...taskLineBytes(COPY)];
  const after = taskLineBytes(merged);
  for (const line of before) assert.ok(after.includes(line), 'missing task line: ' + JSON.stringify(line));
  assert.deepEqual(after, ['- [ ] Buy milk', '- [ ] From the copy', '- [ ] Call mum', '- [ ] Only in the copy']);
  assert.match(merged, /## Soon\n- \[ \] Buy milk\n- \[ \] From the copy\n  - \[ \] a step\n/);
  assert.match(merged, /## Later\n- \[ \] Call mum\n\n## Added\n- \[ \] Only in the copy\n/);
  assert.doesNotMatch(merged, / \^[a-z0-9-]+$/m, 'a merge is not an edit, so it adds no id');
  let at = 0;
  for (const line of after) if (line === taskLineBytes(ORIGINAL)[at]) at++;
  assert.equal(at, taskLineBytes(ORIGINAL).length, 'the original task lines stay in their order');
});

test('a merge keeps the bytes of a task line that was only in the copy, and the original lines it did not touch', () => {
  const original = '- [ ] Buy milk\r\n- [ ] Call mum\r\n';
  const copy = '- [ ] Buy milk\n- [ ] From the copy\n';
  const merged = mergeConflictText(original, copy);
  assert.equal(merged, '- [ ] Buy milk\r\n- [ ] Call mum\r\n- [ ] From the copy\r\n');
  for (const line of [...taskLineBytes(original), ...taskLineBytes(copy)]) {
    assert.ok(taskLineBytes(merged).includes(line));
  }
});

test('a task line inside a fence is not merged, and a duplicate task line is not appended', () => {
  const original = '- [ ] Buy milk\n';
  const copy = '- [ ] Buy milk\n```\n- [ ] Not a task\n```\n- [ ] Buy milk\n';
  const merged = mergeConflictText(original, copy);
  assert.equal(merged, original);
  assert.deepEqual(taskLineBytes(copy), ['- [ ] Buy milk', '- [ ] Buy milk']);
  assert.ok(taskLineBytes(merged).includes('- [ ] Buy milk'));
});

test('the archive name is the copy\'s name, a space, a timestamp and .md, with no colon', () => {
  assert.equal(
    conflictArchiveName('Inbox 2.md', new Date('2026-12-09T16:44:55.123Z')),
    '.plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md',
  );
  assert.equal(conflictArchiveName('Inbox.sync-conflict-20261209-164400-ABCDEFG.md', new Date('2026-12-09T16:44:55.123Z')).includes(':'), false);
});
