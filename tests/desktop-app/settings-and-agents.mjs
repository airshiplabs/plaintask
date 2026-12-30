import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { click, js, openSettings } from './harness.mjs';
import {
  SETTING,
  press,
  pressCommand,
  DEVICE,
  MACS,
  openSync,
  SYNC_VALUE,
  signInTo,
  SEALED,
  RECOVERY_WORDS,
  fill,
  SIGN_IN,
  refusal,
} from './selectors.mjs';

const SETTINGS = `['folder', 'cli'].map(row => document.querySelector('[data-row="' + row + '"] [data-value]').textContent)`;

const SETTINGS_CALLS = (command) => `window.__settings.calls.filter(c => c === ${js(command)}).length`;

const SHOWN = (values) => values[0] !== '';

test(
  'Settings shows the task folder and the folder the plaintask command uses, each with one button',
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t, { cliFolder: '/Users/test/Other' });
    assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', '/Users/test/Other']);
    assert.deepEqual(await page.evaluate('[...document.querySelectorAll("#general h2")].map(h => h.textContent)'), [
      'Task folder',
      'Command line',
    ]);
    assert.deepEqual(
      await page.evaluate('[...document.querySelectorAll("#general .pt-btn")].map(b => b.textContent)'),
      ['Change…', 'Link'],
    );
    assert.deepEqual(
      [await page.evaluate(SETTINGS_CALLS('choose_folder')), await page.evaluate(SETTINGS_CALLS('link_cli'))],
      [0, 0],
      'opening Settings should change nothing',
    );

    const none = await openSettings(t, { folder: null });
    assert.deepEqual(await none.poll(SETTINGS, SHOWN), [
      'No folder chosen yet.',
      'The plaintask command has no folder yet.',
    ]);
  },
);

test('Change… in Settings opens the folder panel and shows the folder picked there', { timeout: 60000 }, async (t) => {
  const page = await openSettings(t, { pick: '/Users/test/Other' });
  assert.deepEqual(
    await page.poll(SETTINGS, SHOWN),
    ['/Users/test/Tasks', 'The plaintask command has no folder yet.'],
    'precondition: the folders did not show',
  );
  await page.evaluate(click('[data-row="folder"] .pt-btn'));
  assert.equal(
    await page.poll(SETTING('folder', 'value'), (path) => path !== '/Users/test/Tasks'),
    '/Users/test/Other',
  );
  assert.equal(await page.evaluate(SETTINGS_CALLS('choose_folder')), 1);
  assert.equal(
    await page.evaluate(SETTINGS_CALLS('link_cli')),
    0,
    'a new task folder should not link the command by itself',
  );

  const cancelled = await openSettings(t);
  assert.deepEqual(
    await cancelled.poll(SETTINGS, SHOWN),
    ['/Users/test/Tasks', 'The plaintask command has no folder yet.'],
    'precondition: the folders did not show',
  );
  await cancelled.evaluate(click('[data-row="folder"] .pt-btn'));
  assert.equal(
    await cancelled.poll(SETTINGS_CALLS('choose_folder'), (n) => n === 1),
    1,
    'precondition: the button did not open the folder panel',
  );
  assert.equal(
    await cancelled.evaluate(SETTING('folder', 'value')),
    '/Users/test/Tasks',
    'a cancelled panel should leave the folder as it is',
  );
});

test(
  "Link in Settings makes the task folder the plaintask command's folder and says so in the window",
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t, { cliFolder: '/Users/test/Other' });
    assert.deepEqual(
      await page.poll(SETTINGS, SHOWN),
      ['/Users/test/Tasks', '/Users/test/Other'],
      'precondition: the folders did not show',
    );
    await page.evaluate(click('[data-row="cli"] .pt-btn'));
    assert.equal(
      await page.poll(SETTING('cli', 'status'), (said) => said !== ''),
      'Linked. The plaintask command uses the task folder.',
    );
    assert.deepEqual(await page.evaluate(SETTINGS), ['/Users/test/Tasks', '/Users/test/Tasks']);
    assert.equal(await page.evaluate(SETTINGS_CALLS('link_cli')), 1);
    await page.evaluate('window.dispatchEvent(new Event("focus"))');
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(
      await page.evaluate(SETTING('cli', 'status')),
      'Linked. The plaintask command uses the task folder.',
      'the result should stay while it is still so',
    );
    await page.evaluate(
      'window.__settings.folder = "/Users/test/Third"; window.__emit("folder-changed", "/Users/test/Third")',
    );
    assert.equal(
      await page.poll(SETTING('cli', 'status'), (said) => said === ''),
      '',
      'the result should go once the task folder is another one',
    );
    assert.deepEqual(await page.evaluate(SETTINGS), ['/Users/test/Third', '/Users/test/Tasks']);
  },
);

