import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, js, openApp, openSettings } from './harness.mjs';
import {
  ACCOUNT_KEY,
  SEALED,
  RECOVERY_WORDS,
  openSync,
  signInTo,
  DEVICE,
  EDITING,
  MACS,
  RECORD,
  RENAME,
  SIGN_IN,
  SYNC,
  SYNC_ROUTES,
  SYNC_SAID,
  SYNC_VALUE,
  TOKEN,
  fill,
  press,
  refusal,
  renameTo,
  syncButton,
} from './selectors.mjs';

const INBOX_ID = 'MK3nG8dQm6ZikRFFxJgpOJgfcn6Wp9fdmqblxi7lQyI';

const INBOX_BOX = 'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgD-Bu_-iUVawrzksDyVxhZBkjQ6WrJdVYYWqNoQILp8RHWXwT-8RCo';

const INBOX_BOX_2 =
  'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgD-Bu_-iUVawrzksDyVxhZBkjQ6WrJegv9GfkGMx3IKO9UnOwadcGGVfY6phD2KLdkExBmvCsEBQ';

const SHOWN_WORDS = `(document.querySelector('${SYNC} [data-words]')?.innerText ?? '').match(/[a-z]+/g) ?? []`;

const wordsOf = (record) => {
  const words = JSON.parse(record).words;
  return words === undefined ? undefined : Array.isArray(words) ? words : words.split(/\s+/);
};

