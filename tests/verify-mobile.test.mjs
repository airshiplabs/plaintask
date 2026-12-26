import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chooseSimulator, sourcesChanged, withSimulatorLock } from '../.claude/skills/verify-mobile/scripts/control-mobile.mjs';

const HELPER = fileURLToPath(new URL('../.claude/skills/verify-mobile/scripts/control-mobile.mjs', import.meta.url));
const RUN = 'test-' + process.pid;
const RUN_DIR = fileURLToPath(new URL('../.verify/' + RUN, import.meta.url));
const STEPS = join(RUN_DIR, 'scratch/session/steps');
const TRANSCRIPT = join(RUN_DIR, 'evidence/transcript.log');
const FOLDER = join(RUN_DIR, 'scratch/Tasks');
const INBOX = '# Inbox\n\n- [ ] Buy milk\n';
const scratch = [RUN_DIR];
const answered = new Set();

before(() => {
  fs.mkdirSync(STEPS, { recursive: true });
  fs.mkdirSync(dirname(TRANSCRIPT), { recursive: true });
  fs.mkdirSync(FOLDER, { recursive: true });
  fs.writeFileSync(join(FOLDER, 'Inbox.md'), INBOX);
  fs.writeFileSync(join(RUN_DIR, 'scratch/run.json'), JSON.stringify({ run: RUN, driverPid: process.pid, folder: FOLDER }));
});
after(() => { for (const path of scratch) fs.rmSync(path, { recursive: true, force: true }); });

function controlWithDriverAnswer(args, answer) {
  return new Promise(resolve => {
    const steps = [];
    const helper = execFile(process.execPath, [HELPER, ...args, '--run', RUN], (error, stdout, stderr) => {
      clearInterval(driver);
      resolve({ code: helper.exitCode, stdout, stderr, steps });
    });
    const driver = setInterval(() => {
      for (const name of fs.readdirSync(STEPS)) {
        const asked = name.match(/^(\d+)\.json$/);
        if (!asked || answered.has(asked[1])) continue;
        answered.add(asked[1]);
        steps.push(JSON.parse(fs.readFileSync(join(STEPS, name), 'utf8')));
        // Like Driver.swift, publish the answer only once the JSON is complete.
        const output = join(STEPS, asked[1] + '.out.json');
        fs.writeFileSync(output + '.part', JSON.stringify(answer));
        fs.renameSync(output + '.part', output);
      }
    }, 10);
  });
}

test('a wait that the driver refuses exits 1 and is in the transcript', async () => {
  const refusal = 'button "Archive everything" did not appear after 100 ms';
  const { code, stderr } = await controlWithDriverAnswer(['wait', '--role', 'button', '--name', 'Archive everything', '--timeout', '100'], { refused: refusal });
  assert.equal(code, 1);
  assert.equal(stderr.trim(), refusal);
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  wait \{"role":"button","name":"Archive everything","timeout":"100"\} -> FAILED: button "Archive everything" did not appear after 100 ms\n/);
});

test('a wait that passes is in the transcript', async () => {
  const { code, stdout } = await controlWithDriverAnswer(['wait', '--role', 'button', '--name', 'Add task'], { secs: 0.02 });
  assert.equal(code, 0);
  assert.equal(stdout.trim(), 'found after 20 ms: button "Add task"');
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  wait \{"role":"button","name":"Add task"\} -> found after 20 ms: button "Add task"\n/);
});

test('tap --quick asks the driver for a tap with no settle wait, and a plain tap does not', async () => {
  const began = Date.now() - 400;
  fs.utimesSync(join(FOLDER, 'Inbox.md'), new Date(began + 150), new Date(began + 150));
  const quick = await controlWithDriverAnswer(['tap', '--role', 'button', '--name', 'Undo', '--quick'], { began, ended: began + 300, gone: true });
  assert.equal(quick.code, 0);
  assert.deepEqual(quick.steps, [{ do: 'tap', role: 'button', name: 'Undo', quick: true }]);
  assert.equal(quick.stdout.trim(), 'tapped button "Undo" as soon as it was there, and Inbox.md was written 150 ms after the touch began');

  const plain = await controlWithDriverAnswer(['tap', '--role', 'button', '--name', 'Undo'], { frame: [243, 709, 53, 27] });
  assert.deepEqual(plain.steps, [{ do: 'tap', role: 'button', name: 'Undo' }]);
  assert.equal(plain.stdout.trim(), 'tapped button "Undo" at 243,709 53 x 27');
});

