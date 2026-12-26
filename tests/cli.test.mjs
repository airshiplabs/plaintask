// cli.test.mjs - the `plaintask` command as it ships: builds apps/cli into one file, runs it on a temporary task folder
// with no terminal attached, and checks what it prints, its exit code, and the bytes of Inbox.md and Tasks.md.
// Each test names the principle of docs/cli-principles/ it holds the CLI to.
//   node --test tests/cli.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import './clock-preload.mjs';
import { dayFromToday, freezeNow } from './clock.mjs';

const path = rel => fileURLToPath(new URL(rel, import.meta.url));
const built = mkdtempSync(join(tmpdir(), 'plaintask-cli-build-'));
const BIN = join(built, 'plaintask.mjs');
const PRELOAD = path('./clock-preload.mjs');
let TODAY, TRASH, DELETED_RECENT, DELETED_OLDER;

const made = [built];
before(() => {
  TODAY = dayFromToday(0);
  // Older than today, and not tied with it: a pin on or before the old fixed days (20 and 28 Nov 2026) used to
  // sort a task deleted today after the fixtures.
  DELETED_RECENT = dayFromToday(-3);
  DELETED_OLDER = dayFromToday(-11);
  TRASH = '- [ ] Old shoes #home from:Tasks.md deleted:' + DELETED_OLDER + ' ^abc123\n  size 9\n- [x] Old receipt done:2026-11-01 from:Inbox.md deleted:' + DELETED_RECENT + ' ^def456\n';
  execFileSync(process.execPath, [path('../apps/cli/build.mjs'), BIN]);
  symlinkSync(path('../apps/cli/node_modules'), join(built, 'node_modules'), 'dir');
});
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A task folder with these files, and a home with no saved folder. A stand-in `open` is first on PATH, so no run
    reaches the desktop app installed on this machine; `opened()` is what it was called with. */
function folder(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'plaintask-cli-'));
  made.push(root);
  const tasks = join(root, 'Tasks'), home = join(root, 'home');
  mkdirSync(tasks);
  mkdirSync(home);
  for (const [name, text] of Object.entries(files)) {
    const at = join(tasks, name);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, text);
  }
  const { PATH, calls: opened } = fakeOpen(home);
  // The child gets the frozen instant, and this process's zone when one is set. The zone is what makes that
  // instant the same local day in the command as in the assertions. --import runs before the command reads new Date().
  const env = {
    PATH, HOME: home, XDG_CONFIG_HOME: join(home, 'config'),
    PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: new Date(freezeNow()).toISOString(),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
  };
  const run = (args, extra = {}) => {
    const ran = spawnSync(process.execPath, ['--import', PRELOAD, BIN, ...args], { env: { ...env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: ran.status, out: ran.stdout, err: ran.stderr };
  };
  const cli = (...args) => run(['--folder', tasks, ...args]);
  const file = name => (existsSync(join(tasks, name)) ? readFileSync(join(tasks, name), 'utf8') : null);
  const bytes = () => ({ inbox: file('Inbox.md'), tasks: file('Tasks.md'), trash: file('Trash.md'), names: readdirSync(tasks).sort() });
  return { tasks, home, env, run, cli, file, bytes, opened };
}
const ok = out => ({ code: 0, out, err: '' });

const INBOX = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler #home\n- [x] Water the plants done:2026-11-30\n';
const TASKS = [
  '- [ ] Pay rent when:2026-01-01', '- [ ] Book flights when:2999-01-01', '- [ ] Read a book', '- [ ] File taxes due:2026-01-01 #admin', '',
].join('\n');

test('--help is the whole CLI on one screen: every command, the rule for naming a task, the exit codes (13)', () => {
  const { run } = folder();
  const help = run(['--help']);
  assert.equal(help.code, 0);
  assert.equal(help.err, '');
  for (const command of ['folder', 'link', 'view', 'capture', 'done', 'reopen', 'rename', 'plan', 'unplan', 'when', 'due', 'repeat', 'delete', 'restore', 'claim', 'release', 'empty-trash', 'projects', 'find', 'sync-status', 'connect']) assert.match(help.out, new RegExp('^  plaintask ' + command + ' ', 'm'), command);
  assert.match(help.out, /any part of its title, case ignored/);
  assert.match(help.out, /Exit codes: 0 done, 1 could not do it, 2 wrong usage\./);
  assert.ok(help.out.trimEnd().split('\n').length <= 40, 'at most 40 lines');
  assert.doesNotMatch(help.out, /\.md\b|\bids?\b/, 'the usage text does not name the files or ids (2)');
});

test('--version prints the version in package.json, and needs no task folder (10)', () => {
  const { run } = folder();
  const { version } = JSON.parse(readFileSync(path('../apps/cli/package.json'), 'utf8'));
  assert.deepEqual(run(['--version']), ok(version + '\n'));
});

test('wrong usage exits 2, says what is wrong and how to see the commands, and changes nothing (11, 15)', () => {
  const { cli, run, bytes } = folder({ 'Inbox.md': INBOX });
  const before = bytes();
  const bare = run([]);
  assert.equal(bare.code, 2);
  assert.equal(bare.out, '');
  assert.match(bare.err, /^plaintask: your tasks/);
  const wrong = [
    [['frob', 'x'], 'plaintask: "frob" is not a command.\n'],
    [['view', 'nope'], 'plaintask: "nope" is not a view. The views are inbox, today, upcoming, anytime, trash.\n'],
    [['capture', 'Call', 'mum'], 'plaintask: capture takes 1 argument, and got 2. Put a title with spaces in quotes.\n'],
    [['capture', 'x', '--to', 'nope'], 'plaintask: "nope" is not a view. The views are inbox, today, upcoming, anytime, trash.\n'],
    [['capture', 'x', '--to', 'trash'], 'plaintask: a task cannot be captured to trash. Capture it to inbox, today, upcoming or anytime.\n'],
    [['done', 'milk', '--json'], 'plaintask: --json works only with view.\n'],
    [['view', 'inbox', '--to', 'today'], 'plaintask: --to works only with capture.\n'],
    [['list', 'inbox'], 'plaintask: "list" is not a command. Use view.\n'],
    [['add', 'Milk'], 'plaintask: "add" is not a command. Use capture.\n'],
    [['sync-status', 'now'], 'plaintask: sync-status takes no arguments, and got 1.\n'],
  ];
  for (const [args, said] of wrong) {
    assert.deepEqual(cli(...args), { code: 2, out: '', err: said + 'See every command with: plaintask --help\n' }, args.join(' '));
  }
  assert.equal(cli('--nope').code, 2);
  assert.deepEqual(bytes(), before);
  assert.equal(run(['--help']).code, 0, 'the command the error names works');
});

test('inherited property names are unknown commands and leave task files unchanged (11, 15)', async t => {
  for (const name of ['constructor', 'toString', '__proto__']) await t.test(name, () => {
    const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS, 'Trash.md': TRASH });
    const before = bytes();
    for (const args of [[], ['Buy milk']]) {
      assert.deepEqual(cli(name, ...args), {
        code: 2, out: '', err: 'plaintask: "' + name + '" is not a command.\nSee every command with: plaintask --help\n',
      });
      assert.deepEqual(bytes(), before);
    }
  });
});

test('a blank task selector refuses every change and leaves the files unchanged (11)', () => {
  const { cli, bytes } = folder({
    'Inbox.md': '- [ ] Pay rent\n- [x] Paid bill done:2026-01-01\n',
    'Trash.md': '- [ ] Old receipt from:Inbox.md deleted:2026-01-01\n',
  });
  const before = bytes();
  const actions = [
    ['done'], ['reopen'], ['rename', 'New title'], ['plan'], ['unplan'],
    ['when', '2027-01-15'], ['due', '2027-01-15'], ['repeat', 'weekly'],
    ['delete'], ['restore'], ['claim'], ['release'],
  ];
  for (const selector of ['', ' \t ']) for (const [action, ...values] of actions) {
    const result = cli(action, selector, ...values);
    assert.equal(result.code, 2, action);
    assert.equal(result.out, '', action);
    assert.match(result.err, /needs text from the title of the task to change/, action);
    assert.deepEqual(bytes(), before, action);
  }
});

