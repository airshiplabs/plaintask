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
      window.notice = this;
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
      if (JSON.parse(init.body).code !== '012345')
        return new Response(JSON.stringify({ error: 'wrong_code', left: 3 }), { status: 400 });
      return json({ token: 'local', device: 'phone' });
    }
    if (pathname === '/v1/account-key') return json({ sealed });
    if (pathname === '/v1/devices')
      return json({
        devices: [
          { current: true, signedIn: true, id: 'phone' },
          { current: false, signedIn: true, id: 'second' },
        ],
      });
    if (pathname === '/v1/uploads' && window.denied)
      return new Response(JSON.stringify({ error: 'entitlement_off', entitlement: window.denied }), { status: 402 });
    if (pathname === '/v1/uploads') return json({ seq: 1, files: [], more: false, entitlement: window.access });
    return json({});
  };
}

async function signIn(t, size, sealed) {
  const page = await openMobile(t, site, size, {
    inbox,
    before: '(' + network.toString() + ')(' + JSON.stringify(sealed) + ');',
  });
  await tap(page, '[data-open-settings]');
  await tap(page, '[data-sync-step] button');
  return page;
}

async function setup(t, size, sealed) {
  const page = await signIn(t, size, sealed);
  for (const [selector, text] of [
    ['input[type=email]', 'test@example.com'],
    ['#sync-input[inputmode=numeric]', '012345'],
  ]) {
    assert.ok(await page.poll('!!document.querySelector("' + selector + '")'));
    await page.evaluate('document.querySelector("' + selector + '").value = ' + JSON.stringify(text));
    await tap(page, '[data-sync-step] form button');
  }
  return page;
}

test('Sync returns to each invalid field and reads its hint and error until the next edit', async (t) => {
  const words = await recoveryWords(crypto, new Uint8Array(32));
  const page = await signIn(t, IPHONE, await sealAccountKey(crypto, new Uint8Array(32), words));
  async function submit(value) {
    await page.evaluate('document.querySelector("#sync-input").select()');
    if (value) await page.send('Input.insertText', { text: value });
    assert.ok(
      await page.evaluate(
        '!document.querySelector("#sync-input").hasAttribute("aria-invalid") && !document.querySelector("[data-sync-error]").textContent',
      ),
    );
    await page.evaluate('document.querySelector("[data-sync-step] form button").focus()');
    await tap(page, '[data-sync-step] form button');
  }
  async function invalid(value, message) {
    await submit(value);
    assert.ok(await page.evaluate('!document.querySelector("meta[name=viewport]").content.includes("maximum-scale")'));
    assert.equal(await page.poll('document.querySelector("[data-sync-error]").textContent'), message);
    assert.ok(
      await page.evaluate(`document.activeElement.matches('#sync-input[aria-invalid="true"]') &&
      document.activeElement.getAttribute('aria-describedby').split(' ').map(id=>document.getElementById(id)).every(e=>e?.textContent) &&
      document.activeElement.getAttribute('aria-describedby')==='sync-note sync-error'`),
      'the invalid field has focus and both descriptions',
    );
  }
  await invalid('', 'Enter a valid email address.');
  await submit('test@example.com');
  assert.ok(await page.poll('!!document.querySelector("#sync-input[inputmode=numeric]")'));
  await invalid('123', 'Enter the 6-digit code.');
  await invalid('123456', 'This code is wrong. Try again.');
  await submit('012345');
  assert.ok(await page.poll('!!document.querySelector("textarea#sync-input")'));
  await invalid(Array(24).fill('zzz').join(' '), 'Check the spelling and order of the 24 words.');
});

const shortcut =
  'document.dispatchEvent(new KeyboardEvent("keydown", {key:",", metaKey:true, bubbles:true, cancelable:true}))';
const settings = 'document.querySelector("[data-settings-sheet]")';

