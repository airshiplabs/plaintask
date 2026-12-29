import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movedToast } from '../../packages/core/src/folder.ts';
import { dayFromToday } from '../clock.mjs';
import {
  INBOX,
  IN_A_WEEK,
  LATER,
  ROWS,
  TASKS,
  TODAY,
  TOMORROW,
  YESTERDAY,
  click,
  js,
  open,
  openApp,
  openViews,
} from './harness.mjs';
import {
  BADGES,
  CARD,
  COMPOSER_OPEN,
  CURRENT,
  DOCK,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  PICKER_OPEN,
  RENAME,
  RETURN,
  SIDES,
  STAYING_TOASTS,
  TASK_WRITES,
  TEXT,
  TOAST,
  TODAY_TITLES,
  UPCOMING_TITLES,
  WRITES,
  doubleClick,
  pickDay,
  press,
  renameTo,
  type,
} from './selectors.mjs';

test(
  'a task created with a when leaves for the list that day belongs to, and the move toast names it',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Buy milk'],
      'precondition: the Inbox did not show',
    );
    const add = async (title) => {
      await page.evaluate(press('n'));
      await page.evaluate(type(title));
      await page.evaluate(RETURN);
    };
    const toastCount = () => page.evaluate(STAYING_TOASTS + '.length');
    const lastButton = () =>
      page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast button")].at(-1).textContent');
    await add(`Renew passport when:${IN_A_WEEK}`);
    assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n', 'the Inbox file stays as it was');
    assert.match(
      await page.poll('window.__disk.tasks', (text) => text.includes('Renew passport')),
      new RegExp(`^- \\[ \\] Renew passport when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n$`),
    );
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk'], 'the task leaves the Inbox');
    assert.deepEqual(await page.evaluate(BADGES), ['1', ''], 'Upcoming is not counted on the Inbox or Today');
    assert.deepEqual(await page.poll(STAYING_TOASTS, (toasts) => toasts.length === 1), [
      movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY),
    ]);
    assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(await page.poll(CURRENT, (current) => current[0] === 'upcoming'), ['upcoming']);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Renew passport']);
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Renew passport');
    assert.equal(
      await page.evaluate(
        `document.querySelector('[data-row="0:Renew passport"] .pt-task').classList.contains('is-entering')`,
      ),
      true,
      'Show should mark the row',
    );

    await open(page, 'inbox', ['Buy milk']);
    await add(`Call the tiler when:${TODAY}`);
    assert.equal(
      (await page.poll(STAYING_TOASTS, (toasts) => toasts.length === 1)).at(-1),
      movedToast('inbox', 'tasks', { when: TODAY }, TODAY),
    );
    assert.equal(await lastButton(), 'Show');
    await add(`File the papers when:${YESTERDAY}`);
    assert.equal(
      (await page.poll(STAYING_TOASTS, (toasts) => toasts.length === 2)).at(-1),
      'Moved to Today',
      'a past when is Today',
    );
    await add('Learn to sail when:someday');
    assert.equal((await page.poll(STAYING_TOASTS, (toasts) => toasts.length === 3)).at(-1), 'Moved to Anytime');
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
    const stayed = await toastCount();
    await add(`Pay rent due:${TODAY}`);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy milk', 'Pay rent'],
      'a due alone stays in the Inbox',
    );
    assert.equal(await toastCount(), stayed, 'a task that stays in the list on screen shows no toast');
    await add('Water plants when:notaday');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.includes('Water plants when:notaday')),
      ['Buy milk', 'Pay rent', 'Water plants when:notaday'],
      'a when this writer does not know is words',
    );
    assert.equal(await toastCount(), stayed);
    assert.match(
      await page.evaluate('window.__disk.inbox'),
      new RegExp(`^- \\[ \\] Buy milk\\n- \\[ \\] Pay rent due:${TODAY}\\n- \\[ \\] Water plants when:notaday\\n$`),
    );

    await add(`Book flights when:${LATER}`);
    await add(`See the dentist when:${IN_A_WEEK}`);
    assert.equal(
      await page.poll(STAYING_TOASTS, (toasts) => toasts.length === stayed + 2).then((toasts) => toasts.length),
      stayed + 2,
      'two tasks created one after another each say where they went',
    );
    assert.match(
      await page.evaluate('window.__disk.tasks'),
      new RegExp(
        `Book flights when:${LATER} \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n$`,
      ),
    );
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Pay rent', 'Water plants when:notaday']);

    await open(page, 'today', ['Call the tiler', 'File the papers']);
    const beforeToday = await toastCount();
    await add(`Ring the bank when:${TODAY}`);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), [
      'Call the tiler',
      'File the papers',
      'Ring the bank',
    ]);
    assert.equal(await toastCount(), beforeToday, 'a when of today leaves the task in Today');
    await add(`Order the cake when:${IN_A_WEEK}`);
    assert.equal(
      (await page.poll(STAYING_TOASTS, (toasts) => toasts.length === beforeToday + 1)).at(-1),
      movedToast('today', 'tasks', { when: IN_A_WEEK }, TODAY),
    );
    assert.match(
      await page.evaluate('window.__disk.tasks'),
      new RegExp(`- \\[ \\] Ring the bank when:${TODAY}\\n- \\[ \\] Order the cake when:${IN_A_WEEK}\\n$`),
      'a task added outside the Inbox gets no id',
    );

    const otherDay = dayFromToday(4);
    await open(page, 'upcoming', ['Book flights', 'Renew passport', 'See the dentist', 'Order the cake']);
    const beforeUpcoming = await toastCount();
    await add(`Paint the fence when:${otherDay}`);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === 'Paint the fence'), [
      'Paint the fence',
      'Book flights',
      'Renew passport',
      'See the dentist',
      'Order the cake',
    ]);
    assert.equal(await toastCount(), beforeUpcoming, 'another later day stays in Upcoming');
    await add(`Mow the lawn when:${TODAY}`);
    assert.equal(
      (await page.poll(STAYING_TOASTS, (toasts) => toasts.length === beforeUpcoming + 1)).at(-1),
      'Moved to Today',
    );

    await open(page, 'inbox', ['Buy milk', 'Pay rent', 'Water plants when:notaday']);
    await add('Sort the shed');
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.at(-1) === 'Sort the shed'), [
      'Buy milk',
      'Pay rent',
      'Water plants when:notaday',
      'Sort the shed',
    ]);
    const beforePick = await toastCount();
    await page.evaluate(doubleClick('[data-row="0:Sort the shed"] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(click(CARD + ' [data-card-open="when"]'));
    await page.poll(PICKER_OPEN);
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.match(
      await page.poll('window.__disk.tasks', (text) => text.includes('Sort the shed')),
      new RegExp(`Sort the shed when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n`),
    );
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      ['Buy milk', 'Pay rent', 'Water plants when:notaday'],
      'a day picked on a task just created moves it out of the Inbox',
    );
    assert.equal(
      (await page.poll(STAYING_TOASTS, (toasts) => toasts.length === beforePick + 1)).at(-1),
      movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY),
    );
    assert.equal(await lastButton(), 'Undo', 'a picked when keeps Undo, as it does on a task that was already there');
  },
);

