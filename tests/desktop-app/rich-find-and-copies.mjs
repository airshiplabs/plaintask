import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueLabel } from '../../packages/core/src/dates.ts';
import { dayFromToday } from '../clock.mjs';
import { IN_A_WEEK, LATER, ROWS, TODAY, TOMORROW, click, js, openApp } from './harness.mjs';
import {
  ACCEPT_OVERWRITE,
  CARD,
  COMPOSER_OPEN,
  EDITING,
  FOCUS,
  FOCUSED_ROW,
  OVERWRITE_ITEMS,
  OVERWRITE_OPEN,
  PICKER_OPEN,
  RENAME,
  RETURN,
  TEXT,
  WRITES,
  doubleClick,
  pickDay,
  press,
  pressCommand,
  renameTo,
} from './selectors.mjs';

const MARKS = (within) =>
  `[...document.querySelectorAll(${js(within + ' .pt-rich__mark')})].map(m => (m.classList.contains('pt-rich__mark--invalid') ? '!' : '') + m.textContent)`;

const OFFERS = (within) =>
  `[...document.querySelectorAll(${js(within + ' [role="option"] span')})].map(e => e.textContent)`;

const typeInto = (selector, text) =>
  `(() => { const field = document.querySelector(${js(selector)}); field.focus(); field.value = ${js(text)}; field.setSelectionRange(field.value.length, field.value.length); field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

test(
  'the Task field marks typed fields and tags, offers days and tags, Tab takes one, and Return captures with the date',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk #errand\n' });
    await page.poll(ROWS, (rows) => rows.length === 1);
    await page.evaluate(press('N'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: the form did not open');

    await page.evaluate(typeInto('[data-composer] input', 'Pay rent due:tom'));
    assert.deepEqual(
      await page.evaluate(MARKS('[data-composer]')),
      ['!due:tom'],
      'a day not yet whole is marked as not a value',
    );
    assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), ['tomorrow']);
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-expanded")'),
      'true',
    );

    assert.equal(await page.evaluate(press('Tab')), false, 'Tab should take the suggestion');
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").value'),
      'Pay rent due:tomorrow ',
    );
    assert.deepEqual(await page.evaluate(MARKS('[data-composer]')), ['due:tomorrow']);
    assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), [], 'a finished value offers nothing');

    await page.evaluate(typeInto('[data-composer] input', 'Pay rent due:tomorrow #e'));
    assert.deepEqual(
      await page.evaluate(OFFERS('[data-composer]')),
      ['#errand'],
      "the folder's tags are offered after #",
    );
    await page.evaluate(press('ArrowDown'));
    assert.equal(
      await page.evaluate(press('Enter')),
      false,
      'Return on a chosen suggestion takes it and does not add the task',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-composer] input").value'),
      'Pay rent due:tomorrow #errand ',
    );
    assert.equal(await page.evaluate(COMPOSER_OPEN), true, 'the form stays open');

    await page.evaluate(RETURN);
    await page.poll(ROWS, (rows) => rows.length === 2);
    assert.equal(
      (await page.evaluate(WRITES)).at(-1),
      `- [ ] Buy milk #errand\n- [ ] Pay rent due:${TOMORROW} #errand\n`,
    );
  },
);

test('Escape closes the suggestions first and the form second', { timeout: 60000 }, async (t) => {
  const page = await openApp(t);
  await page.evaluate(press('N'));
  await page.poll(COMPOSER_OPEN);
  await page.evaluate(typeInto('[data-composer] input', 'Call du'));
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), ['due:']);
  await page.evaluate(press('Escape'));
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), []);
  assert.equal(await page.evaluate(COMPOSER_OPEN), true, 'the first Escape only closes the suggestions');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(COMPOSER_OPEN, (open) => !open), false);
});

const FIND_OPEN = 'document.querySelector("[data-find]").open';

const FOUND =
  '[...document.querySelectorAll("[data-find] .pt-found__item")].map(e => e.querySelector(".pt-found__title").textContent + " | " + e.querySelector("small").textContent)';