test('sync-status prints the line the app\'s status file gives', () => {
  const { tasks, home, run, bytes } = folder({ 'Inbox.md': INBOX });
  const statusFile = join(home, 'config', 'plaintask', 'sync-status');
  const NOW = Date.parse('2026-12-10T14:02:00Z'), EARLIER = Date.parse('2026-12-10T13:40:00Z');
  const status = fields => JSON.stringify({ v: 1, state: 'synced', message: '', folder: tasks, since: EARLIER, synced: NOW, updated: NOW, ...fields });
  const syncStatus = text => {
    rmSync(statusFile, { force: true });
    if (text !== null) { mkdirSync(join(home, 'config', 'plaintask'), { recursive: true }); writeFileSync(statusFile, text); }
    return run(['--folder', tasks, 'sync-status'], { TZ: 'UTC', PLAINTASK_TEST_NOW: new Date(NOW).toISOString() });
  };
  const before = bytes();
  const lines = [
    ['no status file', null, 'Pro sync is off on this Mac.'],
    ['off', status({ state: 'off', synced: 0 }), 'Pro sync is off on this Mac.'],
    ['synced', status({}), 'Synced at 2026-12-10 14:02.'],
    ['syncing', status({ state: 'syncing' }), 'Syncing\u2026'],
    ['offline', status({ state: 'offline', since: EARLIER }), 'Offline since 2026-12-10 13:40. Edits sync when this Mac is back online.'],
    ['error', status({ state: 'error', message: 'This Mac was signed out of Pro sync. Sign in again in Settings.' }), 'Sync error: This Mac was signed out of Pro sync. Sign in again in Settings.'],
    ['exactly 120 s old', status({ updated: NOW - 120000 }), 'Synced at 2026-12-10 14:02.'],
    ['121 s old', status({ synced: EARLIER, updated: NOW - 121000 }), 'Not syncing: the Plaintask app is not running. Last status at 2026-12-10 14:00: Synced.'],
    ['22 minutes old', status({ synced: EARLIER, updated: EARLIER }), 'Not syncing: the Plaintask app is not running. Last status at 2026-12-10 13:40: Synced.'],
    ['another folder', status({ folder: '/Users/ada/Tasks' }), 'Pro sync syncs /Users/ada/Tasks, not this task folder.'],
  ];
  for (const [name, text, line] of lines) assert.deepEqual(syncStatus(text), ok(line + '\n'), name);
  const unparsable = syncStatus('{"v":1,"state":');
  assert.equal(unparsable.code, 1, 'an unparsable status file');
  assert.equal(unparsable.out, '');
  assert.match(unparsable.err, /^plaintask: \S/);
  assert.deepEqual(bytes(), before, 'sync-status wrote the task folder');
});

test('sync-status still says this Mac was signed out long after the app wrote it, as the app writes it no more', () => {
  const { tasks, home, run } = folder({ 'Inbox.md': INBOX });
  const SIGNED_OUT = 'This Mac was signed out of Pro sync. Sign in again in Settings.';
  const rust = readFileSync(path('../apps/desktop/src-tauri/src/sync_store.rs'), 'utf8');
  assert.ok(rust.includes('const REVOKED: &str = "' + SIGNED_OUT + '";'), 'precondition: the app writes another signed-out message');
  const NOW = Date.parse('2026-12-10T14:02:00Z'), EARLIER = Date.parse('2026-12-10T13:40:00Z');
  mkdirSync(join(home, 'config', 'plaintask'), { recursive: true });
  const statusFile = join(home, 'config', 'plaintask', 'sync-status');
  const said = fields => {
    writeFileSync(statusFile, JSON.stringify({ v: 1, state: 'error', message: SIGNED_OUT, folder: tasks, since: EARLIER, synced: 0, updated: EARLIER, ...fields }));
    return run(['--folder', tasks, 'sync-status'], { TZ: 'UTC', PLAINTASK_TEST_NOW: new Date(NOW).toISOString() });
  };
  assert.deepEqual(said({}), ok('Sync error: ' + SIGNED_OUT + '\n'), '22 minutes old');
  assert.deepEqual(said({ folder: '/Users/ada/Tasks' }), ok('Sync error: ' + SIGNED_OUT + '\n'), '22 minutes old, for the folder it synced before');
  assert.deepEqual(said({ message: 'Your task folder cannot be found.' }), ok('Not syncing: the Plaintask app is not running. Last status at 2026-12-10 13:40: Sync error.\n'), 'another error 22 minutes old');
});

test('the task folder is --folder, else PLAINTASK_ROOT, else the saved one; saving it writes nothing in the folder (7, 9)', () => {
  const a = folder({ 'Inbox.md': '- [ ] In A\n' }), b = folder({ 'Inbox.md': '- [ ] In B\n' }), c = folder({ 'Inbox.md': '- [ ] In C\n' });
  const none = a.run(['view', 'inbox']);
  assert.deepEqual(none, { code: 1, out: '', err: 'plaintask: no task folder is set. Set it with: plaintask folder <path>\nOr choose one in the desktop app.\n' });

  assert.deepEqual(a.run(['folder', a.tasks]), ok('Task folder: ' + a.tasks + '\n'));
  assert.deepEqual(a.run(['folder', a.tasks]), ok('Task folder: ' + a.tasks + '\n'), 'setting it twice is the same as once');
  assert.deepEqual(a.bytes().names, ['Inbox.md'], 'the choice is not kept in the task folder');
  assert.deepEqual(a.run(['folder']), ok(a.tasks + '\n'));
  assert.deepEqual(a.run(['view', 'inbox']), ok('- In A\n'));
  assert.deepEqual(a.run(['view', 'inbox'], { PLAINTASK_ROOT: b.tasks }), ok('- In B\n'));
  assert.deepEqual(a.run(['view', 'inbox', '--folder', c.tasks], { PLAINTASK_ROOT: b.tasks }), ok('- In C\n'));
  assert.deepEqual(a.run(['view', 'inbox'], { PLAINTASK_ROOT: '' }), ok('- In A\n'), 'an empty PLAINTASK_ROOT is not set');

  const missing = join(a.home, 'nope');
  assert.deepEqual(a.run(['folder', missing]), { code: 1, out: '', err: 'plaintask: ' + missing + ' is not a folder. Create it first, or give the path of one that exists.\n' });
  assert.deepEqual(a.run(['folder']), ok(a.tasks + '\n'), 'a refused path does not replace the saved one');
});

