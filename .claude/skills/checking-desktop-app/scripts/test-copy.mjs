#!/usr/bin/env node
// test-copy.mjs - a copy of a built Plaintask.app under a test identifier, running on test files inside its own sandbox container.
//   node test-copy.mjs start [--app PATH] [--env NAME=VALUE]... FILE...
//                                                   copies the build out of the repo, opens it once so macOS makes its container,
//                                                   quits it, writes each FILE into <container>/Data/tmp/tasks/, and opens the copy
//                                                   through Launch Services with PLAINTASK_ROOT set to that folder. Prints the folder's path on stdout.
//                                                   PATH defaults to apps/desktop/src-tauri/target/release/bundle/macos/Plaintask.app.
//                                                   Each --env is set for the copy as well.
//   node test-copy.mjs stop IDENTIFIER              quits the copy, waits until that process has exited, then deletes it and ~/Library/Containers/IDENTIFIER.
// The build's identifier must be com.airshiplabs.plaintask.<suffix>; the installed app's com.airshiplabs.plaintask is refused.
// Exit 0: done. Exit 1: refused or failed. Exit 2: usage error.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUNDLE_ID, plistString } from '../../release/scripts/artifact.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const DEFAULT_APP = join(REPO_ROOT, 'apps/desktop/src-tauri/target/release/bundle/macos/Plaintask.app');
const TEST_IDENTIFIER = new RegExp(`^${BUNDLE_ID.replaceAll('.', '\\.')}\\.[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*$`);
const CONTAINER_TIMEOUT_MS = 30_000;
const QUIT_TIMEOUT_MS = 10_000;
const STARTUP_GRACE_MS = 1_500;
const OPEN_ATTEMPTS = 5;
const OPEN_RETRY_MS = 1_000;
const POLL_MS = 200;

/** Why `identifier` is not a test identifier, or null when it is one. */
export function identifierProblem(identifier) {
  if (identifier === BUNDLE_ID) return `${BUNDLE_ID} is the installed app's identifier: a copy under it writes to the person's own task folder`;
  if (!TEST_IDENTIFIER.test(identifier ?? '')) return `${JSON.stringify(identifier)} is not a test identifier: build with --config '{"identifier":"${BUNDLE_ID}.<suffix>"}'`;
  return null;
}

/** Where a copy under `identifier` keeps its files, given the home folder. */
export function layout(home, identifier) {
  const container = join(home, 'Library/Containers', identifier);
  const copyDir = join(home, 'Library/Caches/plaintask-test-copies', identifier);
  return {
    container,
    containerData: join(container, 'Data'),
    folder: join(container, 'Data/tmp/tasks'),
    copyDir,
    app: join(copyDir, 'Plaintask.app'),
    binary: join(copyDir, 'Plaintask.app/Contents/MacOS/plaintask'),
    state: join(copyDir, 'state.json'),
    log: join(copyDir, 'plaintask.log'),
  };
}

class Refusal extends Error {}
class UsageError extends Error {}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (line) => process.stderr.write(`${line}\n`);

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error) throw new Refusal(`${command} failed to start: ${result.error.message}`);
  if (result.status !== 0) throw new Refusal(`${command} ${args.join(' ')} exited ${result.status}: ${result.stderr.trim()}`);
  return result.stdout;
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the pid exists and this process may not signal it. ESRCH means it is gone.
    return error.code === 'EPERM';
  }
}

function signal(pid, name) {
  try {
    process.kill(pid, name);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

async function waitFor(check, timeoutMs, { pollMs = POLL_MS, sleep: pause = sleep, now = Date.now } = {}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (check()) return true;
    await pause(pollMs);
  }
  return check();
}

const runsBinary = (pid, binary) => spawnSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).stdout.trim() === binary;

const runningUnder =(identifier) => run('lsappinfo', ['find', `bundleid=${identifier}`]).trim() !== '';

const pidListed = (text) => {
  const match = /"pid"=(\d+)/.exec(text ?? '');
  return match ? Number(match[1]) : null;
};

