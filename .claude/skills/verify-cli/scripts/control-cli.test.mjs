// control-cli.test.mjs - control-cli.mjs driving the built `plaintask` command and a real `plaintask mcp` session on
// runs of its own under .verify/, which it removes: what each step prints, its exit status, the files' bytes and the transcript.
//   node --test .claude/skills/verify-cli/scripts/control-cli.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { changes } from './control-cli.mjs';

const SCRIPT = fileURLToPath(new URL('./control-cli.mjs', import.meta.url));
const VERIFY = fileURLToPath(new URL('../../../../.verify/', import.meta.url));
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';

function driver(t, name) {
  const run = `test-${name}-${process.pid}`;
  const control = (...args) => {
    const ran = spawnSync(process.execPath, [SCRIPT, ...args, ...(args.includes('--') ? [] : ['--run', run])], { encoding: 'utf8', env: { ...process.env, VERIFY_RUN: run } });
    return { code: ran.status, out: ran.stdout, err: ran.stderr };
  };
  t.after(() => { control('cleanup'); rmSync(join(VERIFY, run), { recursive: true, force: true }); });
  return { run, control, transcript: () => readFileSync(join(VERIFY, run, 'evidence/transcript.log'), 'utf8') };
}

test('changes names each file made, removed or rewritten, and nothing else', () => {
  const a = { bytes: 1, sha: 'aaa' }, b = { bytes: 2, sha: 'bbb' };
  assert.deepEqual(changes({ 'Inbox.md': a }, { 'Inbox.md': a }), []);
  assert.deepEqual(changes({ 'Inbox.md': a, 'Trash.md': a }, { 'Inbox.md': b, 'Tasks.md': b }), ['Inbox.md aaa -> bbb (2 bytes)', 'Tasks.md made (2 bytes, bbb)', 'Trash.md removed']);
});

test('a run passes the command\'s output and exit status through, and the transcript names the file each step changed', t => {
  const { control, transcript } = driver(t, 'run');
  const launched = control('launch');
  assert.equal(launched.code, 0, launched.err);
  assert.match(launched.out, /saved with `plaintask folder`/);
  assert.equal(control('file').out, SEED);

  assert.deepEqual(control('run', '--', 'capture', 'Order floor tiles'), { code: 0, out: 'Added to Inbox: Order floor tiles\n', err: '' });
  assert.equal(control('file').out, SEED + '- [ ] Order floor tiles\n');
  assert.equal(control('run', '--', 'view', 'inbox').out, '- Buy milk\n- Call the tiler\n- Order floor tiles\n');

  const refused = control('run', '--', 'done', 'no task has these words');
  assert.equal(refused.code, 1);
  assert.equal(refused.out, '');
  assert.match(refused.err, /no task/i);
  assert.equal(control('file').out, SEED + '- [ ] Order floor tiles\n', 'a refused command changed the file');
  assert.equal(control('run', '--', 'not-a-command').code, 2);
  assert.equal(control('file', '--trash').code, 3);

  const said = transcript();
  assert.match(said, /run \["capture","Order floor tiles"\] -> exit 0; Inbox\.md [0-9a-f]{12} -> [0-9a-f]{12} \(\d+ bytes\)/);
  assert.match(said, /run \["done","no task has these words"\] -> exit 1; no file changed/);
  assert.match(said, /stdout {2}Added to Inbox: Order floor tiles/);
  assert.match(control('snapshot').out, /opened with the app: -g -b com\.airshiplabs\.plaintask /, 'the stand-in open did not take the hand-over to the app');
  assert.equal(control('doctor').code, 0);
});

test('an MCP tool leaves the bytes its command leaves, an isError answer exits 1, and the transcript keeps the JSON-RPC lines', t => {
  const { control, transcript } = driver(t, 'mcp');
  assert.equal(control('launch').code, 0);
  assert.match(control('mcp', 'call', 'view').err, /no MCP session/);
  const started = control('mcp', 'start');
  assert.equal(started.code, 0, started.err);
  assert.match(started.out, /^mcp: plaintask \d+\.\d+\.\d+, protocol 2025-06-18/);
  assert.deepEqual(control('mcp', 'tools').out.split('\n').filter(Boolean).map(line => line.split(' ')[0]), ['view', 'capture', 'plan', 'done', 'projects', 'find', 'sync_status']);

  assert.deepEqual(control('mcp', 'call', 'capture', '{"title":"Order floor tiles"}'), { code: 0, out: 'Added to Inbox: Order floor tiles\n', err: '' });
  assert.equal(control('file').out, SEED + '- [ ] Order floor tiles\n');
  const refused = control('mcp', 'call', 'done', '{"text":"no task has these words"}');
  assert.equal(refused.code, 1);
  assert.equal(control('file').out, SEED + '- [ ] Order floor tiles\n', 'a refused tool call changed the file');
  assert.equal(control('mcp', 'request', 'resources/list').code, 2);
  assert.equal(control('mcp', 'call', 'capture', '{not json').code, 2);

  const said = transcript();
  assert.match(said, /mcp -> \{"jsonrpc":"2\.0","id":\d+,"method":"tools\/call","params":\{"name":"capture","arguments":\{"title":"Order floor tiles"\}\}\}/);
  assert.match(said, /mcp <- \{"jsonrpc":"2\.0","id":\d+,"result":\{"content":\[\{"type":"text","text":"Added to Inbox: Order floor tiles"\}\]\}\}/);
  assert.match(said, /mcp call done .* -> isError; no file changed/);
  assert.deepEqual(control('mcp', 'stop'), { code: 0, out: 'plaintask mcp exited 0\n', err: '' });
});

test('--folder-of works on a desktop run\'s task folder with no folder saved, --now sets the command\'s day, --packed runs what npm ships', t => {
  const desktop = `test-desk-${process.pid}`, tasks = join(VERIFY, desktop, 'scratch/Tasks');
  t.after(() => rmSync(join(VERIFY, desktop), { recursive: true, force: true }));
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tasks, 'Inbox.md'), SEED);
  const { control } = driver(t, 'shared');
  assert.match(control('launch', '--folder-of', 'no-such-run').err, /desktop run "no-such-run" is not launched/);
  const launched = control('launch', '--folder-of', desktop, '--now', '2026-12-10T12:00:00Z', '--packed');
  assert.equal(launched.code, 0, launched.err);
  assert.match(launched.out, /packed as plaintask-\d+\.\d+\.\d+\.tgz: LICENSE, README\.md, dist\/plaintask-mcp\.mjs, dist\/plaintask\.mjs, package\.json/);
  assert.equal(control('run', '--', 'folder').out.trim(), tasks);
  assert.equal(control('run', '--', 'capture', 'Pay rent', '--to', 'today').code, 0);
  assert.equal(readFileSync(join(tasks, 'Tasks.md'), 'utf8'), '- [ ] Pay rent when:2026-12-10\n');
  assert.equal(control('cleanup').code, 0);
  assert.ok(existsSync(join(tasks, 'Inbox.md')), 'cleanup removed the desktop run\'s task folder');
});
