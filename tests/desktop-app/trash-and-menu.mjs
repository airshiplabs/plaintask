import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  INBOX,
  INBOX_TITLES,
  IN_A_WEEK,
  LONG_AGO,
  ROWS,
  TASKS,
  TODAY,
  TOMORROW,
  TRASH,
  YESTERDAY,
  click,
  js,
  open,
  openViews,
  show,
} from './harness.mjs';
import {
  ASKS,
  BADGES,
  CARD,
  COMPOSER_OPEN,
  FOCUSED_ROW,
  HEADER,
  HEAD_BUTTONS,
  LAST_TOAST_BUTTON,
  MENU_LABELS,
  PICKER_OPEN,
  REPEAT_OPEN,
  TASK_WRITES,
  TEXT,
  TOAST,
  TOASTS,
  TODAY_TITLES,
  TRASH_TITLES,
  TRASH_WRITES,
  WRITES,
  chooseFromMenu,
  doubleClick,
  headButton,
  openFromMenu,
  pickDay,
  press,
  rightClickRow,
  ticked,
} from './selectors.mjs';

test(
  "Backspace and the card's Move to Trash button delete a task of Tasks.md, and a deleted task leaves every list",
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    assert.equal(
      await page.evaluate(
        'document.querySelectorAll("[data-list] .pt-trash-btn, [data-list] [data-card-trash]").length',
      ),
      0,
      'a row shows no trash button',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    assert.equal(
      await page.evaluate('document.querySelector(".app__card [data-card-trash]").getAttribute("aria-label")'),
      'Move to Trash',
    );
    await page.evaluate(click('.app__card [data-card-trash]'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Pay the invoice', 'Renew passport']);
    assert.match(
      (await page.poll(TRASH_WRITES, (w) => w.length === 1))[0],
      new RegExp(
        '^- \\[ \\] Call the tiler when:' + TODAY + ' #call from:Tasks\\.md deleted:' + TODAY + ' \\^[a-z0-9]{6}\\n$',
      ),
    );
    assert.deepEqual(await page.evaluate(BADGES), ['3', '2']);

    await page.evaluate(press('Backspace'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Renew passport']);
    const tasks = (await page.poll(TASK_WRITES, (w) => w.length === 2)).at(-1);
    assert.equal(
      tasks,
      TASKS.replace(`- [ ] Call the tiler when:${TODAY} #call\n`, '').replace(
        `- [ ] Pay the invoice due:${YESTERDAY}\n`,
        '',
      ),
    );
    assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md is not touched');

    await page.evaluate(show('trash'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Call the tiler', 'Pay the invoice'],
      'both show in Trash, in the order they were deleted on the same day',
    );
  },
);

test(
  'Trash shows the deleted tasks under one heading per day, newest first, with Restore and no checkbox, count or New task',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, { trash: TRASH });
    assert.equal(await page.evaluate(TEXT('[data-view="trash"]')), 'Trash', 'the sidebar item should carry no count');
    await open(page, 'trash', TRASH_TITLES);
    assert.deepEqual(await page.evaluate(HEADER), ['Trash', null]);
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash'], 'Trash has no New task button');
    assert.equal(
      await page.evaluate('document.querySelectorAll("[data-list] .pt-check, [data-list] .pt-trash-btn").length'),
      0,
    );
    const groups = await page.evaluate(
      '[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-group-h")?.textContent ?? null, li.querySelector(".pt-task__title").textContent, li.querySelector(".pt-restore").getAttribute("aria-label")])',
    );
    assert.deepEqual(
      groups.map(([, title, restore]) => [title, restore]),
      TRASH_TITLES.map((title) => [title, 'Restore: ' + title]),
    );
    assert.match(groups[0][0], /^Yesterday (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}( \d{4})?$/);
    assert.equal(groups[1][0], null, 'a day has one heading, over its first row');
    assert.match(groups[2][0], /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    assert.deepEqual(
      await page.evaluate(BADGES),
      ['3', '3'],
      'a deleted task planned for today is not counted in Today',
    );

    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Old receipt', 'j should move to the first row');
    for (const key of ['n', 'Enter', 't', 'r', 'Delete', 'Backspace']) await page.evaluate(press(key));
    await page.evaluate(
      'document.querySelector("[data-list] .pt-task__title").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))',
    );
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'N should not open the form in Trash');
    assert.equal(
      await page.evaluate(
        'document.querySelector("[data-repeat]").open || document.querySelector("[data-list] input") !== null',
      ),
      false,
      'a deleted task cannot be renamed or made to repeat',
    );
    assert.deepEqual(await page.evaluate(ROWS), TRASH_TITLES);
    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES), await page.evaluate(TRASH_WRITES)],
      [[], [], []],
      'nothing is written',
    );
  },
);