/** The pid Launch Services lists for `identifier`, or null when it lists none or the lookup fails. */
function registeredPid(identifier) {
  const result = spawnSync('lsappinfo', ['info', '-only', 'pid', '-app', identifier], { encoding: 'utf8' });
  if (result.error || result.status !== 0) return null;
  return pidListed(result.stdout);
}

/** The pid of the app running under `identifier`, or null. */
function pidUnder(identifier) {
  return pidListed(run('lsappinfo', ['info', '-only', 'pid', '-app', identifier]));
}

/**
 * True while `pid` is still this copy. `ps` shows its binary, Launch Services still names that pid,
 * or it still lists the identifier with no pid yet. A different pid is another app.
 */
function copyStillRunning(pid, binary, identifier) {
  if (runsBinary(pid, binary)) return true;
  const registered = registeredPid(identifier);
  if (registered === pid) return true;
  if (registered !== null) return false;
  return runningUnder(identifier);
}

/**
 * What `stop` should do after it has asked the copy to quit.
 * Polls `processRunning` until that process has exited or `timeoutMs` runs out, and only then asks `otherAppRunning`.
 * A quit that finishes late is this copy, so the answer is `clear` and `stop` deletes it on the first try.
 * `still-running` means the timeout ran out. `other-app` means a different app under the identifier is left.
 */
export async function stopVerdict({ processRunning, otherAppRunning, timeoutMs = QUIT_TIMEOUT_MS, ...timing }) {
  const exited = await waitFor(() => !processRunning(), timeoutMs, timing);
  if (!exited) return 'still-running';
  return otherAppRunning() ? 'other-app' : 'clear';
}

// A binary run directly opens a window whose page never draws, ad-hoc signed or not; Launch Services' "open" draws it.
// An "open" right after the first launch quits can fail with error -600, so it is tried again.
async function openCopy(paths, env) {
  const args = ['-n', '--env', `PLAINTASK_ROOT=${paths.folder}`, ...env.flatMap((pair) => ['--env', pair]), '--stdout', paths.log, '--stderr', paths.log, paths.app];
  let result;
  for (let attempt = 1; attempt <= OPEN_ATTEMPTS; attempt += 1) {
    result = spawnSync('open', args, { encoding: 'utf8' });
    if (result.status === 0) return;
    await sleep(OPEN_RETRY_MS);
  }
  throw new Refusal(`open ${args.join(' ')} exited ${result.status} ${OPEN_ATTEMPTS} times: ${result.stderr.trim()}`);
}

async function quit(pid, hasExited = () => !isAlive(pid)) {
  if (hasExited()) return;
  signal(pid, 'SIGTERM');
  if (await waitFor(hasExited, QUIT_TIMEOUT_MS)) return;
  signal(pid, 'SIGKILL');
  if (!(await waitFor(hasExited, QUIT_TIMEOUT_MS))) throw new Refusal(`process ${pid} did not quit`);
}

function readIdentifier(app) {
  const plist = join(app, 'Contents/Info.plist');
  if (!existsSync(plist)) throw new Refusal(`no build at ${app}: run pnpm --filter @plaintask/desktop app --config '{"identifier":"${BUNDLE_ID}.<suffix>"}'`);
  const identifier = plistString(readFileSync(plist, 'utf8'), 'CFBundleIdentifier');
  if (identifier === null) throw new Refusal(`${plist} has no CFBundleIdentifier string`);
  return identifier;
}

function parseStart(args) {
  let app = DEFAULT_APP;
  const files = [];
  const env = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--app') {
      if (args[i + 1] === undefined) throw new UsageError('--app needs a path');
      app = resolve(args[i + 1]);
      i += 1;
    } else if (args[i] === '--env') {
      if (!/^[A-Z_][A-Z0-9_]*=/.test(args[i + 1] ?? '')) throw new UsageError('--env needs NAME=VALUE');
      env.push(args[i + 1]);
      i += 1;
    } else {
      files.push(resolve(args[i]));
    }
  }
  if (files.length === 0) throw new UsageError('start needs at least one file to seed');
  for (const file of files) {
    if (!existsSync(file) || !statSync(file).isFile()) throw new UsageError(`${file} is not a file`);
  }
  const names = files.map((file) => basename(file));
  const repeated = names.find((name, i) => names.indexOf(name) !== i);
  if (repeated) throw new UsageError(`two files are named ${repeated}`);
  return { app, files, env };
}

