// catalog.test.ts - areas, projects and find over a folder walk (packages/core/src/catalog.ts). No disk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { conflictCopies, findLines, findTasks, projectLines, projectMatch, tagsOf } from '../packages/core/src/catalog.ts';
import type { TreeEntry } from '../packages/core/src/catalog.ts';

const file = (path: string, text = ''): TreeEntry => ({ path, kind: 'file', text });
const dir = (path: string): TreeEntry => ({ path, kind: 'dir' });
const TODAY = '2026-12-09';

const SAMPLE: TreeEntry[] = [
  file('Inbox.md', '- [ ] Buy milk\n  oat if they have it\n'),
  file('Tasks.md', '- [ ] Pay rent when:2026-01-01\n'),
  dir('Empty'),
  dir('Work'),
  dir('Work/Clients'),
  file('Work/Q1 launch.md', '---\ntitle: Q1 launch\ndeadline: 2026-12-31\nstatus: active\n---\n# Kitchen\n- [ ] Order tiles\n  measure the hallway\n- [x] Call the tiler done:2026-11-01\n'),
  file('Work/Clients/Acme.md', '- [ ] Send the brief\n'),
  file('Errands.md', '- [ ] Buy stamps\n'),
  file('Phase.md', '- [ ] Keep the original\n'),
  file('Phase 2.md', '- [ ] Drop the conflict copy\n'),
  file('Secret.md', '- [ ] Hidden task\n'),
  file('.plaintask/ignore', 'Secret.md\nSkip\n!keep Phase 2.md\n'),
  dir('Skip'),
  file('Skip/Later.md', '- [ ] Not a project\n'),
  file('.plaintask/order', 'Work/\nErrands.md\n# a comment\n'),
];

test('projects lists areas and projects in sidebar order, with deadlines, and skips hidden, ignored and conflict copies', () => {
  assert.deepEqual(projectLines(SAMPLE), [
    'Work/',
    'Work/Clients/Acme',
    'Work/Q1 launch deadline:2026-12-31',
    'Errands',
    'Empty/',
    'Phase',
    'Phase 2',
  ]);
});

test('a conflict copy is not a project, and a numbered file with no original stays one', () => {
  const entries = [file('Notes.md', ''), file('Notes 2.md', ''), file('Alone 2.md', '- [ ] Stay\n')];
  assert.deepEqual(projectLines(entries), ['Alone 2', 'Notes']);
});

test('each sync tool\'s conflict copy is skipped when its original is in the same folder', () => {
  const entries = [
    file('Notes.md', ''),
    file('Notes (laptop conflicted copy).md', ''),
    file('Notes (x CONFLICTED COPY).MD', ''),
    file('Notes (conflicted copy).md', ''),
    file('Notes (conflicted copy 2020).md', ''),
    file('Notes (a conflicted copy) (notes).md', ''),
    file('Report.md', ''),
    file('Report.sync-conflict-20240101-120000-ABC.md', ''),
    file('Report.sync-conflict-.md', ''),
    file('Report.SYNC-conflict-abc.md', ''),
    file('Plan.md', ''),
    file('Plan (2).md', ''),
    file('Plan (12).md', ''),
    file('Plan 2.md', ''),
    file('Plan 10.md', ''),
    file('Plan 02.md', ''),
    file('Plan 1.md', ''),
    file('Elsewhere 2.md', ''),
    dir('Work'),
    file('Work/Notes.md', ''),
    file('Work/Notes 2.md', ''),
    file('Loose 2.md', ''),
  ];
  assert.deepEqual(projectLines(entries), [
    'Elsewhere 2',
    'Loose 2',
    'Notes',
    'Notes (conflicted copy 2020)',
    'Notes (conflicted copy)',
    'Plan',
    'Plan 1',
    'Report',
    'Report.sync-conflict-',
    'Report.SYNC-conflict-abc',
    'Work/',
    'Work/Notes',
  ]);
});

test('a conflict copy whose original is not in that folder stays a project', () => {
  const entries = [
    file('Solo (x conflicted copy).md', ''),
    file('Solo.sync-conflict-20240101-120000-ABC.md', ''),
    file('Solo (3).md', ''),
    file('Solo 4.md', ''),
    file('Foo.md', ''),
    file('Foo (a conflicted copy) (b conflicted copy).md', ''),
    file('Chain.sync-conflict-a.md', ''),
    file('Chain.sync-conflict-a.sync-conflict-b.md', ''),
  ];
  assert.deepEqual(projectLines(entries), [
    'Chain.sync-conflict-a',
    'Foo',
    'Foo (a conflicted copy) (b conflicted copy)',
    'Solo (3)',
    'Solo (x conflicted copy)',
    'Solo 4',
    'Solo.sync-conflict-20240101-120000-ABC',
  ]);
  const hidden = [
    file('Foo (a conflicted copy).md', ''),
    file('Foo (a conflicted copy) (b conflicted copy).md', ''),
    file('Chain.sync-conflict-a.md', ''),
    file('Chain.sync-conflict-a.sync-conflict-b.md', ''),
  ];
  assert.deepEqual(projectLines(hidden), ['Chain.sync-conflict-a', 'Foo (a conflicted copy)']);
});

