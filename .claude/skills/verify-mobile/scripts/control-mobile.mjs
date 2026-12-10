#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const SCRIPTS = dirname(SELF);
const ROOT = resolve(SCRIPTS, '../../../..');
const VERIFY = join(ROOT, '.verify');
const MOBILE = join(ROOT, 'apps/mobile');
const APP = join(MOBILE, 'src-tauri/gen/apple/build/arm64-sim/Plaintask.app');
const APP_STAMP = join(VERIFY, '.mobile-app.json');
const DRIVER = join(VERIFY, '.mobile-driver');
const DRIVER_RUNNER = 'com.airshiplabs.plaintask.verify.driver.xctrunner';
const RUSTUP = '/opt/homebrew/opt/rustup/bin';
const SIM_PREFIX = 'plaintask-verify';
// One lock per device class, outside any checkout, so two runs cannot create two simulators.
const SIM_ROOT = join(os.homedir(), '.cache', 'plaintask');
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';
const CLASSES = { iphone: 'iPhone-18-Pro', duo: 'iPhone-Duo', ipad: 'iPad-Pro-13-inch-M5-12GB' };
const TEXT_SIZES = ['extra-small', 'small', 'medium', 'large', 'extra-large', 'extra-extra-large', 'extra-extra-extra-large',
  'accessibility-medium', 'accessibility-large', 'accessibility-extra-large', 'accessibility-extra-extra-large', 'accessibility-extra-extra-extra-large'];
const ORIENTATIONS = ['portrait', 'landscapeLeft', 'landscapeRight', 'portraitUpsideDown'];
const APP_SOURCES = ['apps/mobile/src', 'apps/mobile/build.mjs', 'apps/mobile/src-tauri/src', 'apps/mobile/src-tauri/tauri.conf.json',
  'apps/mobile/src-tauri/Cargo.toml', 'apps/mobile/src-tauri/Cargo.lock', 'apps/mobile/src-tauri/gen/apple/project.yml',
  'apps/mobile/src-tauri/gen/apple/plaintask-mobile_iOS/plaintask-mobile_iOS.entitlements', 'apps/mobile/native', 'apps/mobile/src-tauri/plugins', 'apps/desktop/src', 'packages/core/src', 'packages/design-system/tokens.css',
  'packages/design-system/components/bundle.css', 'packages/design-system/components/bundle.js'];
const LAUNCH_WAIT = Number(process.env.VERIFY_LAUNCH_WAIT) || 240000;
const STEP_WAIT = Number(process.env.VERIFY_STEP_WAIT) || 90000;
const PAGE_WAIT = Math.max(30, LAUNCH_WAIT / 8000);
const QUICK_TAP_WRITE_WAIT = 3000;
const APPEARANCE_FADE = 1500;

const PLACES = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom', fill: 'Fill', thirds: 'Arrange thirds', quarters: 'Quarters',
  'slide-over': 'Enter Slide Over', 'exit-slide-over': 'Exit Slide Over' };
const MULTITASKING = { 'full-screen': ['fullScreenApps', 'Full Screen Apps'], windowed: ['windowedApps', 'Windowed Apps'], 'stage-manager': ['stageManager', 'Stage Manager'] };