test(
  'a link from Settings that fails, or is asked for before a folder is chosen, says why in the window',
  { timeout: 60000 },
  async (t) => {
    const refused =
      "Could not write in /Users/test/.config/plaintask: Operation not permitted. In a terminal, run: plaintask folder '/Users/test/Tasks'";
    const page = await openSettings(t, { linkError: refused });
    assert.deepEqual(
      await page.poll(SETTINGS, SHOWN),
      ['/Users/test/Tasks', 'The plaintask command has no folder yet.'],
      'precondition: the folders did not show',
    );
    await page.evaluate(click('[data-row="cli"] .pt-btn'));
    assert.equal(await page.poll(SETTING('cli', 'status'), (said) => said !== ''), refused);
    assert.equal(await page.evaluate(SETTING('cli', 'value')), 'The plaintask command has no folder yet.');

    const none = await openSettings(t, { folder: null });
    assert.deepEqual(
      await none.poll(SETTINGS, SHOWN),
      ['No folder chosen yet.', 'The plaintask command has no folder yet.'],
      'precondition: the folders did not show',
    );
    await none.evaluate(click('[data-row="cli"] .pt-btn'));
    assert.equal(await none.evaluate('document.querySelector("[data-row=cli] button").disabled'), true);
    assert.equal(await none.evaluate(SETTINGS_CALLS('link_cli')), 0);
  },
);

test(
  "Settings shows a folder changed from outside it: one opened with the app, and the command's when the window is used again",
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t);
    assert.deepEqual(
      await page.poll(SETTINGS, SHOWN),
      ['/Users/test/Tasks', 'The plaintask command has no folder yet.'],
      'precondition: the folders did not show',
    );
    await page.evaluate(
      'window.__settings.folder = "/Users/test/Other"; window.__emit("folder-changed", "/Users/test/Other")',
    );
    assert.equal(
      await page.poll(SETTING('folder', 'value'), (path) => path !== '/Users/test/Tasks'),
      '/Users/test/Other',
    );
    await page.evaluate('window.__settings.cliFolder = "/Users/test/Tasks"; window.dispatchEvent(new Event("focus"))');
    assert.equal(await page.poll(SETTING('cli', 'value'), (path) => path.startsWith('/')), '/Users/test/Tasks');
  },
);

test(
  "Settings says why the command's folder could not be read, and still shows the task folder",
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t, {
      cliError: 'Could not read /Users/test/.config/plaintask/folder: Permission denied (os error 13)',
    });
    assert.equal(
      await page.poll(SETTING('cli', 'status'), (said) => said !== ''),
      'Could not read /Users/test/.config/plaintask/folder: Permission denied (os error 13)',
    );
    assert.equal(await page.evaluate(SETTING('folder', 'value')), '/Users/test/Tasks');
  },
);

const LAST_LINE =
  'Math.ceil(document.querySelector(\'[data-row="cli"] [data-status]\').getBoundingClientRect().bottom)';

test('Settings fits its window, with the result of a link inside it', { timeout: 60000 }, async (t) => {
  const page = await openSettings(t, {
    folder: '/Users/test/Documents/Plaintask/My tasks',
    cliFolder: '/Users/test/Tasks',
  });
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.ok(await page.poll(SETTING('cli', 'status'), (said) => said !== ''), 'precondition: the result did not show');
  const [bottom, height] = [await page.evaluate(LAST_LINE), await page.evaluate('window.innerHeight')];
  assert.ok(bottom <= height, `the last line ends at ${bottom}px, below the ${height}px window`);
});

test(
  'Settings wraps paths and a refusal too long for its window, and scrolls down to the last line',
  { timeout: 60000 },
  async (t) => {
    const long = '/Users/test/Library/Mobile Documents/com~apple~CloudDocs/Notes and plans/Plaintask/My tasks';
    const refused = `Could not write in /Users/test/.config/plaintask: Operation not permitted. In a terminal, run: plaintask folder '${long}'`;
    const page = await openSettings(t, {
      width: 520,
      height: 280,
      folder: long,
      cliFolder: long + '/A_folder_name_with_no_space_in_it_that_is_wider_than_the_window_by_itself',
      linkError: refused,
    });
    assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
    await page.evaluate(click('[data-row="cli"] .pt-btn'));
    assert.equal(
      await page.poll(SETTING('cli', 'status'), (said) => said !== ''),
      refused,
      'precondition: the refusal did not show',
    );
    const [width, height, scrolled] = await page.evaluate(
      '[window.innerWidth, window.innerHeight, document.querySelector("#general").scrollWidth]',
    );
    assert.ok(scrolled <= width, `the page is ${scrolled}px wide in a ${width}px window`);
    assert.ok((await page.evaluate(LAST_LINE)) > height, 'precondition: the refusal fits, so nothing needs to scroll');
    await page.evaluate('document.querySelector("#general").scrollTo(0, 100000)');
    assert.ok((await page.evaluate(LAST_LINE)) <= height, 'the last line should be reachable by scrolling');
  },
);

