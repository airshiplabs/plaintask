import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, click, js, openApp } from './harness.mjs';
import {
  DOCK,
  EDITING,
  STAYING,
  TEXT,
  THREE,
  TOAST,
  WRITES,
  doubleClick,
  press,
  renameTo,
  tick,
  ticked,
} from './selectors.mjs';

/** Holds each save until the test lets it through, so a test can click while one is on its way to the file. */
const HOLD_WRITES = `(() => { const invoke = window.__TAURI_INTERNALS__.invoke; window.__held = [];
  window.__TAURI_INTERNALS__.invoke = async (command, args) => {
    if (command === 'write_inbox') await new Promise(go => window.__held.push(go));
    return invoke(command, args);
  }; })()`;

test('a save that waits shows Saving… and then completes', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Buy milk'],
    'precondition: the task did not show',
  );
  await page.evaluate(HOLD_WRITES);
  await page.evaluate(tick(0));
  assert.equal(
    await page.poll(TEXT('[data-saving]'), (text) => text === 'Saving…'),
    'Saving…',
    'a save that is still waiting shows Saving…',
  );
  await page.evaluate(LET_ONE_THROUGH);
  assert.match(
    await page.poll('window.__disk.inbox', (inbox) => inbox.includes('[x]')),
    /\[x\] Buy milk done:/,
    'the save completes',
  );
  assert.equal(
    await page.poll(TEXT('[data-saving]'), (text) => text === null),
    null,
    'Saving… goes away once the save has finished',
  );
});

const HELD = 'window.__held.length';

const LET_ONE_THROUGH = 'window.__held.shift()()';

test(
  'ticks clicked while a rename and another tick are saving, then a reread, leave the list matching the file',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(HOLD_WRITES);
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy oat milk'));
    await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
    assert.equal(await page.poll(HELD, (n) => n === 1), 1, 'precondition: the rename is not on its way to the file');
    await page.evaluate(LET_ONE_THROUGH);
    assert.equal(
      await page.poll(HELD, (n) => n === 1),
      1,
      'precondition: the first tick is not on its way to the file',
    );
    // The rename's save is done and the first tick's is in flight: tick a third row now.
    await page.evaluate('document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-check")[1].click()');
    await page.evaluate(LET_ONE_THROUGH);
    assert.equal(
      await page.poll(HELD, (n) => n === 1),
      1,
      'precondition: the second tick is not on its way to the file',
    );
    await page.evaluate(LET_ONE_THROUGH);
    const all = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk')
      .replace('- [ ] Call mum', ticked('Call mum'))
      .replace('- [ ] Water plants', ticked('Water plants'));
    assert.equal(
      await page.poll('window.__disk.inbox', (inbox) => inbox === all),
      all,
      'the file should hold the new title and both ticks',
    );
    assert.deepEqual(
      await page.poll(STAYING, (rows) => rows.length === 1),
      ['Buy oat milk'],
      'neither ticked row should be drawn again as open',
    );

    await page.evaluate('window.__disk.inbox += "- [ ] Typed in Vim\\r\\n"; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy oat milk', 'Typed in Vim'],
      "the reread should leave the screen showing the file's open tasks",
    );
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
    assert.equal(await page.evaluate(DOCK), 2);
  },
);

test(
  'an Undo saved while the file stops being readable leaves the reason on screen, not a list',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(tick(1));
    assert.equal((await page.poll(WRITES, (w) => w.length === 1)).length, 1, 'precondition: the tick was not saved');
    await page.evaluate(HOLD_WRITES);
    await page.evaluate(click('[data-toasts] .pt-toast button'));
    assert.equal(await page.poll(HELD, (n) => n === 1), 1, 'precondition: the Undo is not on its way to the file');
    // The reread waits in the queue behind the Undo's save, so it fails after the save and before the Undo draws.
    await page.evaluate(
      'window.__disk.readError = "Could not read /Users/test/Tasks/Inbox.md: Permission denied"; window.dispatchEvent(new Event("focus"))',
    );
    await page.evaluate(LET_ONE_THROUGH);
    assert.equal(
      await page.poll('window.__disk.inbox', (inbox) => inbox === THREE),
      THREE,
      'the Undo should still be saved',
    );
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong'), (s) => s !== null),
      'Could not open Inbox.md',
      'the failed reread should say why',
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(
      await page.evaluate(TEXT('[data-list] .pt-empty strong')),
      'Could not open Inbox.md',
      'the Undo should not draw a list over the reason',
    );
    assert.deepEqual(await page.evaluate(ROWS), []);
    assert.deepEqual(
      (await page.evaluate(TOAST)).filter((s) => !s.startsWith('Completed')),
      [],
      'no error toast should follow',
    );
  },
);

