// mcp.test.mjs - `plaintask mcp` as an agent app sees it: builds apps/cli into one file, starts `plaintask mcp` on a
// temporary task folder, speaks JSON-RPC to it over stdin and stdout, and checks each answer and the bytes of the files.
// Each tool is held to the CLI command it mirrors: same line, same bytes (docs/cli-principles.md, Parity).
//   node --test tests/mcp.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dayFromToday, freezeNow } from './clock.mjs';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const built = mkdtempSync(join(tmpdir(), 'plaintask-mcp-build-'));
const BIN = process.env.PLAINTASK_BIN ?? join(built, 'plaintask.mjs');
const command = BIN.endsWith('.mjs') ? [process.execPath, BIN] : [BIN];

const made = [built], servers = [];
before(() => {
  if (!process.env.PLAINTASK_BIN) execFileSync(process.execPath, [path('../apps/cli/build.mjs'), BIN]);
  if (!existsSync(join(built, 'node_modules'))) symlinkSync(path('../apps/cli/node_modules'), join(built, 'node_modules'), 'dir');
});
after(() => {
  for (const server of servers) server.kill();
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const INBOX = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler #home\n- [x] Water the plants done:2026-11-30\n';
const TASKS = ['- [ ] Pay rent when:2026-01-01', '- [ ] Book flights when:2999-01-01', '- [ ] Read a book', '- [ ] File taxes due:2026-01-01 #admin', ''].join('\n');
const TRASH = '- [ ] Old shoes #home from:Tasks.md deleted:2026-11-20 ^abc123\n  size 9\n- [x] Old receipt done:2026-11-01 from:Inbox.md deleted:2026-11-28 ^def456\n';
const FILES = { 'Inbox.md': INBOX, 'Tasks.md': TASKS, 'Trash.md': TRASH };

/** A task folder with these files and a home with no saved folder. A stand-in `open` is first on PATH, so nothing
    reaches the desktop app on this machine. */
function folder(files = FILES) {
  const root = mkdtempSync(join(tmpdir(), 'plaintask-mcp-'));
  made.push(root);
  const tasks = join(root, 'Tasks'), home = join(root, 'home'), bin = join(root, 'bin');
  for (const dir of [tasks, home, bin]) mkdirSync(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(tasks, name), text);
  writeFileSync(join(bin, 'open'), '#!/bin/sh\nprintf \'%s\\n\' "$@" >> "' + join(root, 'opened') + '"\n');
  chmodSync(join(bin, 'open'), 0o755);
  const env = { PATH: bin + ':' + process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, 'config') };
  const file = name => (existsSync(join(tasks, name)) ? readFileSync(join(tasks, name), 'utf8') : null);
  const bytes = () => ({ inbox: file('Inbox.md'), tasks: file('Tasks.md'), trash: file('Trash.md'), names: readdirSync(tasks).sort() });
  const cli = (...args) => spawnSync(command[0], [...command.slice(1), '--folder', tasks, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const opened = () => (existsSync(join(root, 'opened')) ? readFileSync(join(root, 'opened'), 'utf8') : '');
  return { root, tasks, home, env, file, bytes, cli, opened };
}

/** A running `plaintask mcp`, initialized. `request` resolves with the answer to one request; `call` with a tool's
    result as { text, isError }. `lines` is every line it wrote to stdout. */
async function server(env, args = []) {
  const child = spawn(command[0], [...command.slice(1), 'mcp', ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  servers.push(child);
  const waiting = new Map(), lines = [];
  let next = 1, stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  createInterface({ input: child.stdout }).on('line', line => {
    lines.push(line);
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = message => child.stdin.write(JSON.stringify(message) + '\n');
  const request = (method, params) => new Promise(resolve => {
    const id = next++;
    waiting.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, ...(params && { params }) });
  });
  const call = async (name, args = {}) => {
    const { result, error } = await request('tools/call', { name, arguments: args });
    assert.equal(error, undefined, 'a tool answers with a result, never a protocol error');
    assert.equal(result.content.length, 1);
    return { text: result.content[0].text, isError: result.isError === true };
  };
  const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const close = () => new Promise(resolve => { child.on('close', code => resolve({ code, stderr })); child.stdin.end(); });
  const raw = line => child.stdin.write(line + '\n');
  return { init, request, call, send, raw, lines, close, waiting };
}

const said = text => ({ text, isError: false });

test('initialize answers the version the client asked for, the tools capability and the instructions', async () => {
  const { env } = folder();
  const { init, request, close } = await server(env);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(init.result.serverInfo.name, 'plaintask');
  assert.match(init.result.instructions, /any part of its title, case ignored/);
  const unknown = await request('initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.match(unknown.result.protocolVersion, /^\d{4}-\d{2}-\d{2}$/, 'a version it does not know gets its latest');
  assert.deepEqual((await request('ping')).result, {});
  assert.equal((await request('resources/list')).error.code, -32601);
  assert.equal((await close()).code, 0);
});

test('five tools; none is destructive, since each change can be undone; the definitions stay small', async () => {
  const { env } = folder();
  const { init, request, close } = await server(env);
  const { tools } = (await request('tools/list')).result;
  assert.deepEqual(tools.map(tool => tool.name), ['list_tasks', 'add_task', 'change_task', 'task_folder', 'merge_conflict']);
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.equal(typeof tool.annotations[hint], 'boolean', tool.name + ' ' + hint);
    }
    assert.equal(tool.annotations.openWorldHint, false, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
  }
  assert.deepEqual(tools.find(tool => tool.name === 'list_tasks').annotations, {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  });
  const size = JSON.stringify(tools).length + init.result.instructions.length;
  assert.ok(size <= 3600, 'tools/list and the instructions are ' + size + ' bytes, sent to the model every turn: keep them at most 3600');
  await close();
});

test('no tool deletes a task for good: emptying the Trash is left to a person (docs/cli-principles.md, The MCP server)', () => {
  const source = readFileSync(path('../apps/cli/src/mcp.ts'), 'utf8');
  for (const name of ['emptyTrashIn', 'emptyTrash', 'empty_trash', 'destructiveHint: true']) {
    assert.equal(source.includes(name), false, 'apps/cli/src/mcp.ts names ' + name + ': an agent must not be able to delete tasks for good');
  }
});

/** The files with each id a change made up in place of its random letters. */
const withoutNewIds = files => Object.fromEntries(Object.entries(files)
  .map(([name, text]) => [name, typeof text === 'string' ? text.replace(/ \^(?!abc123|def456)[a-z0-9]{6}$/gm, ' ^new') : text]));

const PARITY = [
  [['list', 'inbox'], 'list_tasks', { list: 'inbox' }],
  [['list', 'trash'], 'list_tasks', { list: 'trash' }],
  [['add', 'Pay the tiler #home', '--to', 'today'], 'add_task', { title: 'Pay the tiler #home', list: 'today' }],
  [['add', 'Buy bread'], 'add_task', { title: 'Buy bread' }],
  [['done', 'tiler'], 'change_task', { task: 'tiler', action: 'done' }],
  [['reopen', 'water'], 'change_task', { task: 'water', action: 'reopen' }],
  [['rename', 'tiler', 'Call the plumber'], 'change_task', { task: 'tiler', action: 'rename', title: 'Call the plumber' }],
  [['plan', 'milk'], 'change_task', { task: 'milk', action: 'plan' }],
  [['plan', 'read a book'], 'change_task', { task: 'Read a book', action: 'plan' }],
  [['unplan', 'rent'], 'change_task', { task: 'rent', action: 'unplan' }],
  [['when', 'milk', '2999-03-01'], 'change_task', { task: 'milk', action: 'when', date: '2999-03-01' }],
  [['when', 'rent', 'none'], 'change_task', { task: 'rent', action: 'when', date: 'none' }],
  [['due', 'milk', '2999-03-01'], 'change_task', { task: 'milk', action: 'due', date: '2999-03-01' }],
  [['due', 'taxes', 'none'], 'change_task', { task: 'taxes', action: 'due', date: 'none' }],
  [['repeat', 'rent', 'weekly@mon,thu'], 'change_task', { task: 'rent', action: 'repeat', rule: 'weekly@mon,thu' }],
  [['repeat', 'rent', 'monthly@1/until-2027-06-30'], 'change_task', { task: 'rent', action: 'repeat', rule: 'monthly@1/until-2027-06-30' }],
  [['repeat', 'milk', 'weekly/1x'], 'change_task', { task: 'milk', action: 'repeat', rule: 'weekly/1x' }],
  [['repeat', 'taxes', 'never'], 'change_task', { task: 'taxes', action: 'repeat', rule: 'never' }],
  [['delete', 'flights'], 'change_task', { task: 'flights', action: 'delete' }],
  [['restore', 'shoes'], 'change_task', { task: 'shoes', action: 'restore' }],
];

test('each tool says the line its CLI command prints and leaves the same bytes', async () => {
  for (const [args, tool, input] of PARITY) {
    const byCli = folder(), byMcp = folder();
    const printed = byCli.cli(...args);
    assert.equal(printed.status, 0, args.join(' ') + ': ' + printed.stderr);
    const mcp = await server(byMcp.env, ['--folder', byMcp.tasks]);
    assert.deepEqual(await mcp.call(tool, input), said(printed.stdout.trimEnd()), args.join(' '));
    assert.deepEqual(withoutNewIds(byMcp.bytes()), withoutNewIds(byCli.bytes()), args.join(' '));
    await mcp.close();
  }
});

test('an empty list says the app\'s empty state, not nothing', async () => {
  const { env, tasks } = folder({});
  const { call, close } = await server(env, ['--folder', tasks]);
  assert.deepEqual(await call('list_tasks', { list: 'inbox' }), said('Inbox zero'));
  assert.deepEqual(await call('list_tasks', { list: 'today' }), said('All clear for today'));
  assert.deepEqual(await call('list_tasks', { list: 'trash' }), said('Trash is empty'));
  await close();
});

test('each change twice is the same as once: same line, no write (9)', async () => {
  const twice = PARITY.filter(([, tool]) => tool === 'change_task').filter(([args]) => args[0] !== 'reopen');
  for (const [args, tool, input] of twice) {
    const { env, tasks, bytes } = folder();
    const { call, close } = await server(env, ['--folder', tasks]);
    const first = await call(tool, input), after = bytes();
    assert.equal(first.isError, false, args.join(' ') + ': ' + first.text);
    assert.deepEqual(await call(tool, input), first, args.join(' '));
    assert.deepEqual(bytes(), after, args.join(' '));
    await close();
  }
});

test('text that names several tasks lists them and changes nothing; a listed title passed back names one (8, 15)', async () => {
  const { env, tasks, bytes } = folder({ 'Inbox.md': '- [ ] Call the tiler\n- [ ] Call the tiler back\n', 'Tasks.md': '- [ ] Call mum\n' });
  const { call, close } = await server(env, ['--folder', tasks]);
  const before = bytes();
  const several = await call('change_task', { task: 'call', action: 'done' });
  assert.equal(several.isError, true);
  assert.equal(several.text, '3 tasks match "call". Nothing changed. Pass one of these titles as task:\n  Inbox: Call the tiler\n  Inbox: Call the tiler back\n  Anytime: Call mum');
  assert.deepEqual(bytes(), before);
  assert.deepEqual(await call('change_task', { task: 'Call the tiler back', action: 'done' }), said('Completed: Call the tiler back'));
  await close();
});

test('a call that cannot be done is a tool error that says what to do, and writes nothing (10, 11, 15)', async () => {
  const { env, tasks, bytes } = folder();
  const { call, close } = await server(env, ['--folder', tasks]);
  const before = bytes();
  const refusals = [
    [['change_task', { task: 'zzz', action: 'done' }], /^No open task matches "zzz"\. See the titles with list_tasks\.$/],
    [['change_task', { task: 'zzz', action: 'restore' }], /list_tasks, list "trash"/],
    [['change_task', { task: 'zzz', action: 'unplan' }], /list_tasks, list "today"/],
    [['change_task', { task: 'milk', action: 'rename' }], /^rename needs title/],
    [['change_task', { task: 'milk', action: 'repeat' }], /^repeat needs rule/],
    [['change_task', { task: 'milk', action: 'repeat', rule: 'fortnightly' }], /"fortnightly" is not a repeat rule/],
    [['change_task', { task: 'milk', action: 'repeat', rule: 'daily/0x' }], /"daily\/0x" is not a repeat rule\. Use one such as .+ weekly\/until-2027-06-30, daily\/5x/],
    [['change_task', { task: 'milk', action: 'when' }], /^when needs date: YYYY-MM-DD, or none to remove it\.$/],
    [['change_task', { task: 'milk', action: 'due', date: '2027-13-01' }], /^"2027-13-01" is not a date\. Use YYYY-MM-DD/],
    [['change_task', { task: 'milk', action: 'finish' }], /^action must be one of: done, reopen, rename, plan, unplan, when, due, repeat, delete, restore, claim, release\.$/],
    [['list_tasks', { list: 'someday' }], /^list must be one of: inbox, today, upcoming, anytime, trash\.$/],
    [['add_task', { title: 'Pay rent', list: 'trash' }], /^list must be one of: inbox, today, upcoming, anytime\.$/],
    [['add_task', { title: '   ' }], /^title: /],
    [['task_folder', { action: 'set' }], /^set needs path/],
    [['no_such_tool', {}], /^There is no tool "no_such_tool"\. The tools are list_tasks, add_task/],
    [['empty_trash', {}], /^There is no tool "empty_trash"\. The tools are list_tasks, add_task, change_task, task_folder, merge_conflict\.$/],
  ];
  for (const [[tool, input], wanted] of refusals) {
    const result = await call(tool, input);
    assert.equal(result.isError, true, tool + ' ' + JSON.stringify(input));
    assert.match(result.text, wanted);
  }
  assert.deepEqual(bytes(), before);
  assert.deepEqual(await call('list_tasks', { list: 'inbox' }), said('- Buy milk\n- Call the tiler #home'), 'the server still answers after the refusals');
  await close();
});

test('changes sent at once are saved one after the other, so none is lost', async () => {
  const { env, tasks, file } = folder({});
  const { call, close } = await server(env, ['--folder', tasks]);
  const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  const results = await Promise.all(titles.map(title => call('add_task', { title })));
  assert.deepEqual(results, titles.map(title => said('Added to Inbox: ' + title)));
  assert.equal(file('Inbox.md'), titles.map(title => '- [ ] ' + title + '\n').join(''));
  await close();
});

test('several tasks created at once with a when all leave the Inbox', async () => {
  const soon = dayFromToday(3), later = dayFromToday(7);
  const { env, tasks, file } = folder({});
  const { call, close } = await server({
    ...env,
    PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: new Date(freezeNow()).toISOString(),
    NODE_OPTIONS: '--import ' + path('./clock-preload.mjs'),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
  }, ['--folder', tasks]);
  const made = [['Book flights', soon], ['See the dentist', later]];
  const results = await Promise.all(made.map(([title, when]) => call('add_task', { title: title + ' when:' + when })));
  assert.deepEqual(results, made.map(([title]) => said('Added to Upcoming: ' + title)));
  assert.equal(file('Inbox.md'), null, 'a when is not saved in the Inbox');
  assert.match(file('Tasks.md'), new RegExp('^- \\[ \\] Book flights when:' + soon + ' \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:' + later + ' \\^[a-z0-9]{6}\\n$'));
  await close();
});

test('add_task takes a when word out of the title and plans that day', async () => {
  const tomorrow = dayFromToday(1);
  const { env, tasks, file } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const { call, close } = await server({
    ...env,
    PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: new Date(freezeNow()).toISOString(),
    NODE_OPTIONS: '--import ' + path('./clock-preload.mjs'),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
  }, ['--folder', tasks]);
  assert.deepEqual(await call('add_task', { title: 'Water plants when:tomorrow' }), said('Added to Upcoming: Water plants'));
  assert.equal(file('Inbox.md'), '- [ ] Buy milk\n');
  assert.match(file('Tasks.md'), new RegExp('^- \\[ \\] Water plants when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(await call('add_task', { title: 'Call mom when:today', list: 'inbox' }), said('Added to Today: Call mom'));
  assert.deepEqual(await call('add_task', { title: 'Pack the bag when:tomorrow', list: 'upcoming' }), said('Added to Upcoming: Pack the bag'));
  assert.deepEqual(await call('add_task', { title: 'Fold laundry when:today', list: 'today' }), said('Added to Today: Fold laundry'));
  assert.deepEqual(await call('add_task', { title: 'Learn to sail when:someday', list: 'anytime' }), said('Added to Anytime: Learn to sail'));
  assert.deepEqual(await call('add_task', { title: 'Mend the gate when:nextweek', list: 'upcoming' }), said('Added to Upcoming: Mend the gate when:nextweek'));
  assert.match(file('Tasks.md'), new RegExp('Pack the bag when:' + tomorrow + '\n- \\[ \\] Fold laundry when:' + dayFromToday(0) + '\n- \\[ \\] Learn to sail when:someday\n- \\[ \\] Mend the gate when:nextweek when:' + tomorrow + '\n$'));
  assert.doesNotMatch(file('Tasks.md'), /when:tomorrow|when:today/);
  const before = file('Tasks.md');
  const refused = await call('add_task', { title: 'when:tomorrow', list: 'upcoming' });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /Give the task a name first/);
  assert.equal(file('Tasks.md'), before);
  await close();
});

test('the folder is found on each call, so one set by the CLI or the app while the server runs is used (Parity)', async () => {
  const { env, tasks, root, cli, opened } = folder();
  const { call, close } = await server(env);
  const none = await call('list_tasks', { list: 'inbox' });
  assert.equal(none.isError, true);
  assert.match(none.text, /task_folder, action "set"/);
  assert.deepEqual(await call('task_folder', { action: 'show' }), { text: none.text, isError: true });
  const other = join(root, 'Other');
  mkdirSync(other);
  writeFileSync(join(other, 'Inbox.md'), '- [ ] From the app\n');
  mkdirSync(join(env.XDG_CONFIG_HOME, 'plaintask'), { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, 'plaintask', 'app-folder'), other + '\n');
  assert.deepEqual(await call('list_tasks', { list: 'inbox' }), said('- From the app'), 'the desktop app\'s folder, with none set');
  assert.deepEqual(await call('task_folder', { action: 'set', path: tasks }), said('Task folder: ' + tasks));
  assert.deepEqual(await call('task_folder', { action: 'show' }), said(tasks));
  assert.equal(cli('list', 'inbox').stdout, '- Buy milk\n- Call the tiler #home\n', 'the CLI sees the folder the server set');
  assert.deepEqual(await call('task_folder', { action: 'link' }), said('Linked. The desktop app and plaintask use: ' + tasks));
  assert.match(opened(), new RegExp('com\\.airshiplabs\\.plaintask\\n' + tasks.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await close();
});

test('a folder that is gone is named with what to do, and the server keeps answering (10)', async () => {
  const { env, tasks, root } = folder();
  const { call, close } = await server(env, ['--folder', join(root, 'Gone')]);
  const gone = await call('change_task', { task: 'milk', action: 'done' });
  assert.equal(gone.isError, true);
  assert.equal(gone.text, 'The task folder cannot be found: ' + join(root, 'Gone') + '. Change --folder in this server\'s config.');
  await close();
  const unfixed = await server({ ...env, XDG_CONFIG_HOME: join(root, 'config') });
  mkdirSync(join(root, 'config', 'plaintask'), { recursive: true });
  writeFileSync(join(root, 'config', 'plaintask', 'folder'), join(root, 'Gone') + '\n');
  assert.equal((await unfixed.call('list_tasks', { list: 'inbox' })).text, 'The task folder cannot be found: ' + join(root, 'Gone') + '. Set it again with task_folder, action "set".');
  assert.deepEqual(await unfixed.call('task_folder', { action: 'set', path: tasks }), said('Task folder: ' + tasks));
  await unfixed.close();
});

test('a server whose folder --folder or PLAINTASK_ROOT fixes refuses to set or link another, and saves nothing', async () => {
  const { env, tasks, root, opened } = folder();
  const saved = join(env.XDG_CONFIG_HOME, 'plaintask', 'folder');
  for (const [extra, args, fixed] of [[{}, ['--folder', tasks], '--folder'], [{ PLAINTASK_ROOT: tasks }, [], '$PLAINTASK_ROOT']]) {
    const { call, close } = await server({ ...env, ...extra }, args);
    for (const action of ['set', 'link']) {
      const result = await call('task_folder', { action, path: root });
      assert.equal(result.isError, true, fixed + ' ' + action);
      assert.equal(result.text, 'This server was started with ' + fixed + ', so it uses that folder whatever is saved, and cannot ' + action
        + ' one. Change ' + fixed + ' in its config, or use the plaintask command.');
    }
    assert.deepEqual(await call('task_folder', { action: 'show' }), said(tasks));
    await close();
  }
  assert.equal(existsSync(saved), false, 'no folder was saved');
  assert.equal(opened(), '', 'the desktop app was not opened');
});

test('stdout holds only JSON-RPC; a line that is not JSON gets a parse error and the next request is answered (12)', async () => {
  const { env, tasks } = folder();
  const mcp = await server(env, ['--folder', tasks]);
  const parsed = new Promise(resolve => mcp.waiting.set(null, resolve));
  mcp.raw('not json');
  assert.equal((await parsed).error.code, -32700);
  mcp.send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } });
  assert.deepEqual(await mcp.call('list_tasks', { list: 'today' }), said('- Pay rent when:2026-01-01\n- File taxes due:2026-01-01 #admin'));
  const { code, stderr } = await mcp.close();
  assert.equal(code, 0);
  assert.equal(stderr, '');
  for (const line of mcp.lines) assert.equal(JSON.parse(line).jsonrpc, '2.0');
});

test('list_tasks names a conflict copy, and merge_conflict keeps every task line of both files', async () => {
  const original = '# Inbox\n\n- [ ] Buy milk\n';
  const copy = '# Inbox\n\n- [ ] Buy milk\n- [ ] From the other phone\n';
  const { env, tasks, file, cli } = folder({ 'Inbox.md': original, 'Inbox 2.md': copy });
  const listed = cli('list', 'inbox');
  assert.match(listed.stderr, /Inbox 2\.md is a sync conflict copy/);
  const mcp = await server(env, ['--folder', tasks]);
  const seen = await mcp.call('list_tasks', { list: 'inbox' });
  assert.match(seen.text, /Inbox 2\.md is a sync conflict copy/, 'the MCP server reports the same copy');
  assert.match(seen.text, /^- Buy milk/m);
  const merged = await mcp.call('merge_conflict', { action: 'merge' });
  assert.equal(merged.isError, false, merged.text);
  assert.match(merged.text, /^Merged Inbox 2\.md into Inbox\.md/);
  const inbox = file('Inbox.md');
  for (const line of ['- [ ] Buy milk', '- [ ] From the other phone']) assert.ok(inbox.includes(line), line);
  assert.equal(file('Inbox 2.md'), null);
  const archived = readdirSync(join(tasks, '.plaintask', 'conflicts'));
  assert.equal(readFileSync(join(tasks, '.plaintask', 'conflicts', archived[0]), 'utf8'), copy);
  const kept = await mcp.call('merge_conflict', { action: 'keep' });
  assert.equal(kept.text, 'No sync conflict copy');
  await mcp.close();
});

test('merge_conflict keep writes !keep, and the copy is then not reported', async () => {
  const { env, tasks, file } = folder({ 'Inbox.md': '- [ ] Buy milk\n', 'Phase.md': '- [ ] A project\n', 'Phase 2.md': '- [ ] Kept\n' });
  const mcp = await server(env, ['--folder', tasks]);
  const kept = await mcp.call('merge_conflict', { action: 'keep', name: 'Phase 2.md' });
  assert.equal(kept.isError, false, kept.text);
  assert.equal(kept.text, 'Kept Phase 2.md separate');
  assert.equal(file('.plaintask/ignore'), '!keep Phase 2.md\n');
  const again = await mcp.call('merge_conflict', { action: 'keep', name: 'Phase 2.md' });
  assert.equal(again.text, 'Kept Phase 2.md separate');
  assert.equal(file('.plaintask/ignore'), '!keep Phase 2.md\n', 'keeping it again writes nothing');
  const seen = await mcp.call('list_tasks', { list: 'inbox' });
  assert.equal(seen.text, '- Buy milk');
  await mcp.close();
});

test('mcp takes only --folder (11)', () => {
  const { cli, env } = folder();
  const extra = spawnSync(command[0], [...command.slice(1), 'mcp', 'now'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /^plaintask: mcp takes no arguments, and got 1\./);
  const json = spawnSync(command[0], [...command.slice(1), 'mcp', '--json'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(json.status, 2);
  assert.equal(cli('--help').stdout.includes('plaintask mcp '), true);
});