test('Browse only lists Anytime and Trash and Settings opens independently of the current list', async (t) => {
  const page = await openMobile(t, site, IPHONE, { inbox, trash: '- [ ] Old task\n' });
  await tap(page, '.pt-tab[data-view=browse]');
  assert.deepEqual(
    await page.evaluate('[...document.querySelectorAll("[data-browse] button")].map(b=>b.innerText.trim())'),
    ['Anytime', 'Trash'],
  );
  assert.equal(await page.evaluate('document.querySelectorAll(".pt-tab").length'), 4);
  assert.ok(await page.evaluate(shortcut));
  for (const view of ['Browse', 'Trash', 'Inbox']) {
    if (view === 'Trash') await tap(page, '[data-browse] [data-view=trash]');
    if (view === 'Inbox') await tap(page, '.pt-tab[data-view=inbox]');
    const gear = '[data-head] [data-open-settings][aria-label="Settings"][aria-haspopup="dialog"]';
    await tap(page, gear);
    assert.ok(await page.poll(settings + '.open'));
    assert.deepEqual(
      await page.evaluate(
        '[...document.querySelectorAll("[data-settings-sheet] h2, [data-settings-sheet] section h3")].map(h=>h.textContent)',
      ),
      ['Settings', 'Sync'],
    );
    assert.equal(await page.evaluate('document.querySelectorAll("[data-sync-line]").length'), 1);
    assert.ok(await page.evaluate('!!document.querySelector("section [data-sync-line][role=status]")'));
    await tap(page, '[data-sync-done]');
    assert.ok(await page.poll('document.activeElement.matches("[data-head] [data-open-settings]")'));
    assert.equal(await page.evaluate('document.querySelector("[data-head] h2").textContent'), view);
    assert.equal(await page.evaluate('!!document.querySelector("[data-confirm], .app__sheet.is-open")'), false);
  }
  await tap(page, '.pt-fab');
  assert.ok(await page.poll('!!document.querySelector(".app__sheet.is-open")'));
  await page.evaluate(shortcut);
  assert.equal(await page.evaluate(settings + '.open'), false);
});

test('iPad opens Settings from the sidebar or Command-comma and respects other dialogs', async (t) => {
  const page = await openMobile(t, site, IPAD, { inbox });
  const button = '[data-side] .pt-nav + [data-open-settings]:not([data-view])';
  assert.ok(await page.evaluate('!!document.querySelector("' + button + '")'));
  assert.equal(await page.evaluate(shortcut), false);
  assert.ok(await page.poll(settings + '.open'));
  await tap(page, '[data-sync-done]');
  assert.ok(await page.poll('document.activeElement.matches("' + button + '")'));
  await tap(page, '[data-find-open]');
  assert.ok(await page.poll('document.querySelector("[data-find]").open'));
  await page.evaluate(shortcut);
  assert.equal(await page.evaluate(settings + '.open'), false);
});

test('Escape restores focus to the visible Settings button after rotation', async (t) => {
  const page = await signIn(t, IPHONE, null);
  for (const [width, height, target] of [
    [844, 390, '[data-side] [data-open-settings]'],
    [390, 844, '[data-head] [data-open-settings]'],
  ]) {
    if (width === 390) await tap(page, '[data-open-settings]');
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    assert.ok(await page.poll('document.querySelector("' + target + '")?.getClientRects().length'));
    for (const type of ['keyDown', 'keyUp'])
      await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    assert.ok(await page.poll('!document.querySelector("[data-sync-sheet]").open'));
    assert.ok(await page.poll('document.activeElement.matches("' + target + '")'));
  }
});

test('rotating after Done keeps focus on Settings instead of Find or the page', async (t) => {
  const page = await signIn(t, IPHONE, null);
  for (const [width, height, target] of [
    [844, 390, '[data-side] [data-open-settings]'],
    [390, 844, '[data-head] [data-open-settings]'],
  ]) {
    if (width === 390) await tap(page, '[data-open-settings]');
    await tap(page, '[data-sync-done]');
    assert.ok(await page.poll('document.activeElement.matches("[data-open-settings]")'));
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    assert.ok(
      await page.poll(
        'document.activeElement.matches("' + target + '") && document.activeElement.getClientRects().length',
      ),
    );
  }
});

