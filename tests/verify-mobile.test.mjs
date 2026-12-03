import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sourcesChanged } from '../.claude/skills/verify-mobile/scripts/control-mobile.mjs';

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
        fs.writeFileSync(join(STEPS, asked[1] + '.out.json'), JSON.stringify(answer));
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
  assert.deepEqual([back.code, back.stdout.trim()], [0, 'the app is in front again; window 0,0 402 x 874 points']);
  const transcript = fs.readFileSync(TRANSCRIPT, 'utf8');
  assert.match(transcript, /  agent  background -> pressed Home: the app is off the screen and still running\n/);
  assert.match(transcript, /  agent  foreground -> the app is in front again; window 0,0 402 x 874 points\n/);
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
