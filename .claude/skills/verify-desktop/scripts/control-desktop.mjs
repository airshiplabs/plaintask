#!/usr/bin/env node
// control-desktop.mjs - drives the desktop app's built page (apps/desktop/dist) in headless Chrome, one shell command per step.
// The Rust commands the page calls are answered from a real, disposable folder on disk. No dependencies.
//   node .claude/skills/verify-desktop/scripts/control-desktop.mjs help
// `launch` starts one background process per run (the daemon below). It serves the page, owns Chrome and holds the one
// DevTools connection, so focus and the console log last between commands. Every other command is a request to it.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../../../..');
const VERIFY = join(ROOT, '.verify');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';
const WIDTH = 880, HEIGHT = 620;   // the viewport tests/desktop-app.test.mjs uses
const WAIT = 15000;                // the bound on every wait for Chrome or the daemon, in ms
const IDLE_STOP_MS = Number(process.env.VERIFY_IDLE_MS) || 30 * 60 * 1000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const COMMANDS = ['folder', 'choose_folder', 'read_inbox', 'write_inbox', 'remove_inbox', 'read_tasks', 'write_tasks', 'remove_tasks', 'read_trash', 'write_trash', 'remove_trash', 'read_root', 'acquire_write_lock', 'release_write_lock', 'set_badge', 'task_menu', 'ready', 'first_frame', 'plugin:event|listen', 'check_for_updates', 'restart_for_update', 'cli_folder', 'read_sync_record', 'write_sync_record', 'sync_scan', 'sync_read', 'sync_write', 'sync_remove', 'publish_sync_status', 'device_name', 'sync_generation', 'sign_out_sync', 'read_sync_status', 'task_folder', 'link_cli', 'plugin:event|emit_to'];
const MOBILE_COMMANDS = ['folder', 'read_inbox', 'write_inbox', 'remove_inbox', 'read_tasks', 'write_tasks', 'remove_tasks', 'read_trash', 'write_trash', 'remove_trash', 'opened_view'];
const DESIGN_SYSTEM = ['packages/design-system/tokens.css', 'packages/design-system/components/bundle.css', 'packages/design-system/components/bundle.js'];
const APPS = {
  desktop: { folder: 'apps/desktop', commands: COMMANDS, sources: ['apps/desktop/src', ...DESIGN_SYSTEM], tracked: ['apps/desktop/src', 'apps/desktop/build.mjs', 'packages/design-system'] },
  mobile: { folder: 'apps/mobile', commands: MOBILE_COMMANDS, sources: ['apps/mobile/src', 'apps/desktop/src', ...DESIGN_SYSTEM],
    tracked: ['apps/mobile/src', 'apps/mobile/build.mjs', 'apps/desktop/src', 'packages/design-system'] },
};
const MOBILE_VIEWPORT = '402x874';
const IOS_BODY_PX = { 'extra-small': 14, small: 15, medium: 16, large: 17, 'extra-large': 19, 'extra-extra-large': 21, 'extra-extra-extra-large': 23,
  'accessibility-medium': 28, 'accessibility-large': 33, 'accessibility-extra-large': 40, 'accessibility-extra-extra-large': 47, 'accessibility-extra-extra-extra-large': 53 };
const IOS_DEFAULT_BODY_PX = IOS_BODY_PX.large, REM_PX = 16;

const USAGE = `control-desktop.mjs <command> [--run <id>]     run id: letters, digits, - and _; default "default" or $VERIFY_RUN

  launch [--inbox <file> | --no-inbox] [--tasks <file>] [--trash <file>] [--no-folder] [--panel pick|cancel] [--theme light|dark]
         [--sync <origin> [--mac <name>]]
                                 --sync builds the page to use the Pro sync server at that origin (the verify-sync skill starts one),
                                 and --mac is the name this Mac gives its conflict copies; without --sync the page never signs in
         [--app mobile [--viewport <width>x<height>] [--insets <top>,<right>,<bottom>,<left>] [--text-size <iOS text size>]]
                                 --app mobile serves the mobile app's page (apps/mobile/dist) on a touch screen, ${MOBILE_VIEWPORT} px unless
                                 --viewport says otherwise; \`click\` then sends a touch. Text sizes: ${Object.keys(IOS_BODY_PX).join(' ')}
  doctor                         read-only health check; exit 0 when the run is worth driving
  cleanup                        stop what this run started, delete its scratch state, keep its evidence

  click  <target> [--double | --right] [--expect <css>] [--screenshot <name>]
                                 real mouse events at the centre of the element, with the right button for --right;
                                 --screenshot writes evidence/<name>.png
                                 in the same command and prints how long after the click it was taken; --expect fails
                                 unless a visible element matches the selector within 500 ms of the click
  fill   <target> --value <text> click the field, select all, type the text
  type   <text>                  real key events into whatever has the keyboard
  press  <key> [--mod meta,ctrl,alt,shift]
                                 Enter Escape Space Tab Backspace Delete ArrowUp ArrowDown ArrowLeft ArrowRight Home End, or one character
  scroll <pixels>                real mouse wheel over the middle of the task list; a negative number scrolls up
  wait   <target> [--gone] [--timeout <ms>]   until the target is there (or gone); default 10000 ms
  text   <target>                the text of each visible element the target matches, one per line; a field gives its value

  snapshot [--save <name>]       state lines and the accessibility tree; --save writes evidence/<name>.snapshot.txt
  screenshot <name>              writes evidence/<name>.png
  file [--tasks | --trash | --name <path>] [--save <name>] [--path]
                                 prints Inbox.md's bytes, Tasks.md's with --tasks or Trash.md's with --trash; --save copies them to
                                 evidence/<name>.Inbox.md, evidence/<name>.Tasks.md or evidence/<name>.Trash.md; --path prints its path

  panel pick|cancel              what the folder panel answers the next time the page opens it
  fail read|write|folder <message>   make that command fail with the message;  fail <what> --off  ends it
  external --append <line> | --from <file> | --remove   change Inbox.md as another editor would
  external --move-folder | --return-folder              move the task folder away, as Finder would, or put it back
  refocus                        send the window a blur and a focus event, as switching back to the app does
  menu   <label>                 pick a choice from the task menu the last right-click on a row opened, such as "When…"
  reload                         load the page again, as a relaunch of the app does; with --window settings, as closing and
                                 opening the Settings window does

  <target> is one of:  --role <role> [--name <accessible name>]  |  --selector <css>  |  --text <exact text>
  add --nth <n> (from 1) when several elements match

  --window settings on click, fill, type, press, wait, text, snapshot, screenshot, refocus or reload acts on the Settings window
  (settings.html, 520 x 720 px). The first such command opens it, as Settings… in the app menu does; it stays open.`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const die = (message, code = 1) => { console.error(message); process.exit(code); };

function paths(run) {
  const dir = join(VERIFY, run), scratch = join(dir, 'scratch'), tasks = join(scratch, 'Tasks');
  return { dir, scratch, tasks, evidence: join(dir, 'evidence'), inbox: join(tasks, 'Inbox.md'), tasksFile: join(tasks, 'Tasks.md'), trashFile: join(tasks, 'Trash.md'), dist: join(scratch, 'dist'),
    profile: join(scratch, 'chrome-profile'), launch: join(scratch, 'launch.json'), runFile: join(scratch, 'run.json'),
    moved: join(scratch, 'Tasks.moved'), sync: join(scratch, 'sync'), config: join(scratch, 'config', 'plaintask'),
    daemonPid: join(scratch, 'daemon.pid'), chromePid: join(scratch, 'chrome.pid'), log: join(scratch, 'daemon.log') };
}

function fileOf(p, flags) {
  if (flags.name !== undefined) return { source: resolve(p.tasks, flags.name), name: flags.name };
  return flags.tasks ? { source: p.tasksFile, name: 'Tasks.md' } : flags.trash ? { source: p.trashFile, name: 'Trash.md' } : { source: p.inbox, name: 'Inbox.md' };
}

/** one hash over the page's files, so two runs can be told to serve the same build or not */
function buildSha(dir) {
  const h = createHash('sha256');
  for (const name of fs.readdirSync(dir).sort()) { h.update(name + '\0'); h.update(fs.readFileSync(join(dir, name))); }
  return h.digest('hex').slice(0, 12);
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** the command line of a process, or '' when there is none */
const commandOf = pid => { try { return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch { return ''; } };
/** every process whose command line names this run's scratch folder: the daemon, Chrome and Chrome's helpers */
function processesOf(scratch) {
  const out = execFileSync('ps', ['-axww', '-o', 'pid=,command='], { encoding: 'utf8' });
  return out.split('\n').map(line => line.trim().match(/^(\d+)\s+(.*)$/)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), command: m[2] })).filter(p => p.pid !== process.pid && p.command.includes(scratch + '/'));
}

// ---------------------------------------------------------------- command line

