import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, TOMORROW, click, js, openApp } from './harness.mjs';
import {
  CARD,
  CHIPS,
  EDITING,
  FOCUSED_ROW,
  RENAME,
  TASK_WRITES,
  TEXT,
  THREE,
  TOAST,
  TOOLS,
  WRITES,
  doubleClick,
  press,
  renameTo,
} from './selectors.mjs';

test(
  'Return on a focused row edits its title in place, and Return again saves only the title',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(press('j'));
    await page.evaluate(press('j'));
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Call mum',
      'precondition: the second row does not have the keyboard',
    );

    assert.equal(
      await page.evaluate(press('Enter')),
      false,
      'Return on a row should be taken by the app, so it does not press the checkbox and tick the task',
    );
    assert.equal(await page.poll(EDITING), true, 'Return should open a field for the title');
    assert.deepEqual(
      await page.evaluate(
        `(f => [f.value, f.selectionStart, f.selectionEnd, document.activeElement === f, f.getAttribute('aria-label')])(document.querySelector(${js(RENAME)}))`,
      ),
      ['Call mum', 0, 8, true, 'Rename: Call mum'],
      'the field should hold the title, all selected, with the keyboard in it',
    );
    assert.equal(
      await page.evaluate('getComputedStyle(document.querySelectorAll("[data-list] .pt-task__title")[1]).display'),
      'none',
      'the field replaces the title while it is open',
    );

    await page.evaluate(renameTo('  Call mum about Sunday  '));
    await page.evaluate(press('Enter'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[1] !== 'Call mum'), [
      'Buy milk',
      'Call mum about Sunday',
      'Water plants',
    ]);
    assert.deepEqual(
      await page.evaluate(WRITES),
      [THREE.replace('- [ ] Call mum', '- [ ] Call mum about Sunday')],
      'only the title should change in the file',
    );
    assert.equal(await page.evaluate(EDITING), false, 'the field should close');
    assert.equal(
      await page.evaluate(FOCUSED_ROW),
      'Call mum about Sunday',
      'the keyboard should be back on the renamed row',
    );
    assert.equal(
      await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[1].getAttribute("aria-label")'),
      'Complete: Call mum about Sunday',
    );
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
    assert.deepEqual(await page.evaluate(TOAST), [], 'a rename leaves the task in view, so there is no toast');
  },
);

/** A click with an explicit click count. Detail 2 is the second click of a double-click, and this sends no dblclick:
    WebKit drops that event where the page sets user-select: none. */
const clickCount = (selector, detail) =>
  `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: ${detail} }))`;

test(
  'a double-click on a task row opens its edit view, and a single click only selects the row',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );

    const body = '[data-list] li:nth-child(2) .pt-task__body';
    await page.evaluate(clickCount(body, 1));
    assert.equal(await page.evaluate(EDITING), false, 'one click on a row should not open the edit view');
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'one click should select the row');

    await page.evaluate(doubleClick(body));
    assert.equal(
      await page.poll(EDITING),
      true,
      'a double-click on the row, not only its title, should open the edit view',
    );
    assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Call mum');
    await page.evaluate(press('Escape'));
    assert.equal(
      await page.poll(EDITING, (editing) => !editing),
      false,
      'precondition: Escape did not close the field',
    );

    await page.evaluate(clickCount('[data-list] li:nth-child(3) .pt-task', 2));
    assert.equal(
      await page.poll(EDITING),
      true,
      'the second click of a double-click should open the edit view when dblclick does not fire',
    );
    assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Water plants');
    await page.evaluate(press('Escape'));
    assert.equal(
      await page.poll(EDITING, (editing) => !editing),
      false,
      'precondition: Escape did not close the field',
    );

    await page.evaluate(doubleClick('[data-list] .pt-check'));
    await page.evaluate(clickCount('[data-list] .pt-check', 2));
    assert.equal(
      await page.evaluate(EDITING),
      false,
      'a double-click on the checkbox should tick the task and not open the edit view',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-check").getAttribute("aria-checked")'),
      'true',
    );
  },
);