test(
  '⌘F opens Find: words, #tags and due: day words narrow the tasks as you type, and Return shows the first one in its list',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      inbox: '- [ ] Buy milk #errand\n- [ ] Call Sam #work\n',
      tasks: `- [ ] Pay rent due:${TOMORROW} #home\n- [ ] Read the brief #work\n- [x] Post the parcel #errand done:${TODAY}\n`,
    });
    await page.poll(ROWS, (rows) => rows.length === 2);
    assert.equal(await page.evaluate(pressCommand('f')), false, '⌘F should be taken by the app');
    assert.equal(await page.evaluate(FIND_OPEN), true);
    assert.equal(await page.evaluate(FOCUS), 'INPUT[find]', 'the Find field should have the keyboard');
    assert.deepEqual(await page.evaluate(FOUND), [], 'nothing is listed before a word is typed');

    await page.evaluate(typeInto('[data-find] input', '#errand'));
    assert.deepEqual(await page.evaluate(FOUND), ['Buy milk #errand | Inbox']);
    await page.evaluate(typeInto('[data-find] input', '#work'));
    assert.deepEqual(await page.evaluate(FOUND), ['Call Sam #work | Inbox', 'Read the brief #work | Anytime']);
    await page.evaluate(typeInto('[data-find] input', 'due:tomorrow'));
    assert.deepEqual(await page.evaluate(MARKS('[data-find]')), ['due:tomorrow']);
    assert.deepEqual(await page.evaluate(FOUND), ['Pay rent #home | Anytime · ' + dueLabel(TOMORROW, TODAY)]);
    await page.evaluate(typeInto('[data-find] input', 'zzzz'));
    assert.equal(await page.evaluate(TEXT('[data-find] [role="status"]')), 'No tasks match "zzzz"');

    await page.evaluate(typeInto('[data-find] input', 'brief'));
    await page.evaluate(press('Enter'));
    assert.equal(await page.evaluate(FIND_OPEN), false, 'Return closes Find');
    assert.equal(
      await page.evaluate('document.querySelector("[data-view][aria-current=true]").dataset.view'),
      'anytime',
      "and shows the task's list",
    );
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Read the brief', 'with the keyboard on its row');
  },
);

test("the header's Find button and F open Find, and Escape closes it", { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, (rows) => rows.length === 1);
  await page.evaluate(click('[data-head] [data-find-open]'));
  assert.equal(await page.evaluate(FIND_OPEN), true);
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(FIND_OPEN), false);
  await page.evaluate(press('f'));
  assert.equal(await page.evaluate(FIND_OPEN), true, 'F opens Find too');
});

test('a confirmed due removal follows a title change out of Today', { timeout: 60000 }, async (t) => {
  const first = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  First task note\n`;
  const neighbors = `- [ ] Call the tiler when:${TODAY}\n- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  Second task note\n`;
  const before = '# Tasks\n\n' + first + neighbors;
  const renamed = before.replace(`Pay rent when:${TODAY}`, `Pay rent when:${LATER}`);
  const expected = renamed.replace(` due:${IN_A_WEEK}`, '');
  const page = await openApp(t, { tasks: before });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), ['Pay rent', 'Call the tiler', 'Pay rent']);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Pay rent when:${LATER}`;
  await page.evaluate(renameTo(typed));
  for (const cancel of [click('[data-overwrite] .pt-btn--ghost'), press('Escape')]) {
    await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
    assert.equal(await page.poll(OVERWRITE_OPEN), true);
    await page.evaluate(cancel);
    assert.equal(await page.evaluate('window.__disk.tasks'), before, 'Cancel keeps both edits unsaved');
    assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 0);
    assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed);
  }
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
  assert.equal(await page.poll(OVERWRITE_OPEN), true);
  assert.equal((await page.evaluate(OVERWRITE_ITEMS)).length, 2, 'one confirmation covers the title and the due day');
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.equal(
    await page.poll('window.__disk.tasks', (text) => text === expected),
    expected,
    'both confirmed edits reach the same task',
  );
  assert.deepEqual(await page.evaluate(ROWS), ['Call the tiler', 'Pay rent']);
  assert.equal(await page.evaluate('window.__disk.inbox'), '');
  assert.equal(await page.evaluate('window.__disk.trash'), '');
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), (text) => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  assert.equal(
    await page.poll('window.__disk.tasks', (text) => text === renamed),
    renamed,
    'Undo restores the due day and keeps the saved title',
  );
});