const TARGET = { role: 'value', name: 'value', selector: 'value', text: 'value', nth: 'value' };
const SPEC = {
  launch: { flags: { inbox: 'value', tasks: 'value', trash: 'value', 'no-inbox': 'bool', 'no-folder': 'bool', panel: 'value', theme: 'value', app: 'value', viewport: 'value', insets: 'value', 'text-size': 'value', sync: 'value', mac: 'value' } },
  doctor: {}, cleanup: {}, refocus: {}, reload: {},
  menu: { args: 1 },
  click: { flags: { ...TARGET, double: 'bool', right: 'bool', expect: 'value', screenshot: 'value' } },
  fill: { flags: { ...TARGET, value: 'value' } },
  type: { args: 1 },
  scroll: { args: 1 },
  press: { args: 1, flags: { mod: 'value' } },
  wait: { flags: { ...TARGET, gone: 'bool', timeout: 'value' } },
  text: { flags: { ...TARGET } },
  snapshot: { flags: { save: 'value' } },
  screenshot: { args: 1 },
  file: { flags: { save: 'value', path: 'bool', tasks: 'bool', trash: 'bool', name: 'value' } },
  panel: { args: 1 },
  fail: { args: 2, optional: 1, flags: { off: 'bool' } },
  external: { flags: { append: 'value', from: 'value', remove: 'bool', 'move-folder': 'bool', 'return-folder': 'bool' } },
};

function parse(argv) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') { console.log(USAGE); process.exit(0); }
  const spec = SPEC[command];
  if (!spec) die('unknown command "' + command + '"\n\n' + USAGE);
  const known = { run: 'value', window: 'value', ...spec.flags }, flags = {}, args = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (!word.startsWith('--')) { args.push(word); continue; }
    const name = word.slice(2);
    if (!known[name]) die(command + ' has no flag ' + word);
    if (known[name] === 'bool') flags[name] = true;
    else if (++i < rest.length) flags[name] = rest[i];
    else die(word + ' needs a value');
  }
  const most = spec.args ?? 0, least = most - (spec.optional ?? 0);
  if (args.length < least || args.length > most) die(command + ' takes ' + (least === most ? most : least + ' or ' + most) + ' argument(s), got ' + args.length + '. Quote text that has spaces.');
  const run = flags.run ?? process.env.VERIFY_RUN ?? 'default';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(run)) die('run id "' + run + '" must be 1 to 40 letters, digits, - or _');
  delete flags.run;
  return { command, run, flags, args };
}