test('a double-click on a title edits it, and Escape leaves the task as it was', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(doubleClick('[data-list] li:nth-child(3) .pt-task__title'));
  assert.equal(await page.poll(EDITING), true, 'a double-click on the title should open the field');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Water plants');

  await page.evaluate(renameTo('Something else entirely'));
  assert.equal(await page.evaluate(press('j')), true, 'j typed in the field is a letter, not a move to the next row');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, (editing) => !editing), false, 'Escape should close the field');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants', 'the keyboard should be back on the row');
});

test(
  "a double-click opens the task's card: a chip for each field it has, an icon for each it has not, and Escape closes it",
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      tasks: `- [ ] Paint the fence due:${TOMORROW} repeat:2w\n- [ ] Rake the leaves\n`,
    });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Paint the fence', 'Rake the leaves'],
      'precondition: the two tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    assert.equal(
      await page.poll(`document.querySelector(${js(CARD)}) !== null`),
      true,
      'a double-click should open the card',
    );
    assert.equal(
      await page.evaluate(`document.activeElement === document.querySelector(${js(RENAME)})`),
      true,
      'the title field should have the keyboard',
    );
    assert.deepEqual(
      await page.evaluate(CHIPS),
      ['Due soon · Tomorrow', 'Repeat: Every 2 weeks'],
      'the due day reads as the row does',
    );
    assert.deepEqual(
      await page.evaluate(TOOLS),
      ['When', 'Move to Trash'],
      'a field the task has not is an icon, and Move to Trash comes last',
    );
    assert.deepEqual(
      await page.evaluate(
        `[...document.querySelectorAll(${js(CARD + ' .pt-chip__clear')})].map(x => x.getAttribute('aria-label'))`,
      ),
      ['Remove due day', 'Stop repeating'],
    );
    assert.equal(
      await page.evaluate(
        'getComputedStyle(document.querySelector("[data-list] li:nth-child(1) .pt-task__side")).display',
      ),
      'none',
      "the card's chips take the place of the row's dates",
    );

    await page.evaluate(press('Escape'));
    assert.equal(await page.poll(`document.querySelector(${js(CARD)}) === null`), true, 'Escape should close the card');
    assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-task.is-card")'), null);
    assert.deepEqual(await page.evaluate(TASK_WRITES), [], 'nothing should be written');
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Paint the fence', 'the keyboard should be back on the row');
  },
);

/** Where the card's shell and the rows around it are, in the same turn as the open or close: before the motion's next frame. */
const CARD_MOTION = `(() => {
  const shell = document.querySelector('.app__card-shell');
  const field = document.querySelector(${js(RENAME)});
  const rows = [...document.querySelectorAll('[data-list] li[data-row]')].map(li => li.style.transform);
  const delays = [...document.querySelectorAll('.app__card-rise')].map(el => parseFloat(getComputedStyle(el).animationDelay));
  return { shell: shell && shell.style.transform, rows, delays, focused: document.activeElement === field,
    selected: !!(field && field.selectionStart === 0 && field.selectionEnd === field.value.length),
    open: !!document.querySelector('.pt-task.is-card'), closing: !!document.querySelector('.pt-task.is-card-closing'),
    field: !!field };
})()`;

const motionMs = (delays) => delays.map((n) => (n > 1 ? Math.round(n) : Math.round(n * 1000)));

