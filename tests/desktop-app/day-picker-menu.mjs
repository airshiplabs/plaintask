import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortDate } from '../../packages/core/src/dates.ts';
import { movedToast } from '../../packages/core/src/folder.ts';
import {
  INBOX,
  IN_A_WEEK,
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
  CARD,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  PICKER_OPEN,
  THREE,
  TOAST,
  TODAY_TITLES,
  chooseFromMenu,
  doubleClick,
  openFromMenu,
  pickDay,
  press,
  renameTo,
  rightClickRow,
} from './selectors.mjs';

test(
  "When… and Due… in a row's menu open the task's card with that day picker; a When day moves an Inbox task out of the Inbox, a Due day leaves it, and Undo takes each back",
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    assert.equal(
      await page.evaluate(rightClickRow('Buy milk')),
      false,
      "the right-click is the app's, not the web page menu",
    );
    assert.equal(
      await page.evaluate(`document.querySelector(${js(CARD)})`),
      null,
      'the right-click opens the menu, not the card',
    );
    await page.evaluate(chooseFromMenu('when'));
    assert.equal(await page.poll(PICKER_OPEN), true, 'When… opens the day picker');
    assert.equal(
      await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`),
      'Buy milk',
      "on the task's card",
    );
    assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TODAY, 'the keyboard starts on today');
    await page.evaluate(pickDay(IN_A_WEEK));
    const moved = await page.poll('window.__disk.tasks', (text) => text.includes('Buy milk'));
    assert.match(
      moved,
      new RegExp(
        '- \\[ \\] Sort the shed\\n- \\[x\\] Mow the lawn done:' +
          YESTERDAY +
          '\\n- \\[ \\] Buy milk when:' +
          IN_A_WEEK +
          ' \\^[a-z0-9]{6}\\n  - \\[ \\] oat\\n$',
      ),
      'the task and its lines go to the end of Tasks.md with the day and an id',
    );
    assert.equal(await page.evaluate('window.__disk.inbox'), INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', ''));
    assert.equal(
      (await page.poll(TOAST, (toasts) => toasts.length > 0)).at(-1),
      movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY),
    );
    await page.evaluate(LAST_TOAST_BUTTON);
    const ref = /\^([a-z0-9]{6})/.exec(moved)[1];
    assert.equal(
      await page.poll('window.__disk.inbox', (text) => text.includes('Buy milk')),
      INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`),
      'Undo puts the task back where it was; the id stays, as after T',
    );
    assert.equal(await page.evaluate('window.__disk.tasks'), TASKS);

    await page.poll(ROWS, (rows) => rows.length === 3);
    assert.equal(
      await page.poll(openFromMenu('Book flights', 'due')),
      true,
      'Due… opens the day picker, once the rows Undo drew again are in place',
    );
    await page.evaluate(pickDay(IN_A_WEEK));
    const inbox = INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`);
    assert.equal(
      await page.poll('window.__disk.inbox', (text) => text.includes('due:')),
      inbox.replace(`when:${TOMORROW}`, `when:${TOMORROW} due:${IN_A_WEEK}`),
      'a Due day keeps the task in the Inbox',
    );
    assert.equal(
      (await page.poll(TOAST, (toasts) => toasts.at(-1)?.startsWith('Due'))).at(-1),
      'Due ' + shortDate(IN_A_WEEK, TODAY),
    );
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(await page.poll('window.__disk.inbox', (text) => !text.includes('due:')), inbox);
    await page.poll(TOAST, (toasts) => toasts.length === 0);

    assert.equal(await page.poll(openFromMenu('Book flights', 'when')), true, 'When… opens the day picker');
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      TOMORROW,
      "the picker opens on the task's day",
    );
    await page.evaluate(press('Escape'));
    assert.equal(await page.evaluate(PICKER_OPEN), false, 'Escape closes the picker');
    await page.evaluate(press('Escape'));
    assert.equal(
      await page.poll(`document.querySelector(${js(CARD)}) === null`),
      true,
      'a second Escape closes the card',
    );
    assert.equal(await page.evaluate('window.__disk.inbox'), inbox, 'and nothing is written');
  },
);

test(
  'P and D on a row open its card with the When or Due day picker, and a day picked there is written to that task',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(press('p')), false, 'P on a row should be taken by the app');
    assert.equal(await page.poll(PICKER_OPEN), true, 'P opens the day picker');
    assert.equal(
      await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`),
      'Call the tiler #call',
      "on the focused task's card",
    );
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      TODAY,
      "the When picker starts on the task's day",
    );
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes(`Call the tiler when:${IN_A_WEEK}`)),
      TASKS.replace(`Call the tiler when:${TODAY}`, `Call the tiler when:${IN_A_WEEK}`),
    );
    await page.poll(`document.querySelector(${js(CARD)}) === null`);

    await open(page, 'today', ['Pay the invoice', 'Renew passport']);
    await page.evaluate(press('k'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay the invoice');
    assert.equal(await page.evaluate(press('d')), false, 'D on a row should be taken by the app');
    assert.equal(await page.poll(PICKER_OPEN), true, 'D opens the day picker');
    assert.equal(
      await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`),
      'Pay the invoice',
      "on the focused task's card",
    );
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      YESTERDAY,
      "the Due picker starts on the task's due day",
    );
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.match(
      await page.poll('window.__disk.tasks', (text) => text.includes(`Pay the invoice due:${IN_A_WEEK}`)),
      new RegExp(`Pay the invoice due:${IN_A_WEEK}\\n`),
      'the due day is written to the focused task',
    );
  },
);

const TRASH_READS = 'window.__disk.calls.filter(command => command === "read_trash").length';

const toastsOnceRefusedAndReadAgain = async (page, reads) => {
  await page.poll(TRASH_READS, (count) => count >= reads + 2);
  return page.evaluate(TOAST);
};

test(
  'a day from the card or the menu, and a title from the card, that cannot be saved each say why with no toast that says it worked',
  { timeout: 60000 },
  async (t) => {
    const refused = 'Could not save /Users/test/Tasks/Inbox.md: Permission denied';
    const page = await openApp(t, { inbox: THREE, writeError: refused });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(click(CARD + ' [data-card-open="when"]'));
    assert.equal(await page.poll(PICKER_OPEN), true, 'precondition: When did not open the picker');
    let reads = await page.evaluate(TRASH_READS);
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.deepEqual(await toastsOnceRefusedAndReadAgain(page, reads), [refused], 'a When day from the card');

    await page.evaluate(rightClickRow('Call mum'));
    await page.evaluate(chooseFromMenu('due'));
    assert.equal(await page.poll(PICKER_OPEN), true, 'precondition: Due… did not open the picker');
    reads = await page.evaluate(TRASH_READS);
    await page.evaluate(pickDay(IN_A_WEEK));
    assert.deepEqual(await toastsOnceRefusedAndReadAgain(page, reads), [refused, refused], 'a Due day from the menu');

    await page.evaluate(doubleClick('[data-list] li:nth-child(3) .pt-task__title'));
    await page.evaluate(renameTo('Water the ferns'));
    reads = await page.evaluate(TRASH_READS);
    await page.evaluate(press('Enter'));
    assert.deepEqual(
      await toastsOnceRefusedAndReadAgain(page, reads),
      [refused, refused, refused],
      'a title from the card',
    );
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
    assert.equal(await page.evaluate('window.__disk.inbox'), THREE);
    assert.equal(await page.evaluate('window.__disk.tasks'), '');
  },
);