async function launch(run, flags) {
  const p = paths(run);
  if (fs.existsSync(p.scratch)) die('run "' + run + '" already has scratch state at ' + p.scratch + '. Run `cleanup --run ' + run + '` first, or pick another --run id.');
  if (!fs.existsSync(CHROME)) die('Chrome not found at "' + CHROME + '": set the CHROME environment variable to a Chrome or Chromium binary');
  if (flags.inbox && flags['no-inbox']) die('give --inbox or --no-inbox, not both');
  for (const [flag, allowed] of [['panel', ['pick', 'cancel']], ['theme', ['light', 'dark']]])
    if (flags[flag] && !allowed.includes(flags[flag])) die('--' + flag + ' is ' + allowed.join(' or '));
  const seed = flags['no-inbox'] ? null : flags.inbox ? fs.readFileSync(resolve(flags.inbox)) : Buffer.from(SEED);
  const page = pageOf(flags), app = APPS[page.app];
  if (flags.sync !== undefined && (page.app !== 'desktop' || !/^https?:\/\/[^/]+$/.test(flags.sync))) die('--sync is the origin of a Pro sync server, such as http://127.0.0.1:8787, and is for the desktop page');
  if (flags.mac !== undefined && flags.sync === undefined) die('--mac names this Mac to Pro sync, so it needs --sync');
  const mac = flags.mac ?? 'Test Mac';

  fs.mkdirSync(p.evidence, { recursive: true });
  fs.mkdirSync(p.tasks, { recursive: true });
  if (seed) fs.writeFileSync(p.inbox, seed);
  if (flags.tasks) fs.writeFileSync(p.tasksFile, fs.readFileSync(resolve(flags.tasks)));
  if (flags.trash) fs.writeFileSync(p.trashFile, fs.readFileSync(resolve(flags.trash)));

  // build.mjs empties apps/desktop/dist first, so two launches must not build at once
  const lock = join(VERIFY, '.build.lock');
  for (const end = Date.now() + 60000; ;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() - fs.statSync(lock).mtimeMs > 60000) { fs.rmSync(lock, { recursive: true, force: true }); continue; }   // left by a launch that died
      if (Date.now() > end) die('another launch has held ' + lock + ' for 60 s');
      await sleep(100);
    }
  }
  try {
    if (flags.sync) execFileSync(process.execPath, [join(ROOT, app.folder, 'build.mjs'), p.dist], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PLAINTASK_SYNC_ORIGIN: flags.sync } });
    else {
      execFileSync(process.execPath, [join(ROOT, app.folder, 'build.mjs')], { stdio: ['ignore', 'inherit', 'inherit'] });
      fs.cpSync(join(ROOT, app.folder, 'dist'), p.dist, { recursive: true });
    }
  } finally { fs.rmSync(lock, { recursive: true, force: true }); }

  const git = (...args) => { try { return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  const build = { sha: buildSha(p.dist), builtAt: Date.now(), commit: git('rev-parse', '--short', 'HEAD'),
    uncommitted: git('status', '--porcelain', '--', ...app.tracked).split('\n').filter(Boolean).length };
  fs.writeFileSync(p.launch, JSON.stringify({ run, chosen: !flags['no-folder'], panel: flags.panel ?? 'pick', theme: flags.theme ?? 'light', build, ...(page.app === 'mobile' && { page }), ...(flags.sync && { sync: flags.sync, mac }) }, null, 2));

  const log = fs.openSync(p.log, 'a');
  const daemon = spawn(process.execPath, [SELF, '__daemon', p.launch], { detached: true, stdio: ['ignore', log, log] });
  fs.writeFileSync(p.daemonPid, String(daemon.pid));
  daemon.unref();

  let info = null;
  for (const end = Date.now() + 2 * WAIT; Date.now() < end && alive(daemon.pid) && !fs.existsSync(p.runFile); await sleep(50));
  if (fs.existsSync(p.runFile)) info = JSON.parse(fs.readFileSync(p.runFile, 'utf8'));   // read even when the daemon has exited: it reports its error there
  if (!info || info.error) {
    const why = info?.error ?? 'the daemon did not report within ' + 2 * WAIT + ' ms';
    const said = fs.readFileSync(p.log, 'utf8').trim();
    await cleanup(run, true);
    die('launch failed: ' + why + (said ? '\n--- daemon log ---\n' + said : ''));
  }
  console.log(['run: ' + run, 'url: ' + info.url,
    'folder: ' + p.tasks + (flags['no-folder'] ? ' (not chosen yet; the folder panel will ' + (flags.panel ?? 'pick') + ')' : ' (chosen)'),
    'Inbox.md: ' + (seed ? seed.length + ' bytes' : 'absent'),
    'Tasks.md: ' + (flags.tasks ? fs.statSync(p.tasksFile).size + ' bytes' : 'absent'),
    'Trash.md: ' + (flags.trash ? fs.statSync(p.trashFile).size + ' bytes' : 'absent'),
    'build: ' + build.sha + ' at git ' + build.commit + (build.uncommitted ? ' + ' + build.uncommitted + ' uncommitted source file(s)' : ''),
    ...(page.app === 'mobile' ? ['page: ' + describePage(page)] : []),
    ...(flags.sync ? ['sync: ' + flags.sync + ', where this Mac is "' + mac + '"; not signed in'] : []),
    'evidence: ' + p.evidence, page.app === 'mobile' ? 'ready: the page called `folder` and drew its list' : 'ready: the page drew and called `ready`'].join('\n'));
}

function pageOf(flags) {
  const app = flags.app ?? 'desktop';
  if (!APPS[app]) die('--app is ' + Object.keys(APPS).join(' or '));
  if (app === 'desktop') {
    for (const flag of ['viewport', 'insets', 'text-size']) if (flags[flag] !== undefined) die('--' + flag + ' needs --app mobile');
    return { app, width: WIDTH, height: HEIGHT };
  }
  for (const flag of ['no-folder', 'panel']) if (flags[flag] !== undefined) die('--' + flag + ' is for the desktop page: the mobile app has no folder to choose');
  const size = (flags.viewport ?? MOBILE_VIEWPORT).match(/^(\d+)x(\d+)$/);
  if (!size) die('--viewport is <width>x<height> in px, such as ' + MOBILE_VIEWPORT);
  const sides = (flags.insets ?? '0,0,0,0').split(',').map(Number);
  if (sides.length !== 4 || sides.some(side => !Number.isInteger(side) || side < 0)) die('--insets is <top>,<right>,<bottom>,<left> in px, such as 62,0,34,0');
  const textSize = flags['text-size'] ?? 'large';
  if (!IOS_BODY_PX[textSize]) die('--text-size is one of: ' + Object.keys(IOS_BODY_PX).join(' '));
  return { app, width: Number(size[1]), height: Number(size[2]), touch: true, insets: { top: sides[0], right: sides[1], bottom: sides[2], left: sides[3] },
    textSize, bodyPx: IOS_BODY_PX[textSize], rootFontSize: REM_PX * IOS_BODY_PX[textSize] / IOS_DEFAULT_BODY_PX };
}
const describePage = page => page.app + ', ' + page.width + ' x ' + page.height + ' px, touch, insets ' + ['top', 'right', 'bottom', 'left'].map(side => page.insets[side]).join(',') +
  ', text size ' + page.textSize + ' (root ' + +page.rootFontSize.toFixed(3) + 'px)';

async function cleanup(run, quiet = false) {
  const p = paths(run), say = quiet ? () => {} : line => console.log(line);
  if (!fs.existsSync(p.scratch)) say('run "' + run + '" has no scratch state: nothing to stop');
  else {
    // Only processes whose command line names this run's scratch folder are stopped: ones this run started.
    const daemon = Number(fs.existsSync(p.daemonPid) && fs.readFileSync(p.daemonPid, 'utf8'));
    if (daemon && commandOf(daemon).includes(p.scratch + '/')) process.kill(daemon, 'SIGTERM');   // the daemon stops Chrome on its way out
    for (const end = Date.now() + 3000; Date.now() < end && daemon && alive(daemon); await sleep(50));
    for (const signal of ['SIGTERM', 'SIGKILL']) {
      const left = processesOf(p.scratch);
      for (const { pid } of left) { try { process.kill(pid, signal); } catch { /* gone between the listing and the signal */ } }
      for (const end = Date.now() + 3000; Date.now() < end && processesOf(p.scratch).length; await sleep(50));
    }
    const left = processesOf(p.scratch);
    if (left.length) die('could not stop: ' + left.map(x => x.pid + ' ' + x.command.slice(0, 80)).join('\n'));
    fs.rmSync(p.scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    say('stopped run "' + run + '" and removed ' + p.scratch);
  }
  const kept = fs.existsSync(p.evidence) ? fs.readdirSync(p.evidence).sort() : [];
  say('evidence kept: ' + p.evidence + (kept.length ? '\n' + kept.map(name => '  ' + name).join('\n') : ' (empty)'));
}

/** Sends one command to the run's daemon and returns { out, code }. */
async function ask(run, command, flags = {}, args = []) {
  const p = paths(run);
  if (!fs.existsSync(p.runFile)) die('run "' + run + '" is not launched. Run `launch --run ' + run + '` first.');
  const info = JSON.parse(fs.readFileSync(p.runFile, 'utf8'));
  let res;
  try {
    res = await fetch(info.url + '__control', { method: 'POST', headers: { 'x-verify-token': info.token }, body: JSON.stringify({ command, flags, args }) });
  } catch { die('run "' + run + '" does not answer at ' + info.url + '. Run `doctor --run ' + run + '`.'); }
  if (res.status !== 200) die('the process at ' + info.url + ' is not this run\'s daemon (HTTP ' + res.status + '). Run `doctor --run ' + run + '`.');
  return res.json();
}

async function doctor(run) {
  const p = paths(run), lines = [];
  let bad = 0;
  const check = (ok, text) => { lines.push((ok ? 'ok    ' : 'FAIL  ') + text); if (!ok) bad++; };
  if (!fs.existsSync(p.runFile)) die('FAIL  run "' + run + '" is not launched (no ' + p.runFile + ')');
  const info = JSON.parse(fs.readFileSync(p.runFile, 'utf8'));
  check(alive(info.daemonPid) && commandOf(info.daemonPid).includes(p.scratch + '/'), 'daemon pid ' + info.daemonPid + ' is alive and is this run\'s');
  check(alive(info.chromePid) && commandOf(info.chromePid).includes(p.profile), 'Chrome pid ' + info.chromePid + ' is alive and uses this run\'s profile');
  let state = null;
  try {
    const res = await fetch(info.url + '__control', { method: 'POST', headers: { 'x-verify-token': info.token }, body: JSON.stringify({ command: 'info' }) });
    if (res.status === 200) state = JSON.parse((await res.json()).out);
  } catch { /* reported below */ }
  check(state?.daemonPid === info.daemonPid, 'page port ' + info.port + ' is answered by this run\'s daemon');
  let debug = null;
  try { debug = await (await fetch('http://127.0.0.1:' + info.debugPort + '/json/version')).json(); } catch { /* reported below */ }
  check(Boolean(debug?.webSocketDebuggerUrl), 'DevTools port ' + info.debugPort + ' answers' + (debug ? ' (' + debug.Browser + ')' : ''));
  if (info.page) check(state?.calls.folder > 0, 'the page drew: `folder` called ' + (state?.calls.folder ?? 0) + ' time(s) since the last load');
  else check(state?.calls.ready > 0, 'the page drew: `ready` called ' + (state?.calls.ready ?? 0) + ' time(s) since the last load');
  check(state?.consoleErrors === 0, 'console errors: ' + (state?.consoleErrors ?? 'unknown'));
  const served = fs.existsSync(p.dist) ? buildSha(p.dist) : null;
  check(served === info.build.sha, 'serving build ' + info.build.sha + ' from ' + p.dist);
  const sources = APPS[info.page?.app ?? 'desktop'].sources.map(source => join(ROOT, source));
  const newest = Math.max(...sources.flatMap(s => fs.statSync(s).isDirectory() ? fs.readdirSync(s).map(name => join(s, name)) : [s]).map(f => fs.statSync(f).mtimeMs));
  check(newest <= info.build.builtAt, newest <= info.build.builtAt ? 'no page source changed since this build' : 'page source changed after this build: cleanup and launch again');
  lines.push('      build ' + info.build.sha + ' built ' + new Date(info.build.builtAt).toISOString() + ' at git ' + info.build.commit + (info.build.uncommitted ? ' + ' + info.build.uncommitted + ' uncommitted source file(s)' : ''));
  lines.push('      url ' + info.url);
  lines.push('      data folder ' + p.tasks + (fs.existsSync(p.tasks) ? '' : ' (gone)') + (state ? (state.chosen ? ' (chosen)' : ' (not chosen; panel will ' + state.panel + ')') : ''));
  lines.push('      Inbox.md ' + (fs.existsSync(p.inbox) ? fs.statSync(p.inbox).size + ' bytes, sha256 ' + sha(fs.readFileSync(p.inbox)).slice(0, 12) : 'absent'));
  if (info.page) lines.push('      page ' + describePage(info.page));
  if (state) lines.push('      sidebar badge ' + (state.sidebar || 'none') + (info.page ? '' : ', Dock badge ' + (state.dock ?? 'never set')));
  lines.push('      evidence ' + p.evidence);
  lines.push(bad ? 'NOT HEALTHY: ' + bad + ' check(s) failed. Run cleanup, then launch.' : 'healthy');
  console.log(lines.join('\n'));
  process.exit(bad ? 1 : 0);
}

// ---------------------------------------------------------------- the daemon

async function daemon(launchFile) {
  const opts = JSON.parse(fs.readFileSync(launchFile, 'utf8')), p = paths(opts.run);
  const mobile = opts.page ?? null, commands = APPS[mobile ? 'mobile' : 'desktop'].commands;
  const state = { chosen: opts.chosen, panel: opts.panel, fail: { read: null, write: null, folder: null }, dock: null,
    calls: Object.fromEntries(commands.map(c => [c, 0])), inFlight: 0, lastCall: 0, menu: null, generation: 0 };
  const token = randomBytes(16).toString('hex');
  const transcript = join(p.evidence, 'transcript.log');
  const record = line => fs.appendFileSync(transcript, new Date().toISOString() + '  ' + line + '\n');
  const wins = {};
  const WINDOWS = { settings: { page: 'settings.html', width: 520, height: 720, opens: 'Settings… in the app menu', drawn: '(document.querySelector(\'[data-row="sync"] [data-value]\')?.textContent ?? "") !== ""' } };
  const deliver = (name, event, payload) => {
    const win = wins[name], handler = win?.listeners[event];
    if (handler === undefined) return;
    win.send('Runtime.evaluate', { expression: 'window.__callbacks[' + handler + '](' + JSON.stringify({ event, id: handler, payload }) + '), true' }).catch(() => {});
  };
  const emitAll = (event, payload) => { for (const name of Object.keys(wins)) deliver(name, event, payload); };
  const said = (command, args) => [args.path, args.name, args.event].filter(part => typeof part === 'string').map(part => ' ' + part).join('') +
    (typeof args.text === 'string' ? ' ' + Buffer.byteLength(args.text) + ' bytes' : command === 'set_badge' ? ' ' + args.count : '');
  const SIZE_ONLY = ['read_inbox', 'read_sync_record', 'sync_read', 'read_sync_status'];
  const answered = (command, value) => typeof value === 'string' && SIZE_ONLY.includes(command) ? Buffer.byteLength(value) + ' bytes'
    : command === 'sync_scan' && value ? value.length + ' file(s): ' + value.map(entry => entry.path + (entry.skipped ? ' (' + entry.skipped + ')' : '')).sort().join(', ') : JSON.stringify(value);
  let lastScan = '';

  const OLD_ROUND = 'This Mac signed out of Pro sync or chose another task folder after this sync round began, so Plaintask did not use this round\'s read or write.';
  const REVOKED = 'This Mac was signed out of Pro sync. Sign in again in Settings.';
  const RECORDS = ['device.json', 'state.json'], MAX_SYNC_FILE_BYTES = 4 * 1024 * 1024, statusFile = join(p.config, 'sync-status');
  const utf8 = bytes => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; } };
  const sameRound = generation => { if (generation !== state.generation) throw OLD_ROUND; };
  const chosenFolder = () => { if (!state.chosen) throw 'No task folder is chosen yet.'; return p.tasks; };
  const recordFile = name => { if (!RECORDS.includes(name)) throw JSON.stringify(name) + ' is not a Pro sync record.'; return join(p.sync, name); };
  const textOf = file => fsp.readFile(file, 'utf8').catch(e => { if (e.code === 'ENOENT') return null; throw 'Could not read ' + file + ': ' + e.message; });
  async function writePrivate(file, text) {
    await fsp.mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const temp = join(dirname(file), '.' + basename(file) + '.' + process.pid + '.' + randomBytes(8).toString('hex') + '.tmp');
    try {
      await fsp.writeFile(temp, text, { mode: 0o600 });
      await fsp.rename(temp, file);
    } catch (e) { await fsp.rm(temp, { force: true }).catch(() => {}); throw e; }
  }
  function refusedPath(rel) {
    const parts = rel.split('/'), plaintask = parts[0] === '.plaintask';
    if (rel.startsWith('/') || parts.includes('..') || parts.includes('.')) return rel + ' is not inside the task folder.';
    if (parts.includes('')) return rel + ' is not a file name.';
    if (parts.some((part, i) => part.startsWith('.') && !(plaintask && i === 0))) return rel + ' is in a hidden folder.';
    return (plaintask ? parts.length === 2 : /.\.md$/i.test(rel)) ? null : rel + ' is not a file Pro sync keeps.';
  }
  const holdsSyncedFiles = rel => (rel.split('/')[0] === '.plaintask' ? !rel.includes('/') : !rel.split('/').some(part => part.startsWith('.')));
  async function syncedFile(rel) {
    const refused = refusedPath(rel);
    if (refused) throw refused;
    let path = p.tasks;
    for (const part of rel.split('/')) {
      path = join(path, part);
      const found = await fsp.lstat(path).catch(e => { if (e.code === 'ENOENT') return null; throw 'Could not read ' + path + ': ' + e.message; });
      if (found === null) break;
      if (found.isSymbolicLink()) throw rel + ' is a symbolic link or in one, so Pro sync leaves it out.';
    }
    return join(p.tasks, rel);
  }
  async function scan() {
    if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory()) return null;
    const entries = [];
    const walk = async (dir, prefix) => {
      for (const item of await fsp.readdir(dir, { withFileTypes: true })) {
        const rel = prefix + item.name, full = join(dir, item.name);
        if (item.isSymbolicLink()) { if (!refusedPath(rel) || holdsSyncedFiles(rel)) entries.push({ path: rel, size: 0, modified: 0, skipped: 'symlink' }); continue; }
        if (item.isDirectory()) { if (holdsSyncedFiles(rel)) await walk(full, rel + '/'); continue; }
        if (refusedPath(rel) || !item.isFile()) continue;
        const meta = await fsp.stat(full);
        const skipped = meta.size > MAX_SYNC_FILE_BYTES ? 'too-large' : utf8(await fsp.readFile(full)) === null ? 'not-utf8' : null;
        entries.push({ path: rel, size: meta.size, modified: Math.floor(meta.mtimeMs), ...(skipped && { skipped }) });
      }
    };
    await walk(p.tasks, '');
    return entries;
  }
  const sync = {
    read_sync_record: ({ name }) => textOf(recordFile(name)),
    write_sync_record: async ({ generation, name, text }) => { sameRound(generation); await writePrivate(recordFile(name), text); return null; },
    sync_generation: () => state.generation,
    sync_scan: async ({ generation }) => { chosenFolder(); const entries = await scan(); sameRound(generation); return entries; },
    sync_read: async ({ generation, path }) => {
      chosenFolder();
      const file = await syncedFile(path);
      const bytes = await fsp.readFile(file).catch(e => { if (e.code === 'ENOENT') return null; throw 'Could not read ' + file + ': ' + e.message; });
      const text = bytes === null ? null : utf8(bytes);
      if (bytes !== null && text === null) throw file + ' is not UTF-8 text, so Plaintask will not sync it.';
      sameRound(generation);
      return text;
    },
    sync_write: async ({ generation, path, text }) => {
      chosenFolder();
      sameRound(generation);
      if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory()) throw 'The task folder ' + p.tasks + ' cannot be found.';
      const file = await syncedFile(path);
      await fsp.mkdir(dirname(file), { recursive: true });
      await save(file, text);
      return null;
    },
    sync_remove: async ({ generation, path }) => { chosenFolder(); sameRound(generation); await fsp.rm(await syncedFile(path), { force: true }); return null; },
    publish_sync_status: async ({ generation, text }) => {
      let status;
      try { status = JSON.parse(text); } catch (e) { throw 'The sync status is not JSON: ' + e.message; }
      sameRound(generation);
      await writePrivate(statusFile, text);
      emitAll('sync-status', status);
      return null;
    },
    read_sync_status: () => textOf(statusFile),
    sign_out_sync: async ({ reason = null, generation = null }) => {
      if (reason !== null && reason !== 'revoked') throw JSON.stringify(reason) + ' is not a reason to sign out of Pro sync.';
      if (generation !== null && generation !== state.generation) return null;
      state.generation++;
      const device = await textOf(recordFile('device.json')).catch(() => null);
      let folder = '';
      try { folder = String(JSON.parse(device ?? '{}').folder ?? ''); } catch { folder = ''; }
      for (const name of RECORDS) await fsp.rm(recordFile(name), { force: true });
      const now = Date.now(), status = { v: 1, state: reason ? 'error' : 'off', message: reason ? REVOKED : '', folder, since: now, synced: 0, updated: now };
      await writePrivate(statusFile, JSON.stringify(status));
      emitAll('sync-status', status);
      return null;
    },
    device_name: () => opts.mac ?? 'Test Mac',
  };

  /** Answers a command as src-tauri/src/main.rs does, from the run's folder. A thrown string is the rejection the page gets. */
  async function tauri(command, args, from) {
    if (!(command in state.calls)) throw 'the page asked for a command the app does not have: ' + command;
    state.calls[command]++;
    if (command === 'folder') { if (state.fail.folder) throw state.fail.folder; return state.chosen ? p.tasks : null; }
    if (command === 'choose_folder') {
      if (state.panel !== 'pick') return null;
      if (fs.existsSync(p.moved) && !fs.existsSync(p.tasks)) fs.renameSync(p.moved, p.tasks);   // a panel returns a folder that is there: the pick finds the moved folder
      if (!state.chosen) state.generation++;
      state.chosen = true;
      for (const name of Object.keys(wins)) if (name !== from) deliver(name, 'folder-changed', p.tasks);
      return p.tasks;
    }
    if (command === 'task_folder') return state.chosen ? p.tasks : null;
    if (command === 'cli_folder') return fs.existsSync(join(p.config, 'folder')) ? fs.readFileSync(join(p.config, 'folder'), 'utf8').trim() : null;
    if (command === 'link_cli') {
      if (!state.chosen) throw 'No task folder is chosen yet.';
      fs.mkdirSync(p.config, { recursive: true });
      fs.writeFileSync(join(p.config, 'folder'), p.tasks + '\n');
      return p.tasks;
    }
    if (command === 'set_badge') { state.dock = args.count; return null; }
    if (command === 'acquire_write_lock' || command === 'release_write_lock') return null;
    if (command === 'ready' || command === 'first_frame') return null;
    if (command === 'plugin:event|listen') { wins[from].listeners[args.event] = args.handler; return args.handler; }
    if (command === 'plugin:event|emit_to') { deliver(args.target?.label, args.event, args.payload ?? null); return null; }
    if (command === 'task_menu') { state.menu = args.choices; return null; }
    if (command === 'check_for_updates' || command === 'restart_for_update') return null;
    if (command === 'opened_view') return null;
    if (command in sync) return sync[command](args);
    if (!state.chosen) throw 'No task folder is chosen yet.';
    const file = command.endsWith('_tasks') ? p.tasksFile : command.endsWith('_trash') ? p.trashFile : p.inbox;
    if (command.startsWith('remove_')) { await fsp.rm(file, { force: true }); return null; }
    if (mobile) return mobileFile(command, file, args);
    if (command === 'read_root') {
      const found = await fsp.readdir(p.tasks, { withFileTypes: true }).catch(e => { if (e.code === 'ENOENT') return null; throw 'Could not read ' + p.tasks + ': ' + e.message; });
      if (found === null) return null;
      const rules = join(p.tasks, '.plaintask/ignore');
      let ignore = '';
      if (found.some(item => item.name === '.plaintask' && item.isDirectory())) {
        const file = await fsp.lstat(rules).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
        if (file?.isFile()) ignore = new TextDecoder('utf-8', { fatal: true }).decode(await fsp.readFile(rules));
      }
      return { names: found.filter(item => item.isFile()).map(item => item.name), ignore };
    }
    if (command.startsWith('read_')) {
      if (state.fail.read) throw state.fail.read;
      let bytes;
      try { bytes = await fsp.readFile(file); } catch (e) {
        if (e.code !== 'ENOENT') throw 'Could not read ' + file + ': ' + e.message;
        // as inbox_file.rs: no file in a folder that is there is an empty list; a folder that is gone is null
        try { return (await fsp.stat(p.tasks)).isDirectory() ? '' : null; } catch (e2) { if (e2.code === 'ENOENT') return null; throw 'Could not read ' + file + ': ' + e2.message; }
      }
      try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw file + ' is not UTF-8 text, so Plaintask will not change it.'; }
    }
    if (state.fail.write) throw state.fail.write;
    if (typeof args.text !== 'string') throw command + ' needs text';
    return save(file, args.text);
  }

  async function save(file, text) {
    // as inbox_file.rs: a symlink is followed, a hard-linked or read-only file is refused, the mode is kept, and a temporary file is renamed into place
    const target = await fsp.realpath(file).catch(() => file), existing = await fsp.stat(target).catch(() => null);
    if (existing) {
      if (existing.nlink > 1) throw target + ' has a hard link, which a save would leave with the old text, so Plaintask will not change it. A symlink works.';
      try { await (await fsp.open(target, 'r+')).close(); } catch (e) {
        throw e.code === 'EACCES' || e.code === 'EPERM' ? target + ' is read-only or locked, so Plaintask will not change it.' : 'Could not save ' + target + ': ' + e.message;
      }
    }
    const temp = join(dirname(target), '.' + basename(file) + '.' + process.pid + '.' + randomBytes(8).toString('hex') + '.tmp');
    try {
      await fsp.writeFile(temp, text);
      if (existing) await fsp.chmod(temp, existing.mode & 0o7777);
      await fsp.rename(temp, target);
    } catch (e) { await fsp.rm(temp, { force: true }).catch(() => {}); throw 'Could not save ' + target + ': ' + e.message; }
    return existing === null;
  }

  async function mobileFile(command, file, args) {
    const name = basename(file);
    if (command.startsWith('read_')) {
      if (state.fail.read) throw state.fail.read;
      if (!(await fsp.stat(p.tasks).catch(() => null))?.isDirectory()) return null;
      let bytes;
      try { bytes = await fsp.readFile(file); } catch (e) { if (e.code === 'ENOENT') return ''; throw 'Could not open ' + name + ': ' + e.message; }
      try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw 'Could not open ' + name + ': stream did not contain valid UTF-8'; }
    }
    if (state.fail.write) throw state.fail.write;
    if (typeof args.text !== 'string') throw command + ' needs text';
    const temp = join(p.tasks, '.' + name + '.' + randomBytes(8).toString('hex') + '.plaintask-tmp'), made = !fs.existsSync(file);
    try { await fsp.writeFile(temp, args.text); await fsp.rename(temp, file); } catch (e) { await fsp.rm(temp, { force: true }).catch(() => {}); throw 'Could not save ' + name + ': ' + e.message; }
    return made;
  }

  const IOS_TEXT_SIZE = mobile && '<script>document.documentElement.style.setProperty("--system-text-size", "' + mobile.bodyPx + 'px");</script>\n';
  // @tauri-apps/api/event's listen calls transformCallback for the handler's id, then invokes plugin:event|listen.
  const standIn = name => (IOS_TEXT_SIZE || '') + '<script>let nextCallback = 1; window.__callbacks = {}; window.__TAURI_INTERNALS__ = { transformCallback: callback => { const id = nextCallback++; window.__callbacks[id] = callback; return id; }, invoke: async (command, args) => {' +
    ' const answer = await (await fetch("/__tauri/" + encodeURIComponent(command), { method: "POST", headers: { "x-window": "' + name + '" }, body: JSON.stringify(args ?? {}) })).json();' +
    ' if (!answer.ok) throw answer.error; return answer.value; } };</script>\n';
  const body = req => new Promise((res, rej) => { let text = ''; req.on('data', d => { text += d; }); req.on('end', () => res(text)); req.on('error', rej); });
  const json = (res, status, value) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));

  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://x').pathname;
      if (path.startsWith('/__tauri/') && req.method === 'POST') {
        const command = decodeURIComponent(path.slice(9)), args = JSON.parse(await body(req) || '{}');
        const from = req.headers['x-window'] in WINDOWS ? req.headers['x-window'] : 'main', who = from === 'main' ? 'page   ' : from + ' ';
        state.inFlight++; state.lastCall = Date.now();
        try {
          const value = await tauri(command, args, from);
          const line = who + command + said(command, args) + ' -> ' + answered(command, value);
          if (command !== 'sync_scan' || line !== lastScan) record(line);
          if (command === 'sync_scan') lastScan = line;
          json(res, 200, { ok: true, value });
        } catch (e) {
          const error = typeof e === 'string' ? e : String(e?.message ?? e);
          record(who + command + said(command, args) + ' -> rejected: ' + error);
          json(res, 200, { ok: false, error });
        } finally { state.inFlight--; state.lastCall = Date.now(); }
        return;
      }
      if (path === '/__control' && req.method === 'POST') {
        if (req.headers['x-verify-token'] !== token) { json(res, 403, { out: 'wrong token', code: 1 }); return; }
        idle.refresh();
        const { command, flags = {}, args = [] } = JSON.parse(await body(req));
        const logged = !['info', 'snapshot', 'file', 'wait'].includes(command) || flags.save;
        try {
          const out = await (turn = turn.catch(() => {}).then(async () => {
            current = await windowFor(flags.window ?? 'main');
            return control[command](flags, args);
          }));
          if (logged) record('agent  ' + command + ' ' + JSON.stringify({ ...flags, ...(flags.from !== undefined && { from: '<' + Buffer.from(flags.from, 'base64').length + ' bytes>' }), ...(args.length && { args }) }) + ' -> ' + out.split('\n')[0]);
          json(res, 200, { out, code: 0 });
        } catch (e) {
          const out = e instanceof Refusal ? e.message : 'control-desktop failed: ' + (e?.stack ?? e);
          if (logged) record('agent  ' + command + ' ' + JSON.stringify({ ...flags, ...(flags.from !== undefined && { from: '<' + Buffer.from(flags.from, 'base64').length + ' bytes>' }), ...(args.length && { args }) }) + ' -> FAILED: ' + out.split('\n')[0]);
          json(res, 200, { out, code: e instanceof Refusal ? e.code : 2 });
        }
        return;
      }
      const name = path === '/' ? 'index.html' : path.slice(1);
      if (name.includes('/') || name.includes('..')) { res.writeHead(404).end(); return; }
      let file = await fsp.readFile(join(p.dist, name));
      if (name.endsWith('.html')) {
        const html = file.toString(), at = html.indexOf('<script');
        if (at === -1) throw new Error(name + ' has no <script> to put the command stand-in before');
        file = html.slice(0, at) + standIn(name === 'index.html' ? 'main' : name.slice(0, -5)) + html.slice(at);
      }
      if (name === 'index.html') {
        for (const c of commands) state.calls[c] = 0;   // counts are per page load
        wins.main.consoleErrors = [];
      }
      res.writeHead(200, { 'content-type': TYPES[extname(name)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(file);
    } catch (e) { res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'content-type': 'text/plain' }).end(String(e.message)); }
  });
  await new Promise((res, rej) => server.once('error', rej).listen(0, '127.0.0.1', res));
  const port = server.address().port, url = 'http://127.0.0.1:' + port + '/';

  const chrome = spawn(CHROME, ['--headless=new', '--user-data-dir=' + p.profile, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=' + (mobile?.width ?? WIDTH) + ',' + (mobile?.height ?? HEIGHT), '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=MacAppCodeSignClone',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  fs.writeFileSync(p.chromePid, String(chrome.pid));
  if (chrome.pid) {
    const guard = spawn('/bin/sh', ['-c', 'read _; ps -ww -p "$1" -o command= | grep -qF -- "$2" && kill "$1"', 'guard', String(chrome.pid), '--user-data-dir=' + p.profile],
      { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
    guard.unref(); guard.stdin.unref();
    chrome.once('exit', () => guard.kill());
  }
  const stop = code => { chrome.kill(); server.close(); process.exit(code); };
  process.on('SIGTERM', () => stop(0));
  process.on('SIGINT', () => stop(0));
  const giveUp = error => { fs.writeFileSync(p.runFile, JSON.stringify({ error })); stop(1); };
  chrome.once('exit', code => { console.error('Chrome exited with ' + code); giveUp('Chrome exited with ' + code); });

  const debugPort = await new Promise(res => {
    let seen = '';
    const timer = setTimeout(() => giveUp('Chrome did not open a DevTools port within ' + WAIT + ' ms: ' + seen.trim()), WAIT);
    chrome.stderr.on('data', d => { seen += d; const m = seen.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(timer); res(Number(m[1])); } });
  });
  async function attach(name, socketUrl) {
    const ws = new WebSocket(socketUrl), pending = new Map(), win = { name, consoleErrors: [], listeners: {}, loaded: () => {} };
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no DevTools connection to Chrome')); });
    let id = 0;
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.method === 'Page.loadEventFired') win.loaded();
      if (m.method === 'Runtime.exceptionThrown') win.consoleErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') win.consoleErrors.push(m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
      const call = pending.get(m.id);
      if (!call) return;
      pending.delete(m.id); clearTimeout(call.timer);
      if (m.error) call.rej(new Error(call.method + ': ' + m.error.message)); else call.res(m.result);
    };
    win.send = (method, params = {}) => new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(method + ' had no answer within ' + WAIT + ' ms')), WAIT);
      pending.set(++id, { res, rej, method, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
    return win;
  }
  const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
  wins.main = await attach('main', targets.find(x => x.type === 'page').webSocketDebuggerUrl);
  let current = wins.main, turn = Promise.resolve();
  const send = (method, params) => current.send(method, params);

  async function windowFor(name) {
    if (wins[name]) return wins[name];
    const spec = WINDOWS[name];
    if (!spec || mobile) throw new Refusal('--window is main' + (mobile ? ': the mobile app has one window' : ' or ' + Object.keys(WINDOWS).join(', ')));
    const target = await (await fetch('http://127.0.0.1:' + debugPort + '/json/new?about:blank', { method: 'PUT' })).json();
    const win = wins[name] = await attach(name, target.webSocketDebuggerUrl);
    await win.send('Emulation.setDeviceMetricsOverride', { width: spec.width, height: spec.height, deviceScaleFactor: 1, mobile: false });
    await win.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }, { name: 'prefers-color-scheme', value: opts.theme }] });
    await win.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const domain of ['Page', 'Runtime', 'Accessibility']) await win.send(domain + '.enable');
    await loadWindow(win, ['Page.navigate', { url: url + spec.page }]);
    record('opened the ' + name + ' window (' + spec.page + ', ' + spec.width + ' x ' + spec.height + ' px), as ' + spec.opens + ' does');
    return win;
  }
  async function loadWindow(win, how) {
    const done = new Promise(res => { win.loaded = res; });
    win.consoleErrors = [];
    win.listeners = {};
    await win.send(...how);
    await Promise.race([done, sleep(WAIT)]);
    const drawn = async () => (await win.send('Runtime.evaluate', { expression: WINDOWS[win.name].drawn, returnByValue: true })).result.value === true;
    for (const end = Date.now() + WAIT; !(await drawn()); await sleep(20)) if (Date.now() > end) throw new Refusal('the ' + win.name + ' window loaded but did not draw within ' + WAIT + ' ms. Console: ' + (win.consoleErrors.join(' | ') || 'no errors'));
  }
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('in the page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  /** runs a function in the page with `this` set to an element */
  const on = async (objectId, fn) => {
    const r = await send('Runtime.callFunctionOn', { objectId, functionDeclaration: String(fn), returnByValue: true });
    if (r.exceptionDetails) throw new Error('in the page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };

  /** Resolves once the page has had two frames and no command from it has been in flight for 60 ms, or after 3 s. */
  async function settle() {
    await Promise.race([evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'), sleep(500)]);
    for (const end = Date.now() + 3000; Date.now() < end; await sleep(20)) if (state.inFlight === 0 && Date.now() - state.lastCall > 60) return;
  }
  async function load(how) {
    const done = new Promise(res => { current.loaded = res; });
    await send(...how);
    await Promise.race([done, sleep(WAIT)]);
    if (mobile) {
      const drawn = () => state.calls.folder > 0 && evaluate('document.querySelector("[data-list]")?.childElementCount > 0').catch(() => false);
      for (const end = Date.now() + WAIT; Date.now() < end && !(await drawn()); await sleep(20));
      await settle();
      return drawn();
    }
    for (const end = Date.now() + WAIT; Date.now() < end && !state.calls.ready; await sleep(20));
    await settle();
    return state.calls.ready > 0;
  }

  // ---- finding elements

  const describe = flags => (flags.role ? flags.role + (flags.name !== undefined ? ' "' + flags.name + '"' : '') : flags.selector ? flags.selector : 'text "' + flags.text + '"');
  /** the object ids of the visible elements a target names, in document order */
  async function find(flags) {
    const kinds = ['role', 'selector', 'text'].filter(k => flags[k] !== undefined);
    if (kinds.length !== 1) throw new Refusal('name the target with exactly one of --role [--name], --selector or --text');
    if (flags.name !== undefined && !flags.role) throw new Refusal('--name needs --role');
    if (flags.role) {
      const doc = (await send('Runtime.evaluate', { expression: 'document' })).result.objectId;
      const { nodes } = await send('Accessibility.queryAXTree', { objectId: doc, role: flags.role, ...(flags.name !== undefined && { accessibleName: flags.name }) });
      const ids = [];
      for (const n of nodes) if (!n.ignored && n.backendDOMNodeId) ids.push((await send('DOM.resolveNode', { backendNodeId: n.backendDOMNodeId })).object.objectId);
      return ids;
    }
    const list = flags.selector
      ? '[...document.querySelectorAll(' + JSON.stringify(flags.selector) + ')]'
      : '[...document.body.querySelectorAll("*")].filter(e => e.textContent.trim() === ' + JSON.stringify(flags.text) + ' && ![...e.children].some(c => c.textContent.trim() === ' + JSON.stringify(flags.text) + '))';
    const r = await send('Runtime.evaluate', { expression: list + '.filter(e => e.getClientRects().length > 0 && !e.closest("[inert]"))' });
    if (r.exceptionDetails) throw new Refusal('bad target ' + describe(flags) + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    const { result } = await send('Runtime.getProperties', { objectId: r.result.objectId, ownProperties: true });
    return result.filter(prop => /^\d+$/.test(prop.name)).map(prop => prop.value.objectId);
  }
  async function one(flags) {
    const found = await find(flags);
    if (!found.length) throw new Refusal('no visible element matches ' + describe(flags) + '. Run `snapshot` to see what is on the page.');
    if (flags.nth !== undefined) {
      const n = Number(flags.nth);
      if (!Number.isInteger(n) || n < 1 || n > found.length) throw new Refusal('--nth ' + flags.nth + ' is outside the ' + found.length + ' element(s) that match ' + describe(flags));
      return found[n - 1];
    }
    if (found.length > 1) throw new Refusal(found.length + ' elements match ' + describe(flags) + '. Add --nth <n> (from 1).');
    return found[0];
  }

  // ---- input

  const NAMED = { Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 }, Space: { key: ' ', code: 'Space', vk: 32, text: ' ' }, Tab: { code: 'Tab', vk: 9 },
    Backspace: { code: 'Backspace', vk: 8 }, Delete: { code: 'Delete', vk: 46 }, ArrowUp: { code: 'ArrowUp', vk: 38 }, ArrowDown: { code: 'ArrowDown', vk: 40 },
    ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ArrowRight: { code: 'ArrowRight', vk: 39 }, Home: { code: 'Home', vk: 36 }, End: { code: 'End', vk: 35 } };
  const MODS = { alt: 1, ctrl: 2, meta: 4, shift: 8 };
  async function key(name, modifiers = 0, commands) {
    let k = NAMED[name];
    if (!k) {
      if ([...name].length !== 1) throw new Refusal('unknown key "' + name + '". Use one character or one of: ' + Object.keys(NAMED).join(' '));
      const upper = name.toUpperCase();
      k = { key: name, text: name, code: /^[A-Z]$/.test(upper) ? 'Key' + upper : /^\d$/.test(name) ? 'Digit' + name : '', vk: /^[A-Z0-9]$/.test(upper) ? upper.charCodeAt(0) : 0 };
    }
    const base = { key: k.key ?? name, code: k.code, windowsVirtualKeyCode: k.vk, modifiers };
    const text = modifiers & (MODS.ctrl | MODS.meta) ? undefined : k.text;   // a held Command or Control types nothing
    await send('Input.dispatchKeyEvent', { type: text === undefined ? 'rawKeyDown' : 'keyDown', ...base, ...(text !== undefined && { text, unmodifiedText: text }), ...(commands && { commands }) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  async function mouse(objectId, flags) {
    const at = await on(objectId, function () {
      this.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = this.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
      return { x, y, size: r.width * r.height, hit: Boolean(hit) && this.contains(hit), over: hit ? '<' + hit.tagName.toLowerCase() + (hit.className ? ' class="' + hit.className + '"' : '') + '>' : 'nothing' };
    });
    if (!at.size) throw new Refusal(describe(flags) + ' has no size on screen, so a person cannot click it');
    if (!at.hit) throw new Refusal('the centre of ' + describe(flags) + ' is covered by ' + at.over + ', so a click would not reach it');
    if (mobile) {
      for (let count = 1; count <= (flags.double ? 2 : 1); count++) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      return Math.round(at.x) + ',' + Math.round(at.y);
    }
    const point = { x: at.x, y: at.y, button: flags.right ? 'right' : 'left' };
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    for (let count = 1; count <= (flags.double ? 2 : 1); count++) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, buttons: flags.right ? 2 : 1, clickCount: count });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, clickCount: count });
    }
    return Math.round(at.x) + ',' + Math.round(at.y);
  }
  const typeText = async text => { for (const ch of text) await key(ch === '\n' ? 'Enter' : ch); };

  // ---- reading the page

  async function tree() {
    const { nodes } = await send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map(n => [n.nodeId, n])), lines = [];
    let focus = null;
    const label = n => (n.role.value === 'StaticText' ? 'text' : n.role.value) + (n.name?.value ? ' ' + JSON.stringify(n.name.value) : '');
    const walk = (n, depth, parentName) => {
      const role = n.role?.value, name = n.name?.value ?? '';
      const hidden = n.ignored || role === 'InlineTextBox' || ((role === 'generic' || role === 'none') && !name) || (role === 'StaticText' && name === parentName);
      if (!hidden) {
        const props = Object.fromEntries((n.properties ?? []).map(prop => [prop.name, prop.value.value]));
        const marks = [n.value?.value !== undefined && n.value.value !== '' && 'value=' + JSON.stringify(n.value.value), props.checked !== undefined && 'checked=' + props.checked,
          props.focused && 'focused', props.disabled && 'disabled', props.invalid && props.invalid !== 'false' && 'invalid'].filter(Boolean);
        if (props.focused && role !== 'RootWebArea') focus = label(n);
        lines.push('  '.repeat(depth) + label(n) + (marks.length ? ' [' + marks.join(', ') + ']' : ''));
      }
      for (const child of n.childIds ?? []) if (byId.has(child)) walk(byId.get(child), hidden ? depth : depth + 1, hidden ? parentName : name);
    };
    walk(nodes.find(n => !n.parentId), 0, '');
    return { lines, focus };
  }
  const sidebar = () => evaluate('document.querySelector(\'[data-badge="inbox"]\')?.textContent ?? ""');
  const evidence = (name, suffix) => {
    if (!/^[A-Za-z0-9._-]+$/.test(name ?? '')) throw new Refusal('an evidence name is letters, digits, ".", "-" and "_"; got "' + name + '"');
    const file = join(p.evidence, name + suffix);
    if (fs.existsSync(file)) throw new Refusal(file + ' already exists. Evidence is never overwritten: use another name.');
    return file;
  };

  class Refusal extends Error { constructor(message, code = 1) { super(message); this.code = code; } }

  async function syncLine() {
    const read = async file => { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; } };
    const device = await read(join(p.sync, 'device.json')), status = await read(statusFile);
    return (device ? 'signed in as device ' + device.device : 'not signed in') + '; status ' + (status ? status.state + (status.message ? ' ' + JSON.stringify(status.message) : '') : 'none') +
      '; server ' + opts.sync + '; this Mac is "' + opts.mac + '"';
  }

  const control = {
    async info() {
      return JSON.stringify({ daemonPid: process.pid, chosen: state.chosen, panel: state.panel, calls: state.calls, dock: state.dock, sidebar: await sidebar(), consoleErrors: wins.main.consoleErrors.length });
    },
    async click(flags) {
      const file = flags.screenshot === undefined ? null : evidence(flags.screenshot, '.png');
      const at = await mouse(await one(flags), flags);
      const clicked = Date.now();
      // A second command can come after a ticked row has left, so what the click must produce is checked here.
      if (flags.expect !== undefined) for (;;) {
        if ((await find({ selector: flags.expect })).length) break;
        if (Date.now() - clicked > 500) throw new Refusal('clicked ' + describe(flags) + ' at ' + at + ', but nothing matched ' + flags.expect + ' within 500 ms of the click');
        await sleep(25);
      }
      // A ticked row is held for 0.6 s and folds away by 1 s, so its picture is taken here too.
      // Chrome's first captures in a run can take over 1 s, so the output says how long this one took.
      if (file) { await sleep(350); fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
      const took = Date.now() - clicked;
      await settle();
      return (mobile ? (flags.double ? 'double-tapped ' : 'tapped ') : flags.double ? 'double-clicked ' : flags.right ? 'right-clicked ' : 'clicked ') + describe(flags) + ' at ' + at + (flags.expect !== undefined ? '\nthen found: ' + flags.expect : '') + (file ? '\nsaved: ' + file + ' (taken within ' + took + ' ms of the click)' : '');
    },
    async fill(flags) {
      if (flags.value === undefined) throw new Refusal('fill needs --value <text>');
      const target = await one(flags);
      await mouse(target, flags);
      if (!(await on(target, function () { return this === document.activeElement && (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA'); })))
        throw new Refusal(describe(flags) + ' did not take the keyboard when clicked, so it is not a field a person can type in');
      await key('a', MODS.meta, ['selectAll']);
      if (flags.value) await typeText(flags.value); else await key('Backspace');
      await settle();
      return 'filled ' + describe(flags) + ' with ' + JSON.stringify(flags.value);
    },
    async type(flags, [text]) {
      const { focus } = await tree();
      await typeText(text);
      await settle();
      return 'typed ' + JSON.stringify(text) + ' with the keyboard in ' + (focus ?? 'the document, no element');
    },
    async press(flags, [name]) {
      let modifiers = 0;
      for (const m of (flags.mod ?? '').split(',').filter(Boolean)) { if (!MODS[m]) throw new Refusal('unknown modifier "' + m + '". Use meta, ctrl, alt or shift.'); modifiers |= MODS[m]; }
      const { focus } = await tree();
      await key(name, modifiers);
      await settle();
      return 'pressed ' + (flags.mod ? flags.mod.split(',').join('+') + '+' : '') + name + ' with the keyboard in ' + (focus ?? 'the document, no element');
    },
    async wait(flags) {
      const limit = flags.timeout === undefined ? 10000 : Number(flags.timeout), started = Date.now();
      if (!Number.isFinite(limit) || limit < 0) throw new Refusal('--timeout is a number of ms');
      const nth = flags.nth === undefined ? 1 : Number(flags.nth);
      if (!Number.isInteger(nth) || nth < 1) throw new Refusal('--nth is a whole number from 1');
      for (;;) {
        const n = (await find(flags)).length;   // with --nth, the target is the nth match: there when n or more match
        if (flags.gone ? n < nth : n >= nth) return (flags.gone ? 'gone' : 'found') + ' after ' + (Date.now() - started) + ' ms: ' + describe(flags);
        if (Date.now() - started > limit) throw new Refusal(describe(flags) + (flags.gone ? ' was still there' : ' did not appear') + ' after ' + limit + ' ms');
        await sleep(50);
      }
    },
    async snapshot(flags) {
      const file = flags.save === undefined ? null : evidence(flags.save, '.snapshot.txt');
      const { lines, focus } = await tree();
      const inbox = fs.existsSync(p.inbox) ? fs.readFileSync(p.inbox) : null;
      const tasksText = fs.existsSync(p.tasksFile) ? fs.readFileSync(p.tasksFile) : null;
      const trashText = fs.existsSync(p.trashFile) ? fs.readFileSync(p.trashFile) : null;
      const out = ['run: ' + opts.run, 'url: ' + url, 'build: ' + opts.build.sha, ...(mobile ? ['page: ' + describePage(mobile)] : []),
        ...(current.name === 'main' ? [] : ['window: ' + current.name]),
        ...(opts.sync ? ['sync: ' + await syncLine()] : []),
        'folder: ' + (state.chosen ? 'chosen ' + p.tasks + (fs.existsSync(p.tasks) ? '' : ' (gone)') : 'not chosen (the folder panel will ' + state.panel + ')'),
        'Inbox.md: ' + (inbox ? inbox.length + ' bytes, sha256 ' + sha(inbox).slice(0, 12) : 'absent'),
        'Tasks.md: ' + (tasksText ? tasksText.length + ' bytes, sha256 ' + sha(tasksText).slice(0, 12) : 'absent'),
        'Trash.md: ' + (trashText ? trashText.length + ' bytes, sha256 ' + sha(trashText).slice(0, 12) : 'absent'),
        'sidebar badge: ' + (await sidebar() || 'none'), ...(mobile ? [] : ['dock badge: ' + (state.dock ?? 'never set')]),
        'focus: ' + (focus ?? 'the document, no element'),
        'commands since load: ' + commands.map(c => c + ' ' + state.calls[c]).join(', '),
        'failing: ' + (Object.entries(state.fail).filter(([, message]) => message).map(([what, message]) => what + ' ' + JSON.stringify(message)).join(', ') || 'nothing'),
        'console errors: ' + current.consoleErrors.length + current.consoleErrors.slice(-5).map(e => '\n  ' + e.split('\n')[0]).join(''),
        '--- accessibility tree ---', ...lines].join('\n');
      if (file) fs.writeFileSync(file, out + '\n');
      return out + (file ? '\nsaved: ' + file : '');
    },
    async screenshot(flags, [name]) {
      const file = evidence(name, '.png');
      fs.writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      return 'saved: ' + file;
    },
    async text(flags) {
      const found = await find(flags);
      if (!found.length) throw new Refusal('nothing visible matches ' + describe(flags));
      const texts = [];
      for (const target of found) texts.push(await on(target, function () { return this.tagName === 'INPUT' || this.tagName === 'TEXTAREA' ? this.value : this.innerText.trim().replace(/\s+/g, ' '); }));
      return texts.join('\n');
    },
    async file(flags) {
      if ([flags.tasks, flags.trash, flags.name].filter(given => given !== undefined).length > 1) throw new Refusal('file takes one of --tasks, --trash or --name <path>');
      const { source, name } = fileOf(p, flags);
      if (!source.startsWith(p.tasks + '/')) throw new Refusal('--name is a path inside the task folder, such as Work/Acme.md');
      if (flags.path) return source;
      if (!fs.existsSync(source)) throw new Refusal(name + ' is absent from ' + p.tasks, 3);
      if (flags.save === undefined) return '\0raw';   // the caller prints the bytes itself, unchanged
      const file = evidence(flags.save, '.' + name.replaceAll('/', '-'));
      fs.copyFileSync(source, file);
      return 'saved: ' + file + ' (' + fs.statSync(file).size + ' bytes, sha256 ' + sha(fs.readFileSync(file)).slice(0, 12) + ')';
    },
    async panel(flags, [answer]) {
      if (mobile) throw new Refusal('the mobile app has no folder panel');
      if (answer !== 'pick' && answer !== 'cancel') throw new Refusal('panel takes pick or cancel');
      state.panel = answer;
      return 'the folder panel will ' + (answer === 'pick' ? 'return ' + p.tasks : 'be cancelled');
    },
    async fail(flags, [what, message]) {
      if (!(what in state.fail)) throw new Refusal('fail takes read, write or folder');
      if (Boolean(flags.off) === (message !== undefined)) throw new Refusal('give a message to start failing, or --off to stop');
      state.fail[what] = flags.off ? null : message;
      return flags.off ? what + ' works again' : what + ' now fails with: ' + message;
    },
    async external(flags) {
      const given = ['append', 'from', 'remove', 'move-folder', 'return-folder'].filter(k => flags[k] !== undefined);
      if (given.length !== 1) throw new Refusal('external takes exactly one of --append <line>, --from <file>, --remove, --move-folder or --return-folder');
      const there = fs.existsSync(p.tasks);
      if (flags['move-folder']) {
        if (!there) throw new Refusal('the task folder is already gone from ' + p.tasks);
        fs.renameSync(p.tasks, p.moved);
        return 'moved ' + p.tasks + ' to ' + p.moved + '. The page has not been told: run `refocus`.';
      }
      if (flags['return-folder']) {
        if (there) throw new Refusal('the task folder is at ' + p.tasks + ': nothing to put back');
        fs.renameSync(p.moved, p.tasks);
        return 'put the task folder back at ' + p.tasks + '. The page has not been told: run `refocus`.';
      }
      if (!there) throw new Refusal('the task folder is gone from ' + p.tasks + '. Run `external --return-folder` first.');
      if (flags.remove) { fs.rmSync(p.inbox, { force: true }); return 'removed ' + p.inbox; }
      if (flags.from !== undefined) fs.writeFileSync(p.inbox, Buffer.from(flags.from, 'base64')); else fs.appendFileSync(p.inbox, flags.append + '\n');
      return 'Inbox.md is now ' + fs.statSync(p.inbox).size + ' bytes, sha256 ' + sha(fs.readFileSync(p.inbox)).slice(0, 12) + '. The page has not been told: run `refocus`.';
    },
    async scroll(flags, [amount]) {
      const dy = Number(amount);
      if (!Number.isFinite(dy) || dy === 0) throw new Refusal('scroll takes a number of pixels other than 0; a negative number scrolls up');
      const at = await evaluate('(e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: e.scrollTop }; })(document.querySelector("[data-scroll]"))');
      if (!at) throw new Refusal('the page has no task list to scroll');
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: dy });
      await settle();
      const top = await evaluate('document.querySelector("[data-scroll]").scrollTop');
      return 'turned the wheel ' + dy + ' px over the task list: it moved from ' + Math.round(at.top) + ' to ' + Math.round(top) + ' px';
    },
    async menu(_, [label]) {
      if (current.name !== 'main') throw new Refusal('the task menu belongs to the main window');
      const choices = (state.menu ?? []).filter(Boolean);
      if (!choices.length) throw new Refusal('no task menu is open: right-click a row first, with click --right');
      const choice = choices.find(c => c.label === label);
      if (!choice) throw new Refusal('the menu has no "' + label + '". It has: ' + choices.map(c => c.label).join(', '));
      const handler = wins.main.listeners['task-menu'];
      if (handler === undefined) throw new Refusal('the page is not listening for the task menu');
      state.menu = null;
      await evaluate('window.__callbacks[' + handler + ']({ event: "task-menu", id: ' + handler + ', payload: ' + JSON.stringify(choice.id) + ' }), true');
      await settle();
      return 'picked "' + label + '" from the task menu';
    },
    async refocus() {
      // Headless Chrome under focus emulation never fires a real window focus event, so these two are made in the page.
      await evaluate('window.dispatchEvent(new Event("blur")), window.dispatchEvent(new Event("focus")), true');
      await settle();
      return 'sent the window a blur event and a focus event';
    },
    async reload() {
      if (current.name !== 'main') {
        await loadWindow(current, ['Page.reload', { ignoreCache: true }]);
        return 'loaded the ' + current.name + ' window again, as closing it and opening it does';
      }
      if (!(await load(['Page.reload', { ignoreCache: true }]))) throw new Refusal('the page loaded but did not ' + (mobile ? 'draw its list' : 'call `ready`') + ' within ' + WAIT + ' ms');
      return 'reloaded ' + url;
    },
  };

  await send('Emulation.setDeviceMetricsOverride', { width: mobile?.width ?? WIDTH, height: mobile?.height ?? HEIGHT, deviceScaleFactor: 1, mobile: false });
  if (mobile) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setSafeAreaInsetsOverride', { insets: mobile.insets });
  }
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }, { name: 'prefers-color-scheme', value: opts.theme }] });
  // a headless page does not hold the keyboard, and a page without it gets no focus or blur events
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Accessibility.enable');
  record('launch ' + url + ' build ' + opts.build.sha + ' folder ' + p.tasks + (opts.chosen ? '' : ' (not chosen)'));
  if (!(await load(['Page.navigate', { url }]))) giveUp('the page loaded but did not ' + (mobile ? 'draw its list' : 'call `ready`') + ' within ' + WAIT + ' ms. Console: ' + (wins.main.consoleErrors.join(' | ') || 'no errors'));
  const idle = setTimeout(() => { record('stopped: no command for ' + Math.round(IDLE_STOP_MS / 1000) + ' s'); stop(0); }, IDLE_STOP_MS);
  fs.writeFileSync(p.runFile, JSON.stringify({ run: opts.run, url, port, debugPort, token, daemonPid: process.pid, chromePid: chrome.pid, build: opts.build, ...(mobile && { page: mobile }) }, null, 2));
}

// ---------------------------------------------------------------- entry

if (process.argv[2] === '__daemon') {
  await daemon(process.argv[3]);
} else {
  const { command, run, flags, args } = parse(process.argv.slice(2));
  if (command === 'launch') await launch(run, flags);
  else if (command === 'cleanup') await cleanup(run);
  else if (command === 'doctor') await doctor(run);
  else {
    if (flags.from) flags.from = fs.readFileSync(resolve(flags.from)).toString('base64');   // read here: the path is relative to this process, and may be a pipe
    const { out, code } = await ask(run, command, flags, args);
    process.stdout.on('error', e => { if (e.code !== 'EPIPE') throw e; });   // `file | head` closes the pipe early
    if (out === '\0raw') process.stdout.write(fs.readFileSync(fileOf(paths(run), flags).source));
    else (code ? console.error : console.log)(out);
    process.exitCode = code;
  }
}