test(
  'Restore moves a task to the end of the list it was deleted from, without from and deleted',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, { trash: TRASH });
    await open(page, 'trash', TRASH_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Old rope');
    await page.evaluate('document.activeElement.click()');
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Old receipt', 'Old shoes']);
    assert.deepEqual(await page.poll(TASK_WRITES, (w) => w.length === 1), [
      TASKS + `- [ ] Old rope when:${TODAY} ^ghi789\n`,
    ]);
    assert.deepEqual(await page.poll(TRASH_WRITES, (w) => w.length === 1), [
      TRASH.replace(`- [ ] Old rope when:${TODAY} from:Tasks.md deleted:${YESTERDAY} ^ghi789\n`, ''),
    ]);
    assert.ok(
      await page.evaluate('window.__disk.calls.indexOf("write_tasks") < window.__disk.calls.indexOf("write_trash")'),
      'the list is saved first, so a failure cannot lose the task',
    );
    assert.deepEqual(await page.evaluate(TOASTS), ['Restored']);
    assert.equal(
      await page.poll(FOCUSED_ROW, (title) => title === 'Old shoes'),
      'Old shoes',
      'the keyboard should stay in the list',
    );
    assert.deepEqual(
      await page.poll(BADGES, (b) => b[1] === '4'),
      ['3', '4'],
      'it is planned for today, so Today counts it again',
    );

    await page.evaluate(click('[data-list] .pt-restore'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Old shoes']);
    assert.deepEqual(
      await page.poll(WRITES, (w) => w.length === 1),
      [INBOX + `- [x] Old receipt done:${LONG_AGO} ^def456\n`],
      'a ticked task goes back ticked',
    );
    await open(page, 'today', [...TODAY_TITLES, 'Old rope']);
  },
);

test(
  'a delete that cannot be saved says why, puts the row back and leaves the files as they were',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, {
      inboxWriteError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied',
    });
    await page.evaluate(press('j'));
    await page.evaluate(press('Delete'));
    assert.deepEqual(
      await page.poll(TOASTS, (toasts) => toasts.length === 1 && !toasts[0].startsWith('Moved to Trash')),
      ['Could not save /Users/test/Tasks/Inbox.md: Permission denied'],
      'the toast that said the delete worked should go, with its Undo',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), INBOX_TITLES);
    assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
    assert.deepEqual(
      [await page.evaluate('window.__disk.inbox'), await page.evaluate('window.__disk.trash')],
      [INBOX, ''],
      'Trash.md is put back as it was',
    );
  },
);

test(
  'Empty Trash asks in the header first, Cancel and Escape take the question away, and Delete forever removes every task and keeps the other lines',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, { trash: TRASH });
    await open(page, 'trash', TRASH_TITLES);
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
    assert.equal(
      await page.evaluate('document.querySelector("[data-head] .pt-btn").className'),
      'pt-btn pt-btn--ghost',
    );

    await page.evaluate(headButton('Empty Trash'));
    assert.equal(await page.evaluate(ASKS), 'Delete 3 tasks forever?');
    assert.deepEqual(
      await page.evaluate(HEAD_BUTTONS),
      ['Cancel', 'Delete forever'],
      "the question takes the button's place",
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-confirm] .pt-btn--danger").textContent'),
      'Delete forever',
    );
    assert.equal(
      await page.evaluate('document.activeElement.textContent'),
      'Cancel',
      'the keyboard starts on Cancel, so Return deletes nothing',
    );
    await page.evaluate(headButton('Cancel'));
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
    assert.equal(
      await page.evaluate('document.activeElement.textContent'),
      'Empty Trash',
      'the keyboard goes back to the button',
    );

    await page.evaluate(headButton('Empty Trash'));
    assert.equal(await page.evaluate(press('Escape')), false, 'Escape should be taken by the app');
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
    await page.evaluate(headButton('Empty Trash'));
    await page.evaluate(show('inbox'));
    await open(page, 'trash', TRASH_TITLES);
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash'], 'leaving Trash takes the question away');
    assert.deepEqual(await page.evaluate(ROWS), TRASH_TITLES);
    assert.deepEqual(await page.evaluate(TRASH_WRITES), [], 'nothing is deleted until Delete forever');

    await page.evaluate(headButton('Empty Trash'));
    await page.evaluate(
      'document.querySelector("[data-confirm] .pt-btn--danger").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }))',
    );
    assert.deepEqual(
      [await page.evaluate(ASKS), await page.evaluate(TRASH_WRITES)],
      ['Delete 3 tasks forever?', []],
      'the second click of a double-click on Empty Trash lands on Delete forever, and deletes nothing',
    );
    await page.evaluate(headButton('Delete forever'));
    assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
    assert.deepEqual(
      await page.evaluate(TRASH_WRITES),
      ['# Trash\n\n'],
      'every task and the line that belongs to one is gone, and the heading stays',
    );
    assert.deepEqual(await page.evaluate(HEAD_BUTTONS), [], 'an empty Trash has no Empty Trash button');
    assert.deepEqual(await page.evaluate(TOASTS), [], 'no toast, and no Undo');
    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)],
      [[], []],
      'the other files are not written',
    );
    assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
  },
);

