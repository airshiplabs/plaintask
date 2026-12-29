import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, TODAY, click, js, openApp } from './harness.mjs';
import {
  CARD,
  CHIPS,
  DOCK,
  EDITING,
  PICKER_OPEN,
  RENAME,
  STAYING,
  TEXT,
  THREE,
  TOAST,
  TOOLS,
  WRITES,
  doubleClick,
  press,
  renameTo,
  ticked,
} from './selectors.mjs';

test(
  "the card's Repeat opens the Repeat dialog for the task, and Return on a row opens the card",
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(press('j'));
    await page.evaluate(press('Enter'));
    assert.equal(await page.poll(`document.querySelector(${js(CARD)}) !== null`), true, 'Return should open the card');
    assert.deepEqual(await page.evaluate(CHIPS), [], 'a task with no fields has no chips');
    assert.deepEqual(await page.evaluate(TOOLS), ['When', 'Due day', 'Repeat', 'Move to Trash']);
    await page.evaluate(click(CARD + ' [data-card-open="repeat"]'));
    assert.equal(
      await page.poll('document.querySelector("[data-repeat]").open'),
      true,
      'Repeat should open the Repeat dialog',
    );
    assert.equal(
      await page.evaluate(TEXT('[data-repeat-task]')),
      'Buy milk',
      "the dialog should be headed with the task's title",
    );
    assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
    assert.deepEqual(await page.evaluate(WRITES), [], 'an unchanged title is not written');
  },
);

test('Today in the picker moves an Inbox task to Today, as T does', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-card-open="when"]'));
  await page.poll(PICKER_OPEN);
  await page.evaluate(click('.pt-daypicker__today'));
  assert.match(
    await page.poll('window.__disk.tasks', (text) => text.includes('Buy milk')),
    new RegExp('- \\[ \\] Buy milk when:' + TODAY + ' \\^[a-z0-9]{6}\\r?\\n'),
  );
  assert.deepEqual(await page.poll(TOAST, (toasts) => toasts.length > 0), ['Moved to Today']);
});

test(
  'a saved title that draws the row the same, such as a tag moved before the words, still closes the card',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Order floor tiles #call\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Order floor tiles'],
      'precondition: the task did not show',
    );
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    await page.evaluate(renameTo('#call Order floor tiles'));
    await page.evaluate(press('Enter'));
    assert.deepEqual(
      await page.poll(WRITES, (writes) => writes.length > 0),
      [],
      'a tag keeps its place on the line, so the line does not change',
    );
    assert.equal(
      await page.poll(`document.querySelector(${js(CARD)}) === null && document.querySelector(${js(RENAME)}) === null`),
      true,
      'the card and its field should close',
    );
    assert.equal(
      await page.evaluate('getComputedStyle(document.querySelector("[data-list] .pt-task__title")).display'),
      'inline',
      'the title should show again',
    );
  },
);

test(
  "the rename field shows a task's tags after its words, and a tag deleted there is removed from the file",
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '# Inbox\n\n- [ ] Buy milk\n- [ ] Order floor tiles #call\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy milk', 'Order floor tiles'],
      'precondition: the two tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(2) .pt-task__title'));
    assert.equal(
      await page.poll(`document.querySelector(${js(RENAME)})?.value ?? null`),
      'Order floor tiles #call',
      'the field should hold the words, then the tag',
    );

    await page.evaluate(renameTo('Order floor tiles'));
    await page.evaluate(press('Enter'));
    assert.deepEqual(
      await page.poll(WRITES, (w) => w.length === 1),
      ['# Inbox\n\n- [ ] Buy milk\n- [ ] Order floor tiles\n'],
      'the line should be saved without the tag',
    );
  },
);

test(
  'Return on an empty title keeps the field open and marks it; leaving the field empty puts the old title back',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('   '));
    await page.evaluate(press('Enter'));
    assert.equal(
      await page.evaluate(EDITING),
      true,
      'an empty title should not be saved, and what was typed should not be thrown away',
    );
    assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).getAttribute('aria-invalid')`), 'true');
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-task").classList.contains("is-shaking")'),
      true,
      'the row should shake',
    );

    await page.evaluate(renameTo('B'));
    assert.equal(
      await page.evaluate(`document.querySelector(${js(RENAME)}).getAttribute('aria-invalid')`),
      null,
      'typing should clear the mark',
    );
    await page.evaluate(renameTo(''));
    await page.evaluate('document.activeElement.blur()');
    assert.equal(await page.poll(EDITING, (editing) => !editing), false, 'leaving the field should close it');
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
    assert.deepEqual(await page.evaluate(WRITES), []);
  },
);

test(
  'clicking away from the field saves a changed title, and an unchanged title writes nothing',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(press('Enter'));
    assert.equal(
      await page.poll(EDITING, (editing) => !editing),
      false,
      'Return on an unchanged title should close the field',
    );
    assert.deepEqual(await page.evaluate(WRITES), [], 'an unchanged title should not be saved');

    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy oat milk'));
    await page.evaluate('document.activeElement.blur()');
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] !== 'Buy milk'), [
      'Buy oat milk',
      'Call mum',
      'Water plants',
    ]);
    assert.deepEqual(await page.evaluate(WRITES), [THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk')]);
  },
);

test(
  'renaming keeps what another editor wrote, and a task deleted elsewhere says so',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call mum\n' });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 2)).length,
      2,
      'precondition: the two tasks did not show',
    );
    await page.evaluate('window.__disk.inbox = "# Shopping\\n- [ ] Buy milk\\n- [ ] Typed in Vim\\n"');
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy oat milk'));
    await page.evaluate(press('Enter'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.includes('Typed in Vim')),
      ['Buy oat milk', 'Typed in Vim'],
      'the list should show the file as it now is',
    );
    assert.deepEqual(await page.evaluate(WRITES), ['# Shopping\n- [ ] Buy oat milk\n- [ ] Typed in Vim\n']);

    await page.evaluate('window.__disk.inbox = "- [ ] Typed in Vim\\n"');
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy soya milk'));
    await page.evaluate(press('Enter'));
    assert.ok(
      (await page.poll(TOAST, (toasts) => toasts.length > 0)).includes('"Buy oat milk" is no longer in the file.'),
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Typed in Vim']);
    assert.equal((await page.evaluate(WRITES)).length, 1, 'the failed rename should write nothing');
  },
);

test('a row whose title is being edited cannot be ticked by a click on its checkbox', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate('document.querySelector("[data-list] .pt-check").click()');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(
    await page.evaluate('window.__disk.inbox.includes("[x]")'),
    false,
    'the click should not tick the task while its title is open',
  );
  assert.deepEqual(await page.evaluate(TOAST), []);
});

test(
  'ticking another task while a title is open saves both, and the ticked row stays gone',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    await page.evaluate(renameTo('Buy oat milk'));
    // A real click on another checkbox blurs the field on mouse down, before the click itself.
    await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
    const both = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk').replace(
      '- [ ] Water plants',
      ticked('Water plants'),
    );
    assert.equal(
      await page.poll('window.__disk.inbox', (inbox) => inbox === both),
      both,
      'the file should hold the new title and the tick',
    );
    assert.deepEqual(
      await page.evaluate(STAYING),
      ['Buy oat milk', 'Call mum'],
      'the ticked row should not be drawn again as open',
    );
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 2),
      ['Buy oat milk', 'Call mum'],
      'the ticked row should fold away',
    );
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
    assert.equal(await page.evaluate(DOCK), 2);
  },
);