test('an ignore path with trailing slashes hides that file or folder', () => {
  const entries = [
    file('.plaintask/ignore', 'Skip/\nWork/Clients///\nSecret.md/\n///\n'),
    dir('Skip'),
    file('Skip/Later.md', '- [ ] No\n'),
    dir('Work'),
    dir('Work/Clients'),
    file('Work/Clients/Acme.md', '- [ ] No\n'),
    file('Secret.md', '- [ ] No\n'),
    file('Kept.md', '- [ ] Yes\n'),
  ];
  assert.deepEqual(projectLines(entries), ['Kept', 'Work/']);
});

test('a long name that is not a conflict copy is classified quickly', () => {
  const stem = 'a'.repeat(50000);
  const almost = ' (a conflicted copy)'.repeat(1000) + 'x.md';
  const started = performance.now();
  const lines = projectLines([
    file(stem + '.md', '- [ ] Stay\n'),
    file(almost, ''),
    file('.plaintask/ignore', '/'.repeat(40000) + 'x\n'),
  ]);
  const ms = performance.now() - started;
  assert.equal(lines.length, 2);
  assert.ok(lines.includes(stem));
  assert.ok(lines.includes(almost.slice(0, -3)));
  assert.ok(ms < 2000, 'classifying long non-matches took ' + ms.toFixed(0) + ' ms');
});

test('view accepts the qualified names returned for projects with the same name', () => {
  const entries = [dir('Home'), dir('Work'), file('Home/Launch.md', '- [ ] Home task\n'), file('Work/Launch.md', '- [ ] Work task\n')];
  const ambiguous = projectMatch(entries, 'Launch');
  assert.equal(ambiguous.kind, 'several');
  const home = projectMatch(entries, 'Home/Launch');
  assert.ok(home.kind === 'one');
  assert.equal(home.project.path, 'Home/Launch.md');
  const work = projectMatch(entries, '  WORK/LAUNCH  ');
  assert.ok(work.kind === 'one');
  assert.equal(work.project.path, 'Work/Launch.md');
});

test('view selects a root project before an area project with the same name', () => {
  const entries = [file('Launch.md'), dir('Work'), file('Work/Launch.md')];
  const root = projectMatch(entries, 'Launch');
  assert.ok(root.kind === 'one');
  assert.equal(root.project.path, 'Launch.md');
});

test('view gives distinct selectable paths when qualified project names collide', () => {
  const entries = [dir('Work'), file('Work/Launch.md'), file('Work/Q1.md', '---\ntitle: Launch\n---\n')];
  const ambiguous = projectMatch(entries, 'Work/Launch');
  assert.ok(ambiguous.kind === 'several');
  assert.deepEqual(ambiguous.names, ['Work/Launch.md', 'Work/Q1.md']);
  const launch = projectMatch(entries, 'Work/Launch.md');
  assert.ok(launch.kind === 'one');
  assert.equal(launch.project.path, 'Work/Launch.md');
  const quarter = projectMatch(entries, '  WORK/Q1.MD  ');
  assert.ok(quarter.kind === 'one');
  assert.equal(quarter.project.path, 'Work/Q1.md');
});

test('a qualified project name that is another project path has a selectable fallback', () => {
  const entries = [dir('Work'), file('Work/Launch.md'), file('Work/Q1.md', '---\ntitle: Launch.md\n---\n')];
  const ambiguous = projectMatch(entries, 'Laun');
  assert.ok(ambiguous.kind === 'several');
  assert.deepEqual(ambiguous.names, ['Work/Launch', 'Work/Q1.md']);
});

test('view names a project by its name, and a whole name wins', () => {
  const several = projectMatch(SAMPLE, 'ph');
  assert.equal(several.kind, 'several');
  if (several.kind === 'several') assert.deepEqual(several.projects.map(project => project.name), ['Phase', 'Phase 2']);
  const one = projectMatch(SAMPLE, 'q1');
  assert.equal(one.kind, 'one');
  if (one.kind === 'one') assert.equal(one.project.where, 'Work/Q1 launch');
  assert.equal(projectMatch(SAMPLE, 'nope').kind, 'none');
  assert.equal(projectMatch(SAMPLE, '').kind, 'none');
});

