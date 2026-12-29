import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, TODAY, click, js, openApp } from './harness.mjs';
import {
  DOCK,
  FOCUSED_ROW,
  STAYING,
  TASK_WRITES,
  TEXT,
  THREE,
  TOAST,
  WRITES,
  press,
  pressCommand,
  tick,
  ticked,
} from './selectors.mjs';

test(
  'ticking a task changes one character of the file at once, celebrates, folds the row away and offers Undo',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      ['Buy milk', 'Call mum', 'Water plants'],
      'precondition: the three tasks did not show',
    );

    await page.evaluate(tick(1));
    assert.deepEqual(
      await page.poll(WRITES, (w) => w.length > 0),
      [THREE.replace('- [ ] Call mum', ticked('Call mum'))],
      'the file should be saved before the row has folded away, with only the mark and the done date changed',
    );
    assert.deepEqual(
      await page.evaluate(
        '(row => [row.classList.contains("is-done"), row.querySelector(".pt-check").getAttribute("aria-checked"), row.querySelector(".pt-check").classList.contains("is-celebrating")])(document.querySelectorAll("[data-list] .pt-task")[1])',
      ),
      [true, 'true', true],
      'the row should be struck through, its checkbox ticked and celebrating, while it is still on screen',
    );
    assert.deepEqual(await page.evaluate(TOAST), ['Completed']);
    assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Undo');
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2', 'the count should drop at once');
    assert.equal(await page.evaluate(DOCK), 2, 'the Dock icon count should drop at once');

    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy milk', 'Water plants'],
      'the ticked row should fold away and leave the list',
    );
  },
);

test('Undo puts the task back in its place and restores the file exactly', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(tick(1));
  assert.equal((await page.poll(WRITES, (w) => w.length === 1)).length, 1, 'precondition: the tick was not saved');

  await page.evaluate(click('[data-toasts] .pt-toast button'));
  assert.deepEqual(
    await page.poll(STAYING, (rows) => rows.length === 3),
    ['Buy milk', 'Call mum', 'Water plants'],
    'the task should be back between its neighbours',
  );
  assert.equal(
    await page.evaluate('window.__disk.inbox'),
    THREE,
    'after Undo the file should be byte for byte what it was',
  );
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
  assert.equal(await page.evaluate(DOCK), 3, 'Undo should put the Dock icon count back');
  await new Promise((r) => setTimeout(r, 1300)); // longer than the hold and the fold: the cancelled fold must not take the row away after all
  assert.deepEqual(
    await page.evaluate(ROWS),
    ['Buy milk', 'Call mum', 'Water plants'],
    'the restored row should still be there once the cancelled fold would have finished',
  );
  assert.equal(
    await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[1].getAttribute("aria-checked")'),
    'false',
  );
});

test(
  'a double-click on Undo puts the task back once, and the second click does nothing',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(tick(0));
    assert.equal((await page.poll(WRITES, (w) => w.length === 1)).length, 1, 'precondition: the tick was not saved');

    await page.evaluate('(b => { b.click(); b.click(); })(document.querySelector("[data-toasts] .pt-toast button"))');
    assert.deepEqual(
      await page.poll(STAYING, (rows) => rows.length === 3),
      ['Buy milk', 'Call mum', 'Water plants'],
      'the task should be back',
    );
    await new Promise((r) => setTimeout(r, 500)); // longer than the toast's exit: a second Undo would have saved by now
    assert.equal(await page.evaluate('window.__disk.writes.length'), 2, 'the second click should not save again');
    assert.equal(await page.evaluate('window.__disk.inbox'), THREE, 'the task should stay open in the file');
    assert.deepEqual(
      await page.evaluate(STAYING),
      ['Buy milk', 'Call mum', 'Water plants'],
      'the task should stay on screen',
    );
  },
);

test(
  'a long title with no space wraps inside its row, and its toast fits the window with Undo on screen',
  { timeout: 60000 },
  async (t) => {
    const long = 'Read https://files.example.com/download/' + 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'.repeat(4);
    const page = await openApp(t, { inbox: '- [ ] ' + long + '\n- [ ] Call the tiler\n' });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 2)).length,
      2,
      'precondition: the two tasks did not show',
    );
    const [title, row] = await page.evaluate(
      '["[data-list] .pt-task__title", "[data-list] .pt-task"].map(s => document.querySelector(s).getBoundingClientRect().right)',
    );
    assert.ok(title <= row, `the title should end inside its row: title right ${title}, row right ${row}`);

    await page.evaluate(tick(0));
    const box = await page.poll(
      '(t => t && [t.getBoundingClientRect().left, t.querySelector("button").getBoundingClientRect().right])(document.querySelector("[data-toasts] .pt-toast"))',
    );
    assert.ok(
      box[0] >= 0 && box[1] <= 880,
      `the toast and its Undo button should be inside the 880 px window: left ${box[0]}, Undo right ${box[1]}`,
    );
  },
);

