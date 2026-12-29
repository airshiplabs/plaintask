import assert from 'node:assert/strict';
import { test } from 'node:test';
import { js, openApp, openSettings } from './harness.mjs';
import {
  DEVICE,
  DRAWN,
  MACS,
  RECORD,
  SIGN_IN,
  SYNC,
  SYNC_ROUTES,
  SYNC_SAID,
  SYNC_VALUE,
  fill,
  refusal,
  syncButton,
} from './selectors.mjs';

const SIDEBAR_SYNC =
  '(e => e && [e.getAttribute("role"), e.textContent])(document.querySelector("[data-sync-status]"))';

const syncStatus = (state, message = '') =>
  `({ v: 1, state: ${js(state)}, message: ${js(message)}, folder: '/Users/test/Tasks', since: Date.now(), synced: Date.now(), updated: Date.now() })`;

const SIGNED_OUT = 'This Mac was signed out of Pro sync. Sign in again in Settings.';

test('the sidebar foot and Settings show the sync status line', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(`window.__emit('sync-status', ${syncStatus('syncing')})`);
  assert.deepEqual(await page.poll(SIDEBAR_SYNC, (line) => line?.[1] === 'Syncing…'), ['status', 'Syncing…']);
  await page.evaluate(`window.__emit('sync-status', ${syncStatus('error', SIGNED_OUT)})`);
  assert.deepEqual(await page.poll(SIDEBAR_SYNC, (line) => line?.[1] !== 'Syncing…'), [
    'status',
    'Sync error: ' + SIGNED_OUT,
  ]);

  const status = JSON.stringify({
    v: 1,
    state: 'error',
    message: SIGNED_OUT,
    folder: '/Users/test/Tasks',
    since: Date.now(),
    synced: 0,
    updated: Date.now(),
  });
  const settings = await openSettings(t, {
    sync: { records: { 'device.json': DEVICE }, status, answers: { 'GET /v1/devices': MACS } },
  });
  assert.equal(
    await settings.poll(SYNC_VALUE, (value) => value?.startsWith('Sync error')),
    'Sync error: ' + SIGNED_OUT,
    "Settings did not show the status file's line at open",
  );
  await settings.evaluate(`window.__emit('sync-status', ${syncStatus('syncing')})`);
  assert.equal(
    await settings.poll(SYNC_VALUE, (value) => value === 'Syncing…'),
    'Syncing…',
    'Settings missed the sync-status event',
  );
});

test('Settings says each sign-in refusal in plain words', { timeout: 120000 }, async (t) => {
  const cases = [
    [
      'no customer',
      { 'POST /v1/sign-in-code': refusal(404, 'no_customer') },
      'no_customer',
      (said) =>
        assert.equal(
          said,
          'No Plaintask Pro subscription uses this email. Use the email you paid with. If you paid in the last few minutes, try again in a minute.',
        ),
    ],
    [
      'too many codes',
      { 'POST /v1/sign-in-code': refusal(429, 'too_many', { retryAfter: 1800 }) },
      'too_many',
      (said) => assert.match(said, /minute/),
    ],
    [
      'email failed',
      { 'POST /v1/sign-in-code': refusal(502, 'email_failed') },
      'email_failed',
      (said) => assert.match(said, /try again in a few minutes/i),
    ],
    [
      'Stripe unavailable',
      { 'POST /v1/sign-in-code': refusal(503, 'stripe_unavailable') },
      'stripe_unavailable',
      (said) => assert.match(said, /try again in a few minutes/i),
    ],
    [
      'a wrong code',
      { 'POST /v1/sign-in': refusal(401, 'wrong_code', { left: 3 }) },
      'wrong_code',
      (said) => assert.match(said, /\b3\b/),
    ],
    [
      'too many code checks',
      { 'POST /v1/sign-in': refusal(429, 'too_many', { retryAfter: 1800 }) },
      'too_many',
      (said) => assert.match(said, /minute/),
    ],
    [
      'try again',
      { 'POST /v1/sign-in': refusal(503, 'try_again') },
      'try_again',
      (said) => assert.match(said, /new code/i),
    ],
  ];
  for (const [name, answers, code, check] of cases) {
    const page = await openSettings(t, {
      sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': refusal(404, 'none'), ...answers } },
    });
    assert.equal(
      await page.poll(SYNC_VALUE, (value) => value === 'Off'),
      'Off',
      'precondition: Settings did not show Pro sync as Off',
    );
    await page.evaluate(syncButton('Sign in…'));
    assert.ok(
      await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`),
      name + ': Sign in… did not ask for the email',
    );
    await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
    if (answers['POST /v1/sign-in']) {
      assert.ok(
        await page.poll(`document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`),
        name + ': Send code did not ask for the code',
      );
      await page.evaluate(fill('input[autocomplete="one-time-code"]', '123456'));
    }
    const said = await page.poll(SYNC_SAID, (text) => text !== '');
    assert.notEqual(said, '', name + ': Settings said nothing');
    check(said);
    assert.equal(said.includes(code), false, name + ': Settings showed the code ' + code);
    assert.equal(/[{}]|The server refused|123456/.test(said), false, name + ': Settings showed a raw answer: ' + said);
  }

  const noAt = await openSettings(t, { sync: { answers: SIGN_IN } });
  assert.equal(
    await noAt.poll(SYNC_VALUE, (value) => value === 'Off'),
    'Off',
    'precondition: Settings did not show Pro sync as Off',
  );
  await noAt.evaluate(syncButton('Sign in…'));
  assert.ok(
    await noAt.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`),
    'Sign in… did not ask for the email',
  );
  await noAt.evaluate(
    `(() => { const field = document.querySelector('${SYNC} input[type="email"]'); field.type = 'text'; field.value = 'ada.example.com'; field.dispatchEvent(new Event('input', { bubbles: true })); field.form.requestSubmit(); })()`,
  );
  const said = await noAt.poll(SYNC_SAID, (text) => text !== '');
  assert.notEqual(said, '', 'an email with no @ got no answer');
  assert.equal(said.includes('bad_email'), false, said);
  assert.deepEqual(await noAt.evaluate(SYNC_ROUTES), [], 'an email with no @ was sent');
});

