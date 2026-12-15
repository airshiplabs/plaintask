import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { openSite } from '../browser.mjs';

const mode = process.argv[2];
if (mode === '--cleanup-fail') {
  globalThis.WebSocket = class extends WebSocket {
    send(data) {
      const message = JSON.parse(data);
      if (message.method !== 'Target.disposeBrowserContext') return super.send(data);
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ id: message.id, error: { message: 'simulated context cleanup failure' } }) }));
    }
  };
}

test('open a page in the shared Chrome', async t => {
  await openSite(t, 'packages/design-system', 200, 200);
  if (!mode) return;
  console.log('children ' + execFileSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' }).trim().split('\n').join(' '));
  if (mode === '--hold') await new Promise(() => {});
  if (mode === '--fail') assert.fail('the test fails on purpose');
  if (mode === '--exit') process.exit(1);
});