const USAGE = `control-mobile.mjs <command> [--run <id>]     run id: letters, digits, - and _; default "default" or $VERIFY_RUN
simulators are named plaintask-verify-<class>, one per class, shared by every run. VERIFY_SIM_PREFIX is not read
on a loaded Mac give more time, in ms: $VERIFY_LAUNCH_WAIT for launch (default 240000) and $VERIFY_STEP_WAIT for every other step (default 90000)
exit: 0 done; 1 refused or not found (the reason is on stderr), or audit with an issue; 2 the helper or the driver failed; 3 file absent
evidence goes to .verify/<id>/evidence/ with transcript.log, one line per drive and evidence command; an existing file is never overwritten

  simulator <class>              create or reuse the simulator for iphone (iPhone 18 Pro), duo (iPhone Duo) or ipad (iPad Pro 13-inch (M5)), and boot it
  build                          build the app for the simulator and the driver, when their sources changed
  launch --device <class> [--inbox <file> | --no-inbox] [--tasks <file>] [--trash <file>] [--text-size <size>] [--theme light|dark]
                                 a new install of the app, with these files in its task folder in the simulator, launched;
                                 without --inbox the folder gets a seed Inbox.md, without --tasks or --trash no such file; refuses a run id that was not cleaned up
  relaunch                       terminate the app and launch it again
  background                     press the Home button, so the app leaves the screen and keeps running
  foreground                     bring the app back to the front
  doctor                         read-only health check; exit 0 when the run is worth driving
  cleanup [--keep-simulator]     stop what this run started, delete its scratch state, keep its evidence;
                                 shut down and delete simulators named plaintask-verify-<class> when no live run is using them;
                                 --keep-simulator leaves those simulators. A simulator with any other name is never deleted
  delete-simulators              delete every simulator named plaintask-verify-iphone, -duo and -ipad, including duplicates;
                                 a simulator a live run is using is left

  tap    <target> [--quick] [--hold <seconds>] | --at <x>,<y> [--hold <seconds>] [--drag-to <x>,<y>]
                                 a real touch at the centre of the element, or at a point of the screen in points;
                                 --quick taps as soon as the element is there, for a control that goes by itself and writes a file, such as Undo on a toast;
                                 it exits 1 unless the element then goes and a file of the task folder is written; "did not land" gives the touch's start and end
                                 in ms after the task folder's last write
  wait   <target> [--gone] [--timeout <ms>]   until the target is there (or gone); default 10000 ms
  type   <text>                  hardware keyboard text into whatever has the keyboard
  press  <key> [--mod meta,ctrl,alt,shift]
                                 Enter Escape Space Tab Backspace ArrowUp ArrowDown ArrowLeft ArrowRight, or one character; a modifier goes with a character, Space or an arrow;
                                 exits 1 while no text field has the keyboard, and for a key it cannot send
  rotate <orientation>           ${ORIENTATIONS.join(' ')}
  window --min <points> --max <points>
                                 iPad: drag the window's resize handle until its width is in that range; the iPad Pro 13-inch stops at 375, 605 and 1032
  window --drag <dx>,<dy>        iPad: one drag of the window's resize handle by that many points
  window --place <place>         iPad: pick an item of the window's Zoom menu: ${Object.keys(PLACES).join(' ')}
  window --mode <mode>           iPad: set Settings > Multitasking & Gestures: ${Object.keys(MULTITASKING).join(' ')}
  setting text-size <size> | appearance light|dark
                                 the simulator's Dynamic Type size or appearance; the page follows the text size with no relaunch

  snapshot [--save <name>] [--springboard]
                                 state lines and the accessibility tree; --save writes evidence/<name>.snapshot.txt;
                                 marks: value placeholder id focused selected disabled, and focused shows only on the element with the keyboard
  audit [--save <name>]          Apple's accessibility audit of the screen; exits 1 when it has an issue
  screenshot <name> [--screen <n>]   writes evidence/<name>.png; --screen 1 is the iPhone Duo's inner screen
  file [--tasks | --trash] [--save <name>] [--path]
                                 prints Inbox.md's bytes, Tasks.md's with --tasks or Trash.md's with --trash; --save copies it to evidence/<name>.<file>
  page <expression>              evaluate JavaScript in the app's web view and print the value as JSON (debug builds)

  <target> is:  --role <role> [--name <exact name> | --contains <part of the name>]  |  --id <identifier>
  --in <bundle id> on tap, wait, type and snapshot looks in another app on the screen, such as com.apple.springboard for
                                 the home screen, a widget or a system alert, or the app whose share sheet is open
  <role> is a role \`snapshot\` prints (button, switch, textField, staticText, ...) or any; add --nth <n> (from 1) when several match
  <size> is one of: ${TEXT_SIZES.join(' ')}`;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const die = (message, code = 1) => { console.error(message); process.exit(code); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const commandOf = pid => { try { return execFileSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const quietly = run => { try { return run(); } catch { return null; } };
const bundleId = () => JSON.parse(fs.readFileSync(join(MOBILE, 'src-tauri/tauri.conf.json'), 'utf8')).identifier;

function paths(run) {
  const dir = join(VERIFY, run), scratch = join(dir, 'scratch'), session = join(scratch, 'session');
  return { dir, scratch, session, steps: join(session, 'steps'), evidence: join(dir, 'evidence'), runFile: join(scratch, 'run.json'),
    log: join(scratch, 'xcodebuild.log') };
}
function taskFolder(udid, bundle) {
  const group = 'group.' + bundle, container = quietly(() => simctl('get_app_container', udid, bundle, group).trim());
  if (!container) die('the simulator gave ' + bundle + ' no container for ' + group + '. The build has no App Group entitlement, or the app is not installed.');
  return join(container, 'Tasks');
}
const taskFiles = folder => ({ inbox: join(folder, 'Inbox.md'), tasks: join(folder, 'Tasks.md'), trash: join(folder, 'Trash.md') });

const TARGET = { role: 'value', name: 'value', contains: 'value', id: 'value', nth: 'value', in: 'value' };
const SPEC = {
  simulator: { args: 1 }, build: {}, doctor: {}, cleanup: { flags: { 'keep-simulator': 'bool' } }, 'delete-simulators': {},
  launch: { flags: { device: 'value', inbox: 'value', tasks: 'value', trash: 'value', 'no-inbox': 'bool', 'text-size': 'value', theme: 'value' } },
  relaunch: {}, background: {}, foreground: {},
  tap: { flags: { ...TARGET, at: 'value', quick: 'bool', hold: 'value', 'drag-to': 'value' } },
  wait: { flags: { ...TARGET, gone: 'bool', timeout: 'value' } },
  type: { args: 1, flags: { in: 'value' } },
  press: { args: 1, flags: { mod: 'value' } },
  rotate: { args: 1 },
  window: { flags: { min: 'value', max: 'value', drag: 'value', place: 'value', mode: 'value' } },
  setting: { args: 2 },
  snapshot: { flags: { save: 'value', springboard: 'bool', in: 'value' } },
  audit: { flags: { save: 'value' } },
  screenshot: { args: 1, flags: { screen: 'value' } },
  file: { flags: { save: 'value', path: 'bool', tasks: 'bool', trash: 'bool' } },
  page: { args: 1 },
};

function parse(argv) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') { console.log(USAGE); process.exit(0); }
  const spec = SPEC[command];
  if (!spec) die('unknown command "' + command + '"\n\n' + USAGE);
  const known = { run: 'value', ...spec.flags }, flags = {}, args = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (!word.startsWith('--')) { args.push(word); continue; }
    const name = word.slice(2);
    if (!known[name]) die(command + ' has no flag ' + word);
    if (known[name] === 'bool') flags[name] = true;
    else if (++i < rest.length) flags[name] = rest[i];
    else die(word + ' needs a value');
  }
  const most = spec.args ?? 0;
  if (args.length !== most) die(command + ' takes ' + most + ' argument(s), got ' + args.length + '. Quote text that has spaces.');
  const run = flags.run ?? process.env.VERIFY_RUN ?? 'default';
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(run)) die('run id "' + run + '" must be 1 to 40 letters, digits, - or _');
  delete flags.run;
  return { command, run, flags, args };
}

function simulatorName(deviceClass) {
  if (!CLASSES[deviceClass]) die('the device class is one of: ' + Object.keys(CLASSES).join(', '));
  return SIM_PREFIX + '-' + deviceClass;
}
const ownedSimulator = name => Object.keys(CLASSES).some(deviceClass => name === SIM_PREFIX + '-' + deviceClass);
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const claimFile = udid => join(SIM_ROOT, 'claims', udid + '.json');
const readClaim = udid => quietly(() => JSON.parse(fs.readFileSync(claimFile(udid), 'utf8')));
function writeClaim(udid, claim) {
  const file = claimFile(udid);
  fs.mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(claim));
  fs.renameSync(tmp, file);
}
const forgetClaim = udid => fs.rmSync(claimFile(udid), { force: true });

function drivingRun(udid, exceptRun) {
  if (!fs.existsSync(VERIFY)) return null;
  for (const other of fs.readdirSync(VERIFY)) {
    if (other === exceptRun) continue;
    const theirs = quietly(() => JSON.parse(fs.readFileSync(paths(other).runFile, 'utf8')));
    if (theirs?.udid === udid && alive(theirs.driverPid)) return other;
  }
  return null;
}
// A live claim is this process, still running, or the driver it recorded. A dead pid does not count:
// the next cleanup can delete the simulator. This process is excluded so its own cleanup can.
function simulatorBusy(udid, exceptRun) {
  const claim = readClaim(udid);
  if (claim) {
    const pid = Number(claim.pid), driver = Number(claim.driverPid);
    if (pid && pid !== process.pid && alive(pid)) return true;
    if (driver && alive(driver)) return true;
  }
  return drivingRun(udid, exceptRun) !== null;
}
function refuseIfBusy(sim, run) {
  if (!sim.busy) return;
  const other = drivingRun(sim.udid, run);
  die(other ? 'run "' + other + '" is driving ' + sim.name + '. Run `cleanup --run ' + other + '` first.'
    : 'another run is using the simulator ' + sim.name + '. Run `cleanup` once it finishes.');
}

