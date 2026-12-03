import { test } from 'node:test';
import { openSite } from '../browser.mjs';

test('open a page in the shared Chrome', async t => {
  await openSite(t, 'packages/design-system', 200, 200);
  if (process.argv.includes('--hold')) {
    console.log('chrome up');
    await new Promise(() => {});
  }
});