test('iPhone keeps first-device words through dismissal and starts transfers only after confirmation', async (t) => {
  const page = await setup(t, IPHONE, null);
  const count = 'document.querySelectorAll("[data-sync-step] ol li").length';
  assert.equal(await page.poll(count), 24);
  assert.ok(await page.evaluate('document.activeElement.matches("[data-sync-step] h4")'));
  assert.ok(
    await page.evaluate(
      `[...document.querySelectorAll('[data-sync-step] ol li')].every((li,i)=>li.textContent==='Word '+(i+1)+' of 24, '+JSON.parse(__disk['device.json']).words[i])`,
    ),
  );
  await tap(page, '[data-sync-done]');
  assert.ok((await page.poll(count, (n) => n === 0)) === 0);
  await tap(page, '[data-open-settings]');
  assert.equal(await page.poll(count), 24);
  assert.equal(await page.evaluate('calls.some(c => /socket|uploads|devices/.test(c))'), false);
  await page.evaluate('window.access = {state:"grace", graceEndsAt: Date.now()+86400000}');
  await tap(page, '[data-sync-step] button');
  assert.ok(await page.poll('calls.includes("POST /v1/uploads")'));
  assert.ok(
    await page.poll(
      'document.activeElement.matches("[data-sync-step] h4") && document.activeElement.textContent==="Devices"',
    ),
  );
  const labels = '[...document.querySelectorAll("[data-sync-step] li button")].map(b=>b.getAttribute("aria-label"))';
  assert.deepEqual(await page.poll(labels, (items) => items.length === 2), [
    'Sign out This iPhone',
    'Sign out Unnamed device',
  ]);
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
  assert.ok(await page.evaluate('calls.includes("DELETE /v1/devices/phone")'));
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
  assert.ok(await page.poll(settings + '.open && document.activeElement.id==="sync-title"'));
  await tap(page, '[data-sync-done]');
  assert.ok(await page.poll('document.activeElement.matches("[data-sync-banner]")'));
  await tap(page, '[data-sync-banner]');
  assert.match(await page.evaluate('document.querySelector("[data-sync-access]").textContent'), /^Sync ends on/);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-sync-sheet] a").length'), 0);
  await page.evaluate('window.disconnected=false; window.access={state:"on"}; dispatchEvent(new Event("focus"))');
  assert.ok(
    await page.poll('__disk.status?.state === "synced" && document.querySelector("[data-sync-banner]").hidden'),
  );
  await tap(page, '[data-sync-done]');
  assert.ok(await page.poll('document.activeElement.matches("[data-head] h2")'));
});

test('the sheet and banner show the download window from notices and deletion from HTTP 402', async (t) => {
  const page = await setup(t, IPHONE, null);
  assert.ok(await page.poll('!!document.querySelector("[data-sync-step] ol")'));
  await tap(page, '[data-sync-step] button');
  assert.ok(await page.poll('__disk.status?.state==="synced"'));
  const message = 'document.querySelector("[data-sync-banner]").textContent';
  const detail = 'document.querySelector("[data-sync-access]").textContent';
  await page.evaluate(
    `notice.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({entitlement:{state:'off',purgeAt:Date.now()+86400000}})}))`,
  );
  assert.match(await page.poll(message), /^Sync is off. You can download/);
  assert.equal(await page.evaluate(detail), await page.evaluate(message));
  await page.evaluate('window.denied={state:"deleted"};dispatchEvent(new Event("focus"))');
  const deleted = 'Sync is off. Your local files are still here.';
  assert.equal(await page.poll(message, (text) => text === deleted), deleted);
  assert.equal(await page.evaluate(detail), deleted);
});

test('a second background event during a flush protects the newer edit until its upload finishes', async (t) => {
  const page = await setup(t, IPHONE, null);
  assert.ok(await page.poll('!!document.querySelector("[data-sync-step] ol")'));
  await tap(page, '[data-sync-step] button');
  assert.ok(await page.poll('__disk.status?.state==="synced"'));
  await page.evaluate(`(()=>{
    const invoke=__TAURI_INTERNALS__.invoke, send=window.fetch;
    window.begins=0;
    window.ends=[];
    window.uploads=0;
    __TAURI_INTERNALS__.invoke=async (cmd,args)=>{
      if(cmd==='begin_background_flush')return ++begins;
      if(cmd==='end_background_flush')ends.push([args?.ticket,uploads]);
      return invoke(cmd,args);
    };
    window.fetch=async(url,init)=>{
      if(init.method==='POST' && url.endsWith('/uploads')){
        if(++uploads===1)await new Promise(resolve=>{window.finishUpload=resolve});
      }
      return send(url,init);
    };
    __disk.inbox+='- [ ] First\\n';
    dispatchEvent(new Event('pagehide'));
  })()`);
  assert.ok(await page.poll('!!window.finishUpload'));
  await page.evaluate(`(()=>{
    dispatchEvent(new Event('focus'));
    __disk.inbox+='- [ ] Second\\n';
    dispatchEvent(new Event('plaintask:background'));
    finishUpload();
  })()`);
  assert.ok(await page.poll('ends.length>0'));
  assert.equal(await page.evaluate('begins'), 2);
  assert.ok(await page.poll('ends.some(([ticket,count])=>ticket===2 && count>=2)'));
});

test('a mobile build refuses a non-production Sync origin', () => {
  const result = spawnSync(process.execPath, ['apps/mobile/build.mjs', 'tests/dist/refused-sync'], {
    env: { ...process.env, PLAINTASK_SYNC_ORIGIN: 'https://example.invalid' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /require PLAINTASK_SYNC_ORIGIN/);
});