test(
  'Settings signs this Mac in to Pro sync with the email, the code and the 24 words',
  { timeout: 120000 },
  async (t) => {
    const first = await openSync(t, {
      sync: {
        answers: {
          ...SIGN_IN,
          'GET /v1/account-key': refusal(404, 'none'),
          'PUT /v1/account-key': { status: 201, hold: true },
        },
      },
    });
    await signInTo(first);
    assert.equal(
      await first.poll('window.__sync.held'),
      'PUT /v1/account-key',
      'the first Mac did not store a sealed account key',
    );
    const asked = await first.evaluate('window.__sync.requests');
    assert.deepEqual(
      asked.filter((r) => r.route.startsWith('POST')).map((r) => [r.route, r.body]),
      [
        ['POST /v1/sign-in-code', { email: 'ada@example.com' }],
        ['POST /v1/sign-in', { email: 'ada@example.com', code: '123456' }],
      ],
    );
    assert.equal(asked.find((r) => r.route === 'PUT /v1/account-key').auth, 'Bearer ' + TOKEN);
    assert.deepEqual(await first.evaluate(SHOWN_WORDS), [], 'the words showed before the server stored the key');
    assert.equal(
      await first.evaluate(RECORD('device.json')),
      null,
      'device.json was written before the server stored the key',
    );
    await first.evaluate('window.__sync.release()');
    const shown = await first.poll(SHOWN_WORDS, (words) => words.length === 24);
    assert.equal(shown.length, 24, 'the 24 words did not show once the key was stored');
    const kept = await first.evaluate(RECORD('device.json'));
    assert.ok(kept, 'device.json was not written');
    assert.deepEqual(wordsOf(kept), shown, 'device.json does not hold the words until the tick');
    assert.deepEqual(
      [JSON.parse(kept).token, JSON.parse(kept).device, JSON.parse(kept).folder],
      [TOKEN, 'dev-a', '/Users/test/Tasks'],
    );
    assert.deepEqual(
      await first.evaluate('window.__sync.emitted'),
      [],
      'the main window was told to sync before the words were written down',
    );

    const reopened = await openSettings(t, {
      sync: { records: { 'device.json': kept }, answers: { 'GET /v1/devices': MACS } },
    });
    assert.deepEqual(
      await reopened.poll(SHOWN_WORDS, (words) => words.length === 24),
      shown,
      'a window closed before the tick did not show the words again',
    );
    assert.equal(await reopened.evaluate('document.title'), 'Pro sync');
    await reopened.evaluate(`document.querySelector('${SYNC} input[type="checkbox"]').click()`);
    const ticked = await reopened.poll(
      RECORD('device.json'),
      (record) => record !== null && wordsOf(record) === undefined,
    );
    assert.equal(wordsOf(ticked), undefined, 'the tick did not drop the words from device.json');
    assert.equal(JSON.parse(ticked).accountKey, JSON.parse(kept).accountKey);
    assert.deepEqual(
      await reopened.poll('window.__sync.order.filter(step => !step.includes(" /v1/"))', (order) =>
        order.includes('emit sync-account'),
      ),
      ['write device.json', 'emit sync-account'],
    );
    assert.deepEqual(
      await reopened.poll(SHOWN_WORDS, (words) => words.length === 0),
      [],
      'the words stayed on screen after the tick',
    );

    const second = await openSync(t, {
      sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': { status: 200, body: { sealed: SEALED } } } },
    });
    await signInTo(second);
    assert.ok(
      await second.poll(`document.querySelector('${SYNC} textarea') !== null`),
      'the second Mac did not ask for the 24 words',
    );
    assert.deepEqual(await second.evaluate(SHOWN_WORDS), [], 'the second Mac showed words of its own');
    assert.equal(
      await second.evaluate('window.__sync.requests.some(r => r.route === "PUT /v1/account-key")'),
      false,
      'the second Mac stored a key over the first',
    );
    const wrong = [
      [
        RECOVERY_WORDS.replace('sausage worth useful', 'sausage plaintask useful'),
        'Check the spelling and order of the 24 words.',
      ],
      [Array(24).fill('abandon').join(' '), 'Check the spelling and order of the 24 words.'],
      [
        Array(23).fill('zoo').join(' ') + ' vote',
        "This recovery key doesn't match this account. Check the email and try again.",
      ],
    ];
    for (const [words, said] of wrong) {
      await second.evaluate(`document.querySelector('${SYNC} [data-status]').textContent = ''`);
      await second.evaluate(fill('textarea', words));
      assert.equal(await second.poll(SYNC_SAID, (text) => text !== ''), said, words);
      assert.equal(await second.evaluate(RECORD('device.json')), null, 'wrong words wrote device.json: ' + words);
    }
    await second.evaluate(fill('textarea', RECOVERY_WORDS));
    assert.ok(await second.poll('!!document.querySelector("[data-start]")'));
    assert.equal(await second.evaluate(RECORD('device.json')), null);
    assert.deepEqual(await second.evaluate('window.__sync.emitted'), []);
    await second.evaluate(syncButton('Start syncing'));
    const opened = await second.poll(RECORD('device.json'));
    assert.ok(opened, 'the right words did not write device.json');
    assert.equal(JSON.parse(opened).accountKey, ACCOUNT_KEY, 'the words did not open the sealed account key');
    assert.equal(wordsOf(opened), undefined, 'the second Mac kept words it was given');
    assert.deepEqual(await second.poll('window.__sync.emitted', (emitted) => emitted.length > 0), ['sync-account']);

    const racing = await openSync(t, {
      sync: {
        answers: {
          ...SIGN_IN,
          'GET /v1/account-key': [refusal(404, 'none'), { status: 200, body: { sealed: SEALED } }],
          'PUT /v1/account-key': refusal(409, 'taken'),
        },
      },
    });
    await signInTo(racing);
    assert.ok(
      await racing.poll(`document.querySelector('${SYNC} textarea') !== null`),
      "a Mac that lost the race for the key did not ask for the first Mac's words",
    );
    assert.deepEqual(await racing.evaluate(SHOWN_WORDS), [], 'a Mac that lost the race showed its own words');
    await racing.evaluate(fill('textarea', RECOVERY_WORDS));
    assert.ok(await racing.poll('!!document.querySelector("[data-start]")'));
    await racing.evaluate("window.__sync.holdCommand='write_sync_record'");
    await racing.evaluate(syncButton('Start syncing'));
    assert.ok(await racing.poll('!!window.__settings.resume'));
    await racing.evaluate('document.querySelector("#agents-tab").click(); window.__settings.resume()');
    assert.deepEqual(await racing.poll('window.__sync.emitted', (v) => v.length), ['sync-account']);
    assert.equal(JSON.parse((await racing.poll(RECORD('device.json'))) ?? '{}').accountKey, ACCOUNT_KEY);

    const none = await openSync(t, { folder: null, pick: '/Users/test/Picked', sync: { answers: SIGN_IN } });
    assert.equal(
      await none.poll(SYNC_VALUE, (value) => value === 'Off'),
      'Off',
      'precondition: Settings did not show Pro sync as Off',
    );
    assert.match(
      await none.evaluate('document.querySelector("#sync").innerText'),
      /Choose a task folder to use Pro sync/,
    );
    await none.evaluate(syncButton('Choose task folder…'));
    assert.ok(await none.poll('document.querySelector("#sync button")?.textContent==="Sign in…"'));
    assert.equal(await none.evaluate('document.activeElement.textContent'), 'Sign in…');
    assert.deepEqual(await none.evaluate(SYNC_ROUTES), []);
  },
);

