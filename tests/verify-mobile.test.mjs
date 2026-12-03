import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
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
const scratch = [RUN_DIR];
const answered = new Set();

before(() => {
  fs.mkdirSync(STEPS, { recursive: true });
  fs.mkdirSync(dirname(TRANSCRIPT), { recursive: true });
  fs.writeFileSync(join(RUN_DIR, 'scratch/run.json'), JSON.stringify({ run: RUN, driverPid: process.pid }));
});
after(() => { for (const path of scratch) fs.rmSync(path, { recursive: true, force: true }); });

function controlWithDriverAnswer(args, answer) {
  return new Promise(resolve => {
    const helper = execFile(process.execPath, [HELPER, ...args, '--run', RUN], (error, stdout, stderr) => {
      clearInterval(driver);
      resolve({ code: helper.exitCode, stdout, stderr });
    });
    const driver = setInterval(() => {
      for (const name of fs.readdirSync(STEPS)) {
        const asked = name.match(/^(\d+)\.json$/);
        if (!asked || answered.has(asked[1])) continue;
        answered.add(asked[1]);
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

test('a file the build writes into a source folder, which git ignores, does not make the app stale', () => {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'plaintask-verify-mobile-'));
  scratch.push(root);
  const write = (path, mtime) => {
    fs.mkdirSync(dirname(join(root, path)), { recursive: true });
    fs.writeFileSync(join(root, path), '');
    fs.utimesSync(join(root, path), mtime, mtime);
  };
  execFileSync('git', ['init', '--quiet', root]);
  fs.writeFileSync(join(root, '.gitignore'), 'Package.resolved\n/apps/mobile/src-tauri/plugins/folder/.tauri\n');
  write('apps/mobile/src/main.ts', 1000);
  write('apps/mobile/src-tauri/plugins/folder/ios/Package.swift', 2000);
  write('apps/mobile/src-tauri/plugins/folder/ios/Package.resolved', 9000);
  write('apps/mobile/src-tauri/plugins/folder/.tauri/tauri-api/Package.swift', 9000);
  assert.equal(sourcesChanged(root), 2000 * 1000);

  write('apps/mobile/src-tauri/plugins/folder/ios/Sources/New.swift', 3000);
  assert.equal(sourcesChanged(root), 3000 * 1000, 'a new source file that is not yet committed counts');
});
