import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movedToast } from '../../packages/core/src/folder.ts';
import {
  INBOX,
  INBOX_TITLES,
  LATER,
  ROWS,
  TASKS,
  TODAY,
  TOMORROW,
  YESTERDAY,
  open,
  openViews,
  show,
} from './harness.mjs';
import {
  ANYTIME_TITLES,
  BADGES,
  DOCK,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  RETURN,
  TASK_WRITES,
  TEXT,
  TOAST,
  TODAY_TITLES,
  UPCOMING_TITLES,
  WRITES,
  press,
  type,
} from './selectors.mjs';

test(
  'T on an Inbox row moves its lines to the end of Tasks.md with when:<today> and an id, and Undo puts them back where they were',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(press('t')), false, 'T on a row should be taken by the app');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Book flights', 'Typed for today'],
      'the task should leave the Inbox',
    );
    const [moved] = await page.evaluate(TASK_WRITES);
    const ref = moved.match(/ \^([a-z0-9]{6})\n/)?.[1];
    assert.ok(ref, 'the moved task should get an id of six characters: ' + moved);
    assert.equal(
      moved,
      TASKS + `- [ ] Buy milk when:${TODAY} ^${ref}\n  - [ ] oat\n`,
      'its line and the line that belongs to it go to the end of Tasks.md',
    );
    assert.deepEqual(
      await page.evaluate(WRITES),
      [INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', '')],
      'Inbox.md loses those lines and nothing else',
    );
    assert.ok(
      await page.evaluate('window.__disk.calls.indexOf("write_tasks") < window.__disk.calls.indexOf("write_inbox")'),
      'Tasks.md is saved first, so a failure cannot lose the task',
    );
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Book flights',
      'the keyboard should move to the row that took its place',
    );
    assert.deepEqual(await page.evaluate(BADGES), ['2', '4']);
    assert.equal(await page.evaluate(DOCK), 6, 'a move from the Inbox to Today leaves the Dock count as it was');
    assert.deepEqual(await page.evaluate(TOAST), ['Moved to Today']);

    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      INBOX_TITLES,
      'Undo should bring the task back to its place in the Inbox',
    );
    assert.equal(
      await page.evaluate('window.__disk.inbox'),
      INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`),
      'the lines are back where they were; the id stays',
    );
    assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'Tasks.md is as it was');

    await page.evaluate(show('inbox'));
    await page.evaluate(press('k'));
    await page.evaluate(press('j'));
    await page.evaluate(press('j'));
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Typed for today',
      'precondition: the third row does not have the keyboard',
    );
    await page.evaluate(press('T'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Buy milk', 'Book flights']);
    assert.match(
      await page.evaluate('window.__disk.tasks'),
      new RegExp(`\\n- \\[ \\] Typed for today when:${TODAY} \\^[a-z0-9]{6}\\n$`),
      'a when already written for today is kept as it is',
    );
    await open(page, 'today', [...TODAY_TITLES, 'Typed for today']);
  },
);

test(
  'a move whose second save fails puts the first file back, says why, and leaves the task in the Inbox',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, {
      inboxWriteError: 'Inbox.md is read-only or locked, so Plaintask will not change it.',
    });
    await page.evaluate(press('j'));
    await page.evaluate(press('t'));
    assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), [
      'Inbox.md is read-only or locked, so Plaintask will not change it.',
    ]);
    assert.equal(
      (await page.poll(TASK_WRITES, (w) => w.length === 2)).at(-1),
      TASKS,
      'Tasks.md should be put back as it was',
    );
    assert.deepEqual(await page.evaluate(ROWS), INBOX_TITLES);
    assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
  },
);

test(
  'T in Today takes a plan away, T in Upcoming and Anytime plans for today, and each move has Undo',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    for (let i = 0; i < 3; i++) await page.evaluate(press('j'));
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Renew passport',
      'precondition: the third Today row does not have the keyboard',
    );
    await page.evaluate(press('t'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Call the tiler', 'Pay the invoice'],
      'a task whose plan is taken away leaves Today',
    );
    assert.equal(
      (await page.evaluate(TASK_WRITES)).at(-1),
      TASKS.replace(` when:${YESTERDAY}T09:00`, ''),
      'its when is removed and its line stays in Tasks.md',
    );
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay the invoice');
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Anytime');
    assert.deepEqual(await page.evaluate(BADGES), ['3', '2']);
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      TODAY_TITLES,
      'Undo should bring the task back',
    );
    assert.equal(
      await page.evaluate('window.__disk.tasks'),
      TASKS,
      'Undo should restore the when as it was written, time included',
    );

    await page.evaluate(press('k'));
    await page.evaluate(press('j'));
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Pay the invoice',
      'precondition: the overdue row does not have the keyboard',
    );
    let writes = (await page.evaluate(TASK_WRITES)).length;
    await page.evaluate(press('t'));
    assert.equal(
      (await page.poll(TASK_WRITES, (w) => w.length === writes + 1)).at(-1),
      TASKS.replace(`due:${YESTERDAY}`, `due:${YESTERDAY} when:${TODAY}`),
      'T on a task that is in Today only by its due date plans it',
    );
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Planned for today');
    await page.evaluate(press('t'));
    assert.equal(
      (await page.poll(TASK_WRITES, (w) => w.length === writes + 2)).at(-1),
      TASKS,
      'T again removes the plan',
    );
    assert.deepEqual(await page.evaluate(ROWS), TODAY_TITLES, 'a task that is due stays in Today without a plan');
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Plan removed');

    await open(page, 'upcoming', UPCOMING_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('t'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['See the dentist']);
    assert.equal(
      await page.evaluate('window.__disk.tasks'),
      TASKS.replace(`Plan the trip when:${TOMORROW}`, `Plan the trip when:${TODAY}`),
      'the when is changed in place',
    );
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Today');

    await open(page, 'anytime', ANYTIME_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('j'));
    await page.evaluate(press('t'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Learn to sail']);
    assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`- \\[ \\] Sort the shed when:${TODAY}\\n`));
    assert.deepEqual(await page.evaluate(WRITES), [], 'none of this touches Inbox.md');
    assert.deepEqual(await page.evaluate(BADGES), ['3', '5']);
  },
);

test(
  "a task is added to the file of the list that shows, with that list's day, and one that belongs in another list goes there with a toast",
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    const add = async (title) => {
      await page.evaluate(press('n'));
      await page.evaluate(type(title));
      await page.evaluate(RETURN);
    };
    await add('Feed the cat');
    assert.deepEqual(
      await page.poll(WRITES, (w) => w.length === 1),
      [INBOX + '- [ ] Feed the cat\n'],
      'from the Inbox: the end of Inbox.md, with no when',
    );
    assert.deepEqual(await page.evaluate(TASK_WRITES), []);

    await open(page, 'today', TODAY_TITLES);
    await add('Ring the bank');
    assert.deepEqual(
      await page.poll(TASK_WRITES, (w) => w.length === 1),
      [TASKS + `- [ ] Ring the bank when:${TODAY}\n`],
      'from Today: the end of Tasks.md, for today',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 4), [...TODAY_TITLES, 'Ring the bank']);
    assert.deepEqual(await page.evaluate(TOAST), [], 'a task that shows where it was added needs no toast');

    await add(`Order the cake when:${LATER}`);
    assert.equal(
      (await page.poll(TOAST, (toasts) => toasts.length === 1)).at(-1),
      movedToast('today', 'tasks', { when: LATER }, TODAY),
    );
    assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3 && rows[0] === 'Plan the trip'),
      ['Plan the trip', 'See the dentist', 'Order the cake'],
      'Show should open Upcoming',
    );
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Order the cake');
    assert.equal(
      await page.evaluate(
        `document.querySelector('[data-row="0:Order the cake"] .pt-task').classList.contains('is-entering')`,
      ),
      true,
      'Show should mark the row',
    );

    await add('Water the garden');
    assert.match(
      (await page.poll(TASK_WRITES, (w) => w.length === 3)).at(-1),
      new RegExp(`- \\[ \\] Water the garden when:${TOMORROW}\\n$`),
      'from Upcoming: for tomorrow',
    );
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 4),
      ['Plan the trip', 'Water the garden', 'See the dentist', 'Order the cake'],
      'it shows in its place by day',
    );

    await open(page, 'anytime', ANYTIME_TITLES);
    await add('Read the manual');
    assert.match(
      (await page.poll(TASK_WRITES, (w) => w.length === 4)).at(-1),
      /- \[ \] Read the manual\n$/,
      'from Anytime: no when',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), [...ANYTIME_TITLES, 'Read the manual']);
    assert.equal((await page.evaluate(WRITES)).length, 1, 'only the add from the Inbox wrote Inbox.md');

    await add(`when:${TODAY} #call`);
    assert.equal(
      await page.poll(TEXT('[data-composer] .pt-error')),
      'Give the task a name first.',
      'fields and tags alone are not a task',
    );
  },
);
