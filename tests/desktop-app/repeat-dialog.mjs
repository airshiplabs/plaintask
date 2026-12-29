import assert from 'node:assert/strict';
import { test } from 'node:test';
import { movedToast } from '../../packages/core/src/folder.ts';
import { INBOX, INBOX_TITLES, IN_A_WEEK, ROWS, TASKS, TODAY, TRASH, click, js, open, openViews } from './harness.mjs';
import {
  BADGES,
  DOCK,
  FOCUS,
  FOCUSED_ROW,
  LAST_TOAST_BUTTON,
  REPEAT_OK,
  REPEAT_OPEN,
  REPEAT_PANEL,
  SIDES,
  TASK_WRITES,
  TEXT,
  TOAST,
  TOASTS,
  TODAY_TITLES,
  TRASH_WRITES,
  WRITES,
  press,
  setRepeat,
  tick,
} from './selectors.mjs';

const setEnds = (ends, value) =>
  `(() => { const f = document.querySelector("[data-repeat-form]"); f.ends.value = ${js(ends)}; f.ends.dispatchEvent(new Event("change", { bubbles: true })); const field = f[${js(ends)}]; if (field) { field.value = ${js(value ?? '')}; field.dispatchEvent(new Event("input", { bubbles: true })); } })()`;

test(
  'the repeat dialog ends a rule on a date or after a number of times, and opens on the end a task has',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('r'));
    assert.deepEqual(
      await page.evaluate('[...document.querySelectorAll("#repeat-ends option")].map(o => o.textContent)'),
      ['never', 'on date', 'after'],
    );
    await page.evaluate(setEnds('left', '0'));
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      /^Every \[1\] week Ends \[left\] \[0\] times Next: $/,
      'no dates while the times are not a number',
    );
    await page.evaluate(REPEAT_OK);
    assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), 'Enter a whole number from 1 to 999.');
    assert.equal(await page.evaluate(FOCUS), 'INPUT[left]', 'the keyboard goes to the times');
    assert.equal(await page.evaluate(REPEAT_OPEN), true);
    await page.evaluate(setEnds('left', '1'));
    assert.equal(
      (await page.evaluate(TEXT('[data-repeat-form] .pt-error'))) +
        '|' +
        (await page.evaluate('document.querySelector("#repeat-left").getAttribute("aria-invalid")')),
      '|null',
      'a number of times that is one again takes the error away',
    );
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      /^Every \[1\] week Ends \[left\] \[1\] time Next: [^,…]+$/,
      "one time: the task's own day and no more",
    );
    await page.evaluate(setEnds('left', '3'));
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      /^Every \[1\] week Ends \[left\] \[3\] times Next: [^,]+, [^,]+, [^,…]+$/,
      'three times, three dates, no "…"',
    );
    await page.evaluate(REPEAT_OK);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('repeat:')),
      TASKS.replace('#call', '#call repeat:weekly/3x'),
    );
    assert.match((await page.evaluate(SIDES))[0][1], /Weekly, 3 times left/, 'the row shows the times left');
    assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats weekly, 3 times left');

    await page.evaluate(press('r'));
    assert.equal(
      await page.evaluate(
        'document.querySelector("#repeat-ends").value + " " + document.querySelector("#repeat-left").value',
      ),
      'left 3',
      "the dialog opens on the task's end",
    );
    await page.evaluate(setEnds('until', ''));
    await page.evaluate(REPEAT_OK);
    assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), 'Enter the last day it repeats.');
    assert.equal(await page.evaluate(FOCUS), 'INPUT[until]');
    await page.evaluate(setEnds('never'));
    assert.equal(
      await page.evaluate(TEXT('[data-repeat-form] .pt-error')),
      '',
      'an error about a field that is no longer shown goes',
    );
    await page.evaluate(setEnds('until', IN_A_WEEK));
    assert.match(
      await page.evaluate(REPEAT_PANEL),
      new RegExp(`^Every \\[1\\] week Ends \\[until\\] \\[${IN_A_WEEK}\\] Next: [^,]+, [^,…]+$`),
      'the end date is the last date shown',
    );
    await page.evaluate(REPEAT_OK);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => text.includes('until-')),
      TASKS.replace('#call', '#call repeat:weekly/until-' + IN_A_WEEK),
    );
    assert.match((await page.evaluate(TOAST)).at(-1), /^Repeats weekly until \d{1,2} [A-Z][a-z]{2} \d{4}$/);

    await page.evaluate(press('r'));
    assert.equal(
      await page.evaluate(
        'document.querySelector("#repeat-ends").value + " " + document.querySelector("#repeat-until").value',
      ),
      'until ' + IN_A_WEEK,
    );
    await page.evaluate(setEnds('never'));
    await page.evaluate(REPEAT_OK);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => !text.includes('/')),
      TASKS.replace('#call', '#call repeat:weekly'),
      '"never" removes the end and keeps the rule',
    );
  },
);