/** A stand-in for macOS's `open` on a PATH of its own: it writes its arguments to a file and exits with `code`. */
function fakeOpen(home, code = 0) {
  const bin = join(home, 'bin' + code), calls = join(home, 'open-calls' + code);
  mkdirSync(bin);
  writeFileSync(join(bin, 'open'), '#!/bin/sh\nprintf \'%s\\n\' "$@" >> "' + calls + '"\nexit ' + code + '\n');
  chmodSync(join(bin, 'open'), 0o755);
  return { PATH: bin + ':' + process.env.PATH, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8') : '') };
}

test('link gives the saved folder to the desktop app, and a second run says the same (1, 9, 12)', () => {
  const { tasks, home, run, bytes, opened } = folder({ 'Inbox.md': INBOX });
  mkdirSync(join(home, 'config/plaintask'), { recursive: true });
  writeFileSync(join(home, 'config/plaintask/app-folder'), join(home, 'elsewhere') + '\n');
  run(['folder', tasks]);
  assert.equal(opened(), '', 'precondition: an app with a folder of its own is left alone when the folder is set');
  const before = bytes(), saved = readFileSync(join(home, 'config/plaintask/folder'), 'utf8');
  const linked = ok('Linked. The desktop app and plaintask use: ' + tasks + '\n');
  assert.deepEqual(run(['link']), linked);
  assert.equal(opened(), '-b\ncom.airshiplabs.plaintask\n' + tasks + '\n', 'the app is opened on the folder');
  assert.deepEqual(run(['link']), linked, 'linking twice is the same as once');
  assert.equal(readFileSync(join(home, 'config/plaintask/folder'), 'utf8'), saved);
  assert.deepEqual(bytes(), before, 'linking writes nothing in the task folder');
});

test('link with no saved folder takes the desktop app\'s, and the commands then use it (1, 9)', () => {
  const { tasks, home, run, opened } = folder({ 'Inbox.md': '- [ ] In the app\n' });
  mkdirSync(join(home, 'config/plaintask'), { recursive: true });
  writeFileSync(join(home, 'config/plaintask/app-folder'), tasks + '\n');
  const linked = ok('Linked. The desktop app and plaintask use: ' + tasks + '\n');
  assert.deepEqual(run(['link']), linked);
  assert.equal(opened(), '', 'the app already uses the folder, so it is not opened');
  assert.deepEqual(run(['folder']), ok(tasks + '\n'));
  assert.deepEqual(run(['view', 'inbox']), ok('- In the app\n'));
  assert.deepEqual(run(['link']), linked, 'linking twice is the same as once');
});

test('with no folder set, every command works on the desktop app\'s folder; a folder set here wins (4, 7)', () => {
  const app = folder({ 'Inbox.md': '- [ ] In the app\n' }), own = folder({ 'Inbox.md': '- [ ] Set here\n' });
  const { home, run, bytes } = app;
  mkdirSync(join(home, 'config/plaintask'), { recursive: true });
  writeFileSync(join(home, 'config/plaintask/app-folder'), app.tasks + '\n');
  assert.deepEqual(run(['folder']), ok(app.tasks + '\n'));
  assert.deepEqual(run(['view', 'inbox']), ok('- In the app\n'));
  assert.deepEqual(run(['capture', 'From the command']), ok('Added to Inbox: From the command\n'));
  assert.equal(bytes().inbox, '- [ ] In the app\n- [ ] From the command\n');
  assert.equal(existsSync(join(home, 'config/plaintask/folder')), false, 'using the app\'s folder saves nothing');

  assert.deepEqual(run(['folder', own.tasks]), ok('Task folder: ' + own.tasks + '\n'));
  assert.deepEqual(run(['view', 'inbox']), ok('- Set here\n'), 'a folder set here is used before the app\'s');
  assert.equal(app.opened(), '', 'an app with a folder of its own is not given another');
});

test('setting the folder gives it to a desktop app that has none, behind the other windows; no app is no error (1, 7, 9)', () => {
  const { tasks, home, run, opened } = folder({ 'Inbox.md': INBOX });
  const set = ok('Task folder: ' + tasks + '\n'), once = '-g\n-b\ncom.airshiplabs.plaintask\n' + tasks + '\n';
  assert.deepEqual(run(['folder', tasks]), set);
  assert.equal(opened(), once, 'the app is opened on the folder');
  assert.deepEqual(run(['folder', tasks]), set, 'setting it twice prints the same');

  const none = folder({ 'Inbox.md': INBOX }), noApp = fakeOpen(none.home, 1);
  assert.deepEqual(none.run(['folder', none.tasks], { PATH: noApp.PATH }), ok('Task folder: ' + none.tasks + '\n'), 'with no app installed the folder is still set');
  assert.equal(noApp.calls(), '-g\n-b\ncom.airshiplabs.plaintask\n' + none.tasks + '\n');
  assert.deepEqual(none.run(['folder']), ok(none.tasks + '\n'));
});

test('link that cannot be done says what to run, and changes nothing (10, 11, 15)', () => {
  const { tasks, home, run, bytes } = folder({ 'Inbox.md': INBOX });
  const before = bytes();
  assert.deepEqual(run(['link']), { code: 1, out: '', err: 'plaintask: no task folder is set here or in the desktop app. Set it with: plaintask folder <path>\nThen run: plaintask link\n' });
  assert.equal(existsSync(join(home, 'config/plaintask/folder')), false);

  const usage = 'See every command with: plaintask --help\n';
  assert.deepEqual(run(['link', tasks]), { code: 2, out: '', err: 'plaintask: link takes no arguments, and got 1.\n' + usage });
  assert.deepEqual(run(['link', '--folder', tasks]), { code: 2, out: '', err: 'plaintask: --folder does not work with link, which links the folder set with: plaintask folder <path>\n' + usage });

  assert.equal(run(['folder', tasks]).code, 0, 'the command the error names works');
  const noApp = fakeOpen(home, 1);
  assert.deepEqual(run(['link'], { PATH: noApp.PATH }), { code: 1, out: '', err: 'plaintask: the Plaintask app could not be opened. Install it, then run: plaintask link\n' });
  assert.deepEqual(run(['folder']), ok(tasks + '\n'), 'the saved folder stays');
  assert.deepEqual(bytes(), before);
});

test('list prints each list\'s open tasks, one per line, and the same tasks as data with --json (14)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  const before = bytes();
  assert.deepEqual(cli('view', 'inbox'), ok('- Buy milk\n- Call the tiler #home\n'));
  assert.deepEqual(cli('view', 'today'), ok('- Pay rent when:2026-01-01\n- File taxes due:2026-01-01 #admin\n'));
  assert.deepEqual(cli('view', 'upcoming'), ok('- Book flights when:2999-01-01\n'));
  assert.deepEqual(cli('view', 'anytime'), ok('- Read a book\n'));
  const data = cli('view', 'today', '--json');
  assert.equal(data.code, 0);
  assert.deepEqual(JSON.parse(data.out), [
    { title: 'Pay rent', when: '2026-01-01', tags: [] },
    { title: 'File taxes', due: '2026-01-01', tags: ['admin'] },
  ]);
  assert.deepEqual(cli('view', 'today', '--json'), data, 'two runs print the same bytes');
  assert.deepEqual(bytes(), before);
});

test('an empty folder is four empty lists, and reading it creates no file (7)', () => {
  const { cli, bytes } = folder();
  for (const list of ['inbox', 'today', 'upcoming', 'anytime']) assert.deepEqual(cli('view', list), ok(''), list);
  assert.deepEqual(cli('view', 'inbox', '--json'), ok('[]\n'));
  assert.deepEqual(bytes().names, []);
});

test('add is a whole job: a title is enough, and --to puts the task in another list (1, 4)', () => {
  const { cli, bytes } = folder();
  assert.deepEqual(cli('capture', '  Call the tiler '), ok('Added to Inbox: Call the tiler\n'));
  assert.deepEqual(bytes(), { inbox: '- [ ] Call the tiler\n', tasks: null, trash: null, names: ['Inbox.md'] });
  assert.deepEqual(cli('capture', 'Pay rent', '--to', 'today'), ok('Added to Today: Pay rent\n'));
  assert.deepEqual(cli('capture', 'Read a book', '--to', 'anytime'), ok('Added to Anytime: Read a book\n'));
  assert.deepEqual(cli('capture', 'Renew passport when:2999-01-01 #admin', '--to', 'today'), ok('Added to Upcoming: Renew passport\n'), 'it says where the task landed');
  assert.equal(bytes().tasks, '- [ ] Pay rent when:' + TODAY + '\n- [ ] Read a book\n- [ ] Renew passport when:2999-01-01 #admin\n');
  assert.equal(bytes().inbox, '- [ ] Call the tiler\n');
});

