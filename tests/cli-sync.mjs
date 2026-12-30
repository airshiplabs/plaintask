import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

export function syncStatusTests({ folder, INBOX, ok, path }) {
  test("sync-status prints the line the app's status file gives", () => {
    const { tasks, home, run, bytes } = folder({ 'Inbox.md': INBOX });
    const statusFile = join(home, 'config', 'plaintask', 'sync-status');
    const NOW = Date.parse('2026-12-10T14:02:00Z'),
      EARLIER = Date.parse('2026-12-10T13:40:00Z');
    const status = (fields) =>
      JSON.stringify({
        v: 1,
        state: 'synced',
        message: '',
        folder: tasks,
        since: EARLIER,
        synced: NOW,
        updated: NOW,
        ...fields,
      });
    const syncStatus = (text) => {
      rmSync(statusFile, { force: true });
      if (text !== null) {
        mkdirSync(join(home, 'config', 'plaintask'), { recursive: true });
        writeFileSync(statusFile, text);
      }
      return run(['--folder', tasks, 'sync-status'], { TZ: 'UTC', PLAINTASK_TEST_NOW: new Date(NOW).toISOString() });
    };
    const before = bytes();
    const lines = [
      ['no status file', null, 'Pro sync is off on this device.'],
      ['off', status({ state: 'off', synced: 0 }), 'Pro sync is off on this device.'],
      ['synced', status({}), 'Synced at 2026-12-10 14:02.'],
      ['syncing', status({ state: 'syncing' }), 'Syncing\u2026'],
      [
        'offline',
        status({ state: 'offline', since: EARLIER }),
        'Offline since 2026-12-10 13:40. Edits sync when this device is back online.',
      ],
      [
        'error',
        status({ state: 'error', message: 'This device was signed out of Pro sync. Sign in again.' }),
        'Sync error: This device was signed out of Pro sync. Sign in again.',
      ],
      ['exactly 120 s old', status({ updated: NOW - 120000 }), 'Synced at 2026-12-10 14:02.'],
      [
        '121 s old',
        status({ synced: EARLIER, updated: NOW - 121000 }),
        'Not syncing: the Plaintask app is not running. Last status at 2026-12-10 14:00: Synced.',
      ],
      [
        '22 minutes old',
        status({ synced: EARLIER, updated: EARLIER }),
        'Not syncing: the Plaintask app is not running. Last status at 2026-12-10 13:40: Synced.',
      ],
      [
        'another folder',
        status({ folder: '/Users/ada/Tasks' }),
        'Pro sync syncs /Users/ada/Tasks, not this task folder.',
      ],
    ];
    for (const [name, text, line] of lines) assert.deepEqual(syncStatus(text), ok(line + '\n'), name);
    const unparsable = syncStatus('{"v":1,"state":');
    assert.equal(unparsable.code, 1, 'an unparsable status file');
    assert.equal(unparsable.out, '');
    assert.match(unparsable.err, /^plaintask: \S/);
    assert.deepEqual(bytes(), before, 'sync-status wrote the task folder');
  });

  test('sync-status keeps the signed-out message after the heartbeat expires', () => {
    const { tasks, home, run } = folder({ 'Inbox.md': INBOX });
    const SIGNED_OUT = 'This device was signed out of Pro sync. Sign in again.';
    const rust = readFileSync(path('../packages/sync-rs/src/sync_store.rs'), 'utf8');
    assert.ok(
      rust.includes('const REVOKED: &str = "' + SIGNED_OUT + '";'),
      'precondition: the app writes another signed-out message',
    );
    const NOW = Date.parse('2026-12-10T14:02:00Z'),
      EARLIER = Date.parse('2026-12-10T13:40:00Z');
    mkdirSync(join(home, 'config', 'plaintask'), { recursive: true });
    const statusFile = join(home, 'config', 'plaintask', 'sync-status');
    const said = (fields) => {
      writeFileSync(
        statusFile,
        JSON.stringify({
          v: 1,
          state: 'error',
          message: SIGNED_OUT,
          folder: tasks,
          since: EARLIER,
          synced: 0,
          updated: EARLIER,
          ...fields,
        }),
      );
      return run(['--folder', tasks, 'sync-status'], { TZ: 'UTC', PLAINTASK_TEST_NOW: new Date(NOW).toISOString() });
    };
    assert.deepEqual(said({}), ok('Sync error: ' + SIGNED_OUT + '\n'), '22 minutes old');
    assert.deepEqual(
      said({ folder: '/Users/ada/Tasks' }),
      ok('Sync error: ' + SIGNED_OUT + '\n'),
      '22 minutes old, for the folder it synced before',
    );
    assert.deepEqual(
      said({ message: 'Your task folder cannot be found.' }),
      ok('Not syncing: the Plaintask app is not running. Last status at 2026-12-10 13:40: Sync error.\n'),
      'another error 22 minutes old',
    );
  });
}