test('tap --quick exits 1 when no file was written after the touch, as when a toast went before the touch came', async () => {
  const began = Date.now();
  fs.utimesSync(join(FOLDER, 'Inbox.md'), new Date(began - 5280), new Date(began - 5280));
  const late = await controlWithDriverAnswer(['tap', '--role', 'button', '--name', 'Undo', '--quick'], { began, ended: began + 250, gone: true });
  assert.equal(late.code, 1);
  assert.equal(late.stdout, '');
  assert.equal(late.stderr.trim(), 'the tap on button "Undo" did not land: no file of the task folder was written in the 3000 ms after it. '
    + 'The touch was sent 5280 to 5530 ms after the last write to the task folder, and the target has gone from the screen.');
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  tap \{"role":"button","name":"Undo","quick":true\} -> FAILED: the tap on button "Undo" did not land: /);
});

test('tap --quick exits 1 when a file was written but the target stayed on the screen', async () => {
  const began = Date.now() - 400;
  fs.utimesSync(join(FOLDER, 'Inbox.md'), new Date(began + 150), new Date(began + 150));
  const stayed = await controlWithDriverAnswer(['tap', '--role', 'button', '--name', 'Undo', '--quick'], { began, ended: began + 300, gone: false });
  assert.equal(stayed.code, 1);
  assert.equal(stayed.stderr.trim(), 'the tap on button "Undo" is not proved to have landed: Inbox.md was written after it, but the target is still on the screen.');
});

test('file prints the bytes and is in the transcript; an absent file exits 3 with nothing on stdout', async () => {
  const there = await controlWithDriverAnswer(['file'], {});
  assert.equal(there.code, 0);
  assert.equal(there.stdout, INBOX);
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  file \{\} -> printed Inbox\.md: 24 bytes, sha256 [0-9a-f]{12}\n/);

  const absent = await controlWithDriverAnswer(['file', '--trash'], {});
  assert.equal(absent.code, 3);
  assert.equal(absent.stdout, '');
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  file \{"trash":true\} -> FAILED: Trash\.md is absent\n/);
});

test('a snapshot that is not saved is in the transcript', async () => {
  const tree = { role: 'application', name: 'Plaintask', frame: [0, 0, 402, 874], children: [{ role: 'button', name: 'New task', frame: [326, 708, 56, 57] }] };
  const { code, stdout } = await controlWithDriverAnswer(['snapshot'], { tree, window: [0, 0, 402, 874] });
  assert.equal(code, 0);
  assert.match(stdout, /\n  button "New task" \(326,708 56 x 57\)\n$/);
  assert.match(fs.readFileSync(TRANSCRIPT, 'utf8'), /  agent  snapshot \{\} -> printed a tree of 2 elements\n/);
});

test('background and foreground are driver steps, each in the transcript', async () => {
  const away = await controlWithDriverAnswer(['background'], {});
  assert.deepEqual([away.code, away.stdout.trim()], [0, 'pressed Home: the app is off the screen and still running']);
  const back = await controlWithDriverAnswer(['foreground'], { window: [0, 0, 402, 874] });
  assert.deepEqual([back.code, back.stdout.trim()], [0, 'the app is in front again']);
  const transcript = fs.readFileSync(TRANSCRIPT, 'utf8');
  assert.match(transcript, /  agent  background -> pressed Home: the app is off the screen and still running\n/);
  assert.match(transcript, /  agent  foreground -> the app is in front again\n/);
});

test('foreground exits 1 with the driver\'s reason when the app is not running', async () => {
  const refusal = 'the app is not running, so there is nothing to bring to the front. Run `relaunch`.';
  const { code, stderr } = await controlWithDriverAnswer(['foreground'], { refused: refusal });
  assert.equal(code, 1);
  assert.equal(stderr.trim(), refusal);
});

test('launch and relaunch take no flag that chooses a folder', () => {
  for (const args of [['launch', '--device', 'iphone', '--no-folder'], ['relaunch', '--no-folder']]) {
    const helper = spawnSync(process.execPath, [HELPER, ...args, '--run', RUN], { encoding: 'utf8' });
    assert.notEqual(helper.status, 0, args.join(' '));
    assert.match(helper.stderr, /no-folder/, args.join(' '));
  }
});

