#!/usr/bin/env node
// control-cli.mjs - runs the `plaintask` command and its MCP server as an agent does, on a disposable task folder with
// its own home folder, one shell command per step. No dependencies.
//   node .claude/skills/verify-cli/scripts/control-cli.mjs <command> [--run <id>]     run id default "default" or $VERIFY_RUN
//
//   launch [--inbox <file> | --no-inbox] [--tasks <file>] [--trash <file>] [--folder-of <desktop run>] [--no-folder]
//          [--now <ISO instant>] [--packed] [--env <NAME>=<value>]...
//                         builds apps/cli into the run and saves the task folder with `plaintask folder`, as a person does once.
//                         --folder-of uses the task folder of a control-desktop run, published as the app publishes its own.
//                         --no-folder saves none. --now freezes the command's clock. --packed runs the files `npm pack` ships.
//   run -- <arguments>    runs `plaintask <arguments>`; prints its stdout and stderr and exits with its exit status
//   mcp start             starts `plaintask mcp` and initializes it, as an agent app does
//   mcp tools [--json]    the tools it lists
//   mcp call <tool> ['<JSON arguments>']
//                         prints the tool's text; exit 0, or 1 when the tool answered isError, or 2 on a protocol error
//   mcp request <method> ['<JSON params>']   one raw JSON-RPC request; prints the answer
//   mcp stop              closes its stdin, as an agent app does on quit, and prints its exit status
//   file [--tasks | --trash | --name <path in the task folder>] [--path] [--save <name>]
//                         prints Inbox.md's bytes or the named file's; exit 3 when the file is absent
//   snapshot [--save <name>]   every file of the task folder and of the command's config folder, with size and hash
//   doctor                read-only health check
//   cleanup               stops the MCP server, deletes the run's scratch state, keeps its evidence
//
// Every step is written to .verify/<run>/evidence/transcript.log with the files it changed; an MCP session's JSON-RPC
// lines are there too. Nothing reaches the person's own task folder, config folder or installed app: HOME and
// XDG_CONFIG_HOME are the run's, and a stand-in `open` is first on PATH.
// Exit 0: done. 1: failed. 2: usage error. 3: the file is absent.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../../../..');
const VERIFY = join(ROOT, '.verify');
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';
const SOURCES = ['apps/cli/src', 'packages/core/src'];
const PROTOCOL = '2025-06-18';
const WAIT = 15000;
const IDLE_STOP_MS = Number(process.env.VERIFY_IDLE_MS) || 30 * 60 * 1000;
const LISTED_FILES = 200;

class Refusal extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}
const usage = message => new Refusal(message, 2);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const stop = pid => { try { process.kill(pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
const readJson = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

function paths(run) {
  const dir = join(VERIFY, run), scratch = join(dir, 'scratch'), home = join(scratch, 'home');
  return { dir, scratch, home, config: join(home, 'config', 'plaintask'), tasks: join(scratch, 'Tasks'), bin: join(scratch, 'bin'), opened: join(scratch, 'opened'),
    built: join(scratch, 'cli'), launch: join(scratch, 'launch.json'), mcp: join(scratch, 'mcp.json'), mcpLog: join(scratch, 'mcp.log'),
    evidence: join(dir, 'evidence'), transcript: join(dir, 'evidence', 'transcript.log') };
}

const record = (p, line) => fs.appendFileSync(p.transcript, new Date().toISOString() + '  ' + line + '\n');

function launched(run) {
  const p = paths(run), info = readJson(p.launch);
  if (!info) throw new Refusal(`run "${run}" is not launched. Run \`launch --run ${run}\` first.`);
  return { p, info };
}

/** Each file under `folder` with the hash of its bytes, by its path in the folder. */
function filesOf(folder) {
  if (!fs.existsSync(folder)) return {};
  const found = {};
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && Object.keys(found).length < LISTED_FILES) found[relative(folder, full)] = { bytes: fs.statSync(full).size, sha: sha(fs.readFileSync(full)).slice(0, 12) };
    }
  };
  walk(folder);
  return found;
}

/** What differs between two listings from filesOf, one phrase per file. */
export function changes(before, after) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  return names.flatMap(name => {
    if (!before[name]) return [`${name} made (${after[name].bytes} bytes, ${after[name].sha})`];
    if (!after[name]) return [`${name} removed`];
    return before[name].sha === after[name].sha ? [] : [`${name} ${before[name].sha} -> ${after[name].sha} (${after[name].bytes} bytes)`];
  });
}

