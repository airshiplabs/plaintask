// control-app.test.mjs - control-app.mjs. What it refuses is checked everywhere. The end-to-end run needs a build with
// the verification channel in apps/desktop/src-tauri/target (`control-app.mjs build --run <id>`, minutes), and is
// skipped without one: it runs that build headless on this Mac, in a sandbox container of its own, and removes it.
//   node --test .claude/skills/verify-desktop-app/scripts/control-app.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BUNDLE_ID, plistString, VERIFY_CHANNEL_MARK } from '../../release/scripts/artifact.mjs';

const APP = fileURLToPath(new URL('./control-app.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const BUILT = join(ROOT, 'apps/desktop/src-tauri/target/release/bundle/macos/Plaintask.app');
const app = (...args) => spawnSync(process.execPath, [APP, ...args], { encoding: 'utf8' });

const ON_SCREEN = `ObjC.import('AppKit'); ObjC.import('CoreGraphics');
function run([identifier]) {
  const pids = ObjC.unwrap($.NSRunningApplication.runningApplicationsWithBundleIdentifier(identifier)).map(app => app.processIdentifier);
  const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)));
  return JSON.stringify({ front: ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier) ?? null, alphas: windows.filter(w => pids.includes(w.kCGWindowOwnerPID)).map(w => w.kCGWindowAlpha) });
}`;
const onScreen = (identifier) =>
  JSON.parse(spawnSync('osascript', ['-l', 'JavaScript', '-e', ON_SCREEN, identifier], { encoding: 'utf8' }).stdout);

function builtRun() {
  const plist = join(BUILT, 'Contents/Info.plist');
  if (!existsSync(plist)) return null;
  const run = plistString(readFileSync(plist, 'utf8'), 'CFBundleIdentifier')?.match(
    new RegExp('^' + BUNDLE_ID.replaceAll('.', '\\.') + '\\.verify-([A-Za-z0-9-]+)$'),
  )?.[1];
  return run && readFileSync(join(BUILT, 'Contents/MacOS/plaintask')).includes(VERIFY_CHANNEL_MARK) ? run : null;
}

function pageKeyWait(source) {
  const answer = Number(source.match(/const ANSWER_MS = (\d+)/)[1]);
  const chunk = source.slice(source.indexOf('const KEY_WAIT_MS'), source.indexOf('const input ='));
  const made = new Function('ANSWER_MS', chunk + '\nreturn { KEY_WAIT_MS, WAIT_FOR_KEY };')(answer);
  return {
    answer,
    limit: made.KEY_WAIT_MS,
    waitForKey: (document) => new Function('document', made.WAIT_FOR_KEY + '\nreturn waitForKey;')(document),
  };
}

test('an input step does nothing once the driver may have given up on it', async () => {
  const { answer, limit, waitForKey } = pageKeyWait(readFileSync(APP, 'utf8'));
  assert.equal(limit, answer - 1000, 'the page must throw before the driver stops waiting for the answer');
  const document = {
    focused: true,
    hasFocus() {
      return this.focused;
    },
  };
  const wait = waitForKey(document),
    late = /REFUSED the window did not take the keyboard in time/;
  let clicks = 0;
  const click = async (until) => {
    await wait(until);
    clicks += 1;
  };
  await click(Date.now() + 5000);
  assert.equal(clicks, 1, 'a window that has the keyboard should take the click');
  await assert.rejects(
    click(Date.now() - 1),
    late,
    'a step that starts after the deadline must not click, even with the keyboard',
  );
  document.focused = false;
  await assert.rejects(click(Date.now() + 40), late);
  document.focused = true;
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(clicks, 1, 'focus that arrives after the refusal must not run the click');
});

test('a wrong command, flag, run id or target is a usage error', () => {
  for (const args of [
    ['fly'],
    ['click'],
    ['click', '--role', 'button', '--selector', 'li'],
    ['wait', '--name', 'x'],
    ['press'],
    ['menu', 'settings', '--window', 'dock'],
    ['snapshot', '--run', 'a.b'],
    ['snapshot', '--run', 'x'.repeat(31)],
  ]) {
    const result = app(...args);
    assert.equal(result.status, 2, args.join(' ') + ' exited ' + result.status + ': ' + result.stderr);
    assert.match(result.stderr, /control-app\.mjs <command>/);
  }
});

test('a step on a run that is not launched is refused, and names the commands that launch it', () => {
  const result = app('click', '--role', 'button', '--name', 'New task N', '--run', 'never-launched');
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /run "never-launched" is not launched\. Run `build --run never-launched` once, then `launch --run never-launched`\./,
  );
  assert.equal(existsSync(join(ROOT, '.verify/never-launched')), false, 'a refused step left a run folder');
});

test("launch refuses a build that is not this run's build with the channel", () => {
  const result = app('launch', '--run', 'no-such-build');
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /the build in target\/ is .*, not com\.airshiplabs\.plaintask\.verify-no-such-build\. Run `build --run no-such-build` first\./,
  );
  assert.equal(existsSync(join(ROOT, '.verify/no-such-build')), false);
  assert.equal(existsSync(join(homedir(), 'Library/Containers', BUNDLE_ID + '.verify-no-such-build')), false);
});