async function makeContainer(paths) {
  if (existsSync(paths.containerData)) return;
  const first = spawn(paths.binary, [], { stdio: 'ignore' });
  const made = await waitFor(() => existsSync(paths.containerData), CONTAINER_TIMEOUT_MS);
  await quit(first.pid);
  if (!made) throw new Refusal(`macOS made no ${paths.containerData} within ${CONTAINER_TIMEOUT_MS / 1000} s; is the screen locked?`);
}

async function start(args) {
  const { app, files, env } = parseStart(args);
  const identifier = readIdentifier(app);
  const problem = identifierProblem(identifier);
  if (problem) throw new Refusal(problem);
  if (runningUnder(identifier)) throw new Refusal(`an app under ${identifier} already runs; stop it, or build under another ${BUNDLE_ID}.<suffix>`);

  const paths = layout(homedir(), identifier);
  rmSync(paths.copyDir, { recursive: true, force: true });
  mkdirSync(paths.copyDir, { recursive: true });
  run('ditto', [app, paths.app]);
  await makeContainer(paths);

  rmSync(paths.folder, { recursive: true, force: true });
  mkdirSync(paths.folder, { recursive: true });
  for (const file of files) copyFileSync(file, join(paths.folder, basename(file)));

  writeFileSync(paths.log, '');
  await openCopy(paths, env);
  let pid = null;
  await waitFor(() => (pid = pidUnder(identifier)) !== null, CONTAINER_TIMEOUT_MS);
  if (pid === null) throw new Refusal(`open started no app under ${identifier}; its output is in ${paths.log}`);
  writeFileSync(paths.state, `${JSON.stringify({ pid, identifier, folder: paths.folder })}\n`);
  await sleep(STARTUP_GRACE_MS);
  if (!isAlive(pid)) throw new Refusal(`the copy quit at startup; its output is in ${paths.log}`);

  say(`started ${paths.app} (pid ${pid}) on ${paths.folder}`);
  say(`stop it with: node ${fileURLToPath(import.meta.url)} stop ${identifier}`);
  process.stdout.write(`${paths.folder}\n`);
}

async function stop(args) {
  if (args.length !== 1) throw new UsageError('stop needs exactly one identifier');
  const [identifier] = args;
  const problem = identifierProblem(identifier);
  if (problem) throw new Refusal(problem);

  const paths = layout(homedir(), identifier);
  if (!existsSync(paths.copyDir)) throw new Refusal(`no copy under ${identifier} was started by test-copy.mjs; nothing is deleted`);
  let pid = null;
  if (existsSync(paths.state)) pid = JSON.parse(readFileSync(paths.state, 'utf8')).pid;
  // `kill(pid, 0)` can say the pid is gone while this copy is still quitting, and the next check would keep the container.
  const processRunning = () => Number.isInteger(pid) && copyStillRunning(pid, paths.binary, identifier);
  if (processRunning()) await quit(pid, () => !processRunning());
  const outcome = await stopVerdict({ processRunning, otherAppRunning: () => runningUnder(identifier) });
  if (outcome === 'still-running') throw new Refusal(`process ${pid} did not quit`);
  if (outcome === 'other-app') throw new Refusal(`another app under ${identifier} still runs; its container ${paths.container} is kept`);
  rmSync(paths.copyDir, { recursive: true, force: true });
  rmSync(paths.container, { recursive: true, force: true });
  say(`deleted ${paths.copyDir} and ${paths.container}`);
}

async function main([command, ...args]) {
  if (command === 'start') return start(args);
  if (command === 'stop') return stop(args);
  throw new UsageError('usage: test-copy.mjs start [--app PATH] [--env NAME=VALUE]... FILE... | test-copy.mjs stop IDENTIFIER');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    say(`test-copy: ${error.message}`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
    if (!(error instanceof UsageError || error instanceof Refusal)) say(error.stack);
  });
}