test(
  'a sync write re-reads the window, and one during a rename re-reads when the rename ends',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      sync: {
        records: { 'device.json': DEVICE },
        answers: {
          'GET /v1/uploads?after=0': {
            status: 200,
            body: { seq: 1, files: [{ id: INBOX_ID, version: 1, device: 'dev-b', box: INBOX_BOX }], more: false },
          },
          'GET /v1/uploads?after=1': { status: 200, body: { seq: 1, files: [], more: false } },
          'GET /v1/devices': MACS,
          'PUT /v1/devices/dev-a/name': { status: 204 },
        },
      },
    });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Buy oat milk'],
      'the pulled Inbox.md did not show',
    );
    assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy oat milk\n');

    await page.evaluate(press('j'));
    await page.evaluate(press('Enter'));
    assert.equal(await page.poll(EDITING), true, 'precondition: the rename field did not open');
    await page.evaluate(renameTo('Buy oat milk and bread'));
    await page.evaluate(
      `window.__sync.answers['GET /v1/uploads?after=1'] = ${js({ status: 200, body: { seq: 2, files: [{ id: INBOX_ID, version: 2, device: 'dev-b', box: INBOX_BOX_2 }], more: false } })}; window.__notice(2)`,
    );
    assert.equal(
      await page.poll('window.__disk.inbox', (text) => text.includes('Call mom')),
      '- [ ] Buy oat milk\n- [ ] Call mom\n',
      'the second pull was not written',
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(
      await page.evaluate(`document.querySelector(${js(RENAME)})?.value ?? null`),
      'Buy oat milk and bread',
      'the sync write redrew over the open rename',
    );
    await page.evaluate(press('Escape'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy oat milk', 'Call mom'],
      'the window did not re-read once the rename ended',
    );
  },
);

test('two sign-in changes heard at once leave one sync engine running', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, {
    sync: {
      records: { 'device.json': DEVICE },
      answers: {
        'GET /v1/uploads?after=0': { status: 200, body: { seq: 0, files: [], more: false } },
        'PUT /v1/devices/dev-a/name': { status: 204 },
      },
    },
  });
  const OPEN = 'window.__sockets.filter(socket => socket.readyState === 1).length';
  const HELD = 'window.__heldNames.length';
  assert.equal(
    await page.poll(OPEN, (open) => open === 1),
    1,
    'precondition: the engine the launch started did not open its socket',
  );
  await page.evaluate(`(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__heldNames = [];
    window.__TAURI_INTERNALS__.invoke = (command, args) => command === 'device_name'
      ? new Promise(resolve => window.__heldNames.push(() => resolve(invoke(command, args))))
      : invoke(command, args);
  })()`);
  await page.evaluate(`window.__emit('sync-account'); window.__emit('sync-account')`);
  assert.equal(
    await page.poll(HELD, (held) => held === 2),
    2,
    "precondition: the two starts did not both ask for this Mac's name",
  );
  await page.evaluate('window.__heldNames[1]()');
  assert.equal(await page.poll(OPEN, (open) => open === 1), 1, 'precondition: the later start did not open a socket');
  await page.evaluate('window.__heldNames[0]()');

  const before = await page.evaluate(
    `(() => { const before = window.__sockets.length; window.__emit('sync-account'); return before; })()`,
  );
  assert.equal(
    await page.poll(HELD, (held) => held === 3),
    3,
    "precondition: a third start did not ask for this Mac's name",
  );
  await page.evaluate('window.__heldNames[2]()');
  const NEWEST_OPEN = `window.__sockets.length > ${before} && window.__sockets.slice(${before}).every(socket => socket.readyState === 1)`;
  assert.ok(await page.poll(NEWEST_OPEN), 'precondition: the third start did not open a socket');
  assert.equal(await page.evaluate(OPEN), 1, 'an engine an earlier start made was never stopped');
});

test(
  'a signed_out notice heard after this Mac already signed out does not sign it out again',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      sync: {
        records: { 'device.json': DEVICE },
        answers: {
          'GET /v1/uploads?after=0': { status: 200, body: { seq: 0, files: [], more: false } },
          'PUT /v1/devices/dev-a/name': { status: 204 },
        },
      },
    });
    const OPEN = 'window.__sockets.filter(socket => socket.readyState === 1).length';
    assert.equal(await page.poll(OPEN, (open) => open === 1), 1, 'precondition: the engine did not open its socket');

    await page.evaluate(
      `window.__sync.generation = 2; for (const socket of window.__sockets) if (socket.readyState === 1) socket.tell(new MessageEvent('message', { data: JSON.stringify({ error: 'signed_out', message: 'This Mac is signed out of Pro sync.' }) }))`,
    );

    assert.deepEqual(
      await page.poll(
        'window.__sync.order.filter(step => step.startsWith("sign_out_sync"))',
        (steps) => steps.length > 0,
      ),
      ['sign_out_sync from generation 1'],
      'the engine did not say which generation it signed out from',
    );
    assert.deepEqual(
      await page.evaluate('window.__sync.signOuts'),
      [],
      'a sign-out from an older generation wrote the signed-out error',
    );
  },
);

