import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROUPS } from '../../apps/desktop/src/shortcuts.ts';
import { ROWS, TASKS, click, js, open, openApp, openViews } from './harness.mjs';
import {
  ACCEPT_OVERWRITE,
  CARD,
  COMPOSER_OPEN,
  DRAWN,
  FOCUS,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  OVERWRITE_OPEN,
  REPEAT_OK,
  REPEAT_OPEN,
  REPEAT_PANEL,
  SIDES,
  TASK_WRITES,
  TEXT,
  THREE,
  TOAST,
  TODAY_TITLES,
  WRITES,
  doubleClick,
  press,
  setRepeat,
} from './selectors.mjs';

const KEYS_OPEN = 'document.querySelector("[data-keys]").open';

const KEYS_SHOWN =
  '[...document.querySelectorAll("[data-keys] li")].map(li => li.querySelector("span + span").textContent)';

const KEY_GROUPS = '[...document.querySelectorAll("[data-keys] h3")].map(h => h.textContent)';

const narrowKeys = (text) =>
  `(() => { const field = document.querySelector('[data-keys] input'); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

/** Keys that move the keyboard itself, so a pointer has nothing to match: every other shortcut names its control. */
const KEYBOARD_ONLY = ['Show keyboard shortcuts', 'Next task', 'Previous task'];

test(
  'each keyboard shortcut has a control that does the same with a pointer, on screen in a list or an open card',
  { timeout: 60000 },
  async (t) => {
    const shortcuts = GROUPS.flatMap((group) => group.shortcuts);
    for (const { does } of shortcuts.filter((one) => one.click === null)) {
      assert.ok(
        KEYBOARD_ONLY.includes(does),
        `"${does}" is keyboard-only: give it a control a mouse can use, and its selector as click in apps/desktop/src/shortcuts.ts`,
      );
    }
    const page = await openApp(t, { tasks: '- [ ] Paint the fence\n' });
    await page.evaluate(click('[data-view="anytime"]'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Paint the fence'],
      'precondition: the task did not show',
    );
    const found = async () =>
      page.evaluate(
        `${js(shortcuts.map((one) => one.click).filter(Boolean))}.filter(selector => document.querySelector(selector) !== null)`,
      );
    const inList = await found();
    await page.evaluate(doubleClick('[data-list] .pt-task__title'));
    await page.poll(`document.querySelector(${js(CARD)}) !== null`);
    const inCard = await found();
    for (const { does, click: selector } of shortcuts.filter((one) => one.click !== null)) {
      assert.ok(
        inList.includes(selector) || inCard.includes(selector),
        `"${does}": nothing on screen matches ${selector}. Name the control a mouse uses for it in apps/desktop/src/shortcuts.ts`,
      );
    }
  },
);

test('? opens the keyboard shortcuts, a find narrows them, and Escape closes them', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal(
    (await page.poll(ROWS, (rows) => rows.length === 3)).length,
    3,
    'precondition: the three tasks did not show',
  );
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'precondition: the first row did not get the keyboard');

  assert.equal(await page.evaluate(press('?')), false, '? should be taken by the app');
  assert.equal(await page.evaluate(KEYS_OPEN), true);
  assert.equal(await page.evaluate(FOCUS), 'INPUT[shortcuts]', 'the find field should have the keyboard');
  assert.equal((await page.evaluate(KEYS_SHOWN)).length, 17, 'every shortcut should show before a find');
  assert.deepEqual(
    await page.evaluate('[...document.querySelectorAll("[data-keys] .app__keys-hint")].map(e => e.textContent)'),
    ['New', 'Find', 'Today', 'Plan', 'due', 'Repeat'],
    'the word each letter stands for is marked',
  );
  assert.deepEqual(await page.evaluate(KEY_GROUPS), [
    'General',
    'Moving between tasks',
    'On the focused task',
    'Views',
  ]);

  await page.evaluate(narrowKeys('today'));
  assert.deepEqual(await page.evaluate(KEYS_SHOWN), ['Plan for Today', 'Show Today']);
  assert.deepEqual(
    await page.evaluate(KEY_GROUPS),
    ['On the focused task', 'Views'],
    'a group with no match should not show',
  );
  await page.evaluate(narrowKeys('zzzz'));
  assert.equal(await page.evaluate(TEXT('[data-keys] [role="status"]')), 'No shortcuts match "zzzz"');

  assert.equal(await page.evaluate(press('?')), true, '? typed in the find field should be left to the field');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(KEYS_OPEN), false, 'Escape should close the shortcuts');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard should go back to the row it was on');

  await page.evaluate(press('?'));
  assert.equal(
    await page.evaluate('document.querySelector("[data-keys] input").value'),
    '',
    'the find should be empty when the shortcuts open again',
  );
  assert.equal((await page.evaluate(KEYS_SHOWN)).length, 17);
});

test(
  'while the keyboard shortcuts are open no other shortcut acts, and ? in the Task field is text',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );

    await page.evaluate(press('?'));
    assert.equal(await page.evaluate(KEYS_OPEN), true, 'precondition: the shortcuts did not open');
    await page.evaluate('document.querySelector("[data-keys]").focus()');
    await page.evaluate(press('n'));
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'N should not open the form behind the shortcuts');
    assert.equal(await page.evaluate(FOCUSED_ROW), null, 'j should not move to a row behind the shortcuts');
    await page.evaluate(click('[data-keys]'));
    assert.equal(await page.evaluate(KEYS_OPEN), false, 'a click outside the shortcuts should close them');

    await page.evaluate(press('N'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: the form did not open');
    assert.equal(await page.evaluate(press('?')), true, '? typed in the Task field should be left to the field');
    assert.equal(await page.evaluate(KEYS_OPEN), false);
  },
);

test(
  'the Close button closes the keyboard shortcuts, so a touch screen with no Escape can close them',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: THREE });
    assert.equal(
      (await page.poll(ROWS, (rows) => rows.length === 3)).length,
      3,
      'precondition: the three tasks did not show',
    );
    await page.evaluate(press('j'));
    await page.evaluate(press('?'));
    assert.equal(await page.evaluate(KEYS_OPEN), true, 'precondition: the shortcuts did not open');

    const close = await page.evaluate(
      '(b => b && (r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])(b.getBoundingClientRect()))(document.querySelector(\'[data-keys] button[aria-label="Close"]\'))',
    );
    assert.ok(close, 'the shortcuts should have a Close button');
    await page.mouse.click(close[0], close[1]);
    assert.equal(await page.evaluate(KEYS_OPEN), false, 'a click on Close should close the shortcuts');
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard should go back to the row it was on');
  },
);

test('? opens the keyboard shortcuts while no folder is chosen', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { folder: null });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(
    `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', metaKey: true, bubbles: true, cancelable: true }))`,
  );
  assert.equal(await page.evaluate(KEYS_OPEN), false, '? with Command held should be left alone');
  await page.evaluate(press('?'));
  assert.equal(await page.evaluate(KEYS_OPEN), true);
});