test('the card grows out of its row and closes back into it', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );

  const middle = await page.evaluate(
    `(() => { ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}; return ${CARD_MOTION}; })()`,
  );
  assert.equal(middle.open, true, 'the middle row should open its card in the same turn');
  assert.equal(middle.focused, true, 'the title field should have the keyboard');
  assert.equal(middle.selected, true, 'the title should be selected');
  assert.match(middle.shell, /^scaleY\(0\.\d+\)$/, 'the shell should start scaled down to the row');
  assert.equal(middle.rows[0], '', 'the row above should stay put');
  assert.match(middle.rows[2], /^translateY\(-/, 'the row below should start up where it was, then slide down');
  assert.deepEqual(
    motionMs(middle.delays),
    [24, 48, 72, 96],
    'the title, When, Due day and Repeat should follow 24ms apart',
  );
  const growing = await page.evaluate(`new Promise(r => requestAnimationFrame(() => {
    const [anim] = document.querySelector('.app__card-shell').getAnimations();
    r(anim ? { from: anim.effect.getKeyframes()[0].transform, ms: anim.effect.getTiming().duration } : null);
  }))`);
  assert.ok(growing, 'the shell should be growing, not jumping to full size');
  assert.match(growing.from, /^scaleY\(0\.\d+\)$/, "the shell should grow from the row's height");
  assert.ok(growing.ms > 0, 'the shell should take time to grow');

  await page.poll('document.querySelector(".app__card-shell")?.style.transform ?? ""', (value) => value === '');
  assert.equal(await page.evaluate(EDITING), true, 'the card should stay open once the motion ends');
  assert.equal(
    await page.evaluate('document.querySelector(".app__card-shell").style.transform'),
    '',
    'the shell should finish at its full size',
  );
  assert.equal(
    await page.evaluate('[...document.querySelectorAll("[data-card-move]")].length'),
    0,
    'a finished motion should not leave a row transformed',
  );
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'the keyboard should still be in the open row');

  await page.evaluate(press('Escape'));
  const closing = await page.evaluate(CARD_MOTION);
  assert.equal(closing.field, false, 'Escape should take the field away at once');
  assert.equal(closing.open, false, 'Escape should drop the open card at once');
  assert.equal(closing.closing, true, 'the shell should still be shrinking into the row');
  assert.match(closing.shell, /^scaleY\([1-9]/, 'closing should start from the open shell');
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell, [data-card-move]") === null');
  assert.equal(
    await page.evaluate(
      'document.querySelector(".pt-task.is-card, .pt-task.is-card-closing, .app__card-shell, [data-card-move]")',
    ),
    null,
    'the close should finish back in the row',
  );
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'the keyboard should be back on the row');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');

  const first = await page.evaluate(
    `(() => { ${doubleClick('[data-list] li:nth-child(1) .pt-task__title')}; return ${CARD_MOTION}; })()`,
  );
  assert.match(first.shell, /^scaleY\(0\./, 'the first row should grow from its own box');
  assert.match(first.rows[1], /^translateY\(-/, 'the rows under the first should slide down');
  await page.evaluate(press('Escape'));
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell") === null');

  const last = await page.evaluate(
    `(() => { ${doubleClick('[data-list] li:nth-child(3) .pt-task__title')}; return ${CARD_MOTION}; })()`,
  );
  assert.match(last.shell, /^scaleY\(0\./, 'the last row should grow from its own box');
  assert.equal(last.rows[0], '', 'a row above the last should not move');
  assert.equal(last.rows[1], '', 'only rows below the opened one slide');
  const rushed = await page.evaluate(`(() => { ${press('Escape')}; return ${CARD_MOTION}; })()`);
  assert.equal(rushed.field, false, 'Escape during the open should close the field at once');
  assert.equal(rushed.open, false, 'Escape during the open should not leave the card open');
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell") === null');
  assert.equal(
    await page.evaluate('document.querySelector(".pt-task.is-card, .pt-task.is-card-closing, .app__card-shell")'),
    null,
    'a close during the open should still finish',
  );
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants');

  await page.evaluate(`(() => {
    const was = window.matchMedia;
    window.matchMedia = query => query === '(prefers-reduced-motion: reduce)'
      ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }
      : was(query);
  })()`);
  const still = await page.evaluate(
    `(() => { ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}; return ${CARD_MOTION}; })()`,
  );
  assert.equal(still.shell, '', 'reduced motion should not scale the shell');
  assert.deepEqual(still.rows, ['', '', ''], 'reduced motion should not slide the other rows');
  assert.equal(still.open, true, 'reduced motion should still open the card');
  assert.equal(still.focused, true, 'the title field should still take the keyboard');
  assert.equal(still.selected, true, 'the title should still be selected');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(CARD_MOTION + '.open'), false);
  assert.equal(
    await page.evaluate('document.querySelector(".pt-task.is-card-closing, .app__card-shell")'),
    null,
    'reduced motion should close without a shrinking shell',
  );
});
