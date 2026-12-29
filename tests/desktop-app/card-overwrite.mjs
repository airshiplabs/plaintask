import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movedDay } from '../../packages/core/src/dates.ts';
import { dayFromToday } from '../clock.mjs';
import { IN_A_WEEK, ROWS, TODAY, YESTERDAY, click, js, openApp } from './harness.mjs';
import {
  CARD,
  EDITING,
  OVERWRITE_HEAD,
  OVERWRITE_ITEMS,
  OVERWRITE_OPEN,
  RENAME,
  TOAST,
  doubleClick,
  press,
  question,
  renameTo,
  tab,
} from './selectors.mjs';

test(
  'replacing a When that already has a day asks first, and Confirm and Return apply it',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY}\n` });
    await page.evaluate(click('[data-view="today"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Renew passport'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    const typed = `Renew passport when:${IN_A_WEEK}`;
    const asked = question('When', movedDay(YESTERDAY, TODAY), movedDay(IN_A_WEEK, TODAY));
    await page.evaluate(renameTo(typed));
    await page.evaluate(press('Enter'));
    assert.equal(await page.evaluate(OVERWRITE_OPEN), true, 'a new day for a When that has one asks first');
    assert.equal(await page.evaluate(OVERWRITE_HEAD), asked);
    assert.equal(await page.evaluate('document.querySelector("[data-overwrite]").getAttribute("aria-modal")'), 'true');
    assert.equal(
      await page.evaluate('document.querySelector("[data-overwrite]").getAttribute("aria-labelledby")'),
      'overwrite-title',
    );
    assert.equal(
      await page.evaluate('document.activeElement.textContent'),
      'Confirm',
      'the keyboard starts on Confirm',
    );
    assert.equal(
      await page.evaluate('getComputedStyle(document.querySelector("[data-overwrite]")).animationName'),
      'none',
      'the dialog does not animate',
    );
    await page.evaluate(tab(false));
    assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel', 'Tab stays inside the dialog');
    await page.evaluate(tab(true));
    assert.equal(
      await page.evaluate('document.activeElement.textContent'),
      'Confirm',
      'Shift+Tab stays inside the dialog',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-check") === document.activeElement'),
      false,
      'the row behind the dialog does not take the keyboard',
    );
    await page.evaluate(press('Enter'));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes(IN_A_WEEK)),
      `- [ ] Renew passport when:${IN_A_WEEK}\n`,
      'Return confirms',
    );
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false);
    assert.equal(await page.evaluate(EDITING), false, 'the card closes once the change is saved');
  },
);

test('Return on Cancel keeps the file as it was', { timeout: 60000 }, async (t) => {
  const before = `- [ ] Renew passport when:${YESTERDAY}\n`;
  const page = await openApp(t, { tasks: before });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Renew passport'],
    'precondition: the task did not show',
  );
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Renew passport when:${IN_A_WEEK}`;
  await page.evaluate(renameTo(typed));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
  await page.evaluate(tab(false));
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel', 'Tab moves to Cancel');
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Return on Cancel cancels');
  assert.equal(await page.evaluate('window.__disk.tasks'), before, 'the file is byte-identical');
  assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 0, 'nothing is written');
  assert.equal(await page.evaluate(EDITING), true, 'the card stays open');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed, 'the typed text stays');
});

test('Cancel and Escape keep the old metadata and the typed text', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n` });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Renew passport'],
    'precondition: the task did not show',
  );
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Renew passport when:${IN_A_WEEK}`;
  await page.evaluate(renameTo(typed));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Escape cancels');
  assert.equal(await page.evaluate(EDITING), true, 'the card stays open');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed, 'the typed text stays');
  assert.equal(
    await page.evaluate('window.__disk.tasks'),
    `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n`,
    'nothing is written',
  );
  assert.equal(
    await page.evaluate('document.activeElement.matches(".app__rename")'),
    true,
    'the keyboard is back in the title',
  );

  await page.evaluate(press('Enter'));
  await page.evaluate(click('[data-overwrite] .pt-btn--ghost'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Cancel cancels');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed);
  assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 0);
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, (open) => !open), false, 'Escape from the title still closes the card');

  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
  assert.equal(
    await page.evaluate(OVERWRITE_HEAD),
    question('Due day', movedDay(TODAY, TODAY), 'none'),
    'clearing a set due day asks',
  );
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(EDITING), true, 'Cancel leaves the card open');
  assert.equal(
    await page.evaluate('window.__disk.tasks'),
    `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n`,
    'the due day stays',
  );
  assert.equal(
    await page.evaluate(`document.querySelector(${js(RENAME)}).value`),
    'Renew passport',
    'the title is unchanged',
  );
});