// specs/DesktopSession.tla found the next two: a read queued before an edit comes back after the person has acted.
const FAIL_NEXT_READ = `(() => { const invoke = window.__TAURI_INTERNALS__.invoke; let failed = false;
  window.__TAURI_INTERNALS__.invoke = (command, args) => {
    if (command === 'read_inbox' && !failed) { failed = true; return Promise.reject('Could not read /Users/test/Tasks/Inbox.md: Permission denied'); }
    return invoke(command, args);
  }; })()`;

test(
  'a rename saved after a reread queued before it failed leaves the reason on screen, not a list',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    // One task: the reread is queued first and fails; the rename's save comes after it and succeeds.
    await page.evaluate(`${FAIL_NEXT_READ}; window.dispatchEvent(new Event("focus"));
    ${doubleClick('[data-list] li:nth-child(1) .pt-task__title')}; ${renameTo('Buy oat milk')}; ${press('Enter')}`);
    const renamed = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk');
    assert.equal(
      await page.poll('window.__disk.inbox', (inbox) => inbox === renamed),
      renamed,
      'the rename should still be saved',
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(
      await page.evaluate(TEXT('[data-list] .pt-empty strong')),
      'Could not open Inbox.md',
      'the rename should not draw a list over the reason',
    );
    assert.deepEqual(await page.evaluate(ROWS), []);

    await page.evaluate('window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      ['Buy oat milk', 'Call mum', 'Water plants'],
      'the next reread should draw the file',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-head] .pt-btn")?.textContent.trim()'),
      'New task N',
      'the header should offer New task again',
    );
  },
);

test(
  'a title being edited when a reread finds the folder gone closes, and the window still rereads on focus',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(
      `window.__disk.gone = true; window.dispatchEvent(new Event("focus")); ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}`,
    );
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong'), (s) => s !== null),
      'Your task folder cannot be found',
    );
    assert.equal(await page.evaluate(EDITING), false, 'no title field should be left open');

    await page.evaluate('window.__disk.gone = false; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      ['Buy milk', 'Call mum', 'Water plants'],
      'focus should read the file again',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(2) .pt-task__title'));
    assert.equal(await page.poll(EDITING), true, 'a title should open for editing again');
    assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should have been written');
  },
);

test(
  'a rename and a tick that cannot be saved say why and leave the list as the file is',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      inbox: THREE,
      writeError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied',
    });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy oat milk'));
    await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
    assert.equal(
      (await page.poll(TOAST, (toasts) => toasts.filter((s) => s.startsWith('Could not save')).length === 2)).filter(
        (s) => s.startsWith('Could not save'),
      ).length,
      2,
      'both failed saves should say why',
    );
    assert.deepEqual(await page.poll(STAYING, (rows) => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants']);
    assert.equal(
      await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[2].getAttribute("aria-checked")'),
      'false',
    );
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
    assert.equal(await page.evaluate('window.__disk.inbox'), THREE);
  },
);

test(
  "a rename that would turn a word into the task's id says why and leaves the file as it was",
  { timeout: 60000 },
  async (t) => {
    const inbox = '- [ ] Buy ^abc #call\n';
    const page = await openApp(t, { inbox });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy ^abc'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy ^abc'));
    await page.evaluate(press('Enter'));
    assert.equal(
      (await page.poll(TOAST, (toasts) => toasts.some((s) => s.includes('^abc')))).filter((s) => s.includes('^abc'))
        .length,
      1,
      'a toast should say the title cannot end with ^abc',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy ^abc']);
    assert.equal(await page.evaluate('window.__disk.inbox'), inbox);
  },
);

test(
  'a right-click shows no web page menu on the window, and the usual menu in the task field',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the task did not show',
    );
    const rightClick = (selector) =>
      `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`;
    assert.equal(
      await page.evaluate(rightClick('[data-list] .pt-task')),
      false,
      'a right-click on a row should be cancelled',
    );
    await page.evaluate(press('n'));
    assert.equal(
      await page.evaluate(rightClick('[data-composer] input')),
      true,
      'a right-click in the task field should be left alone',
    );
  },
);
