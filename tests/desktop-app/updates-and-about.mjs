import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INBOX, ROWS, TOMORROW, click, js, openAbout, openApp, show } from './harness.mjs';
import {
  BADGES,
  COMPOSER_OPEN,
  DRAWN,
  HEADER,
  RETURN,
  TASK_WRITES,
  TEXT,
  UPDATE_TOAST,
  UPDATE_TOASTS,
  WRITES,
  type,
} from './selectors.mjs';

test(
  'a Tasks.md that cannot be read says so by name, and nothing is shown or written',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      inbox: INBOX,
      tasksReadError: '/Users/test/Tasks/Tasks.md is not UTF-8 text, so Plaintask will not change it.',
    });
    assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Tasks.md');
    assert.deepEqual(await page.evaluate(ROWS), []);
    assert.deepEqual(await page.evaluate(BADGES), ['', '']);
  },
);

test(
  'when the day changes, the lists are drawn for the new day the next time the window is used',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: `- [ ] Book flights when:${TOMORROW}\n` });
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong')),
      'Inbox zero',
      'precondition: the Inbox did not show',
    );
    await page.evaluate(show('today'));
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong'), (text) => text !== 'Inbox zero'),
      'All clear for today',
      'precondition: a task for tomorrow is in Today',
    );
    const before = (await page.evaluate(HEADER))[1];
    await page.evaluate(
      '(Real => { window.Date = class extends Real { constructor(...args) { if (args.length) super(...args); else super(Real.now() + 36 * 3600 * 1000); } }; })(Date); window.dispatchEvent(new Event("focus"))',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Book flights']);
    assert.deepEqual(await page.evaluate(BADGES), ['', '1']);
    assert.notEqual((await page.evaluate(HEADER))[1], before, 'the header should show the new date');
    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)],
      [[], []],
      'a new day writes nothing',
    );
  },
);

const CALLS = (command) => `window.__disk.calls.filter(c => c === ${js(command)}).length`;

test(
  'a folder opened with the app or chosen in Settings replaces the list or the request for a folder',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the Inbox did not show',
    );
    await page.evaluate(
      'window.__disk.folder = "/Users/test/Other"; window.__disk.inbox = "- [ ] Call the tiler\\n"; window.__emit("folder-changed", "/Users/test/Other")',
    );
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows[0] === 'Call the tiler'),
      ['Call the tiler'],
      "the list should show the opened folder's Inbox",
    );

    const none = await openApp(t, { folder: null });
    assert.equal(
      await none.poll(TEXT('[data-list] strong')),
      'Choose a folder for your tasks',
      'precondition: the app did not ask for a folder',
    );
    await none.evaluate(
      'window.__disk.folder = "/Users/test/Tasks"; window.__disk.inbox = "- [ ] Buy milk\\n"; window.__emit("folder-changed", "/Users/test/Tasks")',
    );
    assert.deepEqual(
      await none.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      "the request should give way to the opened folder's Inbox",
    );
  },
);

test(
  'an update the check finds is offered in a toast that stays; Update opens the update window',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the Inbox did not show',
    );
    assert.ok(
      await page.evaluate('window.__disk.calls.indexOf("plugin:event|listen") < window.__disk.calls.indexOf("ready")'),
      'the window should listen for updates before it says it is ready, which starts the checks',
    );
    await page.evaluate('window.__emit("update-available", "0.3.0")');
    assert.equal(await page.poll(TEXT(UPDATE_TOAST + ' span')), 'Plaintask 0.3.0 is available');
    await page.evaluate('window.__emit("update-available", "0.3.0")');
    assert.equal(
      await page.evaluate(UPDATE_TOASTS),
      1,
      'a second check that finds the same version should not add a second toast',
    );
    await new Promise((resolve) => setTimeout(resolve, 5600));
    assert.equal(await page.evaluate(UPDATE_TOASTS), 1, 'the toast should still show after the 5 s other toasts last');
    await page.evaluate(click(UPDATE_TOAST + ' button:not(.app__toast-close)'));
    assert.equal(
      await page.poll(CALLS('check_for_updates'), (n) => n === 1),
      1,
      'Update should open the update window',
    );
    assert.equal(await page.evaluate(UPDATE_TOASTS), 0, 'the toast should go once Update is clicked');
  },
);

test('a closed update toast comes back with the next check that finds the update', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.poll(UPDATE_TOASTS, (n) => n === 1), 1, 'precondition: no update toast');
  await page.evaluate(click(UPDATE_TOAST + ' .app__toast-close'));
  assert.equal(await page.evaluate(UPDATE_TOASTS), 0, 'Close should take the toast away');
  assert.equal(await page.evaluate(CALLS('check_for_updates')), 0, 'Close should not open the update window');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.poll(UPDATE_TOASTS, (n) => n === 1), 1, 'the next check should offer it again');
});

test(
  'an installed update restarts the app at once, or waits while the new-task form is open',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the Inbox did not show',
    );
    await page.evaluate(click('[data-head] .pt-btn'));
    assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: the form did not open');
    await page.evaluate(type('Call mum'));
    await page.evaluate('window.__emit("update-restart", null)');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await page.evaluate(CALLS('restart_for_update')), 0, 'the restart should wait while the form is open');
    await page.evaluate(RETURN);
    assert.equal(
      await page.poll(CALLS('restart_for_update'), (n) => n === 1),
      1,
      'the restart should happen once the task is added and the form closes',
    );
    assert.deepEqual(
      await page.evaluate(WRITES),
      ['- [ ] Buy milk\n- [ ] Call mum\n'],
      'the task typed before the restart should be saved',
    );

    const closed = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.ok(await closed.poll(DRAWN), 'precondition: the page never asked for its window');
    await closed.evaluate('window.__emit("update-restart", null)');
    assert.equal(
      await closed.poll('window.__disk.calls.filter(c => c === "restart_for_update").length', (n) => n === 1),
      1,
      'with the form closed the restart should happen at once',
    );
  },
);

const STATUS = TEXT('[data-status]');

const BUTTON = TEXT('[data-button] .pt-btn');

test('About shows the version, and Check for Updates opens the update window', { timeout: 60000 }, async (t) => {
  const page = await openAbout(t);
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0');
  assert.equal(await page.evaluate(BUTTON), 'Check for Updates');
  assert.deepEqual(
    await page.evaluate('window.__about.calls.filter(c => c === "check_for_updates")'),
    [],
    'opening About should not check by itself',
  );
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.equal(
    await page.poll('window.__about.calls.filter(c => c === "check_for_updates").length', (n) => n === 1),
    1,
  );
  assert.equal(await page.evaluate(STATUS), '');
});

test('About fits its window, with the button and status inside it', { timeout: 60000 }, async (t) => {
  const page = await openAbout(t, { checkError: 'updates need the built app' });
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0', 'precondition: the version did not show');
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.ok(await page.poll(STATUS, (s) => s?.startsWith('Could')), 'precondition: the status did not show');
  const bottom = await page.evaluate(
    'Math.ceil(document.querySelector("[data-status]").getBoundingClientRect().bottom)',
  );
  const height = await page.evaluate('window.innerHeight');
  assert.ok(bottom <= height, `the status ends at ${bottom}px, below the ${height}px window`);
});

test('About says why the update window could not open', { timeout: 60000 }, async (t) => {
  const page = await openAbout(t, { checkError: 'updates need the built app' });
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0', 'precondition: the version did not show');
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.equal(
    await page.poll(STATUS, (s) => s?.startsWith('Could')),
    'Could not check for updates: updates need the built app',
  );
});