test(
  'in the smallest window the app allows, the repeat dialog stays inside the window and OK can be clicked',
  { timeout: 60000 },
  async (t) => {
    const DIALOG = `(() => { const d = document.querySelector("[data-repeat]").getBoundingClientRect(), ok = document.querySelector("[data-repeat-form] .pt-btn--primary"), r = ok.getBoundingClientRect();
    return { top: Math.round(d.top), bottom: Math.round(d.bottom), window: innerHeight, ok: [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)], okInReach: ok.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; })()`;
    for (const rule of ['after-10d/3x', 'weekly@mon,thu/3x', 'monthly@1,15,lastfri/until-2999-01-01']) {
      const page = await openViews(t, {
        tasks: TASKS.replace('#call', '#call repeat:' + rule),
        width: 640,
        height: 400,
      });
      await open(page, 'today', TODAY_TITLES);
      await page.evaluate(press('j'));
      await page.evaluate(press('r'));
      const at = await page.evaluate(DIALOG);
      assert.ok(
        at.top >= 0 && at.bottom <= at.window,
        rule + ': the dialog spans ' + at.top + ' to ' + at.bottom + ' in a window ' + at.window + ' tall',
      );
      assert.equal(at.okInReach, true, rule + ': OK is in the window, with nothing over it');
      await page.mouse.click(...at.ok);
      assert.equal(await page.poll(REPEAT_OPEN, (open) => !open), false, rule + ': a click on OK closes the dialog');
    }
    const page = await openViews(t, { tasks: TASKS.replace('#call', '#call repeat:weekly/3x') });
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('r'));
    assert.equal((await page.evaluate(DIALOG)).top, 96, "in the window's first size the dialog starts where it did");
  },
);

test(
  'ticking a repeating task on its last time closes it with no copy, and Undo puts its rule back',
  { timeout: 60000 },
  async (t) => {
    const tasks = TASKS.replace('#call', '#call repeat:weekly/2x');
    const page = await openViews(t, { tasks });
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(tick(0));
    const counted = await page.poll('window.__disk.tasks', (text) => text !== tasks);
    assert.match(
      counted,
      new RegExp(
        `\\n- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly/1x \\^[a-z0-9]{6}\\n`,
      ),
      'the copy has one time fewer',
    );
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(await page.poll('window.__disk.tasks', (text) => !text.includes('^')), tasks);

    const last = TASKS.replace('#call', '#call repeat:weekly/1x');
    const lastPage = await openViews(t, { tasks: last });
    await open(lastPage, 'today', TODAY_TITLES);
    await lastPage.evaluate(tick(0));
    assert.equal(
      await lastPage.poll('window.__disk.tasks', (text) => text !== last),
      last
        .replace('- [ ] Call the tiler', '- [x] Call the tiler')
        .replace('#call repeat:weekly/1x', '#call done:' + TODAY),
      'the last time: closed, no copy',
    );
    await lastPage.evaluate(LAST_TOAST_BUTTON);
    assert.equal(
      await lastPage.poll('window.__disk.tasks', (text) => text.includes('repeat:')),
      last,
      'Undo reopens it with its rule',
    );
  },
);

test(
  'ticking a repeating task writes its next copy under it, which shows in its list, and Undo removes the copy',
  { timeout: 60000 },
  async (t) => {
    const tasks = TASKS.replace('#call', '#call repeat:weekly');
    const page = await openViews(t, { tasks });
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(tick(0));
    const written = await page.poll('window.__disk.tasks', (text) => text !== tasks);
    assert.match(
      written,
      new RegExp(
        `\\n- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly \\^[a-z0-9]{6}\\n- \\[ \\] Pay the invoice`,
      ),
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Pay the invoice', 'Renew passport']);
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => !text.includes('^')),
      tasks,
      'Undo reopens the task with its repeat and removes the copy',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 3), TODAY_TITLES);
  },
);

test('Undo clicked before a repeating tick is saved still removes the next copy', { timeout: 60000 }, async (t) => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly');
  const page = await openViews(t, { tasks });
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(`${tick(0)}; ${LAST_TOAST_BUTTON}`);
  await page.poll(TASK_WRITES, (writes) => writes.length === 2);
  assert.equal(
    await page.evaluate('window.__disk.tasks'),
    tasks,
    'the task is open with its repeat and the copy is gone',
  );
});

