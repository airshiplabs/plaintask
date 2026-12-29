import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortDate, upcomingGroup } from '../../packages/core/src/dates.ts';
import { dayFromToday, freezeNow } from '../clock.mjs';
import { INBOX_TITLES, ROWS, TASKS, TODAY, TOMORROW, click, js, open, openApp, openViews, show } from './harness.mjs';
import {
  ANYTIME_TITLES,
  BADGES,
  COMPOSER_OPEN,
  CURRENT,
  DOCK,
  DRAWN,
  EDITING,
  HEADER,
  SIDES,
  TASK_WRITES,
  TEXT,
  TOAST,
  TODAY_TITLES,
  UPCOMING_TITLES,
  WRITES,
  doubleClick,
  press,
  pressCommand,
  renameTo,
} from './selectors.mjs';

const SHORT_DATE = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}$/;

const LIST_TOP = 'document.querySelector("[data-list]").getBoundingClientRect().top';

const TITLE_AND_DATE =
  '[...document.querySelectorAll(".pt-view-h h2, .pt-view-h p")].map(e => e.getBoundingClientRect().toJSON())';

test('the page keeps the frozen day, so a task for tomorrow is not in Today', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, {
    tasks: `- [ ] Call the tiler when:${TODAY}\n- [ ] Plan the trip when:${TOMORROW}\n`,
  });
  assert.equal(await page.poll(DRAWN), true, 'precondition: the page never asked for its window');
  assert.equal(await page.evaluate('Date.now()'), freezeNow(), 'the page clock is the one the fixtures used');
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 1),
    ['Call the tiler'],
    'a task for tomorrow stays out of Today',
  );
  const pageDay = await page.evaluate(
    '((n, two) => n.getFullYear() + "-" + two(n.getMonth() + 1) + "-" + two(n.getDate()))(new Date(), n => String(n).padStart(2, "0"))',
  );
  assert.equal(pageDay, TODAY);
  const rolled = dayFromToday(0, freezeNow() + 31_000);
  if (rolled !== TODAY)
    assert.notEqual(pageDay, rolled, 'thirty seconds later is the next day, and the page is still on the frozen one');
});

test(
  'Upcoming shows one heading per day for a week, then per month, then per year, and a row under a day heading shows no day',
  { timeout: 60000 },
  async (t) => {
    const days = [1, 1, 3, 10, 200, 800].map((n) => dayFromToday(n));
    const titles = [
      'First tomorrow',
      'Second tomorrow',
      'At nine',
      'In ten days',
      'In two hundred days',
      'In eight hundred days',
    ];
    const whens = [days[0], days[1], days[2] + 'T09:00', ...days.slice(3)];
    const page = await openApp(t, {
      tasks: '# Tasks\n\n' + titles.map((title, at) => `- [ ] ${title} when:${whens[at]}\n`).join(''),
    });
    await open(page, 'upcoming', titles);
    const rows = await page.evaluate(
      '[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-group-h")?.textContent ?? null, li.querySelector(".pt-task__side").innerText])',
    );
    const heading = (date) => ((g) => g.label + (g.note ? ' ' + g.note : ''))(upcomingGroup(date, TODAY));
    const expected = days.map((date, at) =>
      at > 0 && upcomingGroup(date, TODAY).key === upcomingGroup(days[at - 1], TODAY).key ? null : heading(date),
    );
    assert.deepEqual(
      rows.map(([h]) => h),
      expected,
      'a group has one heading, over its first row',
    );
    assert.deepEqual(
      rows.slice(0, 2).map(([, side]) => side),
      ['', ''],
      'a row under a day heading does not repeat its day',
    );
    assert.match(rows[2][1], / 09:00$/, 'a row with a time keeps its day and time');
    assert.equal(rows[3][1], shortDate(days[3], TODAY), 'a row under a month heading shows its day');
  },
);