for (const [action, button, saved] of [
  ['OK', '[data-repeat-form] .pt-btn--primary', '- [ ] Buy milk repeat:2w\n'],
  ["Don't repeat", '[data-repeat-stop] button', '- [ ] Buy milk\n'],
]) {
  test(
    `Repeat with the keyboard: ${action} asks alone and Escape restores the choice`,
    { timeout: 60000 },
    async (t) => {
      const inbox = '- [ ] Buy milk repeat:weekly\n';
      const page = await openApp(t, { inbox });
      assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 1), ['Buy milk']);
      await page.evaluate(press('j'));
      await page.evaluate(press('r'));
      await page.evaluate(setRepeat('weekly', '2'));
      await page.evaluate(`document.querySelector(${js(button)}).focus()`);
      const enter = async () => {
        const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key, text: '\r', unmodifiedText: '\r' });
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
      };
      await enter();
      assert.equal(await page.poll(OVERWRITE_OPEN), true);
      assert.equal(await page.evaluate('document.querySelectorAll("dialog[open]").length'), 1);
      await page.evaluate(press('Escape'));
      assert.equal(await page.poll(REPEAT_OPEN), true);
      assert.equal(await page.evaluate(`document.activeElement.matches(${js(button)})`), true);
      assert.equal(await page.evaluate('document.querySelector("#repeat-count").value'), '2');
      assert.equal(await page.evaluate('window.__disk.inbox'), inbox);
      assert.deepEqual(await page.evaluate(WRITES), []);
      await enter();
      assert.equal(await page.poll(OVERWRITE_OPEN), true);
      await enter();
      assert.deepEqual(await page.poll(WRITES, (writes) => writes.length > 0), [saved]);
      assert.equal(await page.poll(FOCUSED_ROW), 'Buy milk');
    },
  );
}

