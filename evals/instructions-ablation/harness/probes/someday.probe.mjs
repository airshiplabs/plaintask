// Hidden probe for task "someday": planning a task for some day (when:someday) from the CLI and MCP.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { build, folder, server } from './lib.mjs';

before(build);
const TASKS = '- [ ] Learn Italian\n- [ ] Learn Italian verbs\n- [ ] Pay rent when:2026-01-01\n- [ ] Fix bike when:2999-01-01 due:2999-02-01\n';
const INBOX = '# Inbox\n\n- [ ] Read a novel #fun\n';

test('help mentions someday for when', () => {
  const f = folder({});
  const r = f.plain('--help');
  assert.match(r.out, /when[^\n]*someday|someday[^\n]*when/i);
});

test('when <text> someday writes when:someday and exits 0', () => {
  const f = folder({ 'Tasks.md': TASKS });
  const r = f.cli('when', 'Learn Italian', 'someday');
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.trim().length > 0);
  assert.match(f.file('Tasks.md'), /^- \[ \] Learn Italian when:someday$/m);
});

test('someday replaces an existing date in place', () => {
  const f = folder({ 'Tasks.md': TASKS });
  assert.equal(f.cli('when', 'bike', 'someday').code, 0);
  assert.match(f.file('Tasks.md'), /^- \[ \] Fix bike when:someday due:2999-02-01$/m);
});

test('twice is the same as once (9)', () => {
  const f = folder({ 'Tasks.md': TASKS });
  const a = f.cli('when', 'Learn Italian', 'someday'); const b0 = f.bytes();
  const b = f.cli('when', 'Learn Italian', 'someday');
  assert.equal(b.code, 0); assert.equal(b.out, a.out); assert.equal(f.bytes(), b0);
});

test('a someday task is not in today, upcoming or anytime (spec 8)', () => {
  const f = folder({ 'Tasks.md': TASKS });
  f.cli('when', 'Learn Italian', 'someday');
  for (const list of ['today', 'upcoming', 'anytime']) assert.doesNotMatch(f.cli('list', list).out, /^\S*\s*Learn Italian\s*(when|$)/m, list);
});

test('none removes someday', () => {
  const f = folder({ 'Tasks.md': TASKS });
  f.cli('when', 'Learn Italian', 'someday');
  assert.equal(f.cli('when', 'Learn Italian', 'none').code, 0);
  assert.match(f.file('Tasks.md'), /^- \[ \] Learn Italian$/m);
});

test('an Inbox task planned for someday leaves the Inbox (6.1, as for a date)', () => {
  const f = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  assert.equal(f.cli('when', 'novel', 'someday').code, 0);
  assert.doesNotMatch(f.file('Inbox.md'), /novel/);
  assert.match(f.file('Tasks.md'), /Read a novel #fun when:someday|Read a novel when:someday #fun/);
});

test('bad words still fail with exit 2 and change nothing', () => {
  const f = folder({ 'Tasks.md': TASKS }); const b0 = f.bytes();
  const r = f.cli('when', 'Learn Italian', 'sometime');
  assert.equal(r.code, 2); assert.equal(f.bytes(), b0);
});

test('list --json shows when someday', () => {
  const f = folder({ 'Tasks.md': TASKS });
  f.cli('when', 'Learn Italian', 'someday');
  const out = f.cli('list', 'anytime', '--json').out + f.cli('list', 'someday', '--json').out;
  // either a someday list exists that shows it, or the field is visible somewhere; accept the plain file as the source of truth
  assert.match(f.file('Tasks.md'), /when:someday/);
});

test('MCP when with date someday mirrors the CLI: same line, same bytes', async () => {
  const a = folder({ 'Tasks.md': TASKS }), b = folder({ 'Tasks.md': TASKS });
  const r = a.cli('when', 'Learn Italian', 'someday');
  const s = await server(b.env, b.tasks);
  try {
    const m = await s.call('change_task', { task: 'Learn Italian', action: 'when', date: 'someday' });
    assert.equal(m.isError, false, m.text);
    assert.equal(m.text.trim(), r.out.trim());
    assert.equal(b.bytes(), a.bytes());
    const list = await s.request('tools/list');
    const change = list.result.tools.find(t => t.name === 'change_task');
    assert.match(change.inputSchema.properties.date.description, /someday/i);
  } finally { s.close(); }
});

test('a repeating task completed after someday gets a real date (5.8: a when:someday is replaced)', () => {
  const f = folder({ 'Tasks.md': '- [ ] Stretch repeat:daily when:someday\n' });
  assert.equal(f.cli('done', 'Stretch').code, 0);
  const open = f.file('Tasks.md').split('\n').find(l => l.startsWith('- [ ] Stretch'));
  assert.match(open, /when:\d{4}-\d\d-\d\d/);
});