test('a title made only of when: tokens is refused', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Buy milk'],
    'precondition: the Inbox did not show',
  );
  const add = async (title) => {
    await page.evaluate(press('n'));
    await page.evaluate(type(title));
    await page.evaluate(RETURN);
  };
  await add('when:tomorrow   when:today');
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(
    await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'),
    'true',
  );
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.deepEqual(await page.evaluate(WRITES), []);
  assert.deepEqual(await page.evaluate(TASK_WRITES), []);

  await page.evaluate(type('  when:today when:tomorrow when:monday  '));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.deepEqual(await page.evaluate(WRITES), []);

  await page.evaluate(type('Call the tiler when:tomorrow when:today'));
  await page.evaluate(RETURN);
  assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n');
  assert.match(
    await page.poll('window.__disk.tasks', (text) => text.includes('Call the tiler')),
    new RegExp(`^- \\[ \\] Call the tiler when:${TOMORROW} \\^[a-z0-9]{6}\\n$`),
  );
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  assert.equal(await page.poll(COMPOSER_OPEN, (open) => !open), false);
});

test("a when word is taken out of a new task's name", { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', tasks: `- [ ] Plan the trip when:${IN_A_WEEK}\n` });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Buy milk'],
    'precondition: the Inbox did not show',
  );
  const add = async (title) => {
    await page.evaluate(press('n'));
    await page.evaluate(type(title));
    await page.evaluate(RETURN);
  };
  const [y, m, d] = TODAY.split('-').map(Number);
  const week = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const weekday = (offset) => week[new Date(Date.UTC(y, m - 1, d + offset)).getUTCDay()];
  const onDay = dayFromToday(3);

  await add('Call mom when:tomorrow');
  assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n', 'the Inbox file stays as it was');
  assert.match(
    await page.poll('window.__disk.tasks', (text) => text.includes('Call mom')),
    new RegExp(`Call mom when:${TOMORROW} \\^[a-z0-9]{6}\\n`),
  );
  assert.equal(
    (await page.poll(TOAST, (toasts) => toasts.at(-1) === movedToast('inbox', 'tasks', { when: TOMORROW }, TODAY))).at(
      -1,
    ),
    movedToast('inbox', 'tasks', { when: TOMORROW }, TODAY),
  );
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);

  await add('Ring the bank when:today');
  assert.equal((await page.poll(TOAST, (toasts) => toasts.at(-1) === 'Moved to Today')).at(-1), 'Moved to Today');
  await add(`See the vet when:${weekday(3)}`);
  assert.match(
    await page.poll('window.__disk.tasks', (text) => text.includes('See the vet')),
    new RegExp(`See the vet when:${onDay} \\^[a-z0-9]{6}\\n`),
  );
  assert.equal(
    (await page.poll(TOAST, (toasts) => toasts.at(-1) === movedToast('inbox', 'tasks', { when: onDay }, TODAY))).at(-1),
    movedToast('inbox', 'tasks', { when: onDay }, TODAY),
  );
  await add('Learn to sail when:someday');
  assert.equal((await page.poll(TOAST, (toasts) => toasts.at(-1) === 'Moved to Anytime')).at(-1), 'Moved to Anytime');
  const passportDay = dayFromToday(11);
  await add(`Renew passport when:${passportDay}`);
  const passportWhere = movedToast('inbox', 'tasks', { when: passportDay }, TODAY);
  assert.equal((await page.poll(TOAST, (toasts) => toasts.at(-1) === passportWhere)).at(-1), passportWhere);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Renew passport when:${passportDay}`));
  assert.doesNotMatch(await page.evaluate('window.__disk.tasks'), /when:tomorrow|when:today/);

  await add('Water plants when:notaday');
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.at(-1) === 'Water plants when:notaday'), [
    'Buy milk',
    'Water plants when:notaday',
  ]);

  await open(page, 'today', ['Ring the bank']);
  const beforeToday = (await page.evaluate(TOAST)).length;
  await add('Fold laundry when:today');
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Ring the bank', 'Fold laundry']);
  assert.equal((await page.evaluate(TOAST)).length, beforeToday, 'a when of today leaves the task in Today');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Fold laundry when:${TODAY}\n$`));

  await add('Pack the bag when:tomorrow');
  assert.equal(
    (await page.poll(TOAST, (toasts) => toasts.at(-1) === movedToast('today', 'tasks', { when: TOMORROW }, TODAY))).at(
      -1,
    ),
    movedToast('today', 'tasks', { when: TOMORROW }, TODAY),
  );

  const upcoming = ['Call mom', 'Pack the bag', 'See the vet', 'Plan the trip', 'Renew passport'];
  await open(page, 'upcoming', upcoming);
  const beforeUpcoming = (await page.evaluate(TOAST)).length;
  await add('Oil the hinge when:tomorrow');
  assert.deepEqual(await page.poll(ROWS, (rows) => rows[2] === 'Oil the hinge'), [
    'Call mom',
    'Pack the bag',
    'Oil the hinge',
    ...upcoming.slice(2),
  ]);
  assert.equal((await page.evaluate(TOAST)).length, beforeUpcoming, 'another later day stays in Upcoming');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Oil the hinge when:${TOMORROW}\n$`));
  assert.doesNotMatch(await page.evaluate('window.__disk.tasks'), /when:tomorrow/);

  await add('Mend the gate when:nextweek');
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.includes('Mend the gate when:nextweek')), [
    'Call mom',
    'Pack the bag',
    'Oil the hinge',
    'Mend the gate when:nextweek',
    ...upcoming.slice(2),
  ]);
  assert.match(
    await page.evaluate('window.__disk.tasks'),
    new RegExp(`Mend the gate when:nextweek when:${TOMORROW}\n$`),
  );

  await open(page, 'anytime', ['Learn to sail']);
  await add('Read the manual when:tomorrow');
  assert.equal(
    (
      await page.poll(TOAST, (toasts) => toasts.at(-1) === movedToast('anytime', 'tasks', { when: TOMORROW }, TODAY))
    ).at(-1),
    movedToast('anytime', 'tasks', { when: TOMORROW }, TODAY),
  );
  assert.deepEqual(await page.evaluate(ROWS), ['Learn to sail']);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Read the manual when:${TOMORROW}\n$`));
  await add('Sort the shed when:notaday');
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.at(-1) === 'Sort the shed when:notaday'), [
    'Learn to sail',
    'Sort the shed when:notaday',
  ]);
  assert.match(await page.evaluate('window.__disk.tasks'), /Sort the shed when:notaday\n$/);
});

