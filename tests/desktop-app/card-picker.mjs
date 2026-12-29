import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movedToast } from '../../packages/core/src/folder.ts';
import { dayFromToday } from '../clock.mjs';
import { IN_A_WEEK, LATER, ROWS, TODAY, TOMORROW, YESTERDAY, click, js, openApp } from './harness.mjs';
import {
  ACCEPT_OVERWRITE,
  CARD,
  CURRENT,
  EDITING,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  PICKER_OPEN,
  TASK_WRITES,
  TEXT,
  TOAST,
  doubleClick,
  pickDay,
  press,
  renameTo,
} from './selectors.mjs';

test(
  "the card's When opens a day picker on today; a day picked there saves a changed title first, then plans the task for it",
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: '- [ ] Paint the fence\n' });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Paint the fence'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(renameTo('Paint the gate'));
    await page.evaluate(click(CARD + ' [data-card-open="when"]'));
    assert.equal(await page.poll(PICKER_OPEN), true, 'When should open the picker');
    assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TODAY, 'the keyboard starts on today');
    assert.equal(
      await page.evaluate(`document.querySelector(${js(CARD)}) !== null`),
      true,
      'the card stays open under the picker',
    );
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('when:')),
      `- [ ] Paint the gate when:${IN_A_WEEK}\n`,
    );
    assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), [
      movedToast('anytime', 'tasks', { when: IN_A_WEEK }, TODAY),
    ]);
    assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
    assert.equal(await page.evaluate(PICKER_OPEN), false, 'the picker should close');
  },
);

test(
  'a card action stops when its renamed task leaves the view, keeping the neighboring task unchanged',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Buy milk', 'Call the tiler']);
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    assert.equal(await page.poll(EDITING), true);
    await page.evaluate(renameTo(`Buy milk when:${TODAY}`));
    await page.evaluate(click(CARD + ' [data-card-trash]'));
    assert.equal(await page.poll(EDITING, (editing) => !editing), false);
    assert.match(
      await page.evaluate('window.__disk.tasks'),
      new RegExp('^- \\[ \\] Buy milk when:' + TODAY + ' \\^[a-z0-9]+\\n$'),
    );
    assert.equal(
      await page.evaluate('window.__disk.inbox'),
      '- [ ] Call the tiler\n',
      'the task that takes the old row must remain in the Inbox',
    );
    assert.equal(
      await page.evaluate('window.__disk.trash'),
      '',
      'the pending card action must stop after its task leaves the view',
    );
    assert.deepEqual(await page.evaluate(ROWS), ['Call the tiler']);
  },
);

test('a card action follows its renamed task when a changed day reorders Upcoming', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { tasks: `- [ ] Buy milk when:${TOMORROW}\n- [ ] Call the tiler when:${LATER}\n` });
  await page.evaluate(click('[data-view="upcoming"]'));
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Buy milk', 'Call the tiler']);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  assert.equal(await page.poll(EDITING), true);
  await page.evaluate(renameTo(`Buy milk when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.ok(
    await page.poll('window.__disk.trash', (text) => text.includes('Buy milk')),
    'Move to Trash must act on the renamed task',
  );
  assert.equal(await page.evaluate('window.__disk.tasks'), `- [ ] Call the tiler when:${LATER}\n`);
  assert.doesNotMatch(await page.evaluate('window.__disk.trash'), /Call the tiler/);
});

test(
  'changing when to a later day names Upcoming and that day, and changing it to today shows nothing',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY}\n` });
    await page.evaluate(click('[data-view="today"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Renew passport'],
      'precondition: the task did not show in Today',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__open'));
    await page.poll(PICKER_OPEN);
    await page.evaluate(click('.pt-daypicker__today'));
    await page.evaluate(ACCEPT_OVERWRITE);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('when:' + TODAY)),
      `- [ ] Renew passport when:${TODAY}\n`,
    );
    assert.deepEqual(await page.evaluate(ROWS), ['Renew passport'], 'a when of today leaves the task in Today');
    assert.deepEqual(
      await page.evaluate(TOAST),
      [],
      'a when that leaves the task in the list on screen shows no toast',
    );

    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__open'));
    await page.poll(PICKER_OPEN);
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes(IN_A_WEEK)),
      `- [ ] Renew passport when:${IN_A_WEEK}\n`,
    );
    assert.deepEqual(await page.evaluate(ROWS), [], 'the task should leave Today');
    assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), [
      movedToast('today', 'tasks', { when: IN_A_WEEK }, TODAY),
    ]);
    assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Undo');
  },
);

test(
  'a when typed into a task that leaves the list says where it went, and Show opens that list',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: '- [ ] Sort the shed\n' });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Sort the shed'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    assert.equal(await page.poll(EDITING), true);
    await page.evaluate(renameTo(`Sort the shed when:${IN_A_WEEK}`));
    await page.evaluate(press('Enter'));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('when:')),
      `- [ ] Sort the shed when:${IN_A_WEEK}\n`,
    );
    assert.deepEqual(await page.evaluate(ROWS), [], 'the task should leave Anytime');
    assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), [
      movedToast('anytime', 'tasks', { when: IN_A_WEEK }, TODAY),
    ]);
    assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(await page.poll(CURRENT, (current) => current[0] === 'upcoming'), ['upcoming']);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.includes('Sort the shed')), ['Sort the shed']);
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Sort the shed');
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-task").classList.contains("is-entering")'),
      true,
      'Show should mark the row',
    );
  },
);

test(
  'the day picker moves by arrow keys, and Escape closes it back to its button and then closes the card, with nothing written',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: `- [ ] Paint the fence due:${IN_A_WEEK}\n` });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Paint the fence'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__open'));
    assert.equal(await page.poll(PICKER_OPEN), true);
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      IN_A_WEEK,
      "the keyboard starts on the task's day, marked as chosen",
    );
    assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-pressed")'), 'true');
    await page.evaluate(press('ArrowDown'));
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      dayFromToday(14),
      'ArrowDown moves a week on, into the next month if it must',
    );
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(PICKER_OPEN), true, "the page's own keys do nothing in the picker");
    await page.evaluate(press('Escape'));
    assert.equal(await page.evaluate(PICKER_OPEN), false, 'Escape closes the picker');
    assert.equal(
      await page.evaluate('document.activeElement.closest("[data-chip]")?.dataset.chip'),
      'due',
      'the keyboard goes back to the chip',
    );
    await page.evaluate(press('Escape'));
    assert.equal(
      await page.poll(`document.querySelector(${js(CARD)}) === null`),
      true,
      'a second Escape closes the card',
    );
    assert.deepEqual(await page.evaluate(TASK_WRITES), [], 'nothing should be written');
  },
);

test("a chip's × removes its field, and the card closes", { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { tasks: `- [ ] Paint the fence due:${IN_A_WEEK} repeat:2w\n` });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Paint the fence'],
    'precondition: the task did not show',
  );
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.equal(
    await page.poll('window.__disk.tasks', (text) => !text.includes('due:')),
    '- [ ] Paint the fence repeat:2w\n',
  );
  assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), ['Due date removed']);
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
});