test('add with a when puts the task in the list that day belongs to, including one added to the Inbox', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const later = dayFromToday(7), soon = dayFromToday(3), after = dayFromToday(9), past = dayFromToday(-2);
  assert.deepEqual(cli('capture', 'Renew passport when:' + later + ' #trip'), ok('Added to Upcoming: Renew passport\n'));
  assert.equal(bytes().inbox, '- [ ] Buy milk\n', 'the Inbox is unchanged');
  assert.match(bytes().tasks, new RegExp('^- \\[ \\] Renew passport when:' + later + ' #trip \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(cli('capture', 'Call the tiler when:' + TODAY), ok('Added to Today: Call the tiler\n'));
  assert.deepEqual(cli('capture', 'File the papers when:' + past), ok('Added to Today: File the papers\n'), 'a past when is Today');
  assert.deepEqual(cli('capture', 'Learn to sail when:someday'), ok('Added to Anytime: Learn to sail\n'));
  assert.deepEqual(cli('capture', 'Return the book when:' + later + ' due:' + TODAY), ok('Added to Today: Return the book\n'), 'a due day of today wins');
  assert.deepEqual(cli('capture', 'Pay rent due:' + TODAY), ok('Added to Inbox: Pay rent\n'), 'a due alone stays in the Inbox');
  assert.deepEqual(cli('capture', 'Water plants when:notaday'), ok('Added to Inbox: Water plants when:notaday\n'), 'a when this writer does not know is words');
  assert.deepEqual(cli('capture', 'Book flights when:' + soon), ok('Added to Upcoming: Book flights\n'));
  assert.deepEqual(cli('capture', 'See the dentist when:' + after), ok('Added to Upcoming: See the dentist\n'));
  assert.match(bytes().tasks, new RegExp('Book flights when:' + soon + ' \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:' + after + ' \\^[a-z0-9]{6}\\n$'));
  assert.match(bytes().inbox, new RegExp('^- \\[ \\] Buy milk\\n- \\[ \\] Pay rent due:' + TODAY + '\\n- \\[ \\] Water plants when:notaday\\n$'));
  assert.deepEqual(cli('capture', 'Order the cake when:' + later, '--to', 'today'), ok('Added to Upcoming: Order the cake\n'));
  assert.deepEqual(cli('capture', 'Ring the bank when:' + TODAY, '--to', 'today'), ok('Added to Today: Ring the bank\n'), 'a when of today stays in Today');
  assert.deepEqual(cli('capture', 'Paint the fence when:' + after, '--to', 'upcoming'), ok('Added to Upcoming: Paint the fence\n'), 'another later day stays in Upcoming');
  assert.match(bytes().tasks, new RegExp('Order the cake when:' + later + '\\n- \\[ \\] Ring the bank when:' + TODAY + '\\n- \\[ \\] Paint the fence when:' + after + '\\n$'), 'a task added outside the Inbox gets no id');
});

test('add takes a when word out of the title and plans that day', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const tomorrow = dayFromToday(1);
  const [y, m, d] = TODAY.split('-').map(Number);
  const names = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const ahead = names[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 3) % 7];
  const later = dayFromToday(3);
  assert.deepEqual(cli('capture', 'Water plants when:tomorrow'), ok('Added to Upcoming: Water plants\n'));
  assert.equal(bytes().inbox, '- [ ] Buy milk\n');
  assert.match(bytes().tasks, new RegExp('^- \\[ \\] Water plants when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(cli('capture', 'Call mom when:today', '--to', 'inbox'), ok('Added to Today: Call mom\n'));
  assert.deepEqual(cli('capture', 'See the vet when:' + ahead), ok('Added to Upcoming: See the vet\n'));
  assert.match(bytes().tasks, new RegExp('See the vet when:' + later + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(cli('capture', 'Renew passport when:2026-12-20'), ok(TODAY < '2026-12-20' ? 'Added to Upcoming: Renew passport\n' : 'Added to Today: Renew passport\n'));
  assert.match(bytes().tasks, /Renew passport when:2026-12-20 \^[a-z0-9]{6}\n$/);
  assert.deepEqual(cli('capture', 'Learn to sail when:someday'), ok('Added to Anytime: Learn to sail\n'));
  assert.deepEqual(cli('capture', 'Call   the   tiler   when:Tomorrow'), ok('Added to Upcoming: Call the tiler\n'));
  assert.deepEqual(cli('capture', 'Pack the bag when:tomorrow', '--to', 'upcoming'), ok('Added to Upcoming: Pack the bag\n'));
  assert.deepEqual(cli('capture', 'Fold laundry when:today', '--to', 'today'), ok('Added to Today: Fold laundry\n'));
  assert.deepEqual(cli('capture', 'Mend the gate when:nextweek', '--to', 'anytime'), ok('Added to Anytime: Mend the gate when:nextweek\n'), 'a when this writer does not know stays as typed');
  assert.deepEqual(cli('capture', 'Oil the hinge when:nextweek', '--to', 'upcoming'), ok('Added to Upcoming: Oil the hinge when:nextweek\n'));
  assert.match(bytes().tasks, new RegExp('Pack the bag when:' + tomorrow + '\n- \\[ \\] Fold laundry when:' + TODAY + '\n- \\[ \\] Mend the gate when:nextweek\n- \\[ \\] Oil the hinge when:nextweek when:' + tomorrow + '\n$'));
  assert.doesNotMatch(bytes().tasks + bytes().inbox, /when:tomorrow|when:Tomorrow|when:today\b/);
  const before = bytes();
  assert.deepEqual(cli('capture', 'when:tomorrow'), { code: 1, out: '', err: 'plaintask: Give the task a name first.\n' });
  assert.deepEqual(bytes(), before);
});

test('a title made only of when: tokens is refused and nothing is written', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy milk\n' });
  const refused = 'plaintask: Give the task a name first.\n';
  const before = bytes();
  assert.deepEqual(cli('capture', 'when:tomorrow   when:today'), { code: 1, out: '', err: refused });
  assert.deepEqual(cli('capture', '  when:today when:tomorrow when:monday  '), { code: 1, out: '', err: refused });
  assert.deepEqual(bytes(), before);
  const tomorrow = dayFromToday(1);
  assert.deepEqual(cli('capture', 'Call the tiler when:tomorrow when:today'), ok('Added to Upcoming: Call the tiler\n'));
  assert.match(bytes().tasks, new RegExp('^- \\[ \\] Call the tiler when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.equal(bytes().inbox, '- [ ] Buy milk\n');
});

test('add keeps every byte it does not mean to change', () => {
  const crlf = '﻿# Inbox\r\n\r\n- [ ] One\r\n  a note\r\n- [x] Two';
  const { cli, bytes } = folder({ 'Inbox.md': crlf });
  assert.equal(cli('capture', 'Three').code, 0);
  assert.equal(bytes().inbox, crlf + '\r\n- [ ] Three\r\n');
});

test('a title that cannot be a task is refused and nothing is written (11)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX });
  const before = bytes();
  assert.deepEqual(cli('capture', '  #tag when:2026-12-01 '), { code: 1, out: '', err: 'plaintask: Give the task a name first.\n' });
  assert.deepEqual(cli('rename', 'milk', ' '), { code: 1, out: '', err: 'plaintask: Give the task a name first.\n' });
  const hidden = cli('capture', 'a b');
  assert.equal(hidden.code, 1);
  assert.match(hidden.err, /would be saved but not read as a task\. Use a title of plain words on one line\.\n$/);
  assert.deepEqual(bytes(), before);
});

test('done, reopen and rename change one task and nothing else', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  assert.deepEqual(cli('done', 'TILER'), ok('Completed: Call the tiler\n'), 'case is ignored');
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Buy milk\n- [x] Call the tiler #home done:' + TODAY + '\n- [x] Water the plants done:2026-11-30\n');
  assert.deepEqual(cli('reopen', 'plants'), ok('Reopened: Water the plants\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Buy milk\n- [x] Call the tiler #home done:' + TODAY + '\n- [ ] Water the plants\n');
  assert.deepEqual(cli('rename', 'taxes', 'File my taxes'), ok('Renamed: File my taxes\n'));
  assert.equal(bytes().tasks, TASKS.replace('File taxes due:2026-01-01 #admin', 'File my taxes due:2026-01-01'), 'a tag the new title leaves out is removed');
});

test('rename reads a day word typed in the title as its date, and moves an Inbox task given a when to Upcoming', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  const tomorrow = dayFromToday(1);
  assert.deepEqual(cli('rename', 'milk', 'Buy oat milk when:tomorrow'), ok('Renamed: Buy oat milk\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Call the tiler #home\n- [x] Water the plants done:2026-11-30\n');
  assert.match(bytes().tasks, new RegExp('- \\[ \\] Buy oat milk when:' + tomorrow + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(cli('rename', 'read a', 'Read a novel when:tomorrow'), ok('Renamed: Read a novel\n'));
  assert.match(bytes().tasks, new RegExp('- \\[ \\] Read a novel when:' + tomorrow + '\\n'));
});

test('plan moves an Inbox task to Today, plans a task of another list, and unplan takes the plan away', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  assert.deepEqual(cli('plan', 'milk'), ok('Planned for today: Buy milk\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Call the tiler #home\n- [x] Water the plants done:2026-11-30\n');
  assert.match(bytes().tasks, new RegExp('- \\[ \\] Read a book\\n- \\[ \\] File taxes due:2026-01-01 #admin\\n- \\[ \\] Buy milk when:' + TODAY + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(cli('plan', 'flights'), ok('Planned for today: Book flights\n'));
  assert.match(bytes().tasks, new RegExp('^- \\[ \\] Pay rent when:2026-01-01\\n- \\[ \\] Book flights when:' + TODAY + '\\n'));
  assert.deepEqual(cli('view', 'upcoming'), ok(''));
  assert.deepEqual(cli('unplan', 'rent'), ok('Plan removed: Pay rent\n'));
  assert.match(bytes().tasks, /^- \[ \] Pay rent\n/);
  assert.deepEqual(cli('view', 'anytime'), ok('- Pay rent\n- Read a book\n'));
});

test('when plans a task for a day, moving an Inbox task out of the Inbox; due sets a due date and leaves it where it is (5, 14)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  assert.deepEqual(cli('when', 'milk', '2999-03-01'), ok('Planned for Fri 1 Mar 2999: Buy milk\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Call the tiler #home\n- [x] Water the plants done:2026-11-30\n');
  assert.match(bytes().tasks, /- \[ \] File taxes due:2026-01-01 #admin\n- \[ \] Buy milk when:2999-03-01 \^[a-z0-9]{6}\n$/);
  assert.deepEqual(cli('view', 'upcoming'), ok('- Book flights when:2999-01-01\n- Buy milk when:2999-03-01\n'));
  assert.deepEqual(cli('when', 'flights', '2999-04-01'), ok('Planned for Mon 1 Apr 2999: Book flights\n'));
  assert.match(bytes().tasks, /^- \[ \] Pay rent when:2026-01-01\n- \[ \] Book flights when:2999-04-01\n/);
  assert.deepEqual(cli('when', 'rent', '2020-01-01'), ok('Planned for Wed 1 Jan 2020: Pay rent\n'), 'a past day is taken: the task is in Today');
  assert.deepEqual(cli('when', 'rent', 'none'), ok('Plan removed: Pay rent\n'));
  assert.match(bytes().tasks, /^- \[ \] Pay rent\n/);

  assert.deepEqual(cli('due', 'tiler', '2999-03-01'), ok('Due Fri 1 Mar 2999: Call the tiler\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Call the tiler #home due:2999-03-01\n- [x] Water the plants done:2026-11-30\n');
  assert.deepEqual(cli('view', 'inbox', '--json').out, JSON.stringify([{ title: 'Call the tiler', due: '2999-03-01', tags: ['home'] }], null, 2) + '\n');
  assert.deepEqual(cli('due', 'taxes', 'none'), ok('Due date removed: File taxes\n'));
  assert.match(bytes().tasks, /- \[ \] File taxes #admin\n/);

  const before = bytes();
  for (const [command, date] of [['when', '2999-02-30'], ['due', 'tomorrow'], ['when', 'someday']]) {
    const wrong = cli(command, 'tiler', date);
    assert.equal(wrong.code, 2, command + ' ' + date);
    assert.match(wrong.err, new RegExp('^plaintask: "' + date + '" is not a date\\. Use YYYY-MM-DD, such as 2027-01-15, or none to remove it\\.\n'));
  }
  assert.deepEqual(bytes(), before);
});

test('running a command twice is the same as running it once (9)', () => {
  const twice = [
    [['done', 'tiler'], 'Completed: Call the tiler\n'],
    [['reopen', 'plants'], 'Reopened: Water the plants\n'],
    [['rename', 'milk', 'Buy oat milk'], 'Renamed: Buy oat milk\n'],
    [['plan', 'milk'], 'Planned for today: Buy milk\n'],
    [['plan', 'read'], 'Planned for today: Read a book\n'],
    [['unplan', 'rent'], 'Plan removed: Pay rent\n'],
    [['when', 'milk', '2999-03-01'], 'Planned for Fri 1 Mar 2999: Buy milk\n'],
    [['when', 'rent', 'none'], 'Plan removed: Pay rent\n'],
    [['due', 'milk', '2999-03-01'], 'Due Fri 1 Mar 2999: Buy milk\n'],
    [['due', 'taxes', 'none'], 'Due date removed: File taxes\n'],
    [['repeat', 'rent', 'monthly@1'], 'Repeats monthly on the 1st: Pay rent\n'],
    [['repeat', 'milk', 'after-10d'], 'Repeats 10 days after done: Buy milk\n'],
    [['rename', 'taxes', 'File taxes'], 'Renamed: File taxes\n'],
    [['delete', 'milk'], 'Moved to Trash: Buy milk\n'],
    [['delete', 'rent'], 'Moved to Trash: Pay rent\n'],
    [['restore', 'shoes'], 'Restored: Old shoes\n'],
    [['claim', 'milk'], 'Claimed: Buy milk\n'],
    [['release', 'milk'], 'Released: Buy milk\n'],
    [['empty-trash'], 'Trash is empty\n'],
  ];
  for (const [args, said] of twice) {
    const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS, 'Trash.md': TRASH });
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', first run');
    const after = bytes();
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', second run');
    assert.deepEqual(bytes(), after, args.join(' ') + ' wrote on its second run');
  }
});

test('a second run names the task the first changed, not a longer title it is part of (8, 9)', () => {
  const OVERLAP = '- [ ] Learn Italian\n- [ ] Learn Italian verbs\n';
  const twice = [
    [['when', 'Learn Italian', '2999-03-01'], 'Planned for Fri 1 Mar 2999: Learn Italian\n'],
    [['due', 'Learn Italian', '2999-03-01'], 'Due Fri 1 Mar 2999: Learn Italian\n'],
    [['plan', 'Learn Italian'], 'Planned for today: Learn Italian\n'],
    [['done', 'Learn Italian'], 'Completed: Learn Italian\n'],
    [['repeat', 'Learn Italian', 'after-10d'], 'Repeats 10 days after done: Learn Italian\n'],
    [['delete', 'Learn Italian'], 'Moved to Trash: Learn Italian\n'],
  ];
  for (const [args, said] of twice) {
    const { cli, file } = folder({ 'Tasks.md': OVERLAP });
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', first run');
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', second run');
    assert.match(file('Tasks.md'), /^- \[ \] Learn Italian verbs$/m, args.join(' ') + ' changed the longer title');
  }
  // The actions that take a task back: both titles start where the action finds them.
  const back = [
    [['reopen', 'Learn Italian'], 'Reopened: Learn Italian\n', { 'Tasks.md': '- [x] Learn Italian done:2026-11-30\n- [x] Learn Italian verbs done:2026-11-30\n' }, 'Tasks.md', /^- \[x\] Learn Italian verbs done:2026-11-30$/m],
    [['unplan', 'Learn Italian'], 'Plan removed: Learn Italian\n', { 'Tasks.md': `- [ ] Learn Italian when:${TODAY}\n- [ ] Learn Italian verbs when:${TODAY}\n` }, 'Tasks.md', new RegExp(`^- \\[ \\] Learn Italian verbs when:${TODAY}$`, 'm')],
    [['restore', 'Learn Italian'], 'Restored: Learn Italian\n', { 'Trash.md': '- [ ] Learn Italian from:Tasks.md deleted:2026-11-20 ^a1\n- [ ] Learn Italian verbs from:Tasks.md deleted:2026-11-20 ^a2\n' }, 'Trash.md', /^- \[ \] Learn Italian verbs from:Tasks\.md deleted:2026-11-20 \^a2$/m],
  ];
  for (const [args, said, files, name, other] of back) {
    const { cli, file } = folder(files);
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', first run');
    assert.deepEqual(cli(...args), ok(said), args.join(' ') + ', second run');
    assert.match(file(name), other, args.join(' ') + ' changed the longer title');
  }
});

test('a command on a task already as it would leave it writes nothing (9)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  const before = bytes();
  assert.deepEqual(cli('done', 'plants'), ok('Completed: Water the plants\n'));
  assert.deepEqual(cli('reopen', 'milk'), ok('Reopened: Buy milk\n'));
  assert.deepEqual(cli('plan', 'rent'), ok('Planned for today: Pay rent\n'));
  assert.deepEqual(cli('unplan', 'read'), ok('Plan removed: Read a book\n'));
  assert.deepEqual(cli('rename', 'milk', 'Buy milk'), ok('Renamed: Buy milk\n'));
  assert.deepEqual(cli('rename', 'tiler', 'Call the tiler #home'), ok('Renamed: Call the tiler\n'));
  assert.deepEqual(cli('repeat', 'milk', 'never'), ok('Stopped repeating: Buy milk\n'));
  assert.deepEqual(bytes(), before);
});

test('repeat writes the rule, list shows it, never removes it, and a rule that is not one is wrong usage (5, 14, 15)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  const before = bytes();
  assert.deepEqual(cli('repeat', 'flights', 'yearly'), ok('Repeats yearly: Book flights\n'));
  assert.equal(bytes().tasks, TASKS.replace('when:2999-01-01', 'when:2999-01-01 repeat:yearly'));
  assert.deepEqual(cli('view', 'upcoming'), ok('- Book flights when:2999-01-01 repeat:yearly\n'));
  assert.deepEqual(JSON.parse(cli('view', 'upcoming', '--json').out), [{ title: 'Book flights', when: '2999-01-01', repeat: 'yearly', tags: [] }]);
  assert.deepEqual(cli('repeat', 'flights', '2w'), ok('Repeats every 2 weeks: Book flights\n'));
  assert.equal(bytes().tasks, TASKS.replace('when:2999-01-01', 'when:2999-01-01 repeat:2w'));
  assert.deepEqual(cli('repeat', 'flights', 'never'), ok('Stopped repeating: Book flights\n'));
  assert.deepEqual(bytes(), before);
  const wrong = cli('repeat', 'flights', 'fortnightly');
  assert.equal(wrong.code, 2);
  assert.equal(wrong.out, '');
  assert.match(wrong.err, /^plaintask: "fortnightly" is not a repeat rule\. Use one such as (.+) or after-10d, or never to stop\.\n/);
  assert.deepEqual(bytes(), before);
  for (const rule of ['daily', 'weekly', 'monthly', 'yearly', '2w', 'weekly@mon,thu', 'monthly@1,lastfri', 'yearly@may-25', 'weekly/until-2027-06-30', 'daily/5x', 'after-10d', 'never']) {
    assert.ok(wrong.err.includes(' ' + rule), rule + ' is in the error');
    assert.equal(cli('repeat', 'flights', rule).code, 0, rule + ', a rule the error names, is taken');
  }
});