test(
  'ticking a task in Today completes it in Tasks.md, lowers the Today and Dock counts, and Undo brings it back',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(click('[data-list] .pt-check'));
    assert.deepEqual(
      await page.evaluate(BADGES),
      ['3', '2'],
      'the Today count should drop at once, and the Inbox count stay',
    );
    assert.deepEqual(await page.poll(TASK_WRITES, (w) => w.length === 1), [
      TASKS.replace(
        `- [ ] Call the tiler when:${TODAY} #call`,
        `- [x] Call the tiler when:${TODAY} #call done:${TODAY}`,
      ),
    ]);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Pay the invoice', 'Renew passport']);
    assert.equal(await page.poll(DOCK, (n) => n === 5), 5);
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), TODAY_TITLES);
    assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'Undo should restore the file exactly');
    assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md is not touched');
  },
);

test('renaming a task keeps its dates and tags, in the file its list is read from', { timeout: 60000 }, async (t) => {
  const page = await openViews(t);
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  assert.equal(
    await page.poll(`document.querySelector(${js(RENAME)})?.value ?? null`),
    'Book flights',
    'the field should hold the words only',
  );
  await page.evaluate(renameTo('Book trains'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(WRITES, (w) => w.length === 1), [INBOX.replace('Book flights', 'Book trains')]);
  assert.deepEqual((await page.evaluate(SIDES))[1], ['Book trains', '', 'Tomorrow']);

  await open(page, 'upcoming', UPCOMING_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  await page.poll(`document.querySelector(${js(RENAME)}) !== null`);
  await page.evaluate(renameTo('Plan the holiday'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(TASK_WRITES, (w) => w.length === 1), [
    TASKS.replace('Plan the trip', 'Plan the holiday'),
  ]);
});