test(
  'clearing a When that takes the task to Anytime says so in the question and the toast',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      tasks: `- [ ] Renew passport when:${IN_A_WEEK}\n- [ ] Pay rent when:${YESTERDAY} due:${TODAY}\n`,
    });
    await page.evaluate(click('[data-view="upcoming"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Renew passport'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__clear'));
    assert.equal(
      await page.evaluate(OVERWRITE_HEAD),
      question('When', movedDay(IN_A_WEEK, TODAY), 'none and move to Anytime'),
    );
    await page.evaluate(click('[data-overwrite] .pt-btn--primary'));
    assert.equal(
      await page.poll(TOAST, (toasts) => toasts.length > 0).then((toasts) => toasts.at(-1)),
      'Moved to Anytime',
    );
    assert.equal(
      await page.evaluate('window.__disk.tasks'),
      `- [ ] Renew passport\n- [ ] Pay rent when:${YESTERDAY} due:${TODAY}\n`,
    );

    await page.evaluate(click('[data-view="today"]'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Pay rent']);
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__clear'));
    assert.equal(
      await page.evaluate(OVERWRITE_HEAD),
      question('When', movedDay(YESTERDAY, TODAY), 'none'),
      'a task its due day keeps in Today names no move',
    );
  },
);

test(
  'a metadata field that was empty, or set to the value it has, is saved with no dialog',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { tasks: `- [ ] Sort the shed\n- [ ] Renew passport when:${YESTERDAY}\n` });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Sort the shed'],
      'precondition: the task with no day did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    await page.evaluate(renameTo(`Sort the shed when:${IN_A_WEEK}`));
    await page.evaluate(press('Enter'));
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'adding a When asks nothing');
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('Sort the shed when:')),
      `- [ ] Sort the shed when:${IN_A_WEEK}\n- [ ] Renew passport when:${YESTERDAY}\n`,
    );

    await page.evaluate(click('[data-view="today"]'));
    await page.poll(ROWS, (rows) => rows[0] === 'Renew passport');
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    await page.evaluate(renameTo(`Renew passport when:${YESTERDAY}`));
    await page.evaluate(press('Enter'));
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'typing the same day asks nothing');
    assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 1, 'and writes nothing more');
    assert.equal(await page.evaluate(EDITING), false);
  },
);

test('replacing weekly with 1w asks nothing', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { tasks: '- [ ] Call the tiler repeat:weekly\n' });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Call the tiler'],
    'precondition: the task did not show',
  );
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo('Call the tiler repeat:1w'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'weekly and 1w are the same rule');
  assert.equal(
    await page.poll('window.__disk.tasks', (text) => text.includes('repeat:1w')),
    '- [ ] Call the tiler repeat:1w\n',
  );
});

test(
  'one save that changes several metadata fields asks about every change in one dialog',
  { timeout: 60000 },
  async (t) => {
    const later = dayFromToday(14);
    const page = await openApp(t, {
      tasks: `- [ ] Renew passport when:${YESTERDAY} due:${TODAY} repeat:weekly done:${YESTERDAY}\n`,
    });
    await page.evaluate(click('[data-view="today"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Renew passport'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(EDITING);
    await page.evaluate(renameTo(`Renew passport when:${IN_A_WEEK} due:${later} repeat:daily done:${TODAY}`));
    await page.evaluate(press('Enter'));
    assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
    assert.equal(await page.evaluate(OVERWRITE_HEAD), 'Change these details?');
    assert.deepEqual(await page.evaluate(OVERWRITE_ITEMS), [
      question('When', movedDay(YESTERDAY, TODAY), movedDay(IN_A_WEEK, TODAY)),
      question('Due day', movedDay(TODAY, TODAY), movedDay(later, TODAY)),
      question('Repeat', 'Weekly', 'Daily'),
      question('Done', movedDay(YESTERDAY, TODAY), movedDay(TODAY, TODAY)),
    ]);
    await page.evaluate(click('[data-overwrite] .pt-btn--primary'));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('repeat:daily')),
      `- [ ] Renew passport when:${IN_A_WEEK} due:${later} repeat:daily done:${TODAY}\n`,
    );
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false);
  },
);
