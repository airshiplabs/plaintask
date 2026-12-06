// Hidden probe for task "cancel": cancelling a task from the CLI and MCP, per file-format 5.8 and cli-principles.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { build, folder, server, TODAY } from './lib.mjs';

before(build);
const INBOX = '# Inbox\n\n- [ ] Buy milk\n- [ ] Buy milk powder\n- [ ] Call the tiler #home\n';
const TASKS = '- [ ] Pay rent when:2026-01-01\n- [ ] Water plants repeat:weekly when:2026-01-01\n';

test('help lists a cancel command', () => {
  const f = folder({});
  const r = f.plain('--help');
  assert.match(r.out + r.err, /^\s*plaintask cancel\b/m);
});

test('cancel writes x and cancelled:<today>, no done, and says so (5.8)', () => {
  const f = folder({ 'Inbox.md': INBOX });
  const r = f.cli('cancel', 'tiler');
  assert.equal(r.code, 0, r.err);
  assert.ok(r.out.trim().length > 0, 'prints a result line');
  const line = f.file('Inbox.md').split('\n').find(l => l.includes('Call the tiler'));
  assert.match(line, /^- \[x\] /);
  assert.match(line, new RegExp('cancelled:' + TODAY));
  assert.doesNotMatch(line, /\bdone:/);
  assert.match(line, /#home/);
});

test('cancelled task leaves the list', () => {
  const f = folder({ 'Inbox.md': INBOX });
  f.cli('cancel', 'tiler');
  const r = f.cli('list', 'inbox');
  assert.doesNotMatch(r.out, /tiler/);
});

test('cancel twice: same line, no write (9)', () => {
  const f = folder({ 'Inbox.md': INBOX });
  const a = f.cli('cancel', 'tiler'); const b1 = f.bytes();
  const b = f.cli('cancel', 'tiler');
  assert.equal(b.code, 0, b.err); assert.equal(b.out, a.out); assert.equal(f.bytes(), b1);
});

test('ambiguous text names the tasks and changes nothing (8, 11)', () => {
  const f = folder({ 'Inbox.md': INBOX }); const b0 = f.bytes();
  const r = f.cli('cancel', 'buy');
  assert.notEqual(r.code, 0);
  assert.match(r.out + r.err, /Buy milk powder/);
  assert.equal(f.bytes(), b0);
});

test('whole-title match wins (8)', () => {
  const f = folder({ 'Inbox.md': INBOX });
  const r = f.cli('cancel', 'Buy milk');
  assert.equal(r.code, 0, r.err);
  assert.match(f.file('Inbox.md'), /- \[x\] Buy milk cancelled:/);
  assert.match(f.file('Inbox.md'), /- \[ \] Buy milk powder/);
});

test('unknown task: non-zero exit, nothing written, says what to do (10, 15)', () => {
  const f = folder({ 'Inbox.md': INBOX }); const b0 = f.bytes();
  const r = f.cli('cancel', 'zebra');
  assert.notEqual(r.code, 0); assert.ok((r.err + r.out).trim().length > 0); assert.equal(f.bytes(), b0);
});

test('missing argument is a usage error, exit 2', () => {
  const f = folder({ 'Inbox.md': INBOX });
  assert.equal(f.cli('cancel').code, 2);
});

test('reopen undoes a cancel: space mark, no cancelled (5.8)', () => {
  const f = folder({ 'Inbox.md': INBOX });
  f.cli('cancel', 'tiler');
  const r = f.cli('reopen', 'tiler');
  assert.equal(r.code, 0, r.err);
  const line = f.file('Inbox.md').split('\n').find(l => l.includes('Call the tiler'));
  assert.equal(line, '- [ ] Call the tiler #home');
});

test('cancel works on a task in Tasks.md', () => {
  const f = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  assert.equal(f.cli('cancel', 'rent').code, 0);
  assert.match(f.file('Tasks.md'), /- \[x\] Pay rent when:2026-01-01 cancelled:\d{4}-\d\d-\d\d/);
});

test('MCP change_task offers cancel and mirrors the CLI: same line, same bytes (Parity)', async () => {
  const a = folder({ 'Inbox.md': INBOX }), b = folder({ 'Inbox.md': INBOX });
  const r = a.cli('cancel', 'tiler');
  const s = await server(b.env, b.tasks);
  try {
    const list = await s.request('tools/list');
    const change = list.result.tools.find(t => t.name === 'change_task');
    assert.ok(change.inputSchema.properties.action.enum.includes('cancel'), 'action enum has cancel');
    const m = await s.call('change_task', { task: 'tiler', action: 'cancel' });
    assert.equal(m.isError, false, m.text);
    assert.equal(m.text.trim(), r.out.trim());
    assert.equal(b.bytes(), a.bytes());
  } finally { s.close(); }
});

test('MCP tools stay non-destructive (no tool deletes for good)', async () => {
  const b = folder({ 'Inbox.md': INBOX });
  const s = await server(b.env, b.tasks);
  try {
    const list = await s.request('tools/list');
    for (const t of list.result.tools) assert.notEqual(t.annotations?.destructiveHint, true, t.name);
  } finally { s.close(); }
});