test(
  'the repeat dialog names days: weekday toggles, "on the" lines for months, and one line with a month for years',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t);
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('r'));
    await page.evaluate(click('[data-weekday="mon"]'));
    await page.evaluate(click('[data-weekday="thu"]'));
    assert.deepEqual(
      await page.evaluate(
        '[...document.querySelectorAll("[data-weekday][aria-pressed=true]")].map(b => b.textContent)',
      ),
      ['Mon', 'Thu'],
    );
    await page.evaluate(REPEAT_OK);
    const tasks = await page.poll('window.__disk.tasks', (text) => text.includes('repeat:'));
    assert.match(
      tasks,
      new RegExp(`- \\[ \\] Call the tiler when:(\\d{4}-\\d{2}-\\d{2}) #call repeat:weekly@mon,thu\\n`),
      'the rule names the days',
    );
    const moved = /Call the tiler when:(\S+)/.exec(tasks)[1];
    assert.ok([1, 4].includes(new Date(moved + 'T12:00').getDay()), 'when moves to a Monday or Thursday: ' + moved);
    assert.ok(moved >= TODAY, 'on or after the day it was planned');
    const said = moved > TODAY ? movedToast('today', 'tasks', { when: moved }, TODAY) : 'Repeats weekly on Mon, Thu';
    assert.equal((await page.evaluate(TOAST)).at(-1), said, 'a when that leaves Today says where the task went');
    await page.evaluate(LAST_TOAST_BUTTON);
    assert.equal(
      await page.poll('window.__disk.tasks', (text) => !text.includes('repeat:')),
      TASKS,
      'Undo puts the rule and the when back',
    );

    await page.poll(ROWS, (rows) => rows[0] === 'Call the tiler');
    await page.evaluate('document.querySelector("[data-list] li .pt-check").focus()');
    await page.evaluate(press('r'));
    await page.evaluate(setRepeat('monthly', '1'));
    await page.evaluate(click('[data-day-add]'));
    await page.evaluate(click('[data-day-add]'));
    await page.evaluate(
      `(() => { const rows = document.querySelectorAll("[data-day-row]"); rows[1].querySelector("[data-which]").value = "last"; rows[1].querySelector("[data-kind]").value = "fri"; rows[1].querySelector("[data-kind]").dispatchEvent(new Event("change", { bubbles: true })); })()`,
    );
    assert.match(await page.evaluate(TEXT('[data-repeat-next]')), /, …$/);
    await page.evaluate(REPEAT_OK);
    assert.match(
      await page.poll('window.__disk.tasks', (text) => text.includes('repeat:')),
      /#call repeat:monthly@1,lastfri\n/,
    );
    await page.evaluate(LAST_TOAST_BUTTON);
    await page.poll('window.__disk.tasks', (text) => !text.includes('repeat:'));

    await page.poll(ROWS, (rows) => rows[0] === 'Call the tiler');
    await page.evaluate('document.querySelector("[data-list] li .pt-check").focus()');
    await page.evaluate(press('r'));
    await page.evaluate(setRepeat('yearly', '1'));
    await page.evaluate(click('[data-day-add]'));
    assert.equal(
      await page.evaluate('document.querySelectorAll("[data-day-add]").length'),
      0,
      'a yearly rule names one day',
    );
    await page.evaluate(
      `(() => { const row = document.querySelector("[data-day-row]"); row.querySelector("[data-which]").value = "25"; row.querySelector("[data-month]").value = "may"; row.querySelector("[data-month]").dispatchEvent(new Event("change", { bubbles: true })); })()`,
    );
    await page.evaluate(REPEAT_OK);
    assert.match(
      await page.poll('window.__disk.tasks', (text) => text.includes('repeat:')),
      /Call the tiler when:\d{4}-05-25 #call repeat:yearly@may-25\n/,
      'when moves to 25 May',
    );
  },
);

test(
  'Delete on a row moves its lines to the end of Trash.md with from, deleted and an id, and Undo puts them back where they were',
  { timeout: 60000 },
  async (t) => {
    const page = await openViews(t, { trash: TRASH });
    await page.evaluate(press('j'));
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'precondition: the first row did not get the keyboard');
    assert.equal(await page.evaluate(press('Delete')), false, 'Delete on a row should be taken by the app');
    assert.deepEqual(await page.evaluate(BADGES), ['2', '3'], 'the Inbox count should drop at once');
    assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Trash Undo']);

    const [moved] = await page.poll(TRASH_WRITES, (w) => w.length === 1);
    const ref = /\^([a-z0-9]{6})\n  - \[ \] oat\n$/.exec(moved)?.[1];
    assert.equal(
      moved,
      TRASH + `- [ ] Buy milk from:Inbox.md deleted:${TODAY} ^${ref}\n  - [ ] oat\n`,
      'its line and the line that belongs to it go to the end of Trash.md',
    );
    assert.deepEqual(await page.poll(WRITES, (w) => w.length === 1), [
      INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', ''),
    ]);
    assert.ok(
      await page.evaluate('window.__disk.calls.indexOf("write_trash") < window.__disk.calls.indexOf("write_inbox")'),
      'Trash.md is saved first, so a failure cannot lose the task',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length === 2), ['Book flights', 'Typed for today']);
    assert.equal(
      await page.poll(FOCUSED_ROW, (title) => title === 'Book flights'),
      'Book flights',
      'the keyboard should move to the next row',
    );
    assert.equal(await page.poll(DOCK, (n) => n === 5), 5);

    await page.evaluate(LAST_TOAST_BUTTON);
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length === 3),
      INBOX_TITLES,
      'Undo should put the row back in its place',
    );
    assert.equal(
      await page.evaluate('window.__disk.inbox'),
      INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`),
      'back on the lines it left, keeping its id',
    );
    assert.equal(await page.evaluate('window.__disk.trash'), TRASH, 'Trash.md is as it was');
    assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
  },
);
