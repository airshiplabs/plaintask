// catalog.test.ts - areas, projects and find over a folder walk (packages/core/src/catalog.ts). No disk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLines, projectLines, projectMatch } from '../packages/core/src/catalog.ts';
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