// One simulator per class: a live run beats a booted one, which beats a shut-down one.
// createdUdid is a simulator this call just made; it is dropped when another can be kept.
export function chooseSimulator(existing, createdUdid, isBusy = () => false) {
  const byUdid = new Map(existing.map(device => [device.udid, { udid: device.udid, state: device.state }]));
  if (createdUdid && !byUdid.has(createdUdid)) byUdid.set(createdUdid, { udid: createdUdid, state: 'Shutdown' });
  const score = device => (isBusy(device.udid) ? 2 : 0) + (device.state === 'Booted' ? 1 : 0);
  const createdLast = (a, b) => (a.udid === createdUdid ? 1 : 0) - (b.udid === createdUdid ? 1 : 0);
  const ranked = [...byUdid.values()].sort((a, b) => score(b) - score(a) || createdLast(a, b) || (a.udid < b.udid ? -1 : 1));
  if (!ranked.length) return { keep: null, made: false, remove: [] };
  const keep = ranked[0].udid;
  const remove = ranked.filter(device => device.udid !== keep && !isBusy(device.udid)).map(device => device.udid);
  return { keep, made: keep === createdUdid, remove };
}

// Exclusive lock for one device class. A dead holder's file is removed; a live one is waited out.
export function withSimulatorLock(deviceClass, fn, dir = join(SIM_ROOT, 'locks')) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = join(dir, deviceClass + '.lock');
  const start = Date.now();
  for (;;) {
    let fd;
    try {
      fd = fs.openSync(lock, 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(quietly(() => fs.readFileSync(lock, 'utf8')));
      const age = Date.now() - (quietly(() => fs.statSync(lock).mtimeMs) ?? Date.now());
      if (pid && alive(pid)) {
        if (Date.now() - start > 30 * 60 * 1000) die('timed out waiting for the ' + deviceClass + ' simulator. Another run still holds it.');
        sleepSync(50);
        continue;
      }
      if (!pid && age < 2000) { sleepSync(50); continue; }
      fs.rmSync(lock, { force: true });
      continue;
    }
    try {
      fs.writeSync(fd, String(process.pid));
      return fn();
    } finally {
      fs.closeSync(fd);
      if (quietly(() => fs.readFileSync(lock, 'utf8'))?.trim() === String(process.pid)) fs.rmSync(lock, { force: true });
    }
  }
}

function listNamed(name) {
  const { devices } = JSON.parse(simctl('list', 'devices', '-j'));
  const found = [];
  for (const [runtime, list] of Object.entries(devices)) for (const device of list ?? []) if (device.name === name) found.push({ ...device, runtime });
  return found;
}
function findSimulator(name, udid) {
  return listNamed(name).find(device => device.udid === udid) ?? null;
}
function runtimeFor(type) {
  const runtimes = JSON.parse(simctl('list', 'runtimes', '-j')).runtimes
    .filter(r => r.isAvailable && r.supportedDeviceTypes?.some(t => t.identifier === type))
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  if (!runtimes.length) die('no installed simulator runtime supports ' + type + '. Install one in Xcode, Settings, Components.');
  return runtimes[0].identifier;
}
function simctlFailure(error) {
  return (error.stderr ?? error.stdout ?? error.message ?? error).toString().trim().split('\n').at(-1) || 'simctl failed';
}
function removeIdle(udid) {
  quietly(() => simctl('shutdown', udid));
  try {
    simctl('delete', udid);
    forgetClaim(udid);
    return null;
  } catch (error) {
    return simctlFailure(error);
  }
}

function ensureSimulator(deviceClass, run) {
  const name = simulatorName(deviceClass), type = 'com.apple.CoreSimulator.SimDeviceType.' + CLASSES[deviceClass];
  const reserved = withSimulatorLock(deviceClass, () => {
    let existing = listNamed(name), created = null, runtime = null;
    if (!existing.length) {
      runtime = runtimeFor(type);
      created = simctl('create', name, type, runtime).match(/[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}/)?.[0] ?? null;
      if (!created) die('simctl create did not return a simulator id for ' + name);
      existing = listNamed(name);
    }
    const choice = chooseSimulator(existing, created, udid => simulatorBusy(udid, run));
    if (!choice.keep) die('the simulator ' + name + ' was not created');
    for (const udid of choice.remove) {
      const error = removeIdle(udid);
      if (error && listNamed(name).some(device => device.udid === udid)) console.error('could not delete the extra simulator ' + name + ' ' + udid + ': ' + error);
    }
    const device = listNamed(name).find(item => item.udid === choice.keep) ?? existing.find(item => item.udid === choice.keep) ?? { udid: choice.keep, runtime, state: 'Shutdown' };
    const busy = simulatorBusy(device.udid, run);
    if (!busy) writeClaim(device.udid, { pid: process.pid, driverPid: null, name, run: run ?? null });
    return { name, udid: device.udid, made: choice.made, runtime: device.runtime, state: device.state, busy };
  });
  if (reserved.busy) return reserved;
  if (reserved.state !== 'Booted') quietly(() => simctl('boot', reserved.udid));
  simctl('bootstatus', reserved.udid, '-b');
  const version = JSON.parse(simctl('list', 'runtimes', '-j')).runtimes.find(r => r.identifier === reserved.runtime)?.version ?? 'unknown';
  return { name: reserved.name, udid: reserved.udid, made: reserved.made, version, busy: false };
}
function noteDriver(deviceClass, udid, driverPid, run) {
  withSimulatorLock(deviceClass, () => {
    const claim = readClaim(udid) ?? { pid: process.pid, name: simulatorName(deviceClass), run };
    writeClaim(udid, { ...claim, pid: process.pid, driverPid, run });
  });
}
function deleteOwnedSimulators(exceptRun, onlyUdid = null) {
  const removed = [], failed = [], kept = [];
  for (const deviceClass of Object.keys(CLASSES)) {
    const name = SIM_PREFIX + '-' + deviceClass;
    withSimulatorLock(deviceClass, () => {
      for (const device of listNamed(name)) {
        if (onlyUdid && device.udid !== onlyUdid) continue;
        if (simulatorBusy(device.udid, exceptRun)) { kept.push({ name, udid: device.udid }); continue; }
        const error = removeIdle(device.udid);
        if (error && listNamed(name).some(left => left.udid === device.udid)) failed.push({ name, udid: device.udid, error });
        else { forgetClaim(device.udid); removed.push({ name, udid: device.udid }); }
      }
    });
  }
  return { removed, failed, kept };
}

export function sourcesChanged(root = ROOT) {
  const unignored = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z', '--', ...APP_SOURCES], { encoding: 'utf8' }).split('\0').filter(Boolean);
  return Math.max(0, ...unignored.map(file => quietly(() => fs.statSync(join(root, file)).mtimeMs) ?? 0));
}
const appStamp = () => quietly(() => JSON.parse(fs.readFileSync(APP_STAMP, 'utf8')));
const appIsCurrent = () => fs.existsSync(APP) && (appStamp()?.builtAt ?? 0) >= sourcesChanged();