test('repeat with named days moves the planned day onto one of them, and a second run moves nothing (9)', () => {
  const { cli, bytes } = folder({ 'Tasks.md': '- [ ] Go to the gym when:2026-12-01 due:2026-12-02\n' });
  assert.deepEqual(cli('repeat', 'gym', 'weekly@mon,thu'), ok('Repeats weekly on Mon, Thu: Go to the gym\n'));
  const after = bytes();
  assert.equal(after.tasks, '- [ ] Go to the gym when:2026-12-03 due:2026-12-04 repeat:weekly@mon,thu\n');
  assert.deepEqual(cli('repeat', 'gym', 'weekly@mon,thu'), ok('Repeats weekly on Mon, Thu: Go to the gym\n'));
  assert.deepEqual(bytes(), after);
});

test('done on a repeating task closes it and writes its next copy, so a second done completes that copy (9)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Water the plants repeat:after-10d\n' });
  assert.deepEqual(cli('done', 'plants'), ok('Completed: Water the plants\n'));
  const lines = bytes().inbox.split('\n');
  assert.equal(lines[0], '- [x] Water the plants done:' + TODAY);
  assert.match(lines[1], /^- \[ \] Water the plants repeat:after-10d when:\d{4}-\d{2}-\d{2} \^[a-z0-9]{6}$/);
  assert.deepEqual(cli('view', 'inbox').out.replace(/when:\S+/, 'when:<day>'), '- Water the plants when:<day> repeat:after-10d\n');
  assert.deepEqual(cli('done', 'plants'), ok('Completed: Water the plants\n'));
  assert.equal(bytes().inbox.split('\n').filter(line => line.startsWith('- [x] ')).length, 2);
});

