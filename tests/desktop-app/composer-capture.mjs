import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, click, openApp } from './harness.mjs';
import { COMPOSER_OPEN, DOCK, DRAWN, FOCUS, RETURN, TEXT, WRITES, press, type } from './selectors.mjs';

test(
  'N opens the new-task form, Return adds the task as the last line of the file and the last row',
  { timeout: 60000 },
  async (t) => {
    const inbox = '# Inbox\n\n- [ ] Buy milk\n- [x] Done already\n';
    const page = await openApp(t, { inbox });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the first task did not show',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'),
      'New task N',
      "the header's button should name the action and its key",
    );
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form starts closed and out of the Tab order');

    await page.evaluate(press('n'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'N should open the form');
    assert.equal(await page.evaluate(FOCUS), 'INPUT[title]', 'the task field should have the keyboard');
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").placeholder'),
      'e.g. Call the tiler',
    );

    await page.evaluate(type('  Order floor tiles  '));
    await page.evaluate(RETURN);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 1), ['Buy milk', 'Order floor tiles']);
    assert.deepEqual(
      await page.evaluate(WRITES),
      [inbox + '- [ ] Order floor tiles\n'],
      'the file should gain one line and keep every other byte',
    );
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form should close after adding');
    assert.equal(await page.evaluate(FOCUS), 'BUTTON in header', 'the keyboard should return to the New task button');
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
    assert.equal(await page.evaluate(DOCK), 2, 'the Dock icon should count the added task');
    assert.equal(
      await page.evaluate(
        'document.querySelector("[data-list] li:last-child .pt-task").classList.contains("is-entering")',
      ),
      true,
      'the new row should play the enter animation',
    );
  },
);

test(
  'the first task added to an empty Inbox replaces the empty state and creates the file',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '' });
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong')),
      'Inbox zero',
      'precondition: the empty state did not show',
    );
    await page.evaluate(click('[data-head] .pt-btn'));
    await page.evaluate(type('Buy milk'));
    await page.evaluate(RETURN);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk']);
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-empty")'),
      null,
      'the empty state should be gone',
    );
    assert.deepEqual(await page.evaluate(WRITES), ['- [ ] Buy milk\n']);
  },
);

test(
  'a file whose first line is --- with no closing --- shows its tasks, and a task added to it shows with no toast',
  { timeout: 60000 },
  async (t) => {
    const inbox = '---\n- [ ] Buy milk\n- [ ] Call the tiler\n';
    const page = await openApp(t, { inbox });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk', 'Call the tiler'],
      'a --- that never closes is a rule, so the tasks below it are rows',
    );
    await page.evaluate(press('n'));
    await page.evaluate(type('New one'));
    await page.evaluate(RETURN);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 2), ['Buy milk', 'Call the tiler', 'New one']);
    assert.deepEqual(await page.evaluate(WRITES), [inbox + '- [ ] New one\n']);
    assert.deepEqual(
      await page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.textContent)'),
      [],
      'adding a task that shows needs no toast',
    );
  },
);

test(
  'a task added with the title of a task already listed plays the enter animation on the new row only',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk', 'Call the tiler'],
      'precondition: the tasks did not show',
    );
    await page.evaluate(press('n'));
    await page.evaluate(type('Buy milk'));
    await page.evaluate(RETURN);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 2), ['Buy milk', 'Call the tiler', 'Buy milk']);
    assert.deepEqual(
      await page.evaluate(
        '[...document.querySelectorAll("[data-list] .pt-task")].map(e => e.classList.contains("is-entering"))',
      ),
      [false, false, true],
    );
    assert.deepEqual(
      await page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.textContent)'),
      [],
    );
  },
);

test('Return with no title keeps the form open, says what to do and writes nothing', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(press('n'));
  await page.evaluate(type('   '));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(
    await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'),
    'true',
  );
  assert.equal(
    await page.evaluate('document.querySelector("[data-composer] form").classList.contains("is-shaking")'),
    true,
    'the form should shake',
  );
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.equal(await page.evaluate(FOCUS), 'INPUT[title]');
  assert.deepEqual(await page.evaluate(WRITES), []);

  await page.evaluate(type('B'));
  assert.equal(await page.evaluate(TEXT('[data-composer] .pt-error')), '', 'typing should clear the message');
  assert.equal(
    await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'),
    null,
  );
});

test(
  'Escape and Cancel close the form without adding, and N typed in the field is a letter',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
    await page.evaluate(press('N'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
    await page.evaluate(type('Not yet'));
    assert.equal(
      await page.evaluate(press('n')),
      true,
      'N pressed in the field should be left to the field (not cancelled)',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").value'),
      'Not yet',
      'the half-typed title should still be there',
    );
    await page.evaluate(press('Escape'));
    assert.equal(await page.poll(COMPOSER_OPEN, (open) => !open), false, 'Escape should close the form');
    assert.equal(await page.evaluate(FOCUS), 'BUTTON in header');

    await page.evaluate(press('n'));
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").value'),
      '',
      'the form should open empty the next time',
    );
    await page.evaluate(click('[data-composer] .pt-btn--ghost'));
    assert.equal(await page.poll(COMPOSER_OPEN, (open) => !open), false, 'Cancel should close the form');
    assert.deepEqual(await page.evaluate(WRITES), []);
    assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  },
);

test(
  'adding a task keeps what another editor wrote to the file since the app last read it',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the first task did not show',
    );
    await page.evaluate('window.__disk.inbox = "# Shopping\\r\\n- [ ] Buy milk\\r\\n- [ ] Typed in Vim\\r\\n"');
    await page.evaluate(press('n'));
    await page.evaluate(type('Added in the app'));
    await page.evaluate(RETURN);
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 2), [
      'Buy milk',
      'Typed in Vim',
      'Added in the app',
    ]);
    assert.deepEqual(await page.evaluate(WRITES), [
      '# Shopping\r\n- [ ] Buy milk\r\n- [ ] Typed in Vim\r\n- [ ] Added in the app\r\n',
    ]);
  },
);

test('a task that cannot be saved is not shown as added, and a toast says why', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, {
    inbox: '- [ ] Buy milk\n',
    writeError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied',
  });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length > 0),
    ['Buy milk'],
    'precondition: the first task did not show',
  );
  await page.evaluate(press('n'));
  await page.evaluate(type('Order floor tiles'));
  await page.evaluate(RETURN);
  assert.equal(
    await page.poll(TEXT('[data-toasts] .pt-toast')),
    'Could not save /Users/test/Tasks/Inbox.md: Permission denied',
  );
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  assert.equal(
    await page.evaluate(COMPOSER_OPEN),
    true,
    'the form should stay open with the title, so nothing typed is lost',
  );
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), 'Order floor tiles');
});