function buildApp() {
  if (appIsCurrent()) return 'app: current, built ' + new Date(appStamp().builtAt).toISOString();
  fs.mkdirSync(VERIFY, { recursive: true });
  const started = Date.now(), log = join(VERIFY, '.mobile-app.log');
  const env = { ...process.env, PATH: fs.existsSync(RUSTUP) && !process.env.PATH.split(':').includes(RUSTUP) ? RUSTUP + ':' + process.env.PATH : process.env.PATH };
  const built = spawnSync('pnpm', ['--filter', '@plaintask/mobile', 'tauri', 'ios', 'build', '--target', 'aarch64-sim', '--debug'], { cwd: ROOT, env, encoding: 'utf8' });
  fs.writeFileSync(log, (built.stdout ?? '') + (built.stderr ?? ''));
  if (built.status !== 0 || !fs.existsSync(APP)) die('the app did not build (exit ' + built.status + '). The last lines of ' + log + ':\n' + fs.readFileSync(log, 'utf8').trim().split('\n').slice(-25).join('\n'));
  const git = (...args) => quietly(() => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim()) ?? '';
  fs.writeFileSync(APP_STAMP, JSON.stringify({ builtAt: started, commit: git('rev-parse', '--short', 'HEAD') }));
  return 'app: built in ' + Math.round((Date.now() - started) / 1000) + ' s at git ' + git('rev-parse', '--short', 'HEAD');
}

function driverHash() {
  const h = createHash('sha256');
  for (const file of ['driver/project.yml', 'driver/Driver/Driver.swift']) h.update(fs.readFileSync(join(SCRIPTS, file)));
  return h.digest('hex').slice(0, 12);
}
function testRun() {
  const products = join(DRIVER, 'dd/Build/Products');
  const name = fs.existsSync(products) ? fs.readdirSync(products).find(file => file.endsWith('.xctestrun')) : null;
  return name ? join(products, name) : null;
}
function buildDriver() {
  const hash = driverHash(), stamp = join(DRIVER, 'built');
  if (testRun() && quietly(() => fs.readFileSync(stamp, 'utf8')) === hash) return 'driver: current, ' + hash;
  const started = Date.now();
  fs.rmSync(DRIVER, { recursive: true, force: true });
  fs.mkdirSync(DRIVER, { recursive: true });
  fs.cpSync(join(SCRIPTS, 'driver'), join(DRIVER, 'project'), { recursive: true });
  const log = join(DRIVER, 'build.log');
  const steps = [
    ['xcodegen', ['generate', '--spec', join(DRIVER, 'project/project.yml')]],
    ['xcodebuild', ['build-for-testing', '-project', join(DRIVER, 'project/VerifyMobileDriver.xcodeproj'), '-scheme', 'VerifyMobileDriver',
      '-destination', 'generic/platform=iOS Simulator', '-derivedDataPath', join(DRIVER, 'dd'), 'ARCHS=arm64']],
  ];
  for (const [tool, args] of steps) {
    const ran = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    fs.appendFileSync(log, (ran.stdout ?? '') + (ran.stderr ?? ''));
    if (ran.error?.code === 'ENOENT') die(tool + ' is not installed' + (tool === 'xcodegen' ? ': brew install xcodegen' : ''));
    if (ran.status !== 0) {
      const said = fs.readFileSync(log, 'utf8').trim().split('\n'), errors = [...new Set(said.filter(line => line.includes('error:')))];
      die(tool + ' failed (exit ' + ran.status + '). From ' + log + ':\n' + (errors.length ? errors : said.slice(-25)).join('\n'));
    }
  }
  if (!testRun()) die('the driver built but left no .xctestrun file under ' + join(DRIVER, 'dd/Build/Products'));
  fs.writeFileSync(stamp, hash);
  return 'driver: built in ' + Math.round((Date.now() - started) / 1000) + ' s, ' + hash;
}

const readRun = run => {
  const p = paths(run);
  if (!fs.existsSync(p.runFile)) die('run "' + run + '" is not launched. Run `launch --run ' + run + '` first.');
  return JSON.parse(fs.readFileSync(p.runFile, 'utf8'));
};
const record = (run, line) => fs.appendFileSync(join(paths(run).evidence, 'transcript.log'), new Date().toISOString() + '  ' + line + '\n');

async function step(run, body, wait = STEP_WAIT) {
  const p = paths(run), info = readRun(run), counter = join(p.session, 'count');
  const number = Number(quietly(() => fs.readFileSync(counter, 'utf8')) ?? 0) + 1;
  fs.writeFileSync(counter, String(number));
  const file = join(p.steps, number + '.json'), answer = join(p.steps, number + '.out.json');
  fs.writeFileSync(file + '.part', JSON.stringify(body));
  fs.renameSync(file + '.part', file);
  for (const end = Date.now() + wait; !fs.existsSync(answer); await sleep(40)) {
    if (!alive(info.driverPid)) {
      const kept = join(p.evidence, 'driver-stopped.log');
      quietly(() => fs.copyFileSync(p.log, kept));
      return { failed: 'the driver has stopped. Its log is kept at ' + kept + ' and ends:\n' + tail(p.log) + '\nRun `cleanup`, then `launch`.' };
    }
    if (Date.now() > end) {
      fs.writeFileSync(join(p.steps, number + '.abandoned'), '');
      return { failed: 'the driver did not answer `' + body.do + '` within ' + wait + ' ms. Run `doctor`.' };
    }
  }
  return JSON.parse(fs.readFileSync(answer, 'utf8'));
}
function tail(file) {
  const said = quietly(() => fs.readFileSync(file, 'utf8').trim().split('\n')) ?? ['(no log)'];
  const errors = [...new Set(said.filter(line => /error|exception raised/i.test(line)).map(line => line.slice(0, 400)))].slice(0, 6);
  return (errors.length ? errors : said.slice(-15)).join('\n');
}

async function drive(run, said, body, print, wait) {
  const answer = await step(run, body, wait);
  const problem = answer.refused ?? answer.failed;
  if (problem !== undefined) {
    record(run, 'agent  ' + said + ' -> FAILED: ' + problem.split('\n')[0]);
    die(answer.refused !== undefined ? problem : 'control-mobile failed: ' + problem, answer.refused !== undefined ? 1 : 2);
  }
  const out = print(answer);
  record(run, 'agent  ' + said + ' -> ' + out.split('\n')[0]);
  return { answer, out };
}