test('repeat takes an end, done counts its times down, and done on the last time writes no copy (9)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Take the pills\n- [ ] Go to physio\n' });
  assert.deepEqual(cli('repeat', 'pills', 'daily/2x'), ok('Repeats daily, 2 times left: Take the pills\n'));
  assert.deepEqual(cli('repeat', 'physio', 'weekly@mon,thu/until-2027-06-30'), ok('Repeats weekly on Mon, Thu until 30 Jun 2027: Go to physio\n'));
  assert.equal(bytes().inbox, '- [ ] Take the pills repeat:daily/2x\n- [ ] Go to physio repeat:weekly@mon,thu/until-2027-06-30\n');
  assert.deepEqual(cli('view', 'inbox'), ok('- Take the pills repeat:daily/2x\n- Go to physio repeat:weekly@mon,thu/until-2027-06-30\n'));
  assert.deepEqual(cli('done', 'pills'), ok('Completed: Take the pills\n'));
  const lines = bytes().inbox.split('\n');
  assert.equal(lines[0], '- [x] Take the pills done:' + TODAY);
  assert.match(lines[1], /^- \[ \] Take the pills repeat:daily\/1x when:\d{4}-\d{2}-\d{2} \^[a-z0-9]{6}$/, 'the copy has one time fewer');
  assert.deepEqual(cli('done', 'pills'), ok('Completed: Take the pills\n'));
  assert.deepEqual(bytes().inbox.split('\n').filter(line => line.includes('pills')).map(line => line.slice(0, 5)), ['- [x]', '- [x]'], 'the last time writes no copy');
  for (const rule of ['daily/0x', 'daily/5', 'weekly/until-2027-02-30', 'weekly/5x/until-2027-06-30']) assert.equal(cli('repeat', 'physio', rule).code, 2, rule);
});

test('rename removes a tag the new title leaves out and keeps one it holds', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Order floor tiles due:2030-11-28 #call #home\n' });
  assert.deepEqual(cli('rename', 'floor', 'Order wall tiles #home'), ok('Renamed: Order wall tiles\n'));
  assert.equal(bytes().inbox, '- [ ] Order wall tiles due:2030-11-28 #home\n');
});

test('a person sets a folder, adds a task, makes it repeat, completes it and stops the copy repeating (1, 9)', () => {
  const { tasks, run, file } = folder();
  const NEXT_WEEK = dayFromToday(7);
  assert.deepEqual(run(['folder', tasks]), ok('Task folder: ' + tasks + '\n'));
  assert.deepEqual(run(['capture', 'Call the tiler']), ok('Added to Inbox: Call the tiler\n'));
  assert.equal(file('Inbox.md'), '- [ ] Call the tiler\n');
  assert.deepEqual(run(['repeat', 'tiler', 'weekly']), ok('Repeats weekly: Call the tiler\n'));
  assert.equal(file('Inbox.md'), '- [ ] Call the tiler repeat:weekly\n');
  assert.deepEqual(run(['done', 'tiler']), ok('Completed: Call the tiler\n'));
  assert.deepEqual(run(['view', 'inbox']), ok('- Call the tiler when:' + NEXT_WEEK + ' repeat:weekly\n'));
  const copy = /^- \[x\] Call the tiler done:(\S+)\n- \[ \] Call the tiler repeat:weekly when:(\S+) (\^[a-z0-9]{6})\n$/.exec(file('Inbox.md'));
  assert.ok(copy, 'the ticked line loses repeat, and the open copy under it has the rule, its next day and a new mark:\n' + file('Inbox.md'));
  assert.deepEqual(copy.slice(1, 3), [TODAY, NEXT_WEEK]);
  const stopped = '- [x] Call the tiler done:' + TODAY + '\n- [ ] Call the tiler when:' + NEXT_WEEK + ' ' + copy[3] + '\n';
  assert.deepEqual(run(['repeat', 'tiler', 'never']), ok('Stopped repeating: Call the tiler\n'));
  assert.equal(file('Inbox.md'), stopped);
  assert.deepEqual(run(['repeat', 'tiler', 'never']), ok('Stopped repeating: Call the tiler\n'), 'second run');
  assert.equal(file('Inbox.md'), stopped);
  assert.equal(file('Tasks.md'), null);
});

test('done twice is the same as once when older completed tasks share the title (9)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [x] Call mum done:2026-11-01\n- [x] Call mum done:2026-11-08\n- [ ] Call mum\n' });
  assert.deepEqual(cli('done', 'mum'), ok('Completed: Call mum\n'));
  const after = bytes();
  assert.equal(after.inbox, '- [x] Call mum done:2026-11-01\n- [x] Call mum done:2026-11-08\n- [x] Call mum done:' + TODAY + '\n');
  assert.deepEqual(cli('done', 'mum'), ok('Completed: Call mum\n'));
  assert.deepEqual(bytes(), after);
});

test('delete moves a task to the Trash, list trash shows it with the day, and restore puts it back in its list (5, 14)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS, 'Trash.md': TRASH });
  assert.deepEqual(cli('delete', 'TILER'), ok('Moved to Trash: Call the tiler\n'));
  assert.equal(bytes().inbox, '# Inbox\n\n- [ ] Buy milk\n- [x] Water the plants done:2026-11-30\n');
  assert.equal(bytes().tasks, TASKS);
  assert.ok(bytes().trash.startsWith(TRASH), 'the tasks already in the Trash stay as they were');
  assert.match(bytes().trash.slice(TRASH.length), new RegExp('^- \\[ \\] Call the tiler #home from:Inbox\\.md deleted:' + TODAY + ' \\^[a-z0-9]{6}\n$'));
  assert.deepEqual(cli('view', 'inbox'), ok('- Buy milk\n'));

  const listed = cli('view', 'trash');
  assert.deepEqual(listed, ok('- Call the tiler deleted:' + TODAY + ' #home\n- Old receipt deleted:' + DELETED_RECENT + '\n- Old shoes deleted:' + DELETED_OLDER + ' #home\n'), 'the day deleted last comes first');
  assert.doesNotMatch(listed.out, /\.md|\^/, 'the list names no file and no id (2)');
  assert.deepEqual(JSON.parse(cli('view', 'trash', '--json').out), [
    { title: 'Call the tiler', deleted: TODAY, tags: ['home'] }, { title: 'Old receipt', deleted: DELETED_RECENT, tags: [] }, { title: 'Old shoes', deleted: DELETED_OLDER, tags: ['home'] },
  ]);

  assert.deepEqual(cli('restore', 'shoes'), ok('Restored: Old shoes\n'));
  assert.equal(bytes().tasks, TASKS + '- [ ] Old shoes #home ^abc123\n  size 9\n', 'back at the end of the list it was deleted from, with the lines that belong to it');
  assert.deepEqual(cli('view', 'anytime'), ok('- Read a book\n- Old shoes #home\n'));
  assert.deepEqual(cli('restore', 'tiler'), ok('Restored: Call the tiler\n'));
  assert.match(bytes().inbox, /\n- \[ \] Call the tiler #home \^[a-z0-9]{6}\n$/);
  assert.equal(bytes().trash, '- [x] Old receipt done:2026-11-01 from:Inbox.md deleted:' + DELETED_RECENT + ' ^def456\n');
});

test('empty-trash deletes every task in the Trash forever and keeps the other lines and the other lists (5, 12)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS, 'Trash.md': '# Trash\n\n' + TRASH });
  assert.deepEqual(cli('empty-trash'), ok('Trash is empty\n'), 'it asks nothing');
  assert.deepEqual(bytes(), { inbox: INBOX, tasks: TASKS, trash: '# Trash\n\n', names: ['Inbox.md', 'Tasks.md', 'Trash.md'] });
  assert.deepEqual(cli('view', 'trash'), ok(''));
  assert.deepEqual(cli('restore', 'shoes'), { code: 1, out: '', err: 'plaintask: no task in the Trash matches "shoes". See them with: plaintask view trash\n' });

  const none = folder({ 'Inbox.md': INBOX });
  assert.deepEqual(none.cli('empty-trash'), ok('Trash is empty\n'));
  assert.deepEqual(none.bytes().names, ['Inbox.md'], 'a folder with no Trash gets no file');
  assert.deepEqual(none.cli('empty-trash', 'now'), { code: 2, out: '', err: 'plaintask: empty-trash takes no arguments, and got 1.\nSee every command with: plaintask --help\n' });
});

test('a deleted task is not open: done, rename and plan do not find it, and delete and restore say what to do (10, 15)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Trash.md': TRASH });
  const before = bytes();
  for (const args of [['done', 'shoes'], ['rename', 'shoes', 'New shoes'], ['plan', 'shoes'], ['delete', 'zzz']]) {
    assert.deepEqual(cli(...args), { code: 1, out: '', err: 'plaintask: no open task matches "' + args[1] + '". See the titles with: plaintask find ' + args[1] + '\n' }, args.join(' '));
  }
  assert.deepEqual(cli('restore', 'zzz'), { code: 1, out: '', err: 'plaintask: no task in the Trash matches "zzz". See them with: plaintask view trash\n' });
  assert.deepEqual(cli('restore', 'old'), { code: 1, out: '', err: 'plaintask: 2 tasks match "old". Give more of the title:\n  Trash: Old receipt\n  Trash: Old shoes\n' });
  assert.deepEqual(bytes(), before);
  assert.equal(cli('view', 'trash').code, 0, 'the command the error names works');
  assert.deepEqual(cli('restore', 'Old shoes'), ok('Restored: Old shoes\n'), 'a listed title passed back names one');
});