test('ticking the last open task shows the empty state', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [x] Done before\n- [ ] Buy milk\n' });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length > 0),
    ['Buy milk'],
    'precondition: the task did not show',
  );
  await page.evaluate(tick(0));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero');
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [x] Done before\n' + ticked('Buy milk') + '\n');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '');
  assert.equal(await page.evaluate(DOCK), 0, 'no open tasks takes the count off the Dock icon');
});

test(
  'j, k and the arrow keys move between rows, Space ticks, and the keyboard lands on the next row',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );

    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'j with no row focused should go to the first row');
    await page.evaluate(press('ArrowDown'));
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants');
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants', 'j on the last row should stay there');
    await page.evaluate(press('k'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum');
    await page.evaluate(press('ArrowUp'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk');

    await page.evaluate('document.activeElement.click()'); // what Space does on a focused button
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Call mum', 'Water plants'],
      'precondition: the ticked row did not leave',
    );
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Call mum',
      'after the row folds away the keyboard should be on the row that took its place',
    );

    await page.evaluate(press('j'));
    await page.evaluate('document.activeElement.click()');
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Call mum'],
      'precondition: the second ticked row did not leave',
    );
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Call mum',
      'with no row below, the keyboard should move to the row above',
    );
  },
);

test(
  'a mouse tick lands the keyboard on the next row even where a click does not focus a button, as in WebKit',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(
      `document.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }, true)`,
    );

    const box = await page.evaluate(
      `(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])([...document.querySelectorAll("[data-list] li")].find(li => li.querySelector(".pt-task__title").textContent === 'Buy milk').querySelector(".pt-check").getBoundingClientRect())`,
    );
    await page.mouse.click(box[0], box[1]);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Call mum', 'Water plants'],
      'precondition: the ticked row did not leave',
    );
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Call mum',
      'after a mouse tick the keyboard should be on the row that took its place',
    );
  },
);

test(
  'a click on a task selects its row in the Inbox and in Today, without ticking it',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE, tasks: '- [ ] Pay rent when:' + TODAY + '\n' });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    const titleCentre = (title) =>
      page.evaluate(
        `(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])([...document.querySelectorAll("[data-list] .pt-task__title")].find(e => e.textContent === ${js(title)}).getBoundingClientRect())`,
      );

    const milk = await titleCentre('Buy milk');
    await page.mouse.click(milk[0], milk[1]);
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Buy milk',
      'a click on an Inbox title should give its row the keyboard',
    );

    await page.evaluate(pressCommand('2'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows[0] === 'Pay rent'),
      ['Pay rent'],
      'precondition: Command-2 did not show Today',
    );
    const rent = await titleCentre('Pay rent');
    await page.mouse.click(rent[0], rent[1]);
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Pay rent',
      'a click on a Today title should give its row the keyboard',
    );

    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)],
      [[], []],
      'a click on a title should not tick the task or write anything',
    );
  },
);

test('each list keeps its selected task while another list is shown', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE, tasks: '- [ ] Pay rent when:' + TODAY + '\n' });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'precondition: j, j should select the second Inbox row');

  await page.evaluate(pressCommand('2'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows[0] === 'Pay rent'),
    ['Pay rent'],
    'precondition: Command-2 did not show Today',
  );
  assert.equal(await page.evaluate(FOCUSED_ROW), null, 'a list with no selected task yet should show no selection');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay rent', 'precondition: j should select the Today row');

  await page.evaluate(pressCommand('1'));
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: Command-1 did not show the Inbox',
  );
  assert.equal(
    await page.evaluate(FOCUSED_ROW),
    'Call mum',
    'back in the Inbox, the task selected there should be selected again',
  );

  await page.evaluate(pressCommand('2'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows[0] === 'Pay rent'),
    ['Pay rent'],
    'precondition: Command-2 did not show Today again',
  );
  assert.equal(
    await page.evaluate(FOCUSED_ROW),
    'Pay rent',
    'back in Today, the task selected there should be selected again',
  );
});
