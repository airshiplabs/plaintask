import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { buildPage, IPAD, IPHONE, openMobile, tap } from './mobile-page.mjs';
import { recoveryWords, sealAccountKey } from '../packages/core/src/sync-crypto.ts';

const site = buildPage('mobile', 'mobile-sync');
const inbox = '- [ ] Local task\n';
function network(sealed) {
  window.calls = [];
  window.WebSocket = class extends EventTarget {
    constructor() {
      super();
      window.calls.push('socket');
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    close() {}
  };
  window.fetch = async (url, init) => {
    const { origin, pathname } = new URL(url);
    if (origin !== 'https://sync.plaintask.io') throw new Error('Unexpected origin');
    window.calls.push(init.method + ' ' + pathname);
    if (window.disconnected) throw new TypeError('Network unavailable');
    const json = (value) => new Response(JSON.stringify(value));
    if (pathname === '/v1/sign-in') {
      if (JSON.parse(init.body).code !== '012345') return new Response('{}', { status: 400 });
      return json({ token: 'local', device: 'phone' });
    }
    if (pathname === '/v1/account-key') return json({ sealed });
    if (pathname === '/v1/devices') return json({ devices: [{ current: true, signedIn: true, id: 'phone' }] });
    if (pathname === '/v1/uploads') return json({ seq: 1, files: [], more: false, entitlement: window.access });
    return json({});
  };
}

async function setup(t, size, sealed) {
  const page = await openMobile(t, site, size, {
    inbox,
    before: '(' + network.toString() + ')(' + JSON.stringify(sealed) + ');',
  });
  if (size === IPHONE) await tap(page, '.pt-tab[data-view="browse"]');
  await tap(page, '.mobile-sync-entry');
  await tap(page, '[data-sync-step] button');
  for (const [selector, text] of [
    ['input[type=email]', 'test@example.com'],
    ['input[inputmode=numeric]', '012345'],
  ]) {
    assert.ok(await page.poll('!!document.querySelector("' + selector + '")'));
    await page.evaluate('document.querySelector("' + selector + '").value = ' + JSON.stringify(text));
    await tap(page, '[data-sync-step] form button');
  }
  return page;
}

test('iPhone keeps first-device words through dismissal and starts transfers only after confirmation', async (t) => {
  const page = await setup(t, IPHONE, null);
  const count = 'document.querySelectorAll("[data-sync-step] ol li").length';
  assert.equal(await page.poll(count), 24);
  await tap(page, '[data-sync-done]');
  assert.ok((await page.poll(count, (n) => n === 0)) === 0);
  await tap(page, '.mobile-sync-entry');
  assert.equal(await page.poll(count), 24);
  assert.equal(await page.evaluate('calls.some(c => /socket|uploads|devices/.test(c))'), false);
  await page.evaluate('window.access = {state:"grace", graceEndsAt: Date.now()+86400000}');
  await tap(page, '[data-sync-step] button');
  assert.ok(await page.poll('calls.includes("POST /v1/uploads")'));
  assert.ok(await page.evaluate('!("words" in JSON.parse(__disk["device.json"]))'));
  assert.match(await page.poll('document.querySelector("[data-sync-banner]").textContent'), /^Sync ends on /);
  assert.equal(await page.evaluate('__disk.inbox'), inbox);
});

test('iPad accepts multiline recovery, asks before sharing local tasks and leaves them alone on cancel', async (t) => {
  const words = await recoveryWords(crypto, new Uint8Array(32));
  const page = await setup(t, IPAD, await sealAccountKey(crypto, new Uint8Array(32), words));
  const field = 'document.querySelector("[data-sync-step] textarea")';
  assert.ok(await page.poll('!!' + field));
  assert.deepEqual(
    await page.evaluate(
      '["autocomplete","autocorrect","autocapitalize","spellcheck"].map(k=>' + field + '.getAttribute(k))',
    ),
    ['off', 'off', 'none', 'false'],
  );
  const paste = (text) =>
    page.evaluate(
      '(' + field + '.value = ' + JSON.stringify(text) + ', ' + field + '.dispatchEvent(new Event("input")))',
    );
  await paste(words.join(' ') + ' extra');
  assert.ok(await page.evaluate('document.querySelector("[data-sync-step] form button").disabled'));
  await paste(words.join('  \n\t'));
  await tap(page, '[data-sync-step] form button');
  assert.ok(await page.poll('document.querySelector("[data-sync-step]").innerText.includes("Start syncing")'));
  await tap(page, '[data-sync-step] button:last-child');
  assert.equal(await page.evaluate('__disk.inbox'), inbox);
  assert.equal(await page.evaluate('!!__disk["device.json"] || calls.includes("socket")'), false);
});

test('joining an account starts transfers only after approval and reports connectivity separately from service errors', async (t) => {
  const words = await recoveryWords(crypto, new Uint8Array(32));
  const page = await setup(t, IPHONE, await sealAccountKey(crypto, new Uint8Array(32), words));
  assert.ok(await page.poll('!!document.querySelector("[data-sync-step] textarea")'));
  await page.evaluate(
    '(() => { const input = document.querySelector("[data-sync-step] textarea"); input.value = ' +
      JSON.stringify(words.join(' ')) +
      '; input.dispatchEvent(new Event("input")); })()',
  );
  await tap(page, '[data-sync-step] form button');
  assert.ok(await page.poll('document.querySelector("[data-sync-step]").innerText.includes("Start syncing")'));
  assert.equal(await page.evaluate('calls.includes("socket")'), false);
  await page.evaluate('window.access = {state:"grace", graceEndsAt:Date.now()+86400000}');
  await tap(page, '[data-sync-step] .pt-btn--primary');
  assert.ok(await page.poll('__disk.status?.state === "synced"'));
  await tap(page, '[data-sync-done]');
  await tap(page, '.pt-tab[data-view="inbox"]');
  await page.evaluate(
    'window.disconnected=true; Object.defineProperty(navigator,"onLine",{configurable:true,value:false}); dispatchEvent(new Event("focus"))',
  );
  const message = 'document.querySelector("[data-sync-banner]").textContent';
  assert.ok(await page.poll(message, (text) => text.startsWith('Offline.')));
  await page.evaluate('Object.defineProperty(navigator,"onLine",{value:true}); dispatchEvent(new Event("online"))');
  assert.ok(await page.poll(message, (text) => text.startsWith('We couldn’t reach Sync.')));
  await tap(page, '[data-sync-banner]');
  assert.match(await page.evaluate('document.querySelector("[data-sync-access]").textContent'), /^Sync ends on/);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-sync-sheet] a").length'), 0);
  await page.evaluate('window.disconnected=false; window.access={state:"on"}; dispatchEvent(new Event("focus"))');
  assert.ok(
    await page.poll('__disk.status?.state === "synced" && document.querySelector("[data-sync-banner]").hidden'),
  );
});

test('a mobile build refuses a non-production Sync origin', () => {
  const result = spawnSync(process.execPath, ['apps/mobile/build.mjs', 'tests/dist/refused-sync'], {
    env: { ...process.env, PLAINTASK_SYNC_ORIGIN: 'https://example.invalid' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /require PLAINTASK_SYNC_ORIGIN/);
});