test(
  "the built app adds a task, keeps the file's attribute and mode, and opens Settings and About",
  {
    skip: builtRun()
      ? false
      : 'no build with the verification channel in target/: run `control-app.mjs build --run <id>`',
  },
  () => {
    const run = builtRun(),
      step = (...args) => app(...args, '--run', run);
    const ok = (...args) => {
      const result = step(...args);
      assert.equal(
        result.status,
        0,
        args.join(' ') + ' exited ' + result.status + ': ' + result.stderr + result.stdout,
      );
      return result.stdout;
    };
    rmSync(join(ROOT, '.verify', run), { recursive: true, force: true });
    try {
      assert.match(ok('launch'), /ready: the main window is showing its page/);
      assert.match(ok('doctor'), /ok {4}the copy is signed with the App Sandbox[\s\S]*\nhealthy/);
      assert.match(ok('doctor'), /ok {4}the app is headless, and macOS lists it as "ApplicationType"="BackgroundOnly"/);
      const file = ok('file', '--path').trim();
      assert.match(
        file,
        new RegExp(
          '/Library/Containers/' +
            BUNDLE_ID.replaceAll('.', '\\.') +
            '\\.verify-' +
            run +
            '/Data/tmp/tasks/Inbox\\.md$',
        ),
      );
      assert.equal(spawnSync('xattr', ['-w', 'com.example.verify', 'kept', file]).status, 0);
      assert.equal(spawnSync('chmod', ['640', file]).status, 0);

      ok('click', '--role', 'button', '--name', 'New task N');
      ok('type', 'Order tiles');
      ok('press', 'Enter');
      ok('wait', '--role', 'checkbox', '--name', 'Complete: Order tiles');
      assert.equal(
        ok('file'),
        '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n- [ ] Order tiles\n',
      );
      assert.equal(spawnSync('xattr', ['-p', 'com.example.verify', file], { encoding: 'utf8' }).stdout, 'kept\n');
      assert.equal(spawnSync('stat', ['-f', '%Lp', file], { encoding: 'utf8' }).stdout, '640\n');

      assert.match(ok('menu', 'settings'), /settings "General" 600 x 600 pt/);
      assert.equal(
        ok('text', '--selector', 'main p', '--nth', '1', '--window', 'settings').split('\n')[0],
        file.replace(/\/Inbox\.md$/, ''),
      );
      ok('click', '--role', 'button', '--name', 'Change…', '--window', 'settings');
      assert.match(
        ok(
          'wait',
          '--text',
          'A verification build does not open the folder panel. Use the checking-desktop-app skill.',
          '--window',
          'settings',
        ),
        /found/,
      );
      ok('click', '--selector', '#sync-tab', '--window', 'settings');
      ok('wait', '--text', 'Off', '--window', 'settings');
      assert.match(ok('windows'), /settings "Pro sync" 600 x 600 pt/);
      const afterPanel = onScreen(BUNDLE_ID + '.verify-' + run);
      assert.ok(
        afterPanel.alphas.length > 0 && afterPanel.alphas.every((alpha) => alpha === 0),
        'Change… opened a window: ' + JSON.stringify(afterPanel),
      );
      assert.match(ok('menu', 'about'), /about "About Plaintask" 300 x 320 pt/);
      ok('click', '--role', 'button', '--name', 'Check for Updates', '--window', 'about');
      assert.match(
        ok(
          'wait',
          '--text',
          'Could not check for updates: A verification build does not open the update window. Use the checking-desktop-app skill.',
          '--window',
          'about',
        ),
        /found/,
      );
      const afterUpdate = onScreen(BUNDLE_ID + '.verify-' + run);
      assert.ok(
        afterUpdate.alphas.length > 0 && afterUpdate.alphas.every((alpha) => alpha === 0),
        'Check for Updates opened a window: ' + JSON.stringify(afterUpdate),
      );
      assert.deepEqual(
        ok('windows').match(/^\w+(?=.*, focused$)/gm),
        ['about'],
        'the window opened last should be the only one with the keyboard',
      );
      ok('click', '--role', 'button', '--name', 'New task N');
      assert.deepEqual(
        ok('windows').match(/^\w+(?=.*, focused$)/gm),
        ['main'],
        'a click should give its window the keyboard and take it from the others',
      );
      ok('press', 'Escape');
      const seen = onScreen(BUNDLE_ID + '.verify-' + run);
      assert.notEqual(seen.front, BUNDLE_ID + '.verify-' + run, 'the app came to the front');
      assert.deepEqual(
        seen.alphas,
        [0, 0, 0],
        'the main, Settings and About windows should be on the screen and fully transparent',
      );
      assert.match(ok('screenshot', 'main'), /main\.png \(\d+ x \d+ px/);
      assert.equal(readFileSync(join(ROOT, '.verify', run, 'evidence/main.png')).readUInt32BE(0), 0x89504e47);

      const missing = step('wait', '--text', 'No such task', '--timeout', '300');
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /text "No such task" did not appear after 300 ms/);
      const unknown = step('click', '--role', 'button', '--name', 'No such button');
      assert.equal(unknown.status, 1);
      assert.match(unknown.stderr, /^nothing visible matches the target$/m);
      assert.equal(step('file', '--trash').status, 3);
      assert.equal(step('screenshot', 'main').status, 1, 'evidence was overwritten');

      const transcript = readFileSync(join(ROOT, '.verify', run, 'evidence/transcript.log'), 'utf8');
      assert.match(transcript, /agent {2}press .* -> pressed Enter/);
      assert.match(transcript, /agent {2}wait .* -> FAILED: text "No such task" did not appear/);
    } finally {
      const cleaned = step('cleanup');
      assert.equal(cleaned.status, 0, cleaned.stderr);
    }
    assert.equal(
      existsSync(join(homedir(), 'Library/Containers', BUNDLE_ID + '.verify-' + run)),
      false,
      'cleanup left the container',
    );
    assert.equal(existsSync(join(ROOT, '.verify', run, 'scratch')), false);
    rmSync(join(ROOT, '.verify', run), { recursive: true, force: true });
  },
);
