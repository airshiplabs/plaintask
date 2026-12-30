import assert from 'node:assert/strict';
import test from 'node:test';
import { launchVerdict } from './inspect-dmg.mjs';

// The launch probe deletes its log files when it settles. A read after that is the ENOENT crash of #55.
const deletedLogs = {
  stdout: () => {
    throw new Error('ENOENT: stdout.txt');
  },
  stderr: () => {
    throw new Error('ENOENT: stderr.txt');
  },
};
const logs = (stdout, stderr = '') => ({ stdout: () => stdout, stderr: () => stderr });

test('launchVerdict: ready, then the exit of open is ignored without reading the deleted logs', () => {
  assert.equal(launchVerdict(false, { type: 'poll', elapsedMs: 50 }, logs('')), null);
  assert.deepEqual(launchVerdict(false, { type: 'poll', elapsedMs: 100 }, logs('ready')), {
    ready: true,
    detail: '"ready" after 100 ms',
  });
  assert.equal(launchVerdict(true, { type: 'exit', code: 0, elapsedMs: 120 }, deletedLogs), null);
  assert.equal(launchVerdict(true, { type: 'poll', elapsedMs: 150 }, deletedLogs), null);
});

test('launchVerdict: an exit before "ready" fails with the exit code and stderr', () => {
  assert.equal(launchVerdict(false, { type: 'poll', elapsedMs: 50 }, logs('')), null);
  assert.deepEqual(launchVerdict(false, { type: 'exit', code: 1, elapsedMs: 80 }, logs('', 'boom')), {
    ready: false,
    detail: 'the app exited (open: 1) before "ready"; stderr: boom',
  });
  assert.equal(launchVerdict(true, { type: 'timeout', limitMs: 15000 }, deletedLogs), null);
});

test('launchVerdict: an exit that follows "ready" between two polls passes', () => {
  assert.deepEqual(launchVerdict(false, { type: 'exit', code: 0, elapsedMs: 80 }, logs('ready')), {
    ready: true,
    detail: '"ready" after 80 ms',
  });
});

test('launchVerdict: a timeout fails with stderr, and the exit after it is ignored', () => {
  assert.equal(launchVerdict(false, { type: 'poll', elapsedMs: 14950 }, logs('')), null);
  assert.deepEqual(launchVerdict(false, { type: 'timeout', limitMs: 15000 }, logs('', 'locked')), {
    ready: false,
    detail: 'no "ready" within 15000 ms; stderr: locked',
  });
  assert.equal(launchVerdict(true, { type: 'exit', code: null, elapsedMs: 15010 }, deletedLogs), null);
});

test('launchVerdict: open that cannot start fails without reading the logs', () => {
  assert.deepEqual(launchVerdict(false, { type: 'error', code: 'ENOENT' }, deletedLogs), {
    ready: false,
    detail: 'open did not start: ENOENT',
  });
  assert.equal(launchVerdict(true, { type: 'error', code: 'ENOENT' }, deletedLogs), null);
});

test('launchVerdict rejects a ready app when Sparkle failed to start', () => {
  const failure = 'plaintask: updates are off: Sparkle initialization failed';
  const output = logs('ready', `starting\n${failure}\n`);
  for (const type of ['poll', 'exit']) {
    assert.deepEqual(launchVerdict(false, { type, elapsedMs: 50 }, output), { ready: false, detail: failure });
  }
});