test(
  'R on a row opens the repeat dialog, its mode and count write repeat to the task, and Undo takes it back',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(press('r')), false, 'R on a row should be taken by the app');
    assert.equal(await page.evaluate(REPEAT_OPEN), true);
    assert.equal(await page.evaluate(FOCUS), 'SELECT[mode]', 'the keyboard starts on the mode menu');
    assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Call the tiler', "the task's title is the heading");
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      /^Every \[1\] week Ends \[never\] Next: .+, …$/,
      'a task that does not repeat starts on every week with no end, with its next dates',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-repeat-stop]").hidden'),
      true,
      'a task that does not repeat has no "Don\'t repeat"',
    );
    await page.evaluate(REPEAT_OK);
    const repeating = TASKS.replace('#call', '#call repeat:weekly');
    assert.equal(await page.poll('window.__disk.tasks', (text) => text.includes('repeat:')), repeating);
    assert.equal(await page.evaluate(REPEAT_OPEN), false);
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Call the tiler', 'the keyboard goes back to the row');
    assert.match((await page.evaluate(SIDES))[0][1], /Weekly/, 'the row shows how it repeats');
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats weekly');
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => !text.includes('repeat:')),
      TASKS,
      'Undo takes the repeat away',
    );

    await page.evaluate(press('r'));
    await page.evaluate(setRepeat('monthly', '3'));
    assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[3\] months Ends \[never\] Next: /);
    await page.evaluate(REPEAT_OK);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('repeat:')),
      TASKS.replace('#call', '#call repeat:3m'),
    );

    await page.evaluate(press('r'));
    assert.equal(
      await page.evaluate(
        'document.querySelector("#repeat-mode").value + " " + document.querySelector("#repeat-count").value',
      ),
      'monthly 3',
      "the dialog opens on the task's rule",
    );
    const writes = await page.evaluate(TASK_WRITES);
    await page.evaluate('document.querySelector("[data-repeat-form]").requestSubmit()');
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'the same rule asks nothing');
    assert.equal(await page.evaluate(REPEAT_OPEN), false);
    assert.deepEqual(await page.evaluate(TASK_WRITES), writes);
    await page.evaluate(press('r'));
    await page.evaluate(setRepeat('after', '0', 'd'));
    await page.evaluate(REPEAT_OK);
    assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), 'Enter a whole number from 1 to 999.');
    assert.equal(await page.evaluate(REPEAT_OPEN), true, 'a count that is not a number keeps the dialog open');
    await page.evaluate(setRepeat('after', '10', 'd'));
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      /^Wait \[10\] \[d\] after completion Ends \[never\] Next: .+, if done today$/,
    );
    await page.evaluate('document.querySelector("[data-repeat-form]").requestSubmit()');
    assert.equal(await page.evaluate(OVERWRITE_OPEN), true, 'replacing a repeat asks first');
    await page.evaluate(press('Escape'));
    assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Escape keeps the old repeat');
    assert.equal(await page.evaluate(REPEAT_OPEN), true, 'and leaves the Repeat dialog open');
    assert.equal(
      await page.evaluate('document.querySelector("#repeat-mode").value'),
      'after',
      'with the choice still in it',
    );
    assert.equal(
      await page.evaluate('window.__disk.tasks'),
      TASKS.replace('#call', '#call repeat:3m'),
      'nothing is written',
    );
    await page.evaluate(REPEAT_OK);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('after-')),
      TASKS.replace('#call', '#call repeat:after-10d'),
    );
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats 10 days after done');

    await page.evaluate(press('r'));
    await page.evaluate(click('[data-repeat-stop] button'));
    await page.evaluate(ACCEPT_OVERWRITE);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => !text.includes('repeat:')),
      TASKS,
      '"Don\'t repeat" removes the field',
    );

    await page.evaluate(press('r'));
    await page.evaluate(setRepeat('daily', '2'));
    await page.evaluate(click('[data-repeat-cancel] button'));
    assert.equal(await page.evaluate(REPEAT_OPEN), false, 'Cancel closes the dialog');
    assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'and writes nothing');
  },
);