const box = f => Math.round(f[0]) + ',' + Math.round(f[1]) + ' ' + Math.round(f[2]) + ' x ' + Math.round(f[3]);
const describe = flags => flags.id !== undefined ? 'the element with the identifier "' + flags.id + '"'
  : (flags.role ?? 'any') + (flags.name !== undefined ? ' "' + flags.name + '"' : flags.contains !== undefined ? ' with "' + flags.contains + '" in its name' : '');
function target(flags) {
  const named = ['name', 'contains', 'id'].filter(k => flags[k] !== undefined);
  if (named.length > 1 || (!named.length && !flags.role)) die('name the target with --role <role> [--name <name> | --contains <text>], or with --id <identifier>');
  const nth = flags.nth === undefined ? undefined : Number(flags.nth);
  if (nth !== undefined && (!Number.isInteger(nth) || nth < 1)) die('--nth is a whole number from 1');
  return { ...(flags.role && { role: flags.role }), ...(flags.name !== undefined && { name: flags.name }), ...(flags.contains !== undefined && { contains: flags.contains }),
    ...(flags.id !== undefined && { id: flags.id }), ...(nth && { nth }), ...(flags.in !== undefined && { in: flags.in }) };
}
function evidence(run, name, suffix) {
  if (!/^[A-Za-z0-9._-]+$/.test(name ?? '')) die('an evidence name is letters, digits, ".", "-" and "_"; got "' + name + '"');
  const file = join(paths(run).evidence, name + suffix);
  if (fs.existsSync(file)) die(file + ' already exists. Evidence is never overwritten: use another name.');
  return file;
}

function focusedLeaves(node, found = []) {
  const kids = node.children ?? [];
  for (const child of kids) focusedLeaves(child, found);
  if (node.focused && !kids.some(child => child.focused)) found.push(node);
  return found;
}
function treeLines(node, depth = 0, lines = [], focus = (leaves => leaves.length === 1 ? leaves[0] : null)(focusedLeaves(node))) {
  const plain = node.role === 'other' && !node.name && !node.id && node !== focus;
  if (!plain) {
    const marks = [node.value !== undefined && node.value !== '' && node.value !== node.name && 'value=' + JSON.stringify(node.value), node.placeholder && 'placeholder=' + JSON.stringify(node.placeholder),
      node.id && 'id=' + JSON.stringify(node.id), node === focus && 'focused', node.selected && 'selected', node.disabled && 'disabled'].filter(Boolean);
    lines.push('  '.repeat(depth) + node.role + (node.name ? ' ' + JSON.stringify(node.name) : '') + (marks.length ? ' [' + marks.join(', ') + ']' : '') + ' (' + box(node.frame) + ')');
  }
  for (const child of node.children ?? []) treeLines(child, plain ? depth : depth + 1, lines, focus);
  return lines;
}

const writesTo = folder => Object.values(taskFiles(folder)).flatMap(path => { const at = quietly(() => fs.statSync(path).mtimeMs); return at === null ? [] : [{ name: basename(path), at }]; });

async function quickTap(run, flags) {
  const said = 'tap ' + JSON.stringify(flags), folder = readRun(run).folder;
  const miss = (line, code = 1) => { record(run, 'agent  ' + said + ' -> FAILED: ' + line.split('\n')[0]); die(line, code); };
  const answer = await step(run, { do: 'tap', ...target(flags), quick: true });
  if (answer.refused !== undefined) miss(answer.refused);
  if (answer.failed !== undefined) miss('control-mobile failed: ' + answer.failed, 2);
  const earlier = writesTo(folder).filter(file => file.at < answer.began).map(file => file.at);
  const sent = earlier.length ? 'The touch was sent ' + Math.round(answer.began - Math.max(...earlier)) + ' to ' + Math.round(answer.ended - Math.max(...earlier)) + ' ms after the last write to the task folder'
    : 'The task folder had no write before the touch';
  let written;
  for (const end = Date.now() + QUICK_TAP_WRITE_WAIT; !(written = writesTo(folder).find(file => file.at >= answer.began)) && Date.now() < end; await sleep(50));
  if (!written) miss('the tap on ' + describe(flags) + ' did not land: no file of the task folder was written in the ' + QUICK_TAP_WRITE_WAIT + ' ms after it. ' + sent
    + (answer.gone ? ', and the target has gone from the screen.' : ', and the target is still on the screen.'));
  if (!answer.gone) miss('the tap on ' + describe(flags) + ' is not proved to have landed: ' + written.name + ' was written after it, but the target is still on the screen.');
  const out = 'tapped ' + describe(flags) + ' as soon as it was there, and ' + written.name + ' was written ' + Math.round(written.at - answer.began) + ' ms after the touch began';
  record(run, 'agent  ' + said + ' -> ' + out);
  console.log(out);
}

function fileLine(name, path) {
  const bytes = fs.existsSync(path) ? fs.readFileSync(path) : null;
  return name + ': ' + (bytes ? bytes.length + ' bytes, sha256 ' + sha(bytes).slice(0, 12) : 'absent');
}
function stateLines(run, info, window) {
  const files = taskFiles(info.folder);
  return ['run: ' + run, 'device: ' + info.device + ' (' + info.simulator + ', iOS ' + info.version + ')', 'app: ' + info.bundle + ' built at git ' + info.build,
    'window: ' + (window?.length ? box(window) + ' points' : 'not on screen'),
    'folder: ' + info.folder + (fs.existsSync(info.folder) ? '' : ' (gone)'),
    fileLine('Inbox.md', files.inbox), fileLine('Tasks.md', files.tasks), fileLine('Trash.md', files.trash),
    'text size: ' + info.textSize, 'appearance: ' + info.theme];
}