test(
  'the Inbox is Inbox.md line for line, and Today, Upcoming and Anytime are the tasks of Tasks.md',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    assert.deepEqual(
      await page.evaluate(SIDES),
      [
        ['Buy milk', '', ''],
        ['Book flights', '', 'Tomorrow'],
        ['Typed for today', '', 'Today'],
      ],
      'a line of Inbox.md is in the Inbox whatever its dates say',
    );
    assert.deepEqual(await page.evaluate(BADGES), ['3', '3'], 'the sidebar counts the Inbox and Today');
    assert.deepEqual(
      await page.evaluate(
        '["upcoming", "anytime"].map(id => document.querySelector(`[data-badge="${id}"]`).textContent)',
      ),
      ['', ''],
      'Upcoming and Anytime carry no count',
    );
    assert.equal(await page.poll(DOCK, (n) => n !== null), 6, 'the Dock icon counts the Inbox and Today together');

    await open(page, 'today', TODAY_TITLES);
    const today = await page.evaluate(SIDES);
    assert.deepEqual(today[0], ['Call the tiler', '#call', ''], 'a Today row does not repeat that it is for today');
    assert.match(today[1][2], /^Overdue · /, 'a task due by today is in Today');
    const header = await page.evaluate(HEADER);
    assert.equal(header[0], 'Today');
    assert.match(header[1], SHORT_DATE, 'the header shows the date');
    assert.deepEqual(await page.evaluate(CURRENT), ['today']);
    const [title, date] = await page.evaluate(TITLE_AND_DATE);
    assert.ok(date.top < title.bottom && date.left >= title.right, 'the date sits on the title line, to its right');
    const todayListTop = await page.evaluate(LIST_TOP);

    await open(page, 'upcoming', UPCOMING_TITLES);
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] li[data-row] .pt-group-h").textContent'),
      'Tomorrow ' + upcomingGroup(TOMORROW, TODAY).note,
      'Upcoming is in order of day, not of line',
    );
    assert.deepEqual(await page.evaluate(HEADER), ['Upcoming', null]);
    assert.equal(
      await page.evaluate(LIST_TOP),
      todayListTop,
      'the list starts at the same height in Today as in Upcoming',
    );

    await open(page, 'anytime', ANYTIME_TITLES);
    assert.deepEqual(
      await page.evaluate(SIDES),
      [
        ['Learn to sail', '', 'Someday'],
        ['Sort the shed', '', ''],
      ],
      'a task with no day, or for some day, is in Anytime',
    );

    await open(page, 'inbox', INBOX_TITLES);
    assert.deepEqual(await page.evaluate(HEADER), ['Inbox', null]);
    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)],
      [[], []],
      'showing and changing lists writes nothing',
    );
  },
);

test(
  'each list with nothing in it shows its own empty state, and choosing a list closes the new-task form',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 1),
      ['Buy milk'],
      'precondition: the Inbox did not show',
    );
    await page.evaluate(press('n'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
    await page.evaluate(show('today'));
    assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'All clear for today');
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty[role="status"]')), 'All clear for today');
    assert.equal(await page.evaluate('document.querySelector(".pt-empty strong").nextElementSibling === null'), true);
    assert.equal(await page.evaluate(COMPOSER_OPEN), false);
    await page.evaluate(show('upcoming'));
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong'), (text) => text !== 'All clear for today'),
      'Nothing coming up',
    );
    await page.evaluate(show('anytime'));
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong'), (text) => text !== 'Nothing coming up'),
      'Nothing waiting',
    );
    assert.deepEqual(await page.evaluate(BADGES), ['1', '']);
    assert.deepEqual(
      await page.evaluate('window.__disk.taskWrites'),
      [],
      'a folder with no Tasks.md gets none until a task goes into it',
    );
  },
);

test(
  'Command-1 to Command-5 show the Inbox, Today, Upcoming, Anytime and Trash, and no other number or modifier does',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    assert.equal(await page.evaluate(pressCommand('2')), false, 'Command-2 should be taken by the app');
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === TODAY_TITLES[0]), TODAY_TITLES);
    assert.deepEqual(await page.evaluate(CURRENT), ['today']);
    await page.evaluate(pressCommand('3'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === UPCOMING_TITLES[0]), UPCOMING_TITLES);
    assert.deepEqual(await page.evaluate(CURRENT), ['upcoming']);
    await page.evaluate(pressCommand('4'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === ANYTIME_TITLES[0]), ANYTIME_TITLES);
    assert.deepEqual(await page.evaluate(CURRENT), ['anytime']);
    await page.evaluate(pressCommand('1'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === INBOX_TITLES[0]), INBOX_TITLES);
    assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);

    await page.evaluate(pressCommand('5'));
    assert.deepEqual(await page.poll(CURRENT, (current) => current[0] === 'trash'), ['trash']);
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
    await page.evaluate(pressCommand('1'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === INBOX_TITLES[0]), INBOX_TITLES);

    assert.equal(
      await page.evaluate(pressCommand('6')),
      true,
      'Command-6 has no list, so the app should leave it alone',
    );
    assert.equal(
      await page.evaluate(pressCommand('0')),
      true,
      'Command-0 has no list, so the app should leave it alone',
    );
    assert.equal(await page.evaluate(pressCommand('2', true)), true, 'Command-Shift-2 is not a list key');
    assert.equal(await page.evaluate(press('2')), true, '2 alone is not a list key');
    assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);
    assert.deepEqual(await page.evaluate(ROWS), INBOX_TITLES);
    assert.deepEqual(
      [await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)],
      [[], []],
      'changing lists writes nothing',
    );
  },
);