/** Keeps what the page copies in `window.__copied`; `refuse` makes each copy fail, as WebKit does without a click. */
const CLIPBOARD = (
  refuse,
) => `window.__copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
  if (${refuse}) throw new DOMException('The request is not allowed.', 'NotAllowedError');
  window.__copied.push(text);
} } })`;

const AGENT = (part) => `document.querySelector('[data-row="agent"] ${part}')`;

const AGENT_SAID = (said) => said !== '';

test(
  'Settings shows how to connect an agent app, and copies the command and the config as shown',
  { timeout: 60000 },
  async (t) => {
    const page = await openSettings(t);
    assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
    await page.evaluate(click('#agents-tab'));
    await page.evaluate(CLIPBOARD(false));
    const json = '{\n  "mcpServers": {\n    "plaintask": {\n      "command": "plaintask-mcp"\n    }\n  }\n}';
    const codex = '[mcp_servers.plaintask]\ncommand = "plaintask-mcp"';
    assert.equal(await page.evaluate(AGENT('[data-install]') + '.textContent'), 'npm install --global plaintask');
    assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), json);
    assert.match(
      await page.evaluate(AGENT('[data-where]') + '.textContent'),
      /\.mcp\.json in your project for Claude Code or ~\/\.cursor\/mcp\.json for Cursor/,
    );

    await page.evaluate(click('[data-row="agent"] [data-copy-install] .pt-btn'));
    assert.equal(await page.poll(SETTING('agent', 'install-status'), AGENT_SAID), 'Command copied.');
    await page.evaluate(click('[data-row="agent"] input[value=toml]'));
    assert.equal(await page.evaluate(SETTING('agent', 'config-status')), '', 'a new config is not copied yet');
    assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), codex);
    assert.match(await page.evaluate(AGENT('[data-where]') + '.textContent'), /~\/\.codex\/config\.toml/);
    assert.equal(await page.evaluate(AGENT('input:checked') + '.value'), 'toml');
    await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
    assert.equal(await page.poll(SETTING('agent', 'config-status'), AGENT_SAID), 'Configuration copied.');
    await page.evaluate(click('[data-row="agent"] input[value=json]'));
    assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), json);
    await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
    assert.equal(await page.poll(SETTING('agent', 'config-status'), AGENT_SAID), 'Configuration copied.');
    assert.deepEqual(await page.evaluate('window.__copied'), ['npm install --global plaintask', codex, json]);
  },
);

test('a copy in Settings that fails says to select the text', { timeout: 60000 }, async (t) => {
  const page = await openSettings(t);
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(click('#agents-tab'));
  await page.evaluate(CLIPBOARD(true));
  await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
  assert.equal(
    await page.poll(SETTING('agent', 'config-status'), AGENT_SAID),
    'Could not copy. Select the text and press ⌘C.',
  );
  assert.equal(await page.evaluate(`getComputedStyle(${AGENT('[data-config]')}).userSelect`), 'text');
});

const WINDOW_HEIGHT =
  Number(
    /inner_size\(600\.0, (\d+)\.0\)/.exec(
      readFileSync(new URL('../../apps/desktop/src-tauri/src/settings.rs', import.meta.url), 'utf8'),
    )[1],
  ) - 32;

test('the Settings window shows every row without scrolling when Sync is off', { timeout: 60000 }, async (t) => {
  const page = await openSettings(t, {
    folder: '/Users/test/Documents/Plaintask/My tasks',
    cliFolder: '/Users/test/Tasks',
  });
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  assert.equal(await page.evaluate('innerHeight'), WINDOW_HEIGHT);
  for (const tab of ['general', 'sync', 'agents']) {
    await page.evaluate(click('#' + tab + '-tab'));
    if (tab === 'sync') assert.equal(await page.poll(SETTING('sync', 'value'), (v) => v === 'Off'), 'Off');
    if (tab === 'agents') {
      await page.evaluate(CLIPBOARD(false));
      await page.evaluate(click('[data-copy-config] .pt-btn'));
      assert.equal(await page.poll(SETTING('agent', 'config-status'), AGENT_SAID), 'Configuration copied.');
    }
    const [height, needed] = await page.evaluate(
      `[document.querySelector('#${tab}').clientHeight, document.querySelector('#${tab}').scrollHeight]`,
    );
    assert.ok(needed <= height, tab + ' needs ' + needed + 'px in ' + height + 'px');
  }
});

