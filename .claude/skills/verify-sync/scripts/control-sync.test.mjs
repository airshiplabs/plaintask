// control-sync.test.mjs - control-sync.mjs on a run of its own under .verify/, which it removes: two desktop pages in
// headless Chrome sign in through their Settings windows and sync one task folder through the stand-in server.
//   node --test .claude/skills/verify-sync/scripts/control-sync.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SYNC = fileURLToPath(new URL('./control-sync.mjs', import.meta.url));
const DESKTOP = fileURLToPath(new URL('../../verify-desktop/scripts/control-desktop.mjs', import.meta.url));
const VERIFY = fileURLToPath(new URL('../../../../.verify/', import.meta.url));
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SEED = '# Inbox\n\n- [ ] Buy milk\n- [ ] Call the tiler\n- [x] Water the plants\n';

const ran = (script, args) => {
  const done = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  return { code: done.status, out: done.stdout, err: done.stderr };
};

test(
  'two Macs sign in through Settings, a task typed on one shows on the other, and a Mac signed out from the other says so',
  { skip: !existsSync(CHROME) && 'no Chrome at ' + CHROME, timeout: 240000 },
  (t) => {
    const run = 'test-sync-' + process.pid;
    const sync = (...args) => ran(SYNC, [...args, '--run', run]);
    const mac = (name, ...args) => ran(DESKTOP, [...args, '--run', run + '-' + name]);
    const settings = (name, ...args) => mac(name, ...args, '--window', 'settings');
    const passed = (step, what) => {
      assert.equal(step.code, 0, what + ': ' + step.out + step.err);
      return step.out;
    };
    t.after(() => {
      sync('down');
      for (const dir of [run, run + '-a', run + '-b']) rmSync(join(VERIFY, dir), { recursive: true, force: true });
    });

    passed(sync('up'), 'up');
    assert.equal(sync('up').code, 1, 'a second `up` on the same run did not refuse');
    assert.equal(sync('sign-in', 'c').code, 2);

    assert.match(passed(sync('sign-in', 'a'), 'sign-in a'), /Settings showed 24 recovery words/);
    const differ = sync('same', '--timeout', '300');
    assert.equal(differ.code, 1, 'the folders were the same before Mac B signed in');
    assert.match(differ.err, /Inbox\.md\n {2}Mac A: 68 bytes, sha256 [0-9a-f]{12}\n {2}Mac B: absent/);

    assert.match(passed(sync('sign-in', 'b'), 'sign-in b'), /Settings asks for the recovery key/);
    assert.match(passed(sync('same'), 'same'), /both Macs hold the same 1 synced file\(s\)/);
    assert.equal(mac('b', 'file').out, SEED);

    passed(mac('a', 'press', 'n'), 'press n');
    passed(mac('a', 'type', 'Order floor tiles'), 'type');
    passed(mac('a', 'press', 'Enter'), 'press Enter');
    passed(
      mac('b', 'wait', '--selector', 'li[data-row$=":Order floor tiles"]', '--timeout', '30000'),
      'the task typed on Mac A did not show on Mac B',
    );
    assert.equal(mac('b', 'file').out, SEED + '- [ ] Order floor tiles\n');
    assert.match(mac('b', 'snapshot').out, /^sync: signed in as device dev_[0-9a-f]+; status synced; /m);

    const held = passed(sync('server', 'dump'), 'dump');
    assert.equal(JSON.parse(held).accounts[0].files.length, 1);
    for (const plain of ['tiles', 'milk', 'Inbox'])
      assert.ok(!held.includes(plain), 'the server holds "' + plain + '" in plain text');

    passed(settings('a', 'reload'), 'reload a settings');
    passed(settings('a', 'wait', '--selector', '[data-macs] li', '--nth', '2'), 'Settings on Mac A lists two Macs');
    assert.deepEqual(
      settings('a', 'text', '--selector', '[data-macs] .settings__mac-name').out.trim().split('\n').sort(),
      ['Mac A', 'Mac B'],
    );
    const listed = settings('a', 'text', '--selector', '[data-macs] li').out.trim().split('\n');
    passed(
      settings(
        'a',
        'click',
        '--role',
        'button',
        '--name',
        'Sign out',
        '--nth',
        String(listed.findIndex((line) => line.startsWith('Mac B')) + 1),
      ),
      'sign Mac B out',
    );
    passed(
      mac(
        'b',
        'wait',
        '--text',
        'Sync error: This device was signed out of Pro sync. Sign in again.',
        '--timeout',
        '30000',
      ),
      'Mac B did not say it was signed out',
    );
    assert.match(
      mac('b', 'snapshot').out,
      /^sync: not signed in; status error "This device was signed out of Pro sync\. Sign in again\."/m,
    );
    assert.equal(mac('b', 'file').out, SEED + '- [ ] Order floor tiles\n', 'signing out changed the task file');

    const transcript = readFileSync(join(VERIFY, run + '-b', 'evidence', 'transcript.log'), 'utf8');
    assert.match(transcript, /page {3}sync_write Inbox\.md 68 bytes -> null/);
    assert.match(transcript, /settings write_sync_record device\.json \d+ bytes -> null/);
    assert.ok(!/pt1\.cus_/.test(transcript), 'the transcript holds a token');
    assert.match(passed(sync('server', 'log'), 'log'), /DELETE \/v1\/devices\/dev_[0-9a-f]+ dev_[0-9a-f]+ -> 204/);
    assert.match(passed(sync('down'), 'down'), /stopped the sync server/);
  },
);