test(
  'Command-2 with the new-task form open closes the form, and from a rename field it saves the title as a click on the sidebar does',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await page.evaluate(press('n'));
    assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
    await page.evaluate(pressCommand('2'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows[0] === TODAY_TITLES[0]),
      TODAY_TITLES,
      'Command-2 typed in the new-task field should show Today',
    );
    assert.equal(await page.evaluate(COMPOSER_OPEN), false);

    await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
    assert.equal(await page.poll(EDITING), true, 'precondition: a double-click did not open the rename field');
    await page.evaluate(renameTo('Call the plumber'));
    await page.evaluate(pressCommand('1'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows[0] === INBOX_TITLES[0]),
      INBOX_TITLES,
      'Command-1 typed in the rename field should show the Inbox',
    );
    assert.equal(await page.evaluate(EDITING), false);
    assert.deepEqual(
      await page.poll(TASK_WRITES, (writes) => writes.length === 1),
      [TASKS.replace(`Call the tiler when:${TODAY} #call`, `Call the plumber when:${TODAY}`)],
      'the changed title should be saved, without the tag the typed text left out',
    );
    assert.deepEqual(
      await page.evaluate(ROWS),
      INBOX_TITLES,
      'the save should leave the Inbox showing, not draw the list the task is in',
    );
    assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);
    assert.deepEqual(await page.evaluate(TOAST), [], 'a save that works shows no message');
    await page.evaluate(pressCommand('2'));
    assert.deepEqual(await page.poll(ROWS, (rows) => rows[0] === 'Call the plumber'), [
      'Call the plumber',
      ...TODAY_TITLES.slice(1),
    ]);
    assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md should not be written');
  },
);

const keyEvent = (type, key, mods = {}) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent(${js(type)}, { key: ${js(key)}, ...${js(mods)}, bubbles: true, cancelable: true }))`;

const HINTS =
  '[...document.querySelectorAll(".pt-nav-item")].map(item => [item.querySelector(".pt-nav-kbd").textContent, getComputedStyle(item.querySelector(".pt-nav-kbd")).visibility, getComputedStyle(item.querySelector(".pt-badge")).visibility])';

const shown = (hints) => hints.every(([, key, count]) => key === 'visible' && count === 'hidden');

const hidden = (hints) => hints.every(([, key, count]) => key === 'hidden' && count === 'visible');

test(
  "holding Command shows each list's key in the sidebar in place of its count, and letting go puts the counts back",
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    const keys = await page.evaluate('[1, 2, 3, 4, 5].map(n => window.Plaintask.shortcut(String(n)))');
    assert.deepEqual(
      (await page.evaluate(HINTS)).map(([text]) => text),
      keys,
      'each sidebar item should carry its key',
    );
    assert.ok(hidden(await page.evaluate(HINTS)), 'the keys should be hidden until Command is held');
    assert.deepEqual(
      await page.evaluate('[...document.querySelectorAll(".pt-nav-kbd")].map(e => e.getAttribute("aria-hidden"))'),
      ['true', 'true', 'true', 'true', 'true'],
      "the keys should stay out of the items' names",
    );

    await page.evaluate(keyEvent('keydown', 'Meta', { metaKey: true }));
    assert.ok(await page.poll(HINTS, shown), 'holding Command should show the keys and hide the counts');
    await page.evaluate(pressCommand('2'));
    assert.deepEqual(await page.poll(CURRENT, (current) => current[0] === 'today'), ['today']);
    assert.ok(shown(await page.evaluate(HINTS)), 'the keys should stay while Command is still held');
    await page.evaluate(keyEvent('keyup', 'Meta'));
    assert.ok(await page.poll(HINTS, hidden), 'letting go of Command should hide the keys and show the counts');

    await page.evaluate(keyEvent('keydown', 'Meta', { metaKey: true }));
    assert.ok(await page.poll(HINTS, shown), 'precondition: the keys did not show');
    await page.evaluate('window.dispatchEvent(new Event("blur"))');
    assert.ok(await page.poll(HINTS, hidden), 'the keys should hide when the window loses focus, as after Command-Tab');

    await page.evaluate(keyEvent('keydown', 'Shift', { metaKey: true, shiftKey: true }));
    await new Promise((done) => setTimeout(done, 500));
    assert.ok(hidden(await page.evaluate(HINTS)), 'Command with Shift is not a list key, so no key should show');
  },
);