async function launch(run, flags) {
  const p = paths(run);
  if (fs.existsSync(p.scratch)) die('run "' + run + '" already has scratch state at ' + p.scratch + '. Run `cleanup --run ' + run + '` first, or pick another --run id.');
  if (!flags.device) die('launch needs --device ' + Object.keys(CLASSES).join('|'));
  if (flags.inbox && flags['no-inbox']) die('give --inbox or --no-inbox, not both');
  const textSize = flags['text-size'] ?? 'large', theme = flags.theme ?? 'light';
  if (!TEXT_SIZES.includes(textSize)) die('--text-size is one of: ' + TEXT_SIZES.join(' '));
  if (!['light', 'dark'].includes(theme)) die('--theme is light or dark');
  const seed = flags['no-inbox'] ? null : flags.inbox ? fs.readFileSync(resolve(flags.inbox)) : Buffer.from(SEED);
  const copies = [['tasks', 'Tasks.md'], ['trash', 'Trash.md']].filter(([flag]) => flags[flag]).map(([flag, name]) => [name, fs.readFileSync(resolve(flags[flag]))]);

  const sim = ensureSimulator(flags.device, run);
  refuseIfBusy(sim, run);
  const built = [buildApp(), buildDriver()];

  fs.mkdirSync(p.evidence, { recursive: true });
  fs.mkdirSync(p.steps, { recursive: true });

  const bundle = bundleId();
  quietly(() => simctl('terminate', sim.udid, bundle));
  quietly(() => simctl('uninstall', sim.udid, bundle));
  simctl('install', sim.udid, APP);
  const folder = taskFolder(sim.udid, bundle);
  fs.rmSync(folder, { recursive: true, force: true });
  if (seed || copies.length) fs.mkdirSync(folder);
  if (seed) fs.writeFileSync(taskFiles(folder).inbox, seed);
  for (const [name, bytes] of copies) fs.writeFileSync(join(folder, name), bytes);
  simctl('ui', sim.udid, 'appearance', theme);
  simctl('ui', sim.udid, 'content_size', textSize);
  simctl('spawn', sim.udid, 'defaults', 'write', 'com.apple.keyboard.preferences', 'DidShowContinuousPathIntroduction', '-bool', 'true');
  quietly(() => simctl('status_bar', sim.udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100', '--wifiBars', '3', '--cellularBars', '4'));

  fs.writeFileSync(join(p.session, 'session.json'), JSON.stringify({ bundle }));
  const log = fs.openSync(p.log, 'a');
  const driver = spawn('xcodebuild', ['test-without-building', '-xctestrun', testRun(), '-destination', 'platform=iOS Simulator,id=' + sim.udid,
    '-only-testing:VerifyMobileDriver/Driver/testSession', '-derivedDataPath', join(DRIVER, 'dd'), '-resultBundlePath', join(p.scratch, 'result.xcresult')], { detached: true, stdio: ['ignore', log, log], env: { ...process.env, TEST_RUNNER_VERIFY_SESSION: p.session } });
  driver.unref();
  fs.writeFileSync(p.runFile, JSON.stringify({ run, device: flags.device, simulator: sim.name, udid: sim.udid, version: sim.version, bundle, build: appStamp().commit, driverPid: driver.pid,
    folder, textSize, theme }, null, 2));
  noteDriver(flags.device, sim.udid, driver.pid, run);
  record(run, 'launch ' + bundle + ' on ' + sim.name + ' (' + flags.device + ', iOS ' + sim.version + ') folder ' + folder);

  const answer = await step(run, { do: 'launch', timeout: PAGE_WAIT }, LAUNCH_WAIT);
  if (answer.refused ?? answer.failed) {
    const why = answer.refused ?? answer.failed, kept = join(p.evidence, 'launch-failed-' + Date.now() + '.xcodebuild.log');
    quietly(() => fs.copyFileSync(p.log, kept));
    await cleanup(run, true);
    die('launch failed: ' + why + '\nthe driver\'s log: ' + kept);
  }
  console.log(['run: ' + run, 'simulator: ' + sim.name + ' ' + sim.udid + (sim.made ? ' (created)' : ' (reused)') + ', iOS ' + sim.version, ...built,
    'window: ' + box(answer.window) + ' points',
    'folder: ' + folder + (seed || copies.length ? '' : ' (left for the app to make)'),
    'Inbox.md: ' + (seed ? seed.length + ' bytes' : 'absent'),
    ...copies.map(([name, bytes]) => name + ': ' + bytes.length + ' bytes'), ...['Tasks.md', 'Trash.md'].filter(name => !copies.some(([copied]) => copied === name)).map(name => name + ': absent'),
    'text size: ' + textSize + ', appearance: ' + theme,
    'evidence: ' + p.evidence, 'ready: the app launched and its page drew'].join('\n'));
}

function simulatorFootnote(info, flags, outcome) {
  if (!info?.simulator) return '';
  if (flags['keep-simulator']) {
    const booted = quietly(() => findSimulator(info.simulator, info.udid))?.state === 'Booted';
    return '. The simulator ' + info.simulator + (booted ? ' stays booted.' : ' is not booted.');
  }
  const same = device => device.udid === info.udid;
  if (outcome.removed.some(same)) return '. Deleted the simulator ' + info.simulator + ' that this skill created.';
  const failed = outcome.failed.find(same);
  if (failed) return '. Could not delete the simulator ' + info.simulator + ': ' + failed.error + '.';
  if (!ownedSimulator(info.simulator)) return '. The simulator ' + info.simulator + ' stays: this skill did not create it.';
  if (outcome.kept.some(same)) return '. The simulator ' + info.simulator + ' stays: a live run is using it.';
  return '. The simulator ' + info.simulator + ' is already gone.';
}
async function cleanup(run, quiet = false, flags = {}) {
  const p = paths(run), say = quiet ? () => {} : line => console.log(line);
  const info = quietly(() => JSON.parse(fs.readFileSync(p.runFile, 'utf8')));
  const hadScratch = fs.existsSync(p.scratch);
  if (!hadScratch) say('run "' + run + '" has no scratch state: nothing to stop');
  else {
    if (info) {
      if (alive(info.driverPid)) await step(run, { do: 'quit' }, 5000);
      for (const end = Date.now() + 5000; Date.now() < end && alive(info.driverPid); await sleep(100));
      if (alive(info.driverPid) && commandOf(info.driverPid).includes(DRIVER + '/')) process.kill(info.driverPid, 'SIGTERM');
      quietly(() => simctl('terminate', info.udid, DRIVER_RUNNER));
      quietly(() => simctl('terminate', info.udid, info.bundle));
      quietly(() => simctl('status_bar', info.udid, 'clear'));
    }
    fs.rmSync(p.scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
  let outcome = { removed: [], failed: [], kept: [] };
  // A launch that fails calls cleanup quietly and deletes only the simulator that launch was using.
  if (!flags['keep-simulator'] && !(quiet && !info?.udid)) {
    try { outcome = deleteOwnedSimulators(run, quiet ? info.udid : null); }
    catch (error) { if (!quiet) throw error; }
  }
  if (hadScratch) say('stopped run "' + run + '" and removed ' + p.scratch + simulatorFootnote(info, flags, outcome));
  if (!flags['keep-simulator']) {
    for (const device of outcome.removed) if (!(hadScratch && device.udid === info?.udid)) say('deleted the simulator ' + device.name + ' ' + device.udid + ' that this skill created');
    for (const device of outcome.failed) if (!(hadScratch && device.udid === info?.udid)) say('could not delete the simulator ' + device.name + ' ' + device.udid + ': ' + device.error);
  }
  const kept = fs.existsSync(p.evidence) ? fs.readdirSync(p.evidence).sort() : [];
  say('evidence kept: ' + p.evidence + (kept.length ? '\n' + kept.map(name => '  ' + name).join('\n') : ' (empty)'));
}

async function doctor(run) {
  const p = paths(run), info = readRun(run), lines = [];
  let bad = 0;
  const check = (ok, text) => { lines.push((ok ? 'ok    ' : 'FAIL  ') + text); if (!ok) bad++; };
  const device = findSimulator(info.simulator, info.udid);
  check(device?.udid === info.udid && device.state === 'Booted', 'simulator ' + info.simulator + ' ' + info.udid + ' is booted');
  check(alive(info.driverPid) && commandOf(info.driverPid).includes(DRIVER + '/'), 'driver pid ' + info.driverPid + ' is alive and is the driver\'s xcodebuild');
  const pong = alive(info.driverPid) ? await step(run, { do: 'ping' }, 20000) : {};
  check(pong.state !== undefined, 'the driver answers');
  check(pong.state === 4, 'the app is running in front' + (pong.state !== undefined && pong.state !== 4 ? ' (its state is ' + pong.state + ')' : ''));
  check(fs.existsSync(info.folder), 'the task folder is at ' + info.folder);
  check(appIsCurrent(), appIsCurrent() ? 'no app source changed since the build' : 'app source changed after the build: cleanup and launch again');
  lines.push(...stateLines(run, info, pong.window).map(line => '      ' + line), '      evidence ' + p.evidence);
  lines.push(bad ? 'NOT HEALTHY: ' + bad + ' check(s) failed. Run cleanup, then launch.' : 'healthy');
  record(run, 'agent  doctor -> ' + lines.at(-1));
  console.log(lines.join('\n'));
  process.exit(bad ? 1 : 0);
}

const commands = {
  async simulator(run, flags, [deviceClass]) {
    const sim = ensureSimulator(deviceClass, run);
    refuseIfBusy(sim, run);
    console.log('simulator: ' + sim.name + ' ' + sim.udid + (sim.made ? ' (created)' : ' (reused)') + ', iOS ' + sim.version + ', booted');
  },
  async build() { console.log(buildApp() + '\n' + buildDriver()); },
  async 'delete-simulators'() {
    const { removed, failed, kept } = deleteOwnedSimulators();
    for (const deviceClass of Object.keys(CLASSES)) {
      const name = SIM_PREFIX + '-' + deviceClass, of = list => list.filter(device => device.name === name);
      const gone = of(removed), stuck = of(failed), busy = of(kept);
      if (!gone.length && !stuck.length && !busy.length) console.log(name + ': none');
      for (const device of gone) console.log(name + ': deleted ' + device.udid);
      for (const device of busy) console.log(name + ': left ' + device.udid + ', a live run is using it');
      for (const device of stuck) console.log(name + ': could not delete ' + device.udid + ': ' + device.error);
    }
  },
  launch,
  cleanup: (run, flags) => cleanup(run, false, flags),
  doctor,
  async relaunch(run) {
    const info = readRun(run);
    await step(run, { do: 'terminate' });
    const { out } = await drive(run, 'relaunch', { do: 'launch', timeout: PAGE_WAIT }, answer => 'relaunched ' + info.bundle + '; window ' + box(answer.window) + ' points', LAUNCH_WAIT);
    console.log(out);
  },
  async background(run) {
    const { out } = await drive(run, 'background', { do: 'background' }, () => 'pressed Home: the app is off the screen and still running');
    console.log(out);
  },
  async foreground(run) {
    const { out } = await drive(run, 'foreground', { do: 'activate' }, () => 'the app is in front again');
    console.log(out);
  },
  async tap(run, flags) {
    const at = flags.at?.split(',').map(Number);
    if (at && (at.length !== 2 || at.some(n => !Number.isFinite(n) || n < 0) || Object.keys(flags).some(flag => !['at', 'in', 'hold', 'drag-to'].includes(flag)))) die('--at is <x>,<y> in points from the top left of the screen, with no other target');
    if (flags.quick) return quickTap(run, flags);
    const hold = flags.hold === undefined ? undefined : Number(flags.hold);
    if (hold !== undefined && !(hold > 0)) die('--hold is a number of seconds to keep the touch down');
    const dragTo = flags['drag-to']?.split(',').map(Number);
    if (dragTo && (!at || dragTo.length !== 2 || !dragTo.every(Number.isFinite))) die('--drag-to is <x>,<y> in points, with --at for where the drag starts');
    const held = { ...(hold !== undefined && { hold }), ...(dragTo && { dragTo }) };
    const { out } = await drive(run, 'tap ' + JSON.stringify(flags), at ? { do: 'tap', at, ...held, ...(flags.in !== undefined && { in: flags.in }) } : { do: 'tap', ...target(flags), ...held },
      answer => at ? 'tapped the point ' + at.join(',') : 'tapped ' + describe(flags) + ' at ' + box(answer.frame));
    console.log(out);
  },
  async wait(run, flags) {
    const limit = flags.timeout === undefined ? 10000 : Number(flags.timeout);
    if (!Number.isFinite(limit) || limit < 0) die('--timeout is a number of ms');
    const { out } = await drive(run, 'wait ' + JSON.stringify(flags), { do: 'wait', ...target(flags), gone: Boolean(flags.gone), timeout: limit / 1000 },
      answer => (flags.gone ? 'gone' : 'found') + ' after ' + Math.round(answer.secs * 1000) + ' ms: ' + describe(flags), limit + STEP_WAIT);
    console.log(out);
  },
  async type(run, flags, [text]) {
    const { out } = await drive(run, 'type ' + JSON.stringify(text), { do: 'type', text, ...(flags.in !== undefined && { in: flags.in }) }, () => 'typed ' + JSON.stringify(text) + ' on the hardware keyboard');
    console.log(out);
  },
  async press(run, flags, [key]) {
    const mods = (flags.mod ?? '').split(',').filter(Boolean);
    const { out } = await drive(run, 'press ' + JSON.stringify({ key, ...(mods.length && { mods }) }), { do: 'key', key, mods }, () => 'pressed ' + [...mods, key].join('+') + ' on the hardware keyboard');
    console.log(out);
  },
  async rotate(run, flags, [to]) {
    const { out } = await drive(run, 'rotate ' + to, { do: 'rotate', to }, answer => 'rotated to ' + to + '; window ' + box(answer.window) + ' points');
    console.log(out);
  },
  async window(run, flags) {
    const asked = ['drag', 'place', 'mode'].filter(flag => flags[flag] !== undefined);
    if (asked.length > 1 || (asked.length && (flags.min !== undefined || flags.max !== undefined))) die('window takes one of: --min and --max, --drag, --place, --mode');
    if (flags.drag !== undefined) {
      const by = flags.drag.split(',').map(Number);
      if (by.length !== 2 || !by.every(Number.isFinite)) die('window --drag takes <dx>,<dy> in points, such as --drag -120,0');
      const { out } = await drive(run, 'window ' + JSON.stringify(flags), { do: 'window', drag: by },
        answer => 'window ' + box(answer.window) + ' points after one drag of the resize handle by ' + by.join(',') + '; it was ' + box(answer.before));
      return console.log(out);
    }
    if (flags.place !== undefined) {
      const item = PLACES[flags.place];
      if (!item) die('window --place takes one of: ' + Object.keys(PLACES).join(' '));
      const { out } = await drive(run, 'window ' + JSON.stringify(flags), { do: 'window', place: item }, answer => 'window ' + box(answer.window) + ' points after "' + item + '" in the window\'s Zoom menu');
      return console.log(out);
    }
    if (flags.mode !== undefined) {
      const mode = MULTITASKING[flags.mode];
      if (!mode) die('window --mode takes one of: ' + Object.keys(MULTITASKING).join(' '));
      const { out } = await drive(run, 'window ' + JSON.stringify(flags), { do: 'window', mode: mode[0] }, answer => 'window ' + box(answer.window) + ' points with Multitasking & Gestures set to ' + mode[1]);
      return console.log(out);
    }
    const min = Number(flags.min ?? 0), max = flags.max === undefined ? undefined : Number(flags.max);
    if (!Number.isFinite(min) || (max !== undefined && !(max >= min))) die('window takes --min <points> and --max <points>, min at most max');
    const { out } = await drive(run, 'window ' + JSON.stringify(flags), { do: 'window', min, ...(max !== undefined && { max }) },
      answer => 'window ' + box(answer.window) + ' points after ' + (answer.tries.length - 1) + ' drag(s) of the resize handle', 180000);
    console.log(out);
  },
  async setting(run, flags, [name, value]) {
    const info = readRun(run);
    if (name === 'text-size' && TEXT_SIZES.includes(value)) {
      simctl('ui', info.udid, 'content_size', value);
      fs.writeFileSync(paths(run).runFile, JSON.stringify({ ...info, textSize: value }, null, 2));
      console.log('text size is now ' + value + '. The page follows it with no relaunch.');
    } else if (name === 'appearance' && ['light', 'dark'].includes(value)) {
      simctl('ui', info.udid, 'appearance', value);
      await sleep(APPEARANCE_FADE);
      fs.writeFileSync(paths(run).runFile, JSON.stringify({ ...info, theme: value }, null, 2));
      console.log('appearance is now ' + value);
    } else die('setting takes text-size <size> or appearance light|dark. Sizes: ' + TEXT_SIZES.join(' '));
    record(run, 'agent  setting ' + name + ' ' + value);
  },
  async snapshot(run, flags) {
    const file = flags.save === undefined ? null : evidence(run, flags.save, '.snapshot.txt');
    const answer = await step(run, { do: 'tree', springboard: Boolean(flags.springboard), ...(flags.in !== undefined && { in: flags.in }) });
    const problem = answer.refused ?? answer.failed;
    if (problem !== undefined) {
      record(run, 'agent  snapshot ' + JSON.stringify(flags) + ' -> FAILED: ' + problem.split('\n')[0]);
      die('control-mobile failed: ' + problem, 2);
    }
    const tree = treeLines(answer.tree);
    const out = [...stateLines(run, readRun(run), answer.window), '--- accessibility tree' + (flags.springboard ? ' of SpringBoard' : '') + ' ---', ...tree].join('\n');
    if (file) fs.writeFileSync(file, out + '\n');
    record(run, 'agent  snapshot ' + JSON.stringify(flags) + ' -> ' + (file ? 'saved: ' + file : 'printed a tree of ' + tree.length + ' elements'));
    console.log(out + (file ? '\nsaved: ' + file : ''));
  },
  async audit(run, flags) {
    const file = flags.save === undefined ? null : evidence(run, flags.save, '.audit.json');
    const { answer, out } = await drive(run, 'audit ' + JSON.stringify(flags), { do: 'audit' },
      a => a.issues.length + ' issue(s) from Apple\'s accessibility audit' + a.issues.map(issue => '\n  ' + issue.issue + ': ' + issue.element).join(''), 180000);
    if (file) fs.writeFileSync(file, JSON.stringify(answer.issues, null, 1) + '\n');
    console.log(out + (file ? '\nsaved: ' + file : ''));
    process.exitCode = answer.issues.length ? 1 : 0;
  },
  async screenshot(run, flags, [name]) {
    const file = evidence(run, name, '.png'), screen = Number(flags.screen ?? 0);
    if (!Number.isInteger(screen) || screen < 0) die('--screen is a whole number from 0');
    const { out } = await drive(run, 'screenshot ' + name, { do: 'screenshot', to: file, screen }, () => 'saved: ' + file);
    console.log(out);
  },
  async file(run, flags) {
    const info = readRun(run), files = taskFiles(info.folder);
    const source = flags.tasks ? files.tasks : flags.trash ? files.trash : files.inbox, name = flags.tasks ? 'Tasks.md' : flags.trash ? 'Trash.md' : 'Inbox.md';
    if (flags.path) { console.log(source); return; }
    if (!fs.existsSync(source)) {
      record(run, 'agent  file ' + JSON.stringify(flags) + ' -> FAILED: ' + name + ' is absent');
      die(name + ' is absent from ' + info.folder, 3);
    }
    if (flags.save === undefined) {
      const bytes = fs.readFileSync(source);
      record(run, 'agent  file ' + JSON.stringify(flags) + ' -> printed ' + name + ': ' + bytes.length + ' bytes, sha256 ' + sha(bytes).slice(0, 12));
      process.stdout.write(bytes);
      return;
    }
    const copy = evidence(run, flags.save, '.' + name);
    fs.copyFileSync(source, copy);
    const line = 'saved: ' + copy + ' (' + fs.statSync(copy).size + ' bytes, sha256 ' + sha(fs.readFileSync(copy)).slice(0, 12) + ')';
    record(run, 'agent  file ' + JSON.stringify(flags) + ' -> ' + line);
    console.log(line);
  },
  async page(run, flags, [expression]) {
    const info = readRun(run);
    const ran = spawnSync('python3', [join(SCRIPTS, 'page-eval.py'), info.udid, info.bundle, expression], { encoding: 'utf8' });
    record(run, 'agent  page ' + JSON.stringify(expression) + ' -> ' + (ran.status === 0 ? ran.stdout.trim() : 'FAILED: ' + ran.stderr.trim().split('\n').at(-1)));
    if (ran.status !== 0) die(ran.stderr.trim(), ran.status ?? 2);
    console.log(ran.stdout.trim());
  },
};

if (process.argv[1] === SELF) {
  const { command, run, flags, args } = parse(process.argv.slice(2));
  process.stdout.on('error', e => { if (e.code !== 'EPIPE') throw e; });
  await commands[command](run, flags, args);
}