test('text that names several tasks lists them and changes nothing; a listed title passed back names one (8, 15)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Call\n- [ ] Call the tiler\n', 'Tasks.md': '- [ ] Call the plumber\n' });
  const before = bytes();
  for (const command of [['done', 'cal'], ['plan', 'cal'], ['rename', 'cal', 'X']]) {
    assert.deepEqual(cli(...command), {
      code: 1, out: '',
      err: 'plaintask: 3 tasks match "cal". Give more of the title:\n  Inbox: Call\n  Inbox: Call the tiler\n  Anytime: Call the plumber\n',
    }, command.join(' '));
  }
  assert.deepEqual(bytes(), before);
  assert.deepEqual(cli('done', 'Call'), ok('Completed: Call\n'), 'a whole title wins over the titles that contain it');
  assert.deepEqual(cli('done', 'Call the plumber'), ok('Completed: Call the plumber\n'));
  assert.deepEqual(cli('reopen', 'cal'), { code: 1, out: '', err: 'plaintask: 2 tasks match "cal". Give more of the title:\n  Completed: Call\n  Completed: Call the plumber\n' });
});

test('text that names no task says so, gives the next command, and changes nothing (10, 15)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': INBOX, 'Tasks.md': TASKS });
  const before = bytes();
  const see = 'See the titles with: plaintask find zzz\n';
  assert.deepEqual(cli('done', 'zzz'), { code: 1, out: '', err: 'plaintask: no open task matches "zzz". ' + see });
  assert.deepEqual(cli('rename', 'zzz', 'New'), { code: 1, out: '', err: 'plaintask: no open task matches "zzz". ' + see });
  assert.deepEqual(cli('plan', 'zzz'), { code: 1, out: '', err: 'plaintask: no open task matches "zzz". ' + see });
  assert.deepEqual(cli('reopen', 'zzz'), { code: 1, out: '', err: 'plaintask: no completed task matches "zzz". Use text from the title of a task you completed.\n' });
  assert.deepEqual(cli('unplan', 'zzz'), { code: 1, out: '', err: 'plaintask: no task planned for today matches "zzz". See them with: plaintask view today\n' });
  assert.deepEqual(bytes(), before);
  assert.equal(cli('find', 'zzz').code, 0, 'the command the error names works');
  assert.equal(cli('view', 'today').code, 0);
});

test('a folder that is gone, and a file that is not UTF-8, are named with what to do, and nothing is written (10, 11)', () => {
  const gone = folder();
  rmSync(gone.tasks, { recursive: true });
  for (const args of [['view', 'inbox'], ['capture', 'One'], ['done', 'One']]) {
    assert.deepEqual(gone.cli(...args), {
      code: 1, out: '', err: 'plaintask: Your task folder cannot be found: ' + gone.tasks + '\nSet it again with: plaintask folder <path>\n',
    }, args.join(' '));
  }
  assert.equal(existsSync(gone.tasks), false, 'the folder is not made again');

  const bad = folder({ 'Inbox.md': '- [ ] One\n' });
  const latin1 = Buffer.from([0x2d, 0x20, 0x5b, 0x20, 0x5d, 0x20, 0xe9, 0x0a]);
  writeFileSync(join(bad.tasks, 'Tasks.md'), latin1);
  for (const args of [['view', 'inbox'], ['capture', 'Two'], ['done', 'One']]) {
    assert.deepEqual(bad.cli(...args), {
      code: 1, out: '', err: 'plaintask: ' + join(bad.tasks, 'Tasks.md') + ' is not UTF-8 text, so Plaintask will not change it.\n',
    }, args.join(' '));
  }
  assert.equal(bad.file('Inbox.md'), '- [ ] One\n');
  assert.deepEqual(readFileSync(join(bad.tasks, 'Tasks.md')), latin1);
});

test('output has no colour and no prompt, with no terminal attached (12)', () => {
  const { cli } = folder({ 'Inbox.md': INBOX });
  for (const args of [['view', 'inbox'], ['done', 'milk'], ['done', 'zzz'], ['--help']]) {
    const ran = cli(...args);
    assert.doesNotMatch(ran.out + ran.err, /\u001b/, args.join(' '));
  }
});

const DAY = '2026-12-28';
const PLANNED = 'Planned for Mon 28 Dec: ';
const KITCHEN = '---\ntitle: Kitchen renovation\n---\n- [ ] Call the tiler\n- [ ] Order cabinets due:2027-01-20 #home\n';