function childEnv(p, info) {
  return {
    PATH: p.bin + ':' + process.env.PATH, HOME: p.home, XDG_CONFIG_HOME: join(p.home, 'config'),
    ...(process.env.TZ !== undefined && { TZ: process.env.TZ }),
    ...(info.now && { PLAINTASK_CLOCK_PRELOAD: '1', PLAINTASK_TEST_NOW: info.now }),
    ...info.env,
  };
}

const commandLine = info => [process.execPath, ...(info.now ? ['--import', join(ROOT, 'tests/clock-preload.mjs')] : []), info.bin];

function plaintask(p, info, args) {
  const [node, ...rest] = commandLine(info);
  const ran = spawnSync(node, [...rest, ...args], { env: childEnv(p, info), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
  if (ran.error) throw new Refusal(`plaintask did not start: ${ran.error.message}`);
  return { code: ran.status ?? 1, out: ran.stdout, err: ran.stderr };
}

function build(p, packed) {
  fs.mkdirSync(p.built, { recursive: true });
  if (!packed) {
    const bin = join(p.built, 'plaintask.mjs');
    execFileSync(process.execPath, [join(ROOT, 'apps/cli/build.mjs'), bin], { stdio: ['ignore', 'inherit', 'inherit'] });
    fs.symlinkSync(join(ROOT, 'apps/cli/node_modules'), join(p.built, 'node_modules'), 'dir');
    return { bin, shipped: null };
  }
  execFileSync(process.execPath, [join(ROOT, 'apps/cli/build.mjs')], { stdio: ['ignore', 'inherit', 'inherit'] });
  const listed = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', p.built], { cwd: join(ROOT, 'apps/cli'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
  const { filename, files } = Array.isArray(listed) ? listed[0] : Object.values(listed)[0];
  execFileSync('tar', ['-xzf', join(p.built, filename), '-C', p.built]);
  fs.symlinkSync(join(ROOT, 'apps/cli/node_modules'), join(p.built, 'package', 'node_modules'), 'dir');
  const manifest = JSON.parse(fs.readFileSync(join(p.built, 'package', 'package.json'), 'utf8'));
  return { bin: join(p.built, 'package', manifest.bin.plaintask), shipped: { tarball: filename, files: files.map(file => file.path) } };
}

function launch(run, flags) {
  const p = paths(run);
  if (fs.existsSync(p.scratch)) throw new Refusal(`run "${run}" already has scratch state at ${p.scratch}. Run \`cleanup --run ${run}\` first, or pick another --run id.`);
  if (flags.inbox && flags['no-inbox']) throw usage('give --inbox or --no-inbox, not both');
  if (flags['folder-of'] && (flags.inbox || flags['no-inbox'] || flags.tasks || flags.trash || flags['no-folder'])) throw usage('--folder-of uses the desktop run\'s files as they are: give no --inbox, --tasks, --trash or --no-folder with it');
  if (flags.now && Number.isNaN(Date.parse(flags.now))) throw usage('--now is an ISO instant, such as 2026-12-10T12:00:00Z');
  const env = Object.fromEntries((flags.env ?? []).map(pair => {
    const at = pair.indexOf('=');
    if (at < 1) throw usage('--env is <NAME>=<value>');
    return [pair.slice(0, at), pair.slice(at + 1)];
  }));
  const shared = flags['folder-of'] ? join(VERIFY, flags['folder-of'], 'scratch', 'Tasks') : null;
  if (shared && !fs.existsSync(dirname(shared))) throw new Refusal(`desktop run "${flags['folder-of']}" is not launched: run control-desktop \`launch --run ${flags['folder-of']}\` first`);
  const tasks = shared ?? p.tasks;

  fs.mkdirSync(p.evidence, { recursive: true });
  for (const dir of [p.home, p.bin]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(join(p.bin, 'open'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${p.opened}"\n`, { mode: 0o755 });
  if (!shared) {
    fs.mkdirSync(tasks);
    if (!flags['no-inbox']) fs.writeFileSync(join(tasks, 'Inbox.md'), flags.inbox ? fs.readFileSync(resolve(flags.inbox)) : SEED);
    if (flags.tasks) fs.copyFileSync(resolve(flags.tasks), join(tasks, 'Tasks.md'));
    if (flags.trash) fs.copyFileSync(resolve(flags.trash), join(tasks, 'Trash.md'));
  }
  let made;
  try { made = build(p, flags.packed === true); } catch (error) { fs.rmSync(p.scratch, { recursive: true, force: true }); throw new Refusal(`the build failed: ${error.message}`); }
  const git = (...args) => { try { return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  const info = { run, tasks, shared: flags['folder-of'] ?? null, bin: made.bin, shipped: made.shipped, now: flags.now ? new Date(flags.now).toISOString() : null, env,
    builtAt: Date.now(), build: sha(fs.readFileSync(made.bin)).slice(0, 12), commit: git('rev-parse', '--short', 'HEAD'),
    uncommitted: git('status', '--porcelain', '--', 'apps/cli', 'packages/core').split('\n').filter(Boolean).length };

  let folderSaid = 'none saved (--no-folder)';
  if (shared) {
    fs.mkdirSync(p.config, { recursive: true });
    fs.writeFileSync(join(p.config, 'app-folder'), tasks + '\n');
    fs.symlinkSync(join(VERIFY, flags['folder-of'], 'scratch', 'config', 'plaintask', 'sync-status'), join(p.config, 'sync-status'));
    folderSaid = `${tasks} (the desktop run's, published as the app publishes it)`;
  } else if (!flags['no-folder']) {
    const saved = plaintask(p, info, ['folder', tasks]);
    if (saved.code !== 0) { fs.rmSync(p.scratch, { recursive: true, force: true }); throw new Refusal(`\`plaintask folder ${tasks}\` exited ${saved.code}: ${saved.err.trim()}`); }
    folderSaid = `${tasks} (saved with \`plaintask folder\`)`;
  }
  fs.writeFileSync(p.launch, JSON.stringify(info, null, 2));
  const version = plaintask(p, info, ['--version']).out.trim();
  record(p, `agent  launch ${JSON.stringify(flags)} -> plaintask ${version}, build ${info.build} at git ${info.commit}${info.uncommitted ? ` + ${info.uncommitted} uncommitted file(s)` : ''}`);
  console.log([`run: ${run}`, `plaintask: ${version} (${made.shipped ? `packed as ${made.shipped.tarball}: ${made.shipped.files.join(', ')}` : 'built from apps/cli'})`,
    `folder: ${folderSaid}`, `home: ${p.home}`, `clock: ${info.now ?? 'the real one'}`,
    `build: ${info.build} at git ${info.commit}${info.uncommitted ? ` + ${info.uncommitted} uncommitted source file(s)` : ''}`, `evidence: ${p.evidence}`, 'ready: `plaintask --version` answered'].join('\n'));
}

function run(runId, args) {
  const { p, info } = launched(runId);
  const before = filesOf(info.tasks), ran = plaintask(p, info, args), changed = changes(before, filesOf(info.tasks));
  record(p, `agent  run ${JSON.stringify(args)} -> exit ${ran.code}; ${changed.length ? changed.join('; ') : 'no file changed'}`);
  for (const [stream, text] of [['stdout', ran.out], ['stderr', ran.err]]) for (const line of text.split('\n').filter(Boolean)) record(p, `       ${stream}  ${line}`);
  process.stdout.write(ran.out);
  process.stderr.write(ran.err);
  return ran.code;
}

function file(runId, flags) {
  const { p, info } = launched(runId);
  const name = flags.name ?? (flags.tasks ? 'Tasks.md' : flags.trash ? 'Trash.md' : 'Inbox.md'), path = resolve(info.tasks, name);
  if (path !== info.tasks && !path.startsWith(info.tasks + '/')) throw usage('--name is a path inside the task folder');
  if (flags.path) { console.log(path); return 0; }
  if (!fs.existsSync(path)) { console.error(`${name} is absent`); return 3; }
  const bytes = fs.readFileSync(path);
  if (flags.save) {
    const kept = join(p.evidence, `${flags.save}.${name.replaceAll('/', '_')}`);
    fs.writeFileSync(kept, bytes);
    record(p, `agent  file --save ${flags.save} -> ${kept} (${bytes.length} bytes, ${sha(bytes).slice(0, 12)})`);
  }
  process.stdout.write(bytes);
  return 0;
}

function snapshot(runId, flags) {
  const { p, info } = launched(runId);
  const listing = (title, folder) => {
    const files = Object.entries(filesOf(folder));
    return [title + ' ' + folder + (fs.existsSync(folder) ? '' : ' (absent)'), ...files.map(([name, { bytes, sha: hash }]) => `  ${name.padEnd(28)} ${String(bytes).padStart(7)} bytes  sha256 ${hash}`)];
  };
  const config = fs.existsSync(p.config) ? fs.readdirSync(p.config).filter(name => fs.statSync(join(p.config, name)).isFile()) : [];
  const text = [...listing('task folder:', info.tasks), ...listing('config folder:', p.config),
    ...config.filter(name => name !== 'sync-status').map(name => `  ${name}: ${fs.readFileSync(join(p.config, name), 'utf8').trim()}`),
    'opened with the app: ' + (fs.existsSync(p.opened) ? fs.readFileSync(p.opened, 'utf8').trim().split('\n').join(' | ') : 'nothing'),
    'mcp: ' + (readJson(p.mcp) && alive(readJson(p.mcp).pid) ? 'running' : 'not running'), 'clock: ' + (info.now ?? 'the real one')].join('\n');
  if (flags.save) { fs.writeFileSync(join(p.evidence, `${flags.save}.snapshot.txt`), text + '\n'); record(p, `agent  snapshot --save ${flags.save}`); }
  console.log(text);
  return 0;
}

function doctor(runId) {
  const { p, info } = launched(runId), lines = [];
  let bad = 0;
  const check = (ok, text) => { lines.push((ok ? 'ok    ' : 'FAIL  ') + text); if (!ok) bad++; };
  check(fs.existsSync(info.bin) && sha(fs.readFileSync(info.bin)).slice(0, 12) === info.build, `the command at ${info.bin} is build ${info.build}`);
  check(fs.existsSync(info.tasks), `the task folder ${info.tasks} is there`);
  const newest = Math.max(...SOURCES.flatMap(source => fs.readdirSync(join(ROOT, source), { recursive: true }).map(name => fs.statSync(join(ROOT, source, name)).mtimeMs)));
  check(newest <= info.builtAt, newest <= info.builtAt ? 'no source of the command changed since this build' : 'a source of the command changed after this build: cleanup and launch again');
  const version = plaintask(p, info, ['--version']);
  check(version.code === 0, `\`plaintask --version\` answers ${version.out.trim() || version.err.trim()}`);
  const mcp = readJson(p.mcp);
  if (mcp) check(alive(mcp.pid), `the MCP session's process ${mcp.pid} is alive`);
  lines.push(`      build ${info.build} built ${new Date(info.builtAt).toISOString()} at git ${info.commit}${info.uncommitted ? ` + ${info.uncommitted} uncommitted source file(s)` : ''}`);
  lines.push(`      evidence ${p.evidence}`, bad ? `NOT HEALTHY: ${bad} check(s) failed. Run cleanup, then launch.` : 'healthy');
  console.log(lines.join('\n'));
  return bad ? 1 : 0;
}

async function askMcp(runId, body) {
  const { p } = launched(runId), mcp = readJson(p.mcp);
  if (!mcp || !alive(mcp.pid)) throw new Refusal(`run "${runId}" has no MCP session. Run \`mcp start --run ${runId}\` first.`);
  const answer = await fetch(`http://127.0.0.1:${mcp.port}/`, { method: 'POST', headers: { 'x-verify-token': mcp.token }, body: JSON.stringify(body) }).catch(() => null);
  if (!answer || answer.status !== 200) throw new Refusal(`the MCP session of run "${runId}" does not answer. Read ${p.mcpLog}, then \`mcp stop\` and \`mcp start\`.`);
  return answer.json();
}

const jsonArgument = (text, what) => {
  if (text === undefined) return {};
  try { return JSON.parse(text); } catch { throw usage(`${what} must be JSON, such as '{"title":"Call the tiler"}'`); }
};

async function mcp(runId, [action, ...args], flags) {
  const { p, info } = launched(runId);
  if (action === 'start') {
    if (readJson(p.mcp) && alive(readJson(p.mcp).pid)) throw new Refusal(`run "${runId}" already has an MCP session. Run \`mcp stop --run ${runId}\` first.`);
    fs.rmSync(p.mcp, { force: true });
    const log = fs.openSync(p.mcpLog, 'a');
    spawn(process.execPath, [SELF, '__mcp', runId], { detached: true, stdio: ['ignore', log, log] }).unref();
    for (const end = Date.now() + WAIT; Date.now() < end && !fs.existsSync(p.mcp); await sleep(50));
    const started = readJson(p.mcp);
    if (!started || started.error) throw new Refusal(`\`plaintask mcp\` did not start: ${started?.error ?? fs.readFileSync(p.mcpLog, 'utf8').trim()}`);
    console.log(`mcp: ${started.server.name} ${started.server.version}, protocol ${started.protocol}\ninstructions: ${started.instructions}`);
    return 0;
  }
  if (action === 'tools') {
    const { message } = await askMcp(runId, { method: 'tools/list' });
    console.log(flags.json ? JSON.stringify(message.result.tools, null, 2) : message.result.tools.map(tool => `${tool.name.padEnd(12)} ${tool.description}`).join('\n'));
    return 0;
  }
  if (action === 'call') {
    if (!args[0]) throw usage('mcp call takes a tool name, then its arguments as JSON');
    const before = filesOf(info.tasks);
    const { message } = await askMcp(runId, { method: 'tools/call', params: { name: args[0], arguments: jsonArgument(args[1], 'the arguments') } });
    const changed = changes(before, filesOf(info.tasks));
    record(p, `agent  mcp call ${args[0]} ${args[1] ?? '{}'} -> ${message.error ? 'protocol error ' + message.error.code : message.result.isError ? 'isError' : 'ok'}; ${changed.length ? changed.join('; ') : 'no file changed'}`);
    if (message.error) { console.error(`protocol error ${message.error.code}: ${message.error.message}`); return 2; }
    console.log(message.result.content.map(part => part.text).join('\n'));
    return message.result.isError ? 1 : 0;
  }
  if (action === 'request') {
    if (!args[0]) throw usage('mcp request takes a method, then its params as JSON');
    const { message } = await askMcp(runId, { method: args[0], ...(args[1] !== undefined && { params: jsonArgument(args[1], 'the params') }) });
    console.log(JSON.stringify(message, null, 2));
    return message.error ? 2 : 0;
  }
  if (action === 'stop') {
    const session = readJson(p.mcp);
    if (!session || !alive(session.pid)) { console.log('no MCP session is running'); fs.rmSync(p.mcp, { force: true }); return 0; }
    const { exit } = await askMcp(runId, { stop: true });
    for (const end = Date.now() + WAIT; Date.now() < end && alive(session.pid); await sleep(50));
    fs.rmSync(p.mcp, { force: true });
    console.log(`plaintask mcp exited ${exit}`);
    return exit === 0 ? 0 : 1;
  }
  throw usage('mcp takes start, tools, call, request or stop');
}

async function mcpDaemon(runId) {
  const { p, info } = launched(runId);
  const [node, ...rest] = commandLine(info);
  const child = spawn(node, [...rest, 'mcp'], { env: childEnv(p, info), stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map(), token = randomBytes(16).toString('hex');
  let next = 1, exit = null;
  const giveUp = error => { fs.writeFileSync(p.mcp, JSON.stringify({ error })); process.exit(1); };
  child.on('error', error => giveUp(error.message));
  child.stderr.on('data', chunk => record(p, `mcp    stderr ${String(chunk).trim()}`));
  createInterface({ input: child.stdout }).on('line', line => {
    record(p, `mcp <- ${line}`);
    let message;
    try { message = JSON.parse(line); } catch { record(p, 'mcp    a line on stdout that is not JSON'); return; }
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = message => { const line = JSON.stringify(message); record(p, `mcp -> ${line}`); child.stdin.write(line + '\n'); };
  const request = (method, params) => new Promise((done, failed) => {
    const id = next++, timer = setTimeout(() => { waiting.delete(id); failed(new Error(`${method} had no answer within ${WAIT} ms`)); }, WAIT);
    waiting.set(id, message => { clearTimeout(timer); done(message); });
    send({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) });
  });
  const closed = new Promise(done => child.on('close', code => { exit = code; record(p, `mcp    exited ${code}`); done(code); }));

  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', chunk => { text += chunk; });
    req.on('end', async () => {
      const answer = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (req.headers['x-verify-token'] !== token) return answer(403, {});
      idle.refresh();
      const body = JSON.parse(text);
      try {
        if (body.stop) { child.stdin.end(); answer(200, { exit: await closed }); server.close(); process.exit(0); }
        if (exit !== null) return answer(500, { error: `plaintask mcp exited ${exit}` });
        answer(200, { message: await request(body.method, body.params) });
      } catch (error) { answer(500, { error: error.message }); }
    });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const idle = setTimeout(() => { record(p, 'mcp    stopped after ' + IDLE_STOP_MS + ' ms with no request'); child.kill(); process.exit(0); }, IDLE_STOP_MS);
  let init;
  try { init = await request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'control-cli', version: '1' } }); } catch (error) { child.kill(); giveUp(error.message); }
  if (init.error) { child.kill(); giveUp(`initialize answered error ${init.error.code}: ${init.error.message}`); }
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  fs.writeFileSync(p.mcp, JSON.stringify({ pid: process.pid, child: child.pid, port: server.address().port, token, protocol: init.result.protocolVersion, server: init.result.serverInfo, instructions: init.result.instructions }));
}

async function cleanup(runId) {
  const p = paths(runId);
  if (!fs.existsSync(p.scratch)) console.log(`run "${runId}" has no scratch state: nothing to stop`);
  else {
    const session = readJson(p.mcp);
    for (const pid of session && !session.error ? [session.child, session.pid] : []) stop(pid);
    for (const end = Date.now() + 3000; Date.now() < end && session && alive(session.pid); await sleep(50));
    fs.rmSync(p.scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    console.log(`stopped run "${runId}" and removed ${p.scratch}`);
  }
  const kept = fs.existsSync(p.evidence) ? fs.readdirSync(p.evidence).sort() : [];
  console.log('evidence kept: ' + p.evidence + (kept.length ? '\n' + kept.map(name => '  ' + name).join('\n') : ' (empty)'));
  return 0;
}

const FLAGS = { run: 'value', inbox: 'value', tasks: 'bool-or-value', trash: 'bool-or-value', 'no-inbox': 'bool', 'folder-of': 'value', 'no-folder': 'bool', now: 'value', packed: 'bool',
  env: 'list', name: 'value', path: 'bool', save: 'value', json: 'bool' };

function parse(argv) {
  const [command, ...rest] = argv;
  const split = rest.indexOf('--'), own = split === -1 ? rest : rest.slice(0, split), passed = split === -1 ? [] : rest.slice(split + 1);
  const flags = {}, args = [];
  for (let i = 0; i < own.length; i++) {
    const word = own[i];
    if (!word.startsWith('--') || command === 'mcp' && args.length > 0 && word !== '--run' && word !== '--json') { args.push(word); continue; }
    const name = word.slice(2), kind = FLAGS[name];
    if (!kind) throw usage(`${command} has no flag ${word}`);
    const takesValue = kind === 'value' || kind === 'list' || kind === 'bool-or-value' && command === 'launch';
    if (!takesValue) { flags[name] = true; continue; }
    const value = own[++i];
    if (value === undefined) throw usage(`${word} needs a value`);
    if (kind === 'list') (flags[name] ??= []).push(value);
    else flags[name] = value;
  }
  return { command, flags, args, passed };
}

async function main(argv) {
  const { command, flags, args, passed } = parse(argv);
  const runId = flags.run ?? process.env.VERIFY_RUN ?? 'default';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(runId)) throw usage(`run id "${runId}" must be 1 to 40 letters, digits, - or _`);
  delete flags.run;
  if (!command || command === 'help' || command === '--help') {
    const source = fs.readFileSync(SELF, 'utf8').split('\n').slice(1);
    console.log(source.slice(0, source.findIndex(line => !line.startsWith('//'))).map(line => line.replace(/^\/\/ ?/, '')).join('\n'));
    return 0;
  }
  if (command === 'launch') { launch(runId, flags); return 0; }
  if (command === 'run') {
    if (passed.length === 0 && argv.indexOf('--') === -1) throw usage('run takes the command\'s arguments after --, such as: run -- capture "Call the tiler"');
    return run(runId, passed);
  }
  if (command === 'mcp') return mcp(runId, args, flags);
  if (command === '__mcp') { await mcpDaemon(args[0]); return null; }
  if (command === 'file') return file(runId, flags);
  if (command === 'snapshot') return snapshot(runId, flags);
  if (command === 'doctor') return doctor(runId);
  if (command === 'cleanup') return cleanup(runId);
  throw usage(`unknown command "${command}". Run \`help\`.`);
}

if (process.argv[1] === SELF) {
  try {
    const code = await main(process.argv.slice(2));
    if (code !== null) process.exit(code);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error('control-cli: ' + error.message);
    process.exit(error.code);
  }
}