test('a picked due day follows a title change out of Today', { timeout: 60000 }, async (t) => {
  const picked = dayFromToday(14);
  const neighbors = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  Neighbor note\n`;
  const page = await openApp(t, { tasks: `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n` + neighbors });
  await page.evaluate(click('[data-view="today"]'));
  await page.poll(ROWS, (rows) => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Pay rent when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__open'));
  assert.equal(await page.poll(PICKER_OPEN), true);
  await page.evaluate(pickDay(picked));
  const expected = `- [ ] Pay rent when:${IN_A_WEEK} due:${picked}\n` + neighbors;
  assert.equal(await page.poll('window.__disk.tasks', (text) => text === expected), expected);
  assert.deepEqual(await page.evaluate(ROWS), ['Pay rent']);
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), (text) => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  const undone = `- [ ] Pay rent when:${IN_A_WEEK} due:${IN_A_WEEK}\n` + neighbors;
  assert.equal(await page.poll('window.__disk.tasks', (text) => text === undone), undone);
});

test('clearing repeat follows a title change that moves an Inbox task to Tasks', { timeout: 60000 }, async (t) => {
  const neighbor = '- [ ] Call parents repeat:weekly ^def456\n  Neighbor note\n';
  const tasks = '- [ ] Call parents repeat:weekly ^ghi789\n';
  const page = await openApp(t, { inbox: '- [ ] Call parents repeat:weekly ^abc123\n' + neighbor, tasks });
  await page.poll(ROWS, (rows) => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Call parents when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-chip="repeat"] .pt-chip__clear'));
  assert.equal(await page.poll(OVERWRITE_OPEN), true);
  await page.evaluate(ACCEPT_OVERWRITE);
  const moved = `- [ ] Call parents when:${IN_A_WEEK} ^abc123\n`;
  assert.equal(await page.poll('window.__disk.tasks', (text) => text === tasks + moved), tasks + moved);
  assert.equal(await page.evaluate('window.__disk.inbox'), neighbor);
  assert.equal(await page.evaluate('window.__disk.trash'), '');
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), (text) => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  const undone = tasks + moved.replace(' ^abc123', ' repeat:weekly ^abc123');
  assert.equal(
    await page.poll('window.__disk.tasks', (text) => text === undone),
    undone,
    'Undo restores the rule on the moved task',
  );
  assert.equal(await page.evaluate('window.__disk.inbox'), neighbor);
});

test('a moved task with a duplicate title never trashes the other task', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk #first\n- [ ] Call the tiler\n- [ ] Buy milk #second\n' });
  await page.poll(ROWS, (rows) => rows.length === 3);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Buy milk #first when:${TODAY}`));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.poll(EDITING, (editing) => !editing);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Call the tiler\n- [ ] Buy milk #second\n');
  assert.equal(await page.evaluate('window.__disk.trash'), '');
});

test('renaming to an existing title keeps the card action on that task', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Call the tiler #first\n- [ ] Buy milk #second\n' });
  await page.poll(ROWS, (rows) => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo('Buy milk #first'));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.poll(EDITING, (editing) => !editing);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk #second\n');
  assert.match(await page.evaluate('window.__disk.trash'), /#first/);
});

test('Return keeps focus on the previous row when the last task leaves Inbox', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  await page.poll(ROWS, (rows) => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] li:last-child .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Call the tiler when:${TODAY}`));
  await page.evaluate(press('Enter'));
  await page.poll(EDITING, (editing) => !editing);
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Complete: Buy milk');
});

const COPIES = '[...document.querySelectorAll("[data-copies] p")].map(p => p.textContent)';

const INBOX_COPY =
  'Inbox 2.md looks like a conflict copy of Inbox.md, so its tasks are not shown. Move the tasks you need into Inbox.md.';

test(
  'a conflict copy beside Inbox.md is named above the list in every view, and nothing is written',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n', beside: ['Inbox 2.md'] });
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk']);
    assert.deepEqual(await page.evaluate(COPIES), [INBOX_COPY]);
    assert.equal(
      await page.evaluate(
        'document.querySelector("[data-copies]").getBoundingClientRect().bottom <= document.querySelector("[data-list]").getBoundingClientRect().top',
      ),
      true,
      'the warning should sit above the list',
    );
    await page.evaluate(click('[data-view="today"]'));
    assert.equal(await page.poll(TEXT('.pt-view-h h2'), (title) => title === 'Today'), 'Today');
    assert.deepEqual(await page.evaluate(COPIES), [INBOX_COPY], 'the warning should stay in another view');
    assert.deepEqual(await page.evaluate('window.__disk.writes'), [], 'a warning must not change a file');
  },
);

test(
  'the conflict copy warning comes and goes with the copy when the window is used again',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk']);
    assert.deepEqual(await page.evaluate(COPIES), [], 'a folder with no copy has no warning');
    assert.equal(
      await page.evaluate('getComputedStyle(document.querySelector("[data-copies]")).display'),
      'none',
      'with no copy the warning takes no space',
    );
    await page.evaluate('window.__disk.beside = ["Inbox 2.md"]; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(await page.poll(COPIES, (said) => said.length > 0), [INBOX_COPY]);
    await page.evaluate('window.__disk.beside = []; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(await page.poll(COPIES, (said) => said.length === 0), []);
    await page.evaluate('window.__disk.beside = ["Inbox 2.md"]; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(await page.poll(COPIES, (said) => said.length > 0), [INBOX_COPY]);
    await page.evaluate('window.__disk.gone = true; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(await page.poll(COPIES, (said) => said.length === 0), [], 'a folder that is gone has no warning');
  },
);

test(
  'no warning shows for a kept file, a copy with no original, or a copy of a project',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      inbox: '- [ ] Buy milk\n',
      beside: ['Inbox 2.md', 'Tasks 2.md', 'Phase.md', 'Phase 2.md'],
      ignore: '!keep Inbox 2.md\n',
    });
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk']);
    assert.ok(
      await page.evaluate('window.__disk.calls.includes("read_root")'),
      'precondition: the page never asked for the file names',
    );
    assert.deepEqual(await page.evaluate(COPIES), []);
  },
);