test('when and done change open tasks in a project file under an area, including a name with a space (8)', () => {
  const { cli, file } = folder({ 'Home/Kitchen renovation.md': KITCHEN });
  assert.deepEqual(cli('view', 'Kitchen renovation'), ok('- Call the tiler\n- Order cabinets due:2027-01-20 #home\n'));
  assert.deepEqual(cli('when', 'tiler', DAY), ok(PLANNED + 'Call the tiler\n'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n- [ ] Call the tiler when:' + DAY + '\n- [ ] Order cabinets due:2027-01-20 #home\n');
  assert.deepEqual(cli('done', 'tiler'), ok('Completed: Call the tiler\n'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n- [x] Call the tiler when:' + DAY + ' done:' + TODAY + '\n- [ ] Order cabinets due:2027-01-20 #home\n');
  assert.deepEqual(cli('done', 'cabinets'), ok('Completed: Order cabinets\n'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n- [x] Call the tiler when:' + DAY + ' done:' + TODAY + '\n- [x] Order cabinets due:2027-01-20 #home done:' + TODAY + '\n');
});

test('when and done change tasks in project files in subfolders whose names have no space (8)', () => {
  const { cli, file } = folder({ 'Home/Garage.md': '- [ ] Buy garage shelves\n', 'Work/Clients.md': '- [ ] Email the client\n' });
  assert.deepEqual(cli('when', 'shelves', DAY), ok(PLANNED + 'Buy garage shelves\n'));
  assert.equal(file('Home/Garage.md'), '- [ ] Buy garage shelves when:' + DAY + '\n');
  assert.deepEqual(cli('done', 'shelves'), ok('Completed: Buy garage shelves\n'));
  assert.equal(file('Home/Garage.md'), '- [x] Buy garage shelves when:' + DAY + ' done:' + TODAY + '\n');
  assert.deepEqual(cli('when', 'client', DAY), ok(PLANNED + 'Email the client\n'));
  assert.equal(file('Work/Clients.md'), '- [ ] Email the client when:' + DAY + '\n');
  assert.deepEqual(cli('done', 'client'), ok('Completed: Email the client\n'));
  assert.equal(file('Work/Clients.md'), '- [x] Email the client when:' + DAY + ' done:' + TODAY + '\n');
});

test('when and done change a task in a top-level project file whose name has a space (8)', () => {
  const { cli, file } = folder({ 'Side projects.md': '- [ ] Draft side project plan\n' });
  assert.deepEqual(cli('when', 'draft', DAY), ok(PLANNED + 'Draft side project plan\n'));
  assert.equal(file('Side projects.md'), '- [ ] Draft side project plan when:' + DAY + '\n');
  assert.deepEqual(cli('done', 'draft'), ok('Completed: Draft side project plan\n'));
  assert.equal(file('Side projects.md'), '- [x] Draft side project plan when:' + DAY + ' done:' + TODAY + '\n');
});

test('when and done change a task in a top-level project file whose name has no space (8)', () => {
  const { cli, file } = folder({ 'Trip.md': '- [ ] Book flights\n' });
  assert.deepEqual(cli('when', 'flights', DAY), ok(PLANNED + 'Book flights\n'));
  assert.equal(file('Trip.md'), '- [ ] Book flights when:' + DAY + '\n');
  assert.deepEqual(cli('done', 'flights'), ok('Completed: Book flights\n'));
  assert.equal(file('Trip.md'), '- [x] Book flights when:' + DAY + ' done:' + TODAY + '\n');
});

test('when and done still change a task in the Inbox and a task in Tasks.md (8)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy oat milk\n', 'Tasks.md': '- [ ] Renew passport\n' });
  assert.deepEqual(cli('when', 'passport', DAY), ok(PLANNED + 'Renew passport\n'));
  assert.equal(bytes().tasks, '- [ ] Renew passport when:' + DAY + '\n');
  assert.equal(bytes().inbox, '- [ ] Buy oat milk\n');
  assert.deepEqual(cli('done', 'oat'), ok('Completed: Buy oat milk\n'));
  assert.equal(bytes().inbox, '- [x] Buy oat milk done:' + TODAY + '\n');
  assert.deepEqual(cli('done', 'passport'), ok('Completed: Renew passport\n'));
  assert.equal(bytes().tasks, '- [x] Renew passport when:' + DAY + ' done:' + TODAY + '\n');
});

test('the same title in the Inbox and a project lists both and writes nothing (8, 11)', () => {
  const project = '- [ ] Call the tiler\n';
  const { cli, file, bytes } = folder({ 'Inbox.md': '- [ ] Call the tiler\n', 'Home/Kitchen renovation.md': project });
  const before = bytes();
  const listed = '  Inbox: Call the tiler\n  Home/Kitchen renovation: Call the tiler\n';
  assert.deepEqual(cli('when', 'tiler', DAY), { code: 1, out: '', err: 'plaintask: 2 tasks match "tiler". Give more of the title:\n' + listed });
  assert.deepEqual(cli('done', 'Call the tiler'), { code: 1, out: '', err: 'plaintask: 2 tasks match "Call the tiler". Give more of the title:\n' + listed });
  assert.deepEqual(bytes(), before);
  assert.equal(file('Home/Kitchen renovation.md'), project);
});

test('a change to one project task leaves every other byte of that file (5)', () => {
  const text = '\uFEFF---\r\ntitle: Kitchen renovation\r\n---\r\n\r\n- [ ] Call the tiler\r\n  ring before noon\r\n  - [ ] measure the niche\r\n\r\n- [ ] Order cabinets due:2027-01-20 #home\n';
  const { cli, file } = folder({ 'Home/Kitchen renovation.md': text });
  assert.deepEqual(cli('when', 'tiler', DAY), ok(PLANNED + 'Call the tiler\n'));
  const changed = '\uFEFF---\r\ntitle: Kitchen renovation\r\n---\r\n\r\n- [ ] Call the tiler when:' + DAY + '\r\n  ring before noon\r\n  - [ ] measure the niche\r\n\r\n- [ ] Order cabinets due:2027-01-20 #home\n';
  assert.equal(file('Home/Kitchen renovation.md'), changed);
});

test('delete moves a project task to the Trash with from set to its path, and restore puts it back (5)', () => {
  const project = '---\ntitle: Kitchen renovation\n---\n- [ ] Call the tiler\n  note\n';
  const { cli, file } = folder({ 'Home/Kitchen renovation.md': project });
  assert.deepEqual(cli('delete', 'tiler'), ok('Moved to Trash: Call the tiler\n'));
  assert.equal(file('Home/Kitchen renovation.md'), '---\ntitle: Kitchen renovation\n---\n');
  assert.match(file('Trash.md'), new RegExp('^- \\[ \\] Call the tiler from:"Home/Kitchen renovation\\.md" deleted:' + TODAY + ' \\^[a-z0-9]{6}\\n  note\\n$'));
  assert.deepEqual(cli('restore', 'tiler'), ok('Restored: Call the tiler\n'));
  assert.match(file('Home/Kitchen renovation.md'), /^---\ntitle: Kitchen renovation\n---\n- \[ \] Call the tiler \^[a-z0-9]{6}\n  note\n$/);
  assert.equal(file('Trash.md'), '');
});

test('restore leaves a task in the Trash when its project file is gone (10, 11)', () => {
  const trash = '- [ ] Call the tiler from:"Home/Kitchen renovation.md" deleted:2026-12-01 ^abc123\n';
  const { cli, file } = folder({ 'Trash.md': trash });
  assert.deepEqual(cli('restore', 'tiler'), {
    code: 1, out: '',
    err: 'plaintask: Home/Kitchen renovation.md is not there, so "Call the tiler" stays in the Trash.\n',
  });
  assert.equal(file('Trash.md'), trash);
  assert.equal(file('Home/Kitchen renovation.md'), null);
});

test('done on a repeating task in a project writes the next copy in that same file (9)', () => {
  const { cli, file } = folder({ 'Trip.md': '- [ ] Book flights repeat:weekly\n' });
  assert.deepEqual(cli('done', 'flights'), ok('Completed: Book flights\n'));
  const lines = file('Trip.md').split('\n');
  assert.equal(lines[0], '- [x] Book flights done:' + TODAY);
  assert.match(lines[1], new RegExp('^- \\[ \\] Book flights repeat:weekly when:' + dayFromToday(7) + ' \\^[a-z0-9]{6}$'));
});

test('when does not change a task in an ignored file or a conflict copy (8)', () => {
  const secret = '- [ ] Secret shelves\n';
  const copy = '- [ ] Conflict shelves\n';
  const { cli, file } = folder({
    '.plaintask/ignore': 'Home/Secret.md\n',
    'Home/Secret.md': secret,
    'Home/Garage.md': '- [ ] Buy garage shelves\n',
    'Home/Garage (laptop conflicted copy).md': copy,
  });
  assert.equal(cli('done', 'Secret').code, 1);
  assert.equal(file('Home/Secret.md'), secret);
  assert.equal(cli('done', 'Conflict').code, 1);
  assert.equal(file('Home/Garage (laptop conflicted copy).md'), copy);
  assert.equal(file('Home/Garage.md'), '- [ ] Buy garage shelves\n');
});

test('connect prints the config for an agent app and nothing else, with no task folder set (1, 12, 14)', () => {
  const { run } = folder();
  const json = run(['connect']);
  assert.deepEqual(json, ok('{\n  "mcpServers": {\n    "plaintask": {\n      "command": "plaintask-mcp"\n    }\n  }\n}\n'));
  assert.deepEqual(JSON.parse(json.out), { mcpServers: { plaintask: { command: 'plaintask-mcp' } } });
  assert.deepEqual(run(['connect', 'codex']), ok('[mcp_servers.plaintask]\ncommand = "plaintask-mcp"\n'));
});

test('connect refuses any other argument and every flag (10, 11)', () => {
  const { run, tasks } = folder();
  const refused = said => ({ code: 2, out: '', err: 'plaintask: ' + said + '\nSee every command with: plaintask --help\n' });
  const words = 'connect takes nothing, or codex for a Codex config.';
  for (const args of [['connect', 'cursor'], ['connect', 'codex', 'now']]) assert.deepEqual(run(args), refused(words), args.join(' '));
  for (const flags of [['--folder', tasks], ['--json'], ['--to', 'today']]) assert.deepEqual(run(['connect', ...flags]), refused('connect takes no flags.'), flags.join(' '));
});

test('the npm package installs the command that connect names', () => {
  const { bin, files } = JSON.parse(readFileSync(path('../apps/cli/package.json'), 'utf8'));
  const { run } = folder();
  const { command } = JSON.parse(run(['connect']).out).mcpServers.plaintask;
  assert.equal(bin[command], './dist/plaintask-mcp.mjs');
  assert.ok(files.includes('dist/plaintask-mcp.mjs'));
});

const COPY_WARNING = 'plaintask: Inbox 2.md looks like a conflict copy of Inbox.md, so its tasks are not shown. Move the tasks you need into Inbox.md.\n';
const PHASE_WARNING = 'plaintask: Work/Phase 2.md looks like a conflict copy of Work/Phase.md, so its tasks are not shown. Move the tasks you need into Work/Phase.md. If it is a project, add the line "!keep Work/Phase 2.md" to .plaintask/ignore.\n';

test('view, projects and find name a conflict copy on stderr, and stdout holds only the result (12)', () => {
  const { cli, bytes } = folder({ 'Inbox.md': '- [ ] Buy milk\n', 'Inbox 2.md': '- [ ] Other Mac\n', 'Work/Phase.md': '- [ ] Plan\n', 'Work/Phase 2.md': '- [ ] Other plan\n' });
  const before = bytes();
  assert.deepEqual(cli('view', 'inbox'), { code: 0, out: '- Buy milk\n', err: COPY_WARNING });
  assert.deepEqual(cli('view', 'today'), { code: 0, out: '', err: COPY_WARNING });
  assert.deepEqual(JSON.parse(cli('view', 'inbox', '--json').out), [{ title: 'Buy milk', tags: [] }]);
  assert.deepEqual(cli('view', 'Phase'), { code: 0, out: '- Plan\n', err: PHASE_WARNING });
  assert.deepEqual(cli('projects'), { code: 0, out: 'Work/\nWork/Phase\n', err: COPY_WARNING + PHASE_WARNING });
  assert.deepEqual(cli('find', 'other'), { code: 0, out: '', err: COPY_WARNING + PHASE_WARNING });
  assert.deepEqual(bytes(), before);
});

test('a kept file and a copy with no original give no warning', () => {
  const { cli } = folder({ 'Inbox.md': '- [ ] Buy milk\n', 'Inbox 2.md': '', 'Tasks 2.md': '', '.plaintask/ignore': '!keep Inbox 2.md\n' });
  assert.deepEqual(cli('view', 'inbox'), ok('- Buy milk\n'));
  assert.deepEqual(cli('projects'), ok('Inbox 2\nTasks 2\n'));
});