test('Settings keeps focus in the panel at double text size', async (t) => {
  const page = await openSettings(t, { width: 520, height: 280, sync: { answers: SIGN_IN } });
  await page.poll(SETTINGS, SHOWN);
  assert.equal(await page.evaluate('document.querySelector("main h1")?.textContent'), 'Settings');
  await page.evaluate('document.documentElement.style.fontSize = "200%"');
  await page.evaluate(click('#agents-tab'));
  await page.evaluate('document.querySelector("[type=radio]:checked").focus()');
  assert.equal(await page.evaluate('scrollY'), 0);
  assert.equal(await page.evaluate('document.querySelector("#agents-tab").getBoundingClientRect().top >= 0'), true);
  await page.evaluate(click('#sync-tab'));
  await page.poll(SYNC_VALUE, (v) => v === 'Off');
  await page.evaluate(click('#sync button'));
  assert.match(
    await page.evaluate('document.querySelector("#sync").textContent'),
    /Enter the email you use for Plaintask Sync\./,
  );
  await page.evaluate(fill('#sync-email', 'ada@example.com'));
  assert.ok(await page.poll('document.activeElement.id === "sync-code"'));
  const [top, bottom, panel, height] = await page.evaluate(`[
    document.activeElement.getBoundingClientRect().top, document.activeElement.getBoundingClientRect().bottom,
    document.querySelector("#sync").getBoundingClientRect().top, innerHeight
  ]`);
  assert.ok(top >= panel + 4 && bottom <= height - 4, 'the field and its focus ring should fit inside the panel');
});

test('Settings tabs wrap, select with Command, and keep document and Mac titles in sync', async (t) => {
  const page = await openSettings(t);
  await page.poll(SETTINGS, SHOWN);
  await page.evaluate('document.querySelector("#general-tab").focus()');
  for (const [key, expected] of [
    ['ArrowLeft', 'Agents'],
    ['ArrowRight', 'General'],
    ['End', 'Agents'],
    ['Home', 'General'],
    ['2', 'Sync'],
    ['3', 'Agents'],
    ['1', 'General'],
  ]) {
    await page.evaluate(key.length === 1 ? pressCommand(key) : press(key));
    assert.equal(await page.poll('window.__settings.title', (title) => title === expected), expected);
    assert.deepEqual(
      await page.evaluate(
        `[document.title,document.activeElement.textContent.trim(),document.querySelectorAll('[role=tab][aria-selected=true]').length,document.querySelectorAll('[role=tab]:not([tabindex="-1"])').length,document.querySelectorAll('[role=tabpanel]:not([hidden])').length]`,
      ),
      [expected, expected, 1, 1, 1],
    );
  }
});

test('Settings initialization preserves Devices opened during the first folder read', async (t) => {
  const page = await openSettings(t, {
    folder: null,
    sync: { earlyTab: true, records: { 'device.json': DEVICE }, answers: { 'GET /v1/devices': MACS } },
  });
  assert.ok(await page.poll('window.__settings.calls.filter(c=>c==="read_sync_record").length===2'));
  assert.equal(await page.evaluate('document.title'), 'Sync');
  assert.ok(await page.poll('document.querySelectorAll("[data-macs] li").length===3'));
});

test('Returning to Sync while first-key storage fails reads the actual sign-in state', async (t) => {
  const page = await openSync(t, {
    sync: {
      answers: {
        ...SIGN_IN,
        'GET /v1/account-key': refusal(404, 'none'),
        'PUT /v1/account-key': { ...refusal(503, 'unavailable'), hold: true },
      },
    },
  });
  await signInTo(page);
  assert.equal(await page.poll('window.__sync.held'), 'PUT /v1/account-key');
  await page.evaluate(
    'document.querySelector("#general-tab").click(); document.querySelector("#sync-tab").click(); window.__sync.release()',
  );
  assert.equal(await page.poll(SYNC_VALUE, (v) => v === 'Off'), 'Off');
  assert.deepEqual(
    await page.evaluate('[window.__settings.closeGuards(), window.__sync.recordWrites,window.__sync.emitted]'),
    [0, [], []],
  );
});

test('Settings skips the existing-account write if the task folder changes before storage', async (t) => {
  const page = await openSync(t, {
    sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': { status: 200, body: { sealed: SEALED } } } },
  });
  await signInTo(page);
  assert.ok(await page.poll('!!document.querySelector("#sync-words")'));
  await page.evaluate(fill('textarea', RECOVERY_WORDS));
  assert.ok(await page.poll('!!document.querySelector("[data-start]")'));
  await page.evaluate('window.__sync.holdCommand="sync_generation"; document.querySelector("[data-start]").click()');
  assert.ok(await page.poll('!!window.__settings.resume'));
  await page.evaluate(
    'window.__settings.folder="/Other"; window.__emit("folder-changed","/Other"); window.__settings.resume()',
  );
  assert.equal(await page.poll(SYNC_VALUE, (v) => v === 'Off'), 'Off');
  assert.deepEqual(await page.evaluate('[window.__sync.recordWrites,window.__sync.emitted]'), [[], []]);
});