test('Settings finishes first-key storage when hidden and retries failed confirmation', async (t) => {
  const page = await openSync(t, {
    sync: {
      answers: {
        ...SIGN_IN,
        'GET /v1/account-key': refusal(404, 'none'),
        'PUT /v1/account-key': { status: 201, hold: true },
      },
    },
  });
  await signInTo(page);
  assert.equal(await page.poll('window.__sync.held'), 'PUT /v1/account-key');
  await page.evaluate(press('Escape'));
  assert.ok(await page.evaluate('document.querySelector("[data-cancel]").disabled'));
  await page.evaluate('document.querySelector("#general-tab").click(); window.__sync.release()');
  assert.ok(await page.poll('window.__sync.recordWrites.length === 1'));
  assert.equal(await page.evaluate('document.querySelector("#sync").childElementCount'), 0);
  await page.evaluate('document.querySelector("#sync-tab").click()');
  assert.equal((await page.poll(SHOWN_WORDS, (v) => v.length === 24)).length, 24);
  await page.evaluate('window.__sync.writeError="private detail"; document.querySelector("#sync input").click()');
  assert.equal(await page.poll(SYNC_SAID, (v) => !!v), 'We couldn’t save your sign-in. Try again.');
  assert.equal((await page.evaluate(SHOWN_WORDS)).length, 24);
  assert.deepEqual(await page.evaluate('window.__sync.emitted'), []);
  await page.evaluate('window.__sync.writeError=null; document.querySelector("#sync input").click()');
  assert.deepEqual(await page.poll('window.__sync.emitted', (v) => v.length > 0), ['sync-account']);
});

test('Settings counts recovery words, disables keyboard learning and lets a person decline syncing tasks', async (t) => {
  const page = await openSync(t, {
    sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': { status: 200, body: { sealed: SEALED } } } },
  });
  await signInTo(page);
  assert.ok(await page.poll('document.activeElement.id==="sync-words"'));
  assert.deepEqual(
    await page.evaluate(
      `['autocomplete','autocorrect','autocapitalize','spellcheck'].map(a=>document.activeElement.getAttribute(a))`,
    ),
    ['off', 'off', 'none', 'false'],
  );
  for (const n of [0, 23, 25]) {
    await page.evaluate(fill('textarea', Array(n).fill('word').join(' ')));
    assert.equal(await page.evaluate('document.querySelector("[data-count]").textContent'), n + ' of 24 words');
    assert.ok(await page.evaluate('document.querySelector("#sync [type=submit]").disabled'));
  }
  await page.evaluate(fill('textarea', RECOVERY_WORDS));
  assert.ok(await page.poll('!!document.querySelector("[data-start]")'));
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(SYNC_VALUE), 'Off');
  assert.deepEqual(await page.evaluate('[window.__sync.recordWrites,window.__sync.emitted]'), [[], []]);
});

test('Settings protects unsaved words through a failed hidden save and a hidden retry', async (t) => {
  const page = await openSync(t, {
    sync: {
      writeError: 'full',
      answers: {
        ...SIGN_IN,
        'GET /v1/account-key': refusal(404, 'none'),
        'PUT /v1/account-key': { status: 201, hold: true },
      },
    },
  });
  await signInTo(page);
  assert.equal(await page.poll('window.__sync.held'), 'PUT /v1/account-key');
  const close = async () => {
    assert.equal(await page.evaluate('window.__settings.closeGuards()'), 1);
    await page.evaluate('window.__emit("tauri://close-requested")');
    assert.ok(await page.evaluate('!window.__settings.destroyed'));
  };
  await close();
  await page.evaluate('document.querySelector("#general-tab").click(); window.__sync.release()');
  assert.ok(await page.poll('window.__settings.calls.includes("write_sync_record")'));
  await close();
  await page.evaluate('document.querySelector("#sync-tab").click()');
  assert.equal((await page.poll(SHOWN_WORDS, (v) => v.length === 24)).length, 24);
  assert.equal(await page.evaluate(RECORD('device.json')), null);
  await page.evaluate(
    'window.__sync.writeError=null; window.__sync.holdCommand="sync_generation"; document.querySelector("#sync input").click()',
  );
  assert.ok(await page.poll('!!window.__settings.resume'));
  await page.evaluate('document.querySelector("#general-tab").click(); window.__settings.resume()');
  assert.deepEqual(await page.poll('window.__sync.emitted', (v) => v.length), ['sync-account']);
  assert.equal(wordsOf(await page.evaluate(RECORD('device.json'))), undefined);
  assert.equal(await page.evaluate('window.__settings.closeGuards()'), 0);
});