test(
  'the Empty Trash question counts the tasks as they are now, and goes with the last one',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, {
      trash: `- [ ] One from:Inbox.md deleted:${TODAY} ^aaaaaa\n- [ ] Two from:Inbox.md deleted:${TODAY} ^bbbbbb\n`,
    });
    await open(page, 'trash', ['One', 'Two']);
    await page.evaluate(headButton('Empty Trash'));
    assert.equal(await page.evaluate(ASKS), 'Delete 2 tasks forever?');
    await page.evaluate(click('[data-list] .pt-restore'));
    assert.equal(await page.poll(ASKS, (asks) => asks !== 'Delete 2 tasks forever?'), 'Delete 1 task forever?');
    await page.evaluate(click('[data-list] .pt-restore'));
    assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
    assert.deepEqual([await page.evaluate(ASKS), await page.evaluate(HEAD_BUTTONS)], [null, []]);

    const none = await openViews(t);
    await none.evaluate(show('trash'));
    assert.equal(await none.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
    assert.deepEqual(await none.evaluate(HEAD_BUTTONS), [], 'a folder with no Trash.md has no Empty Trash button');
  },
);

test('an Empty Trash that cannot be saved says why and keeps the tasks', { timeout: 60000 }, async (t) => {
  const page = await openViews(t, {
    trash: TRASH,
    writeError: 'Could not save /Users/test/Tasks/Trash.md: Permission denied',
  });
  await open(page, 'trash', TRASH_TITLES);
  await page.evaluate(headButton('Empty Trash'));
  await page.evaluate(headButton('Delete forever'));
  assert.deepEqual(await page.poll(TOASTS, (toasts) => toasts.length === 1), [
    'Could not save /Users/test/Tasks/Trash.md: Permission denied',
  ]);
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), TRASH_TITLES);
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
  assert.equal(await page.evaluate('window.__disk.trash'), TRASH);
});

test(
  "a right-click on a row opens the task's menu, and each choice does what its key or button does",
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    assert.equal(await page.evaluate(rightClickRow('Buy milk')), false, 'the web page menu should not open');
    assert.deepEqual(await page.poll(MENU_LABELS), [
      'When…',
      'Due…',
      'Repeat…',
      '-',
      'Rename',
      'Complete',
      '-',
      'Move to Trash',
    ]);
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard moves to the row the menu is for');

    await page.evaluate(chooseFromMenu('repeat'));
    assert.equal(await page.evaluate(REPEAT_OPEN), true, 'Repeat… opens the repeat dialog');
    assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Buy milk');
    await page.evaluate(click('[data-repeat-cancel] button'));

    await page.evaluate(rightClickRow('Book flights'));
    await page.evaluate(chooseFromMenu('rename'));
    assert.equal(
      await page.evaluate('document.activeElement.getAttribute("aria-label")'),
      'Rename: Book flights',
      "Rename opens the card's title field",
    );
    await page.evaluate(press('Escape'));

    await page.evaluate(rightClickRow('Buy milk'));
    await page.evaluate(chooseFromMenu('complete'));
    assert.equal(
      await page.poll(WRITES, (writes) => writes.length > 0).then((w) => w.at(-1)),
      INBOX.replace('- [ ] Buy milk', ticked('Buy milk')),
    );
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Completed');

    await page.evaluate(rightClickRow('Book flights'));
    await page.evaluate(chooseFromMenu('trash'));
    assert.match(
      await page.poll('window.__disk.trash', (text) => text.includes('Book flights')),
      /^- \[ \] Book flights when:\S+ from:Inbox\.md deleted:/,
    );
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Trash');

    await page.evaluate(show('trash'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.includes('Book flights')), ['Book flights']);
    await page.evaluate(rightClickRow('Book flights'));
    assert.deepEqual(
      await page.poll(MENU_LABELS, (labels) => labels?.length === 1),
      ['Restore'],
      'a Trash row offers Restore only',
    );
    await page.evaluate(chooseFromMenu('restore'));
    assert.equal(await page.poll('window.__disk.trash', (text) => !text.includes('Book flights')), '');
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Restored');
  },
);

test(
  'a day picker opened from the task menu while an Undo toast is leaving stays open',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await page.poll(openFromMenu('Book flights', 'due'));
    await page.evaluate(pickDay(IN_A_WEEK));
    await page.poll(TOAST, (toasts) => toasts.at(-1)?.startsWith('Due'));
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(
      await page.poll(openFromMenu('Book flights', 'when')),
      true,
      'precondition: When… did not open the day picker',
    );
    await page.poll(TOAST, (toasts) => toasts.length === 0);
    await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
    assert.equal(
      await page.evaluate(PICKER_OPEN),
      true,
      'the toast stack scrolling as the toast goes leaves the picker open',
    );
    assert.equal(
      await page.evaluate('document.activeElement.dataset.pick'),
      TOMORROW,
      "with the keyboard on the task's day",
    );
  },
);
