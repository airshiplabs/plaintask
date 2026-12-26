// mcp.test.mjs - `plaintask mcp` as an agent app sees it: builds apps/cli into one file, starts `plaintask mcp` on a
// temporary task folder, speaks JSON-RPC to it over stdin and stdout, and checks each answer and the bytes of the files.
// Each tool is held to the CLI command it mirrors: same line, same bytes (docs/cli-principles/parity.md).
//   node --test tests/mcp.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
  for (const [name, text] of Object.entries(files)) {
    const at = join(tasks, name);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
  }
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
async function server(env, args = [], start = [...command, 'mcp']) {
  const child = spawn(start[0], [...start.slice(1), ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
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

test('seven tools; none is destructive, since each change can be undone; the definitions stay small', async () => {
  const { env } = folder();
  const { init, request, close } = await server(env);
  const { tools } = (await request('tools/list')).result;
  assert.deepEqual(tools.map(tool => tool.name), ['view', 'capture', 'plan', 'done', 'projects', 'find', 'sync_status']);
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.equal(typeof tool.annotations[hint], 'boolean', tool.name + ' ' + hint);
    }
    assert.equal(tool.annotations.openWorldHint, false, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
  }
  assert.deepEqual(tools.find(tool => tool.name === 'view').annotations, {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  });
  for (const name of ['view', 'projects', 'find', 'sync_status']) assert.equal(tools.find(tool => tool.name === name).annotations.readOnlyHint, true, name);
  for (const name of ['capture', 'plan', 'done']) assert.equal(tools.find(tool => tool.name === name).annotations.readOnlyHint, false, name);
  const size = JSON.stringify(tools).length + init.result.instructions.length;
  assert.ok(size <= 3900, 'tools/list and the instructions are ' + size + ' bytes, sent to the model every turn: keep them at most 3900');
  await close();
});

test('no tool deletes a task for good: emptying the Trash is left to a person (docs/cli-principles/mcp-server.md)', () => {
  const source = readFileSync(path('../apps/cli/src/mcp.ts'), 'utf8');
  for (const name of ['emptyTrashIn', 'emptyTrash', 'empty_trash', 'destructiveHint: true']) {
    assert.equal(source.includes(name), false, 'apps/cli/src/mcp.ts names ' + name + ': an agent must not be able to delete tasks for good');
  }
});

/** The files with each id a change made up in place of its random letters. */
const withoutNewIds = files => Object.fromEntries(Object.entries(files)
  .map(([name, text]) => [name, typeof text === 'string' ? text.replace(/ \^(?!abc123|def456)[a-z0-9]{6}$/gm, ' ^new') : text]));

const PARITY = [
  [['view', 'inbox'], 'view', { view: 'inbox' }],
  [['view', 'trash'], 'view', { view: 'trash' }],
  [['capture', 'Pay the tiler #home', '--to', 'today'], 'capture', { title: 'Pay the tiler #home', view: 'today' }],
  [['capture', 'Buy bread'], 'capture', { title: 'Buy bread' }],
  [['done', 'tiler'], 'done', { task: 'tiler' }],
  [['reopen', 'water'], 'plan', { task: 'water', action: 'reopen' }],
  [['rename', 'tiler', 'Call the plumber'], 'plan', { task: 'tiler', action: 'rename', title: 'Call the plumber' }],
  [['plan', 'milk'], 'plan', { task: 'milk', action: 'plan' }],
  [['plan', 'read a book'], 'plan', { task: 'Read a book', action: 'plan' }],
  [['unplan', 'rent'], 'plan', { task: 'rent', action: 'unplan' }],
  [['when', 'milk', '2999-03-01'], 'plan', { task: 'milk', action: 'when', date: '2999-03-01' }],
  [['when', 'rent', 'none'], 'plan', { task: 'rent', action: 'when', date: 'none' }],
  [['due', 'milk', '2999-03-01'], 'plan', { task: 'milk', action: 'due', date: '2999-03-01' }],
  [['due', 'taxes', 'none'], 'plan', { task: 'taxes', action: 'due', date: 'none' }],
  [['repeat', 'rent', 'weekly@mon,thu'], 'plan', { task: 'rent', action: 'repeat', rule: 'weekly@mon,thu' }],
  [['repeat', 'rent', 'monthly@1/until-2027-06-30'], 'plan', { task: 'rent', action: 'repeat', rule: 'monthly@1/until-2027-06-30' }],
  [['repeat', 'milk', 'weekly/1x'], 'plan', { task: 'milk', action: 'repeat', rule: 'weekly/1x' }],
  [['repeat', 'taxes', 'never'], 'plan', { task: 'taxes', action: 'repeat', rule: 'never' }],
  [['delete', 'flights'], 'plan', { task: 'flights', action: 'delete' }],
  [['restore', 'shoes'], 'plan', { task: 'shoes', action: 'restore' }],
  [['sync-status'], 'sync_status', {}],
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
  const byCli = folder(), byMcp = folder();
  for (const { home } of [byCli, byMcp]) {
    mkdirSync(join(home, 'config', 'plaintask'), { recursive: true });
    writeFileSync(join(home, 'config', 'plaintask', 'sync-status'), '{"v":1,"state":');
  }
  const unreadable = byCli.cli('sync-status');
  assert.equal(unreadable.status, 1, 'sync-status with an unreadable status file: ' + unreadable.stderr);
  const mcp = await server(byMcp.env, ['--folder', byMcp.tasks]);
  assert.deepEqual(await mcp.call('sync_status', {}), { text: unreadable.stderr.replace(/^plaintask: /, '').trimEnd(), isError: true }, 'sync_status with an unreadable status file');
  await mcp.close();
});

test('an empty list says the app\'s empty state, not nothing', async () => {
  const { env, tasks } = folder({});
  const { call, close } = await server(env, ['--folder', tasks]);
  assert.deepEqual(await call('view', { view: 'inbox' }), said('Inbox zero'));
  assert.deepEqual(await call('view', { view: 'today' }), said('All clear for today'));
  assert.deepEqual(await call('view', { view: 'trash' }), said('Trash is empty'));
  await close();
});

test('each change twice is the same as once: same line, no write (9)', async () => {
  const twice = PARITY.filter(([, tool]) => tool === 'plan' || tool === 'done').filter(([args]) => args[0] !== 'reopen');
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
  const several = await call('done', { task: 'call' });
  assert.equal(several.isError, true);
  assert.equal(several.text, '3 tasks match "call". Nothing changed. Pass one of these titles as task:\n  Inbox: Call the tiler\n  Inbox: Call the tiler back\n  Anytime: Call mum');
  assert.deepEqual(bytes(), before);
  assert.deepEqual(await call('done', { task: 'Call the tiler back' }), said('Completed: Call the tiler back'));
  await close();
});

test('a call that cannot be done is a tool error that says what to do, and writes nothing (10, 11, 15)', async () => {
  const { env, tasks, bytes } = folder();
  const { call, close } = await server(env, ['--folder', tasks]);
  const before = bytes();
  const refusals = [
    [['done', { task: 'zzz' }], /^No open task matches "zzz"\. See the titles with find "zzz"\.$/],
    [['plan', { task: 'zzz', action: 'restore' }], /view "trash"/],
    [['plan', { task: 'zzz', action: 'unplan' }], /view "today"/],
    [['plan', { task: 'milk', action: 'rename' }], /^rename needs title/],
    [['plan', { task: 'milk', action: 'repeat' }], /^repeat needs rule/],
    [['plan', { task: 'milk', action: 'repeat', rule: 'fortnightly' }], /"fortnightly" is not a repeat rule/],
    [['plan', { task: 'milk', action: 'repeat', rule: 'daily/0x' }], /"daily\/0x" is not a repeat rule\. Use one such as .+ weekly\/until-2027-06-30, daily\/5x/],
    [['plan', { task: 'milk', action: 'when' }], /^when needs date: YYYY-MM-DD, or none to remove it\.$/],
    [['plan', { task: 'milk', action: 'due', date: '2027-13-01' }], /^"2027-13-01" is not a date\. Use YYYY-MM-DD/],
    [['plan', { task: 'milk', action: 'finish' }], /^action must be one of: reopen, rename, plan, unplan, when, due, repeat, delete, restore, claim, release\.$/],
    [['plan', { task: 'milk', action: 'done' }], /^Tick a task off with done\.$/],
    [['view', { view: 'someday' }], /^view must be one of: inbox, today, upcoming, anytime, trash\.$/],
    [['capture', { title: 'Pay rent', view: 'trash' }], /^view must be one of: inbox, today, upcoming, anytime\.$/],
    [['capture', { title: '   ' }], /^title: /],
    [['find', {}], /^words must be the text to find\.$/],
    [['no_such_tool', {}], /^There is no tool "no_such_tool"\. The tools are view, capture, plan, done, projects, find, sync_status\.$/],
    [['empty_trash', {}], /^There is no tool "empty_trash"\. The tools are view, capture, plan, done, projects, find, sync_status\.$/],
  ];
  for (const [[tool, input], wanted] of refusals) {
    const result = await call(tool, input);
    assert.equal(result.isError, true, tool + ' ' + JSON.stringify(input));
    assert.match(result.text, wanted);
  }
  assert.deepEqual(bytes(), before);
  assert.deepEqual(await call('view', { view: 'inbox' }), said('- Buy milk\n- Call the tiler #home'), 'the server still answers after the refusals');
  await close();
});

test('changes sent at once are saved one after the other, so none is lost', async () => {
  const { env, tasks, file } = folder({});
  const { call, close } = await server(env, ['--folder', tasks]);
  const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  const results = await Promise.all(titles.map(title => call('capture', { title })));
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
  const results = await Promise.all(made.map(([title, when]) => call('capture', { title: title + ' when:' + when })));
  assert.deepEqual(results, made.map(([title]) => said('Added to Upcoming: ' + title)));
  assert.equal(file('Inbox.md'), null, 'a when is not saved in the Inbox');
  assert.match(file('Tasks.md'), new RegExp('^- \\[ \\] Book flights when:' + soon + ' \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:' + later + ' \\^[a-z0-9]{6}\\n$'));
  await close();
});

test('capture takes a when word out of the title and plans that day', async () => {
  const tomorrow = dayFromToday(1);
  const { env, tasks, file } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const { call, close } = await server({
    ...env,
    PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: new Date(freezeNow()).toISOString(),
    NODE_OPTIONS: '--import ' + path('./clock-preload.mjs'),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
  }, ['--folder', tasks]);
  assert.deepEqual(await call('capture', { title: 'Water plants when:tomorrow' }), said('Added to Upcoming: Water plants'));
  assert.equal(file('Inbox.md'), '- [ ] Buy milk\n');
  assert.match(file('Tasks.md'), new RegExp('^- \\[ \\] Water plants when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(await call('capture', { title: 'Call mom when:today', view: 'inbox' }), said('Added to Today: Call mom'));
  assert.deepEqual(await call('capture', { title: 'Pack the bag when:tomorrow', view: 'upcoming' }), said('Added to Upcoming: Pack the bag'));
  assert.deepEqual(await call('capture', { title: 'Fold laundry when:today', view: 'today' }), said('Added to Today: Fold laundry'));
  assert.deepEqual(await call('capture', { title: 'Learn to sail when:someday', view: 'anytime' }), said('Added to Anytime: Learn to sail'));
  assert.deepEqual(await call('capture', { title: 'Mend the gate when:nextweek', view: 'upcoming' }), said('Added to Upcoming: Mend the gate when:nextweek'));
  assert.match(file('Tasks.md'), new RegExp('Pack the bag when:' + tomorrow + '\n- \\[ \\] Fold laundry when:' + dayFromToday(0) + '\n- \\[ \\] Learn to sail when:someday\n- \\[ \\] Mend the gate when:nextweek when:' + tomorrow + '\n$'));
  assert.doesNotMatch(file('Tasks.md'), /when:tomorrow|when:today/);
  const before = file('Tasks.md');
  const refused = await call('capture', { title: 'when:tomorrow', view: 'upcoming' });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /Give the task a name first/);
  assert.equal(file('Tasks.md'), before);
  await close();
});

test('capture refuses a title made only of when: tokens', async () => {
  const tomorrow = dayFromToday(1);
  const { env, tasks, file } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const { call, close } = await server({
    ...env,
    PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: new Date(freezeNow()).toISOString(),
    NODE_OPTIONS: '--import ' + path('./clock-preload.mjs'),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
  }, ['--folder', tasks]);
  const refused = text => ({ text, isError: true });
  const noName = refused('title: Give the task a name first.');
  assert.deepEqual(await call('capture', { title: 'when:tomorrow   when:today' }), noName);
  assert.deepEqual(await call('capture', { title: '  when:today when:tomorrow when:monday  ' }), noName);
  assert.equal(file('Inbox.md'), '- [ ] Buy milk\n');
  assert.equal(file('Tasks.md'), null);
  assert.deepEqual(await call('capture', { title: 'Call the tiler when:tomorrow when:today' }), said('Added to Upcoming: Call the tiler'));
  assert.match(file('Tasks.md'), new RegExp('^- \\[ \\] Call the tiler when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.equal(file('Inbox.md'), '- [ ] Buy milk\n');
  await close();
});

test('the folder is found on each call, so one set by the CLI or the app while the server runs is used (Parity)', async () => {
  const { env, tasks, root, cli } = folder();
  const { call, close } = await server(env);
  const none = await call('view', { view: 'inbox' });
  assert.equal(none.isError, true);
  assert.match(none.text, /plaintask folder <path>/);
  const other = join(root, 'Other');
  mkdirSync(other);
  writeFileSync(join(other, 'Inbox.md'), '- [ ] From the app\n');
  mkdirSync(join(env.XDG_CONFIG_HOME, 'plaintask'), { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, 'plaintask', 'app-folder'), other + '\n');
  assert.deepEqual(await call('view', { view: 'inbox' }), said('- From the app'), 'the desktop app\'s folder, with none set');
  assert.equal(cli('folder', tasks).status, 0);
  assert.deepEqual(await call('view', { view: 'inbox' }), said('- Buy milk\n- Call the tiler #home'), 'a folder set with the CLI while the server runs');
  await close();
});

test('a folder that is gone is named with what to do, and the server keeps answering (10)', async () => {
  const { env, root } = folder();
  const { call, close } = await server(env, ['--folder', join(root, 'Gone')]);
  const gone = await call('done', { task: 'milk' });
  assert.equal(gone.isError, true);
  assert.equal(gone.text, 'The task folder cannot be found: ' + join(root, 'Gone') + '. Change --folder in this server\'s config.');
  await close();
  const unfixed = await server({ ...env, XDG_CONFIG_HOME: join(root, 'config') });
  mkdirSync(join(root, 'config', 'plaintask'), { recursive: true });
  writeFileSync(join(root, 'config', 'plaintask', 'folder'), join(root, 'Gone') + '\n');
  assert.equal((await unfixed.call('view', { view: 'inbox' })).text, 'The task folder cannot be found: ' + join(root, 'Gone') + '. Set it again with: plaintask folder <path>.');
  assert.deepEqual(await unfixed.call('projects'), { text: 'The task folder cannot be found: ' + join(root, 'Gone') + '. Set it again with: plaintask folder <path>.', isError: true });
  await unfixed.close();
});

test('a server uses the folder --folder or PLAINTASK_ROOT fixes, and has no tool to set another', async () => {
  const { env, tasks, opened } = folder();
  const saved = join(env.XDG_CONFIG_HOME, 'plaintask', 'folder');
  for (const [extra, args] of [[{}, ['--folder', tasks]], [{ PLAINTASK_ROOT: tasks }, []]]) {
    const { call, request, close } = await server({ ...env, ...extra }, args);
    assert.deepEqual(await call('view', { view: 'inbox' }), said('- Buy milk\n- Call the tiler #home'));
    const names = (await request('tools/list')).result.tools.map(tool => tool.name);
    assert.equal(names.includes('task_folder'), false);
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
  assert.deepEqual(await mcp.call('view', { view: 'today' }), said('- Pay rent when:2026-01-01\n- File taxes due:2026-01-01 #admin'));
  const { code, stderr } = await mcp.close();
  assert.equal(code, 0);
  assert.equal(stderr, '');
  for (const line of mcp.lines) assert.equal(JSON.parse(line).jsonrpc, '2.0');
});

test('projects, find and view of a project say what the CLI prints and write nothing', async () => {
  const { env, tasks, cli } = folder({ 'Inbox.md': '- [ ] Buy milk\n  oat milk\n' });
  mkdirSync(join(tasks, 'Work'));
  writeFileSync(join(tasks, 'Work', 'Q1 launch.md'), '---\ndeadline: 2026-12-31\n---\n- [ ] Order tiles\n  measure the hallway\n');
  const mcp = await server(env, ['--folder', tasks]);
  const before = readFileSync(join(tasks, 'Work', 'Q1 launch.md'), 'utf8');
  for (const [args, tool, input] of [
    [['projects'], 'projects', {}],
    [['find', 'hallway'], 'find', { words: 'hallway' }],
    [['find', 'oat'], 'find', { words: 'oat' }],
    [['view', 'Q1 launch'], 'view', { view: 'Q1 launch' }],
  ]) {
    const printed = cli(...args);
    assert.equal(printed.status, 0, args.join(' ') + ': ' + printed.stderr);
    assert.deepEqual(await mcp.call(tool, input), said(printed.stdout.trimEnd()), args.join(' '));
  }
  assert.equal(readFileSync(join(tasks, 'Work', 'Q1 launch.md'), 'utf8'), before);
  await mcp.close();
});

test('project ambiguity gives distinct names accepted by both CLI and MCP (15)', async () => {
  const { env, tasks, cli } = folder();
  mkdirSync(join(tasks, 'Work'));
  writeFileSync(join(tasks, 'Work/Launch.md'), '- [ ] Launch task\n');
  writeFileSync(join(tasks, 'Work/Q1.md'), '---\ntitle: Launch\n---\n- [ ] Quarter task\n');
  const mcp = await server(env, ['--folder', tasks]);
  const ambiguous = cli('view', 'Work/Launch');
  assert.equal(ambiguous.status, 1);
  assert.match(ambiguous.stderr, /\n  Work\/Launch\.md\n  Work\/Q1\.md\n?$/);
  const reply = await mcp.call('view', { view: 'Work/Launch' });
  assert.equal(reply.isError, true);
  assert.match(reply.text, /\n  Work\/Launch\.md\n  Work\/Q1\.md$/);
  assert.equal(cli('view', 'Work/Launch.md').stdout, '- Launch task\n');
  assert.deepEqual(await mcp.call('view', { view: 'Work/Q1.md' }), said('- Quarter task'));
  await mcp.close();
});

test('done and plan change a task in a project file the same way as the command', async () => {
  const kitchen = '---\ntitle: Kitchen renovation\n---\n- [ ] Call the tiler\n- [ ] Order cabinets due:2027-01-20 #home\n';
  const { env, tasks, file } = folder({ 'Home/Kitchen renovation.md': kitchen });
  const { call, close } = await server(env, ['--folder', tasks]);
  assert.deepEqual(await call('plan', { action: 'when', task: 'cabinets', date: '2026-12-28' }), said('Planned for Mon 28 Dec: Order cabinets'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n- [ ] Call the tiler\n- [ ] Order cabinets due:2027-01-20 #home when:2026-12-28\n');
  assert.deepEqual(await call('done', { task: 'tiler' }), said('Completed: Call the tiler'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n- [x] Call the tiler done:' + dayFromToday(0) + '\n- [ ] Order cabinets due:2027-01-20 #home when:2026-12-28\n');
  await close();
});

test('mcp takes only --folder (11)', () => {
  const { cli, env } = folder();
  const extra = spawnSync(command[0], [...command.slice(1), 'mcp', 'now'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /^plaintask: mcp takes no arguments, and got 1\./);
  const json = spawnSync(command[0], [...command.slice(1), 'mcp', '--json'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(json.status, 2);
  assert.equal(cli('--help').stdout.includes('plaintask connect '), true);
});

/** `plaintask-mcp` as npm installs it: a symlink in a bin folder to the file in the package. */
function installedMcp(root) {
  const bin = join(root, 'plaintask-mcp');
  symlinkSync(join(built, 'plaintask-mcp.mjs'), bin);
  return bin;
}
const npmOnly = process.env.PLAINTASK_BIN ? 'PLAINTASK_BIN is one executable, with no plaintask-mcp beside it' : false;

test('plaintask-mcp with no arguments is the MCP server, so an agent app config is one command', { skip: npmOnly }, async () => {
  const { root, env, tasks, file } = folder();
  const bin = installedMcp(root);
  const { init, call, close } = await server({ ...env, PLAINTASK_ROOT: tasks }, [], [bin]);
  assert.equal(init.result.serverInfo.name, 'plaintask');
  assert.deepEqual(await call('capture', { title: 'Feed the cat' }), said('Added to Inbox: Feed the cat'));
  assert.match(file('Inbox.md'), /^- \[ \] Feed the cat$/m);
  assert.deepEqual(await close(), { code: 0, stderr: '' });
});

test('plaintask-mcp starts the bundle it was built with, whatever that file is called', { skip: npmOnly }, () => {
  const { root } = folder();
  const bundle = join(root, 'other.mjs');
  execFileSync(process.execPath, [path('../apps/cli/build.mjs'), bundle]);
  const said = spawnSync(process.execPath, [join(root, 'plaintask-mcp.mjs'), '--version'], { encoding: 'utf8' });
  assert.deepEqual([said.status, said.stderr], [0, '']);
});

test('plaintask-mcp takes only --folder, as plaintask mcp does (11)', { skip: npmOnly }, async () => {
  const { root, env, tasks } = folder();
  const bin = installedMcp(root);
  const { call, close } = await server(env, ['--folder', tasks], [bin]);
  assert.match((await call('view', { view: 'inbox' })).text, /Buy milk/);
  assert.equal((await close()).code, 0);
  const extra = spawnSync(bin, ['now'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(extra.status, 2);
  assert.match(extra.stderr, /^plaintask: mcp takes no arguments, and got 1\./);
});

test('view, projects and find end with a warning that names a conflict copy, as the CLI does', async () => {
  const { tasks, env, cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy milk\n', 'Inbox 2.md': '- [ ] Other Mac\n', 'Phase.md': '- [ ] Plan\n', 'Phase 2.md': '- [ ] Other plan\n' });
  const before = bytes();
  const { call } = await server(env, ['--folder', tasks]);
  const said = (...args) => cli(...args).stderr.trim().split('\n').map(line => line.replace(/^plaintask: /, 'Warning: ')).join('\n');
  assert.match(said('view', 'inbox'), /^Warning: Inbox 2\.md looks like a conflict copy of Inbox\.md, so its tasks are not shown\./);
  assert.deepEqual(await call('view', { view: 'inbox' }), { text: '- Buy milk\n\n' + said('view', 'inbox'), isError: false });
  assert.deepEqual(await call('view', { view: 'today' }), { text: 'All clear for today\n\n' + said('view', 'today'), isError: false });
  assert.deepEqual(await call('view', { view: 'Phase' }), { text: '- Plan\n\n' + said('view', 'Phase'), isError: false });
  assert.deepEqual(await call('projects', {}), { text: 'Phase\n\n' + said('projects'), isError: false });
  assert.deepEqual(await call('find', { words: 'other' }), { text: said('find', 'other'), isError: false });
  assert.deepEqual(bytes(), before);
});