test('find matches words in the task line or the lines under it, not a heading or front matter', () => {
  assert.deepEqual(findLines(SAMPLE, 'hallway', TODAY), ['Work/Q1 launch: - Order tiles']);
  assert.deepEqual(findLines(SAMPLE, 'oat milk', TODAY), ['Inbox: - Buy milk']);
  assert.deepEqual(findLines(SAMPLE, 'Kitchen', TODAY), []);
  assert.deepEqual(findLines(SAMPLE, 'deadline', TODAY), []);
  assert.deepEqual(findLines(SAMPLE, 'rent', TODAY), ['Today: - Pay rent when:2026-01-01']);
  assert.deepEqual(findLines(SAMPLE, 'tiler', TODAY), ['Work/Q1 launch: - Call the tiler']);
  assert.deepEqual(findLines(SAMPLE, 'hidden', TODAY), []);
  assert.deepEqual(findLines(SAMPLE, '   ', TODAY), []);
});

test('find reads #tags, when: and due: as filters: a tag is matched whole, a day word means its date', () => {
  const tagged: TreeEntry[] = [
    file('Inbox.md', '- [ ] Call Sam #work due:2026-12-09\n- [ ] Buy milk #home due:2026-12-10\n- [ ] Read #workshop notes\n'),
    file('Tasks.md', '- [ ] Pay rent when:2026-12-10T09:00 #home\n'),
    file('Errands.md', '- [ ] Post the parcel #Work\n'),
  ];
  const titles = (query: string) => findTasks(tagged, query, TODAY).map(one => one.where + ': ' + one.task.title);
  assert.deepEqual(findLines(tagged, '#work due:today', TODAY), ['Inbox: - Call Sam due:2026-12-09 #work']);
  assert.deepEqual(titles('#work'), ['Inbox: Call Sam', 'Errands: Post the parcel']);
  assert.deepEqual(titles('#work due:today'), ['Inbox: Call Sam']);
  assert.deepEqual(titles('due:tomorrow'), ['Inbox: Buy milk']);
  assert.deepEqual(titles('when:tomorrow #home'), ['Upcoming: Pay rent']);
  assert.deepEqual(titles('milk due:2026-12-10'), ['Inbox: Buy milk']);
  assert.deepEqual(titles('milk due:today'), []);
  assert.deepEqual(titles('due:soon'), []);
});

test('findTasks names the app list each found task is in, so the app can show it', () => {
  const found = findTasks(SAMPLE, 'rent', TODAY);
  assert.deepEqual(found.map(one => [one.where, one.view, one.task.title]), [['Today', 'today', 'Pay rent']]);
  assert.equal(findTasks(SAMPLE, 'tiles', TODAY)[0]!.view, undefined);
});

test('tagsOf lists each tag once, in the case first written, and skips ignored files', () => {
  const tagged: TreeEntry[] = [
    file('Inbox.md', '- [ ] Call Sam #work\n'), file('Errands.md', '- [ ] Post #Work #errand\n'),
    file('Secret.md', '- [ ] Hidden #secret\n'), file('.plaintask/ignore', 'Secret.md\n'),
  ];
  assert.deepEqual(tagsOf(tagged), ['errand', 'work']);
});

const copyPaths = (paths: string[], ignore = '') => conflictCopies(paths, ignore).map(copy => [copy.path, copy.original]);

test('conflictCopies names each sync tool\'s copy and the list it is a copy of', () => {
  for (const copy of ['Inbox (Ada\'s Mac conflicted copy 2026-12-22).md', 'Inbox 2.md', 'Inbox (2).md', 'Inbox.sync-conflict-20261222-101500-ABC1234.md']) {
    assert.deepEqual(copyPaths(['Inbox.md', copy]), [[copy, 'Inbox.md']]);
  }
});

test('conflictCopies leaves out a copy with no original beside it, a kept file, an ignored path and a hidden file', () => {
  assert.deepEqual(copyPaths(['Inbox 2.md', 'Work/Inbox.md', 'Work/Inbox 3.md']), [['Work/Inbox 3.md', 'Work/Inbox.md']]);
  assert.deepEqual(copyPaths(['Phase.md', 'Phase 2.md', 'Phase 3.md'], '!keep Phase 2.md\n'), [['Phase 3.md', 'Phase.md']]);
  assert.deepEqual(copyPaths(['Skip/A.md', 'Skip/A 2.md', '.git/A.md', '.git/A 2.md'], 'Skip\n'), []);
});

test('a copy of a conflict copy names the list, and a copy of a kept file names that file', () => {
  const paths = ['Inbox.md', 'Inbox 2.md', 'Inbox 2 (x conflicted copy).md'];
  assert.deepEqual(copyPaths(paths), [['Inbox 2 (x conflicted copy).md', 'Inbox.md'], ['Inbox 2.md', 'Inbox.md']]);
  assert.deepEqual(copyPaths(paths, '!keep Inbox 2.md\n'), [['Inbox 2 (x conflicted copy).md', 'Inbox 2.md']]);
});