test('help shares one simulator per class and cleanup can keep it', () => {
  const help = spawnSync(process.execPath, [HELPER, 'help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /plaintask-verify-<class>/);
  assert.match(help.stdout, /--keep-simulator/);
  assert.match(help.stdout, /VERIFY_SIM_PREFIX is not read/);
  const skill = fs.readFileSync(fileURLToPath(new URL('../.claude/skills/verify-mobile/SKILL.md', import.meta.url)), 'utf8');
  assert.match(skill, /plaintask-verify-iphone/);
  assert.match(skill, /--keep-simulator/);
  assert.match(skill, /does not read it/);
  assert.doesNotMatch(skill, /own `VERIFY_SIM_PREFIX`|own run ids and `VERIFY_SIM_PREFIX`/);
});

test('cleanup accepts --keep-simulator and rejects an unknown flag before it asks simctl', () => {
  const unknown = spawnSync(process.execPath, [HELPER, 'cleanup', '--keep-simulator', '--nope', '--run', 'x'], { encoding: 'utf8' });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /cleanup has no flag --nope/);
  const missing = spawnSync(process.execPath, [HELPER, 'cleanup', '--keep', '--run', 'x'], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cleanup has no flag --keep/);
});

test('chooseSimulator keeps one simulator, a booted or in-use one first, and drops a second just created', () => {
  const device = (udid, state = 'Shutdown') => ({ udid, state });
  assert.deepEqual(chooseSimulator([], 'created'), { keep: 'created', made: true, remove: [] });
  assert.deepEqual(chooseSimulator([device('old', 'Booted'), device('shut')], null), { keep: 'old', made: false, remove: ['shut'] });
  assert.deepEqual(chooseSimulator([device('b'), device('a')], null), { keep: 'a', made: false, remove: ['b'] });
  assert.deepEqual(chooseSimulator([device('old', 'Booted')], 'created'), { keep: 'old', made: false, remove: ['created'] });
  assert.deepEqual(chooseSimulator([device('old')], 'created'), { keep: 'old', made: false, remove: ['created'] });
  const busy = udid => udid === 'busy';
  assert.deepEqual(chooseSimulator([device('busy'), device('booted', 'Booted')], null, busy), { keep: 'busy', made: false, remove: ['booted'] });
  assert.deepEqual(chooseSimulator([device('busy', 'Booted'), device('also', 'Booted')], null, () => true), { keep: 'also', made: false, remove: [] });
  assert.deepEqual(chooseSimulator([device('busy'), { udid: 'created', state: 'Booted' }], 'created', busy), { keep: 'busy', made: false, remove: ['created'] });
});

test('a stale simulator lock is taken and released, including when the critical section throws', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'plaintask-sim-lock-'));
  scratch.push(dir);
  const lock = join(dir, 'iphone.lock');
  fs.writeFileSync(lock, '99999999');
  let ran = 0;
  withSimulatorLock('iphone', () => { ran += 1; }, dir);
  assert.equal(ran, 1);
  fs.writeFileSync(lock, '');
  const old = new Date(Date.now() - 10000);
  fs.utimesSync(lock, old, old);
  assert.throws(() => withSimulatorLock('iphone', () => { throw new Error('boom'); }, dir), /boom/);
  assert.throws(() => fs.readFileSync(lock), (error) => error.code === 'ENOENT');
  withSimulatorLock('iphone', () => { ran += 1; }, dir);
  assert.equal(ran, 2);
});

test('--in sends a tap, a held drag, a wait and typed text to another app on the screen', async () => {
  const widget = await controlWithDriverAnswer(['tap', '--in', 'com.apple.springboard', '--at', '105,170'], {});
  assert.equal(widget.code, 0, widget.stderr);
  assert.deepEqual(widget.steps, [{ do: 'tap', at: [105, 170], in: 'com.apple.springboard' }]);
  const scroll = await controlWithDriverAnswer(['tap', '--in', 'com.apple.springboard', '--at', '200,780', '--hold', '0.1', '--drag-to', '200,480'], {});
  assert.equal(scroll.code, 0, scroll.stderr);
  assert.deepEqual(scroll.steps, [{ do: 'tap', at: [200, 780], hold: 0.1, dragTo: [200, 480], in: 'com.apple.springboard' }]);
  const alert = await controlWithDriverAnswer(['tap', '--in', 'com.apple.springboard', '--role', 'button', '--name', 'Open', '--hold', '2'], { frame: [200, 400, 80, 44] });
  assert.equal(alert.code, 0, alert.stderr);
  assert.deepEqual(alert.steps, [{ do: 'tap', role: 'button', name: 'Open', in: 'com.apple.springboard', hold: 2 }]);
  const typed = await controlWithDriverAnswer(['type', 'Tiles', '--in', 'com.apple.mobilesafari'], {});
  assert.equal(typed.code, 0, typed.stderr);
  assert.deepEqual(typed.steps, [{ do: 'type', text: 'Tiles', in: 'com.apple.mobilesafari' }]);
});