test(
  'Settings keeps the code form and sends nothing for a sign-in code that is not 6 digits',
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t, {
      sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': refusal(404, 'none') } },
    });
    assert.equal(
      await page.poll(SYNC_VALUE, (value) => value === 'Off'),
      'Off',
      'precondition: Settings did not show Pro sync as Off',
    );
    await page.evaluate(syncButton('Sign in…'));
    assert.ok(
      await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`),
      'Sign in… did not ask for the email',
    );
    await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
    const CODE_FIELD = `document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`;
    assert.ok(await page.poll(CODE_FIELD), 'Send code did not ask for the sign-in code');
    for (const typo of ['12345', '12a456']) {
      await page.evaluate(`document.querySelector('${SYNC} [data-status]').textContent = ''`);
      await page.evaluate(fill('input[autocomplete="one-time-code"]', typo));
      const said = await page.poll(SYNC_SAID, (text) => text !== '');
      assert.match(said, /6 digits/, typo + ': Settings did not say a sign-in code has 6 digits');
      assert.doesNotMatch(said, /expired|new code/i, typo + ': Settings sent the person back for a new code');
      assert.equal(await page.evaluate(CODE_FIELD), true, typo + ': Settings left the code form');
    }
    assert.deepEqual(
      await page.evaluate(SYNC_ROUTES),
      ['POST /v1/sign-in-code'],
      'a code that is not 6 digits was sent',
    );
  },
);

const MAC_LIST = `[...document.querySelectorAll('${SYNC} [data-macs] li')].map(li => [li.textContent, li.querySelector('.pt-btn')?.textContent ?? null])`;

const signOutMac = (index) =>
  `document.querySelectorAll('${SYNC} [data-macs] li')[${index}].querySelector('.pt-btn').click()`;

const SIGN_OUT_STEPS =
  'window.__sync.order.filter(step => step.startsWith("DELETE") || step === "sign_out_sync" || step === "emit sync-account")';

test('Settings lists each Mac and signs one out', { timeout: 120000 }, async (t) => {
  const answers = {
    'GET /v1/devices': MACS,
    'DELETE /v1/devices/dev-a': { status: 204 },
    'DELETE /v1/devices/dev-b': { status: 204 },
  };
  const page = await openSettings(t, { sync: { records: { 'device.json': DEVICE }, answers } });
  const macs = await page.poll(MAC_LIST, (list) => list.length === 3);
  assert.equal(macs.length, 3, 'Settings did not list the three Macs');
  assert.deepEqual(
    macs.map(([text, button]) => [
      ["Ada's MacBook Air", 'Studio iMac', 'Old Mac mini'].find((name) => text.includes(name)) ?? text,
      button,
    ]),
    [
      ["Ada's MacBook Air", 'Sign out'],
      ['Studio iMac', 'Sign out'],
      ['Old Mac mini', null],
    ],
  );

  await page.evaluate(signOutMac(1));
  assert.deepEqual(await page.poll(SIGN_OUT_STEPS, (steps) => steps.length > 0), ['DELETE /v1/devices/dev-b']);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(
    await page.evaluate(SIGN_OUT_STEPS),
    ['DELETE /v1/devices/dev-b'],
    "signing out another Mac touched this Mac's records",
  );
  assert.notEqual(await page.evaluate(RECORD('device.json')), null);

  await page.evaluate(signOutMac(0));
  assert.deepEqual(await page.poll(SIGN_OUT_STEPS, (steps) => steps.length === 4), [
    'DELETE /v1/devices/dev-b',
    'DELETE /v1/devices/dev-a',
    'sign_out_sync',
    'emit sync-account',
  ]);
  assert.equal(await page.poll(SYNC_VALUE, (value) => value === 'Off'), 'Off');

  const offline = await openSettings(t, {
    sync: { records: { 'device.json': DEVICE }, answers: { ...answers, 'DELETE /v1/devices/dev-a': 'offline' } },
  });
  assert.equal(
    (await offline.poll(MAC_LIST, (list) => list.length === 3)).length,
    3,
    'precondition: the Macs did not show',
  );
  await offline.evaluate(signOutMac(0));
  assert.deepEqual(
    await offline.poll(SIGN_OUT_STEPS, (steps) => steps.length === 3),
    ['DELETE /v1/devices/dev-a', 'sign_out_sync', 'emit sync-account'],
    'with no network, this Mac did not sign out',
  );
  assert.equal(
    await offline.poll(SYNC_SAID, (text) => text !== ''),
    'This Mac stays in the Mac list until another Mac signs it out.',
  );
});