test('a hold that is no time and a drag with no start are refused before the driver is asked', async () => {
  for (const [args, said] of [
    [['--at', '10,10', '--hold', '0'], '--hold is a number of seconds to keep the touch down'],
    [['--role', 'button', '--name', 'Open', '--drag-to', '10,10'], '--drag-to is <x>,<y> in points, with --at for where the drag starts'],
    [['--at', '10,10', '--drag-to', '10'], '--drag-to is <x>,<y> in points, with --at for where the drag starts'],
  ]) {
    const { code, stderr, steps } = await controlWithDriverAnswer(['tap', ...args], {});
    assert.notEqual(code, 0, args.join(' '));
    assert.equal(stderr.trim(), said);
    assert.deepEqual(steps, [], args.join(' ') + ' should not reach the driver');
  }
});

test('window --drag asks the driver for one drag and prints the frame before and after', async () => {
  const { code, stdout, steps } = await controlWithDriverAnswer(['window', '--drag', '122,0'], { before: [329, 0, 375, 1376], window: [207, 0, 619, 1376] });
  assert.equal(code, 0);
  assert.deepEqual(steps, [{ do: 'window', drag: [122, 0] }]);
  assert.equal(stdout.trim(), 'window 207,0 619 x 1376 points after one drag of the resize handle by 122,0; it was 329,0 375 x 1376');
});

test('window --place asks the driver for the Zoom menu item of that name', async () => {
  const { code, stdout, steps } = await controlWithDriverAnswer(['window', '--place', 'slide-over'], { window: [637, 44, 375, 1312] });
  assert.equal(code, 0);
  assert.deepEqual(steps, [{ do: 'window', place: 'Enter Slide Over' }]);
  assert.equal(stdout.trim(), 'window 637,44 375 x 1312 points after "Enter Slide Over" in the window\'s Zoom menu');
});

test('window --mode asks the driver for the Multitasking & Gestures setting of that name', async () => {
  const { code, stdout, steps } = await controlWithDriverAnswer(['window', '--mode', 'stage-manager'], { window: [207, 0, 619, 1376] });
  assert.equal(code, 0);
  assert.deepEqual(steps, [{ do: 'window', mode: 'stageManager' }]);
  assert.equal(stdout.trim(), 'window 207,0 619 x 1376 points with Multitasking & Gestures set to Stage Manager');
});

test('window refuses a place, a mode or a drag it does not know, and two ways at once, before it asks the driver', async () => {
  for (const [args, said] of [
    [['--place', 'middle'], 'window --place takes one of: left right top bottom fill thirds quarters slide-over exit-slide-over'],
    [['--mode', 'split-view'], 'window --mode takes one of: full-screen windowed stage-manager'],
    [['--drag', '122'], 'window --drag takes <dx>,<dy> in points, such as --drag -120,0'],
    [['--place', 'left', '--min', '340'], 'window takes one of: --min and --max, --drag, --place, --mode'],
  ]) {
    const { code, stderr, steps } = await controlWithDriverAnswer(['window', ...args], { window: [0, 0, 1032, 1376] });
    assert.equal(code, 1, args.join(' '));
    assert.equal(stderr.trim(), said);
    assert.deepEqual(steps, [], args.join(' ') + ' should not reach the driver');
  }
});

test('a file the build writes into a source folder, which git ignores, does not make the app stale', () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'plaintask-verify-mobile-'));
  scratch.push(root);
  const write = (path, mtime) => {
    fs.mkdirSync(dirname(join(root, path)), { recursive: true });
    fs.writeFileSync(join(root, path), '');
    fs.utimesSync(join(root, path), mtime, mtime);
  };
  execFileSync('git', ['init', '--quiet', root]);
  fs.writeFileSync(join(root, '.gitignore'), 'Package.resolved\n/apps/mobile/src-tauri/src/.tauri\n');
  write('apps/mobile/src/main.ts', 1000);
  write('apps/mobile/src-tauri/src/lib.rs', 2000);
  write('apps/mobile/src-tauri/src/Package.resolved', 9000);
  write('apps/mobile/src-tauri/src/.tauri/tauri-api/Package.swift', 9000);
  assert.equal(sourcesChanged(root), 2000 * 1000);

  write('apps/mobile/src-tauri/src/files.rs', 3000);
  assert.equal(sourcesChanged(root), 3000 * 1000, 'a new source file that is not yet committed counts');
});
