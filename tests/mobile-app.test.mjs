// The mobile app's page (apps/mobile) in headless Chrome, at an iPhone's width and an iPad's. Its stand-in answers the
// commands apps/mobile/src-tauri/src/lib.rs does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { movedDay } from '../packages/core/src/dates.ts';
import { openSite } from './browser.mjs';
import { dayFromToday, freezeNow } from './clock.mjs';

before(() => {
  freezeNow();
  execFileSync(process.execPath, [fileURLToPath(new URL('../apps/mobile/build.mjs', import.meta.url))], { stdio: 'inherit' });
});

const PHONE = [402, 874], TABLET = [1032, 1376];
const PHONE_LANDSCAPE = [874, 402], DUO_CLOSED = [466, 678], DUO_OPEN = [951, 669];

const IOS_DEFAULT_BODY_PX = 17;
const iosBodyTextIs = px => `(report => { if (!report()) new MutationObserver((_, observer) => { if (report()) observer.disconnect(); }).observe(document, { childList: true }); })(() => { if (!document.documentElement) return false; document.documentElement.style.setProperty('--system-text-size', '${px}px'); return true; });`;

const KEEP_TOASTS = 'const TOAST_LIFETIME = 5000, setTimer = window.setTimeout; window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args);';

const LARGEST_TEXT_BODY_PX = 53;

function openApp(t, [width, height], { inbox = '', tasks = '', trash = '', folderError = null, readError = null, inboxWriteError = null, bodyPx = null, before = '', openedView = null } = {}, { touch = false, bodyPx: textPx = bodyPx, writesLater = false } = {}) {
  const standIn = `${textPx == null ? '' : iosBodyTextIs(textPx)}
    window.__disk = ${JSON.stringify({ inbox, tasks, trash, folderError, readError, inboxWriteError, openedView, gone: false, calls: [] })};
    ${touch ? KEEP_TOASTS : ''}
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      ${writesLater ? "if (command.startsWith('write_')) await new Promise(resolve => setTimeout(resolve));" : ''}
      if (command === 'opened_view') { const view = disk.openedView; disk.openedView = null; return view; }
      disk.calls.push(command);
      if (command === 'folder') { if (disk.folderError) throw disk.folderError; return '/private/var/mobile/Containers/Shared/AppGroup/0000/Tasks'; }
      if (disk.readError && (command === 'read_inbox' || command === 'read_tasks' || command === 'read_trash')) throw disk.readError;
      if (command === 'read_inbox') return disk.gone ? null : disk.inbox;
      if (command === 'read_tasks') return disk.gone ? null : disk.tasks;
      if (command === 'read_trash') return disk.gone ? null : disk.trash;
      if (command === 'write_inbox') { if (disk.inboxWriteError) throw disk.inboxWriteError; disk.inbox = args.text; return null; }
      if (command === 'write_tasks') { disk.tasks = args.text; return null; }
      if (command === 'write_trash') { disk.trash = args.text; return null; }
      if (command === 'remove_inbox') { disk.inbox = ''; return null; }
      if (command === 'remove_tasks') { disk.tasks = ''; return null; }
      if (command === 'remove_trash') { disk.trash = ''; return null; }
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, 'apps/mobile/dist', width, height, { before: standIn + before, touch: true });
}

const CAME_TO_FRONT = /const CAME_TO_FRONT: &str = "([^"]+)";/.exec(readFileSync(new URL('../apps/mobile/src-tauri/src/lib.rs', import.meta.url), 'utf8'))[1];

const TEXT = selector => `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`;
const SHOWS = selector => `(e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')(document.querySelector(${JSON.stringify(selector)}))`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const CURRENT_TAB = 'document.querySelector(".pt-tab[aria-selected=true]")?.dataset.view ?? null';
const SHEET_OPEN = 'document.querySelector("[data-sheet]").classList.contains("is-open")';

/** A real click at the middle of the element, so whatever covers it gets the click instead. */
async function tap(page, selector) {
  const at = await page.evaluate(`(r => r && [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`);
  assert.ok(at, 'precondition: the page has no ' + selector);
  await page.mouse.click(at[0], at[1]);
}

test('a phone shows a tab bar in place of the sidebar, with a large title and the add button', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.equal(await page.evaluate(SHOWS('.app__side')), false, 'the sidebar should be hidden');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(t => t.querySelector("span").textContent)'), ['Inbox', 'Today', 'Upcoming', 'Browse']);
  assert.equal(await page.evaluate(CURRENT_TAB), 'inbox');
  assert.equal(await page.evaluate(TEXT('.pt-view-h--large h2')), 'Inbox');
  assert.equal(await page.evaluate(SHOWS('.pt-fab')), true);
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the page should not scroll sideways');
});

test('empty Today on a phone has only its title after the mark', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE);
  await page.poll(TEXT('.pt-view-h h2'));
  await tap(page, '.pt-tab[data-view="today"]');
  assert.equal(await page.poll(TEXT('.pt-empty[role="status"]'), text => text?.includes('All clear')), 'All clear for today');
  assert.equal(await page.evaluate('document.querySelector(".pt-empty strong").nextElementSibling === null'), true);
});

test('Saving… on Today keeps Find and the scroll area still on a phone', { timeout: 60000 }, async t => {
  const before = `const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === 'write_tasks') await new Promise(go => { window.releaseWrite = go; });
      return invoke(command, args);
    };`;
  const tasks = `- [ ] Buy milk when:${dayFromToday(0)}\n- [ ] Call the tiler when:${dayFromToday(0)}\n`;
  const page = await openApp(t, PHONE, { tasks, before, openedView: 'today' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call the tiler']);
  const bounds = `['[data-find-open]', '[data-scroll]'].map(selector => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return [x, y, width, height];
  })`;
  const initial = await page.evaluate(bounds);
  await touch(page, '[data-list] .pt-check');
  assert.equal(await page.poll(TEXT('[data-saving]')), 'Saving…');
  assert.deepEqual(await page.evaluate(bounds), initial);
  await page.evaluate('window.releaseWrite()');
  assert.equal(await page.poll(TEXT('[data-saving]'), text => text === null), null);
  assert.deepEqual(await page.evaluate(bounds), initial);
});

test('a link from a widget opens its view at the start, and the next link while the app runs opens that one', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n', tasks: '- [ ] Paint the fence\n', openedView: 'today' });
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Today'), 'Today');
  assert.equal(await page.evaluate(CURRENT_TAB), 'today');
  await page.evaluate('window.__disk.openedView = "inbox"; dispatchEvent(new Event("plaintask:view-opened"))');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Inbox'), 'Inbox');
  await page.evaluate('window.__disk.openedView = "archive"; dispatchEvent(new Event("plaintask:view-opened"))');
  await page.poll('window.__disk.openedView', view => view === null);
  assert.equal(await page.evaluate(TEXT('.pt-view-h--large h2')), 'Inbox', 'a link to no view should leave the view on screen');
});

test('Browse opens Anytime and Trash, each with a back button to Browse', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { tasks: '- [ ] Paint the fence\n' });
  await page.poll(TEXT('.pt-view-h h2'));
  await tap(page, '.pt-tab[data-view="browse"]');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Browse'), 'Browse');
  assert.equal(await page.evaluate(CURRENT_TAB), 'browse');
  assert.equal(await page.evaluate(SHOWS('.pt-fab')), false, 'nothing can be added in Browse');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-browse] [data-view]")].map(b => b.innerText.trim())'), ['Anytime', 'Trash']);

  await tap(page, '[data-browse] [data-view="anytime"]');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Anytime'), 'Anytime');
  assert.deepEqual(await page.evaluate(ROWS), ['Paint the fence']);
  assert.equal(await page.evaluate(TEXT('.pt-view-h--large .pt-back')), 'Browse');
  assert.equal(await page.evaluate(CURRENT_TAB), 'browse', 'a list Browse opened keeps Browse current');

  await tap(page, '.pt-back');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Browse'), 'Browse');
  await tap(page, '[data-browse] [data-view="trash"]');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Trash'), 'Trash');
  assert.equal(await page.evaluate(SHOWS('.pt-fab')), false, 'nothing can be added in Trash');

  await tap(page, '.pt-tab[data-view="today"]');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Today'), 'Today');
  assert.equal(await page.evaluate(SHOWS('.pt-back')), false, 'a tab\'s own list has no back button');
});

test('a phone\'s large title sits at one height in every view, with or without a date or a back button', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TEXT('.pt-view-h h2'));
  const TITLE_TOP = 'document.querySelector(".pt-view-h--large h2").getBoundingClientRect().top';
  const tops = {};
  for (const [tap1, tap2, title] of [
    ['.pt-tab[data-view="inbox"]', null, 'Inbox'],
    ['.pt-tab[data-view="today"]', null, 'Today'],
    ['.pt-tab[data-view="upcoming"]', null, 'Upcoming'],
    ['.pt-tab[data-view="browse"]', null, 'Browse'],
    ['.pt-tab[data-view="browse"]', '[data-browse] [data-view="anytime"]', 'Anytime'],
    ['.pt-tab[data-view="browse"]', '[data-browse] [data-view="trash"]', 'Trash'],
  ]) {
    await tap(page, tap1);
    if (tap2) { await page.poll(TEXT('.pt-view-h--large h2'), shown => shown === 'Browse'); await tap(page, tap2); }
    await page.poll(TEXT('.pt-view-h--large h2'), shown => shown === title);
    tops[title] = await page.evaluate(TITLE_TOP);
  }
  assert.deepEqual(new Set(Object.values(tops)).size, 1, `the titles' tops differ: ${JSON.stringify(tops)}`);
});

test('a phone\'s Trash shows Empty Trash under its title, and it asks first', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TEXT('.pt-view-h h2'));
  await tap(page, '.pt-tab[data-view="browse"]');
  await tap(page, '[data-browse] [data-view="trash"]');
  assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 1 task forever?');
});

test('a title made only of when: tokens is refused', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true);
  const typeInSheet = title => page.evaluate(`(f => { f.value = ${JSON.stringify(title)}; f.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('[data-sheet] input'))`);
  const submit = () => page.evaluate('document.querySelector("[data-sheet] form").requestSubmit()');
  await typeInSheet('when:tomorrow   when:today');
  await submit();
  assert.equal(await page.poll(TEXT('[data-sheet] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate('document.querySelector("[data-sheet] input").getAttribute("aria-invalid")'), 'true');
  assert.equal(await page.evaluate(SHEET_OPEN), true);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n');
  assert.equal(await page.evaluate('window.__disk.tasks'), '');

  await typeInSheet('  when:today when:tomorrow when:monday  ');
  await submit();
  assert.equal(await page.poll(TEXT('[data-sheet] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate(SHEET_OPEN), true);
  assert.equal(await page.evaluate(WRITES), 0);

  await typeInSheet('Call the tiler when:tomorrow when:today');
  await submit();
  assert.equal(await page.poll(SHEET_OPEN, open => !open), false);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`^- \\[ \\] Call the tiler when:${dayFromToday(1)} \\^[a-z0-9]{6}\\n$`));
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
});

test('the add button opens the form in a bottom sheet, and Add task writes the task', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true);
  assert.equal(await page.evaluate('document.activeElement === document.querySelector("[data-sheet] input")'), true, 'the sheet should focus its field');
  assert.equal(await page.evaluate('document.querySelector(".pt-fab").getAttribute("aria-expanded")'), 'true');

  await page.evaluate('(f => { f.value = "Call the tiler"; f.dispatchEvent(new Event("input", { bubbles: true })); })(document.querySelector("[data-sheet] input"))');
  await page.evaluate('document.querySelector("[data-sheet] form").requestSubmit()');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call the tiler']);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n- [ ] Call the tiler\n');
  assert.equal(await page.poll(SHEET_OPEN, open => !open), false, 'the sheet should close once the task is added');

  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open again');
  await tap(page, '.pt-scrim');
  assert.equal(await page.poll(SHEET_OPEN, open => !open), false, 'a tap on the scrim should close the sheet');
  assert.equal(await page.evaluate('window.__disk.inbox.split("\\n").length'), 3, 'closing should add nothing');
});

test('the sheet\'s field shows no caret while the sheet slides up, since iOS draws it where the field will stop', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE);
  await page.poll(NOTICE, lines => lines.length > 0);
  const CARET = 'getComputedStyle(document.querySelector("[data-sheet] input")).caretColor';
  const SLIDING = 'document.getAnimations().some(a => a.effect?.target?.matches(".pt-sheet"))';
  await tap(page, '.pt-fab');
  assert.deepEqual(await page.evaluate(`[${SLIDING}, document.activeElement === document.querySelector("[data-sheet] input"), ${CARET}]`), [true, true, 'rgba(0, 0, 0, 0)'], 'while the sheet slides, its focused field should have a clear caret');
  assert.equal(await page.poll(SLIDING, sliding => !sliding), false, 'precondition: the sheet never stopped');
  assert.notEqual(await page.poll(CARET, caret => caret !== 'rgba(0, 0, 0, 0)'), 'rgba(0, 0, 0, 0)', 'the caret should show once the sheet stops');
});

const NOTICE = '[...document.querySelectorAll("[data-list] .pt-empty > strong, [data-list] .pt-empty > span:not(.pt-empty__mark)")].map(e => e.textContent)';
const NOTICE_BUTTONS = 'document.querySelectorAll("[data-list] button, [data-choose]").length';
const WRITES = 'window.__disk.calls.filter(c => c.startsWith("write_")).length';
const TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving) > span")].map(e => e.textContent)';
const FOLDER_GONE = 'Your task folder cannot be found';
const READS = 'window.__disk.calls.filter(c => c === "read_inbox").length';
const READ_ONLY = 'Inbox.md is read-only or locked, so Plaintask will not change it.';
const STAYING = '[...document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-task__title")].map(e => e.textContent)';
const TOAST_TEXT_CUT_OFF = '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].filter(s => s.scrollWidth > s.clientWidth || s.scrollHeight > s.clientHeight).map(s => s.textContent)';
const EDITS = [
  ['tick', `document.querySelector('[data-list] li .pt-check').click()`, 'Completed'],
  ['delete', `(c => { c.focus(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); })(document.querySelector('[data-list] li .pt-check'))`, 'Moved to Trash'],
];

for (const [device, size] of [['a phone', PHONE], ['an iPad', TABLET]]) {
  test(`a first launch on ${device} opens the Inbox with its empty state and asks for no folder`, { timeout: 60000 }, async t => {
    const page = await openApp(t, size);
    assert.deepEqual(await page.poll(NOTICE, lines => lines.length > 0), ['Inbox zero', 'New tasks you capture land here first.']);
    assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the empty Inbox should offer no folder to choose');
    assert.equal(await page.evaluate(WRITES), 0, 'opening the app should write nothing');
  });

  test(`${device} says why when the place for its files cannot be opened, offers no folder and writes nothing`, { timeout: 60000 }, async t => {
    const page = await openApp(t, size, { inbox: '- [ ] Buy milk\n', folderError: 'This device gave Plaintask no place for its files.' });
    assert.deepEqual(await page.poll(NOTICE, lines => lines.length > 0), ['Could not open your task folder', 'This device gave Plaintask no place for its files.']);
    assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the app has no folder to choose');
    await page.evaluate(CAME_TO_FRONT + '; document.dispatchEvent(new Event("visibilitychange"))');
    await page.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }))');
    assert.deepEqual(await page.evaluate('window.__disk.calls'), ['folder'], 'nothing should be read or written');
    assert.deepEqual(await page.evaluate(ROWS), []);
  });

  for (const [edit, act, success] of EDITS) {
    test(`a ${edit} on ${device} after its task folder is deleted shows that the folder cannot be found, with no toast that says it worked, and writes nothing`, { timeout: 60000 }, async t => {
      const page = await openApp(t, size, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
      assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
      await page.evaluate('window.__disk.gone = true');
      await page.evaluate(act);
      assert.deepEqual(await page.poll(NOTICE, lines => lines.length > 0), [FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.']);
      assert.deepEqual(await page.poll(TOASTS, toasts => !toasts.includes(success)), [FOLDER_GONE + '.']);
      assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the app has no folder to choose');
      assert.deepEqual(await page.evaluate(ROWS), [], 'an empty list in place of the notice would say the tasks are gone');
      const reads = await page.poll(READS, now => now >= 3);
      assert.equal(reads, 3, 'precondition: one read at the start, one before the save and one after it failed');
      await page.evaluate(CAME_TO_FRONT);
      assert.equal(await page.poll(READS, now => now > reads), 4, 'coming back should read the folder again');
      assert.deepEqual(await page.evaluate(NOTICE), [FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.'], 'the notice should stay when the app comes back');
      assert.equal(await page.evaluate(WRITES), 0, 'nothing should be written');
      assert.equal(await page.evaluate('window.__disk.calls.filter(c => c === "folder").length'), 1, 'the folder is opened, and so made again, at a launch only');
    });
  }

  for (const [edit, act, success] of EDITS) {
    test(`a ${edit} on ${device} that a read-only file refuses says why in a toast whose text is whole, with no toast that says it worked, and puts the row back`, { timeout: 60000 }, async t => {
      const inbox = '- [ ] Buy milk\n- [ ] Call the tiler\n';
      const page = await openApp(t, size, { inbox, inboxWriteError: READ_ONLY, bodyPx: IOS_DEFAULT_BODY_PX });
      assert.equal(await page.poll('getComputedStyle(document.documentElement).fontSize', root => root === '16px'), '16px', 'precondition: the page is not at the text size iOS starts with');
      assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
      await page.evaluate(act);
      assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length === 1 && toasts[0] !== success), [READ_ONLY], 'the toast that said it worked should go when the save fails');
      assert.deepEqual(await page.evaluate(TOAST_TEXT_CUT_OFF), [], 'the reason should show whole');
      assert.deepEqual(await page.poll(STAYING, rows => rows.length === 2), ['Buy milk', 'Call the tiler']);
      assert.equal(await page.evaluate('window.__disk.inbox'), inbox, 'Inbox.md should keep its bytes');
    });
  }
}

test('a day picked on a phone\'s card that a read-only file refuses says why, with no toast that says it worked', { timeout: 60000 }, async t => {
  const inbox = '- [ ] Buy milk\n- [ ] Call the tiler\n';
  const page = await openApp(t, PHONE, { inbox, inboxWriteError: READ_ONLY });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
  await tap(page, '[data-list] li:nth-child(1) .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: When did not open the day picker');
  await tap(page, '.pt-daypicker__today');
  assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length > 0), [READ_ONLY]);
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.deepEqual(await page.evaluate(TOASTS), [READ_ONLY], 'no toast should come after to say the task moved');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call the tiler']);
  assert.equal(await page.evaluate('window.__disk.inbox'), inbox);
  assert.equal(await page.evaluate('window.__disk.tasks'), '');
});

const centre = selector => `(r => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`;
const touchDown = ([x, y]) => `document.elementFromPoint(${x}, ${y}).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }))`;
const tapLands = ([x, y]) => `document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))`;
const REREAD_SHOWS = ['New one', 'New two', 'Buy milk', 'Call the tiler'];

for (const [device, size] of [['a phone', PHONE], ['an iPad', TABLET]]) {
  test(`a tap on ${device} that lands after a reread drew other rows under the finger ticks the task the finger went down on`, { timeout: 60000 }, async t => {
    const page = await openApp(t, size, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
    assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
    const at = await page.evaluate(centre('[aria-label="Complete: Buy milk"]'));
    await page.evaluate(touchDown(at));
    await page.evaluate(`window.__disk.inbox = "- [ ] New one\\n- [ ] New two\\n- [ ] Buy milk\\n- [ ] Call the tiler\\n"; ${CAME_TO_FRONT}`);
    assert.deepEqual(await page.poll(ROWS, rows => rows.length === 4), REREAD_SHOWS, 'precondition: the reread did not draw the new rows');
    assert.equal(await page.evaluate(`document.elementFromPoint(${at[0]}, ${at[1]}).closest('li').querySelector('.pt-task__title').textContent`), 'New one', 'precondition: another row is under the finger');
    await page.evaluate(tapLands(at));
    assert.match(await page.poll('window.__disk.inbox', text => text.includes('[x]')), /^- \[ \] New one\n- \[ \] New two\n- \[x\] Buy milk done:\d{4}-\d{2}-\d{2}\n- \[ \] Call the tiler\n$/);
    assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length > 0), ['Completed']);
  });
}

test('a tap that lands after a reread took away the task the finger went down on writes nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
  const at = await page.evaluate(centre('[aria-label="Complete: Buy milk"]'));
  await page.evaluate(touchDown(at));
  await page.evaluate(`window.__disk.inbox = "- [ ] New one\\n- [ ] Call the tiler\\n"; ${CAME_TO_FRONT}`);
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'New one'), ['New one', 'Call the tiler'], 'precondition: the reread did not draw the new rows');
  await page.evaluate(tapLands(at));
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(await page.evaluate(WRITES), 0, 'nothing should be written');
  assert.deepEqual(await page.evaluate(TOASTS), []);
  assert.deepEqual(await page.evaluate(ROWS), ['New one', 'Call the tiler']);
});

test('a file that cannot be read shows the reason with no folder to choose, and the list once it reads again', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n', readError: 'Could not open Inbox.md: stream did not contain valid UTF-8' });
  assert.deepEqual(await page.poll(NOTICE, lines => lines.length > 0), ['Could not open Inbox.md', 'Could not open Inbox.md: stream did not contain valid UTF-8']);
  assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the app has no other folder to choose');
  await page.evaluate('window.__disk.readError = null; ' + CAME_TO_FRONT);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.equal(await page.evaluate(WRITES), 0);
});

test('coming back to the app shows what the files hold now', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  await page.evaluate('window.__disk.inbox = "- [ ] Buy milk\\n- [ ] Added by a widget\\n"; window.__disk.tasks = "- [ ] Planned elsewhere when:2020-01-01\\n"');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk'], 'precondition: the list changed before the app came back');
  await page.evaluate(CAME_TO_FRONT);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Added by a widget']);
  await tap(page, '.pt-tab[data-view="today"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Planned elsewhere'), ['Planned elsewhere']);
  assert.equal(await page.evaluate(WRITES), 0, 'reading again should write nothing');
});

test('when iOS puts the app\'s window back in front after it lost focus, the app sends the page the event it reads the files again on, and only then', () => {
  const read = path => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
  assert.equal(CAME_TO_FRONT, "window.dispatchEvent(new Event('focus'))");
  assert.match(read('src-tauri/src/lib.rs'), /if let WindowEvent::Focused\(focused\) = event \{\s*if away\.came_back\(\*focused\) \{\s*if let Some\(page\) = window\.get_webview_window\(window\.label\(\)\) \{\s*let _ = page\.eval\(CAME_TO_FRONT\);/);
  assert.match(read('src/main.ts'), /if \(event\.target === window && event\.isTrusted\) event\.stopImmediatePropagation\(\);/, 'the page should reread on no focus of WebKit\'s own, such as the one a first touch gives');
});

test('the app is given its place on the device and no way to pick a folder', () => {
  const read = path => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
  const config = JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.match(read('src-tauri/gen/apple/plaintask-mobile_iOS/plaintask-mobile_iOS.entitlements'), /<key>com\.apple\.security\.application-groups<\/key>\s*<array>\s*<string>group\.\$\(PRODUCT_BUNDLE_IDENTIFIER\)<\/string>\s*<\/array>/);
  const project = read('src-tauri/gen/apple/project.yml');
  assert.match(project, /entitlements:\n\s+path: plaintask-mobile_iOS\/plaintask-mobile_iOS\.entitlements\n\s+properties:\n\s+com\.apple\.security\.application-groups: \[group\.\$\(PRODUCT_BUNDLE_IDENTIFIER\)\]/);
  assert.ok(project.includes('PRODUCT_BUNDLE_IDENTIFIER: ' + config.identifier + '\n'), 'project.yml and tauri.conf.json should name one bundle identifier');
  assert.ok(read('src-tauri/gen/apple/plaintask-mobile.xcodeproj/project.pbxproj').includes('PRODUCT_BUNDLE_IDENTIFIER = ' + config.identifier + ';'), 'project.pbxproj and tauri.conf.json should name one bundle identifier');
  assert.match(read('src-tauri/src/lib.rs'), /format!\("group\.\{identifier\}"\)/, 'lib.rs should make the group id from the bundle identifier');
  for (const file of ['src-tauri/Cargo.toml', 'src-tauri/capabilities/default.json', 'src-tauri/src/lib.rs', 'src/main.ts']) assert.doesNotMatch(read(file), /choose_folder|chooseFolder|plugin-folder|tauri_plugin_folder/, file);
});

test('the app can reach nothing over the network', () => {
  const read = path => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
  const csp = Object.fromEntries(JSON.parse(read('src-tauri/tauri.conf.json')).app.security.csp.split(';').map(d => d.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));
  assert.deepEqual(csp['default-src'], ["'self'"]);
  assert.deepEqual(csp['connect-src'], ['ipc:', 'http://ipc.localhost'], 'the page may call only the app itself');
  assert.deepEqual(Object.keys(csp).sort(), ['connect-src', 'default-src', 'img-src']);
  assert.deepEqual(csp['img-src'], ["'self'", 'data:']);
  for (const file of ['src/main.ts', 'src/index.html', 'src/mobile.css', 'src-tauri/src/lib.rs', 'src-tauri/Cargo.toml']) assert.doesNotMatch(read(file), /https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|reqwest|\bureq\b|hyper|TcpStream|UdpSocket/, file + ' should name no network call or address');
});

const CONTROLS = new Set(['button', 'link', 'textbox', 'checkbox', 'tab', 'combobox', 'menuitem', 'switch']);

/** each control a screen reader can reach, as "role: name" */
async function controls(page) {
  const nodes = await page.axTree();
  return nodes.filter(n => !n.ignored && CONTROLS.has(n.role?.value)).map(n => n.role.value + ': ' + (n.name?.value ?? '').trim());
}

test('a screen reader finds a name on every control a phone shows, and only the sheet while it is open', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk #errand\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  const inbox = await controls(page);
  assert.deepEqual(inbox.filter(c => c.endsWith(': ')), [], 'unnamed controls: ' + inbox.join(', '));
  for (const tab of ['Inbox 1', 'Today', 'Upcoming', 'Browse']) assert.ok(inbox.some(c => c.endsWith(': ' + tab)), 'no control named ' + tab + ' in ' + inbox.join(', '));

  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open');
  const sheet = await controls(page);
  assert.deepEqual(sheet.filter(c => c.endsWith(': ')), [], 'unnamed controls in the sheet: ' + sheet.join(', '));
  assert.equal(sheet.some(c => c.endsWith(': Buy milk')), false, 'the list behind the sheet should be out of reach: ' + sheet.join(', '));
});

test('the app\'s content security policy lets the page draw the data: images the design system uses, such as the select arrow', () => {
  const config = JSON.parse(readFileSync(new URL('../apps/mobile/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const imgSrc = config.app.security.csp.split(';').map(d => d.trim().split(/\s+/)).find(([name]) => name === 'img-src');
  assert.ok(imgSrc?.includes('data:'), 'img-src should allow data: in ' + config.app.security.csp);
});

test('an iPad keeps the sidebar and the desktop header, with no tab bar', { timeout: 60000 }, async t => {
  const page = await openApp(t, TABLET, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.equal(await page.evaluate(SHOWS('.app__side')), true);
  assert.equal(await page.evaluate(SHOWS('.pt-tabbar')), false);
  assert.equal(await page.evaluate(SHOWS('.pt-fab')), false);
  assert.equal(await page.evaluate(SHOWS('.pt-view-h--large')), false);
  assert.equal(await page.evaluate(TEXT('[data-head] .pt-btn')).then(label => label?.startsWith('New task')), true);
});

test('a tap on a task opens its card with nothing focused, a tap elsewhere closes it, and a tap on a checkbox still completes its task', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n- [ ] Call mum\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call mum']);
  await tap(page, '[data-list] li:nth-child(1) .pt-task__title');
  assert.equal(await page.poll('document.querySelector("[data-list] .app__card") !== null'), true, 'a tap should open the card');
  assert.equal(await page.evaluate('document.activeElement === document.body'), true, 'nothing should take focus, so no keyboard comes up');
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the card should not make the page scroll sideways');

  await tap(page, '.pt-view-h--large h2');
  assert.equal(await page.poll('document.querySelector("[data-list] .app__card") === null'), true, 'a tap elsewhere should close the card');
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n- [ ] Call mum\n', 'an unchanged title is not written');
  // The close folds for 160ms and the rows under it do not take a tap while they slide.
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell, [data-card-move]") === null');
  await tap(page, '[data-list] li:nth-child(2) .pt-check');
  assert.match(await page.poll('window.__disk.inbox', text => text.includes('[x]')), /^- \[ \] Buy milk\n- \[x\] Call mum done:/, 'the checkbox should complete its task and leave the title alone');
});

test('a tap on a task\'s When icon opens a day picker that fits the screen, and a tap on a day plans the task for it', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk repeat:weekly\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk']);
  await tap(page, '[data-list] .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'When should open the day picker');
  assert.equal(await page.evaluate('(r => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight)(document.querySelector(".app__picker").getBoundingClientRect())'), true, 'the picker should fit the screen');
  assert.equal(await page.evaluate('matchMedia("(hover: none)").matches && matchMedia("(pointer: coarse)").matches'), true, 'a phone cannot hover, and its pointer is coarse');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector(".pt-chip__clear")).opacity'), '1', 'with no hover, a chip\'s × always shows');
  await tap(page, '.pt-daypicker__today');
  assert.match(await page.poll('window.__disk.tasks ?? ""', text => text.includes('Buy milk')), /- \[ \] Buy milk repeat:weekly when:\d{4}-\d{2}-\d{2} \^[a-z0-9]{6}\n/, 'Today should move the task to Today');
});

test('a phone asks before a typed When replaces one, and Cancel leaves the typed title', { timeout: 60000 }, async t => {
  const today = dayFromToday(0), next = dayFromToday(7);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('not a day');
  const page = await openApp(t, PHONE, { inbox: `- [ ] Renew passport when:${today}\n` });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport']);
  await tap(page, '[data-list] .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__rename") !== null');
  const typed = 'Renew passport when:' + next;
  // next is only digits and dashes, so it can sit inside the quoted string the page runs.
  await page.evaluate('(() => { const field = document.querySelector("[data-list] .app__rename"); field.value = "Renew passport when:' + next + '"; field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); })()');
  assert.equal(await page.poll('document.querySelector("[data-overwrite]")?.open === true'), true, 'replacing a When asks first');
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite] h2").textContent'), 'Change When from ' + movedDay(today, today) + ' to ' + movedDay(next, today) + '?');
  assert.equal(await page.evaluate('[...document.querySelectorAll("[data-overwrite] .pt-btn")].every(b => b.getBoundingClientRect().height >= 44)'), true, 'Cancel and Confirm are at least 44 px tall');
  await tap(page, '[data-overwrite] .pt-btn--ghost');
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite]").open'), false, 'Cancel dismisses the question');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename").value'), typed, 'the typed title stays');
  assert.equal(await page.evaluate('window.__disk.inbox'), `- [ ] Renew passport when:${today}\n`, 'the old day stays');
  await page.evaluate('document.querySelector("[data-list] .app__rename").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))');
  await tap(page, '[data-overwrite] .pt-btn--primary');
  assert.match(await page.poll('window.__disk.tasks ?? ""', text => text.includes(next)), new RegExp('^- \\[ \\] Renew passport when:' + next + ' \\^[a-z0-9]{6}\\n$'), 'Confirm applies the new day');
  assert.equal(await page.evaluate('window.__disk.inbox'), '', 'a new When moves the task out of the Inbox');
});

const TODAY = dayFromToday(0), IN_A_WEEK = dayFromToday(7);
const INBOX = '- [ ] Buy milk #errand\n- [ ] Call Sam\n- [ ] Book flights\n';
const TASKS = `- [ ] Call the tiler when:${TODAY} #call\n- [ ] Paint the fence\n`;
const DISK = file => 'window.__disk.' + file;
const CARD_OPEN = 'document.querySelector("[data-list] .app__card") !== null';
const RECT_ROUNDING_PX = 0.01;
const ALL_TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].map(e => e.textContent)';
const UNDO = 'document.querySelector("[data-toasts] .pt-toast:last-child button").click()';
const FOCUSED = '(e => e.getAttribute("aria-label") ?? e.tagName)(document.activeElement)';
const TAB_NAMES = '[...document.querySelectorAll(".pt-tab")].map(t => [...t.querySelectorAll("span")].map(s => s.textContent).join(" ").trim())';
const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
async function confirmOverwrite(page) {
  assert.equal(await page.poll('document.querySelector("[data-overwrite]")?.open === true'), true, 'replacing a value asks first');
  await touch(page, '[data-overwrite] .pt-btn--primary');
}
const titleOfRow = title => `[...document.querySelectorAll("[data-list] .pt-task__title")].find(e => e.textContent === ${JSON.stringify(title)})`;
const key = (name, target = 'document.activeElement') => `${target}.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }))`;
const typeTitle = text => `(f => { f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('[data-list] .app__rename'))`;
const setRepeat = fields => `(f => { for (const [name, value] of ${JSON.stringify(Object.entries(fields))}) { f[name].value = value; f[name].dispatchEvent(new Event(f[name].tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); } })(document.querySelector('[data-repeat-form]'))`;

async function touch(page, target) {
  const expression = target.startsWith('[...') ? target : `document.querySelector(${JSON.stringify(target)})`;
  const at = await page.evaluate(`(r => r && [r.x + r.width / 2, r.y + r.height / 2])(${expression}?.getBoundingClientRect())`);
  assert.ok(at, 'precondition: the page has no ' + target);
  await page.touch.tap(at[0], at[1]);
}

async function openCard(page, title) {
  await page.poll('document.querySelector("[data-card-move], .pt-task.is-card-closing") === null');
  await touch(page, titleOfRow(title));
  assert.equal(await page.poll('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null', name => name === 'Rename: ' + title), 'Rename: ' + title, 'precondition: the card of ' + title + ' did not open');
  await page.poll('document.querySelector("[data-card-move]") === null');
}

const openTouch = (t, files, size = PHONE) => openApp(t, size, { inbox: INBOX, tasks: TASKS, ...files }, { touch: true });

test('the tab bar counts the Inbox and Today as the sidebar does, blank at zero', { timeout: 60000 }, async t => {
  const page = await openTouch(t, { tasks: '- [ ] Paint the fence\n' });
  await page.poll(ROWS, rows => rows.length === 3);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(t => [...t.querySelectorAll("span")].map(s => s.textContent))'), [['Inbox', '3'], ['Today', ''], ['Upcoming'], ['Browse']]);
  const shown = await controls(page);
  for (const name of ['tab: Inbox 3', 'tab: Today', 'tab: Upcoming', 'tab: Browse']) assert.ok(shown.includes(name), 'no control "' + name + '" in ' + shown.join(', '));
  const tab = await page.evaluate('(r => r.height)(document.querySelector(".pt-tab[data-view=inbox]").getBoundingClientRect())');
  assert.equal(await page.evaluate('(r => r.height)(document.querySelector(".pt-tab[data-view=upcoming]").getBoundingClientRect())'), tab, 'a count should not make its tab taller');
  const GAP = '(tab => { const [text, count] = [tab.querySelector("span:not(.pt-badge)").getBoundingClientRect(), tab.querySelector(".pt-badge").getBoundingClientRect()]; return [Math.round((count.left - text.right) * 10) / 10, count.top === text.top]; })(document.querySelector(".pt-tab[data-view=inbox]"))';
  assert.deepEqual(await page.evaluate(GAP), [await page.evaluate('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--space-1"))'), true], 'the count follows its tab\'s name on the same line, space-1 after it');

  await touch(page, '[data-list] .pt-check');
  assert.deepEqual(await page.poll(TAB_NAMES, names => names[0] === 'Inbox 2'), ['Inbox 2', 'Today', 'Upcoming', 'Browse']);
});

test('at each of the 12 system text sizes, a tab\'s count covers no part of its name and stays inside its tab, the names on one row of tabs share one top, and each row of the bar is no taller than its tallest tab needs', { timeout: 120000 }, async t => {
  const SIZES = [14, 15, 16, 17, 19, 21, 23, 28, 33, 40, 47, 53];
  const tasks = (count, extra) => Array.from({ length: count }, (_, i) => `- [ ] Task ${i + 1}${extra}\n`).join('');
  const FAULTS = `[...document.querySelectorAll(".pt-tab")].flatMap(tab => {
    const count = tab.querySelector(".pt-badge");
    if (!count) return [];
    const [b, l, own] = [count.getBoundingClientRect(), tab.querySelector("span:not(.pt-badge)").getBoundingClientRect(), tab.getBoundingClientRect()];
    return [
      ...(b.left < l.right && l.left < b.right && b.top < l.bottom && l.top < b.bottom ? [tab.dataset.view + ": the count covers the name"] : []),
      ...(b.left < own.left || b.right > own.right || b.top < own.top || b.bottom > own.bottom ? [tab.dataset.view + ": the count leaves its tab"] : []),
    ];
  })`;
  const ROWS_OF_TABS = `Object.values(Object.groupBy([...document.querySelectorAll(".pt-tab")], tab => Math.round(tab.getBoundingClientRect().top)))`;
  const NAME_TOPS = `${ROWS_OF_TABS}.map(row => row.map(tab => Math.round(tab.querySelector("span:not(.pt-badge)").getBoundingClientRect().top * 10) / 10))`;
  const SPARE = `(bar => {
    const px = (e, side) => parseFloat(getComputedStyle(e)["padding" + side]) + parseFloat(getComputedStyle(e)["border" + side + "Width"]);
    const need = tab => Math.max(parseFloat(getComputedStyle(tab).minHeight) || 0, ...[...tab.children].map(c => c.getBoundingClientRect().bottom - tab.getBoundingClientRect().top + px(tab, "Bottom")));
    const needs = ${ROWS_OF_TABS}.reduce((sum, row) => sum + Math.max(...row.map(need)), 0);
    return Math.round((bar.getBoundingClientRect().height - px(bar, "Top") - px(bar, "Bottom") - needs) * 10) / 10;
  })(document.querySelector(".pt-tabbar"))`;
  for (const screen of [[393, 852], [320, 568], [466, 678]]) {
    const page = await openApp(t, screen, { inbox: tasks(999, ''), tasks: tasks(99, ` when:${TODAY}`) });
    await page.poll(TAB_NAMES, names => names[0] === 'Inbox 999' && names[1] === 'Today 99');
    for (const px of SIZES) {
      const root = await page.evaluate(`document.documentElement.style.setProperty('--system-text-size', '${px}px'); true`).then(() => page.poll('getComputedStyle(document.documentElement).fontSize', size => Math.abs(parseFloat(size) - 16 * px / 17) < 0.1));
      assert.ok(Math.abs(parseFloat(root) - 16 * px / 17) < 0.1, 'precondition: the page did not take the text size ' + px);
      assert.deepEqual(await page.evaluate(FAULTS), [], `${screen.join('x')} at a ${px} px body text size`);
      const rows = await page.evaluate(NAME_TOPS);
      assert.deepEqual(rows, rows.map(tops => tops.map(() => tops[0])), `${screen.join('x')} at a ${px} px body text size: the tab names' tops on each row`);
      assert.equal(await page.evaluate(SPARE), 0, `${screen.join('x')} at a ${px} px body text size: the bar's height past what its tallest tab needs`);
    }
  }
});

for (const [device, size] of [['an iPhone', PHONE], ['an iPad', TABLET]]) {
  test(`on ${device} a tap opens a card with nothing focused, a tap on its title field gives that field the keyboard, and a tap outside closes it unchanged`, { timeout: 60000 }, async t => {
    const page = await openTouch(t, {}, size);
    await page.poll(ROWS, rows => rows.length === 3);
    await openCard(page, 'Call Sam');
    assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename").closest(".pt-task__body").contains(document.activeElement)'), false, 'nothing in the card should take focus on a tap: ' + await page.evaluate(FOCUSED));
    await touch(page, '[data-list] .app__rename');
    assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Call Sam', 'a tap on the title field should give it the keyboard');
    await touch(page, '[data-list] li:nth-child(1) .pt-task__title');
    assert.equal(await page.poll('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null', name => name !== 'Rename: Call Sam'), 'Rename: Buy milk', 'a tap on another task should close this card and open that one');
    assert.equal(await page.evaluate(DISK('inbox')), INBOX, 'an unchanged title is not written');
  });
}

test('by touch, a tap on a task under an open card opens that task\'s card and changes nothing else', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await touch(page, titleOfRow('Book flights'));
  assert.equal(await page.poll('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null', name => name !== 'Rename: Call Sam'), 'Rename: Book flights', 'the tap should act on the task that was under the finger');
  assert.equal(await page.evaluate(FOCUSED), 'BODY', 'nothing should take focus');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .app__card").length'), 1, 'one card is open at a time');
  assert.equal(await page.evaluate(DISK('inbox')), INBOX, 'an unchanged title is not written');
});

test('by touch, a drag on the list with a card open scrolls it and keeps the card open', { timeout: 60000 }, async t => {
  const inbox = Array.from({ length: 12 }, (_, i) => `- [ ] Task ${i + 1}\n`).join('');
  const page = await openApp(t, [402, 500], { inbox }, { touch: true });
  await page.poll(ROWS, rows => rows.length === 12);
  await openCard(page, 'Task 1');
  const ROW_TOP = `${titleOfRow('Task 3')}.getBoundingClientRect().top`;
  const before = await page.evaluate(ROW_TOP);
  const [x, y] = await page.evaluate(`(r => [r.x + r.width / 2, r.y + r.height / 2])(${titleOfRow('Task 3')}.getBoundingClientRect())`);
  await page.touch.start(x, y);
  assert.deepEqual(await page.evaluate(`[${CARD_OPEN}, ${ROW_TOP}]`), [true, before], 'a finger put down should neither close the card nor move the list');
  for (let step = 1; step <= 6; step++) await page.touch.move(x, y - step * 20);
  await page.touch.end();
  assert.equal(await page.poll(`document.querySelector(".app__scroll").scrollTop > 0`), true, 'precondition: the drag did not scroll the list');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null'), 'Rename: Task 1', 'the card should stay open through a scroll');
  assert.equal(await page.evaluate(DISK('inbox')), inbox);
});

test('on an iPhone a tap on the last task above the tab bar opens its card above the tab bar', { timeout: 60000 }, async t => {
  const inbox = Array.from({ length: 20 }, (_, i) => `- [ ] Task ${i + 1} repeat:weekly\n`).join('');
  const page = await openApp(t, PHONE, { inbox }, { touch: true });
  await page.poll(ROWS, rows => rows.length >= 12);
  const lowest = await page.evaluate(`(top => [...document.querySelectorAll("[data-list] .pt-task__title")].filter(e => e.getBoundingClientRect().bottom <= top).at(-1).textContent)(document.querySelector("[data-tabs]").getBoundingClientRect().top)`);
  await openCard(page, lowest);
  const [cardBottom, tabsTop] = await page.poll('[document.querySelector("[data-list] .app__card").getBoundingClientRect().bottom, document.querySelector("[data-tabs]").getBoundingClientRect().top]', ([bottom, top]) => bottom <= top);
  assert.ok(cardBottom <= tabsTop, `the card of ${lowest} should end above the tab bar: its bottom is ${cardBottom}, the tab bar's top ${tabsTop}`);
});

test('by touch, the page cannot zoom while a text field has the keyboard, and can again once the field lets it go', { timeout: 60000 }, async t => {
  const VIEWPORT = 'document.querySelector("meta[name=viewport]").content';
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  const zoomable = await page.evaluate(VIEWPORT);
  assert.doesNotMatch(zoomable, /maximum-scale|user-scalable/, 'a person can pinch the page larger');
  await openCard(page, 'Call Sam');
  await touch(page, '[data-list] .app__rename');
  assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Call Sam');
  assert.equal(await page.evaluate(VIEWPORT), zoomable + ', maximum-scale=1', 'iOS zooms in on a focused field under 16 px unless the page cannot zoom');
  await touch(page, '.pt-view-h--large h2');
  assert.equal(await page.poll(CARD_OPEN, open => !open), false);
  assert.equal(await page.evaluate(VIEWPORT), zoomable, 'the page can be pinched larger again');
});

const WEBKIT_REMOVES_FOCUS_SILENTLY = `(remove => {
  let removing = 0;
  Element.prototype.remove = function () { removing++; try { remove.call(this); } finally { removing--; } };
  for (const type of ['blur', 'focusout']) window.addEventListener(type, e => { if (removing) e.stopImmediatePropagation(); }, true);
})(Element.prototype.remove); true`;

for (const [how, close] of [['Return', key('Enter')], ['Escape', key('Escape')], ['a switch of tab', 'document.querySelector(".pt-tab[data-view=upcoming]").click()']]) {
  test(`by touch, the page can zoom again once ${how} closes the card while its title field has the keyboard, though WebKit sends no focusout for a removed field`, { timeout: 60000 }, async t => {
    const VIEWPORT = 'document.querySelector("meta[name=viewport]").content';
    const page = await openTouch(t);
    await page.poll(ROWS, rows => rows.length === 3);
    const zoomable = await page.evaluate(VIEWPORT);
    await page.evaluate(WEBKIT_REMOVES_FOCUS_SILENTLY);
    await openCard(page, 'Call Sam');
    await touch(page, '[data-list] .app__rename');
    assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Call Sam');
    assert.equal(await page.evaluate(VIEWPORT), zoomable + ', maximum-scale=1', 'precondition: the focused field did not stop the page zooming');
    await page.evaluate(close);
    assert.equal(await page.poll(CARD_OPEN, open => !open), false, 'precondition: the card did not close');
    assert.doesNotMatch(await page.evaluate(FOCUSED), /^Rename/, 'precondition: the title field kept focus');
    assert.equal(await page.evaluate(VIEWPORT), zoomable, 'no field has focus, so the page can be pinched larger');
  });
}

test('by touch, a drag that starts on the card\'s title field leaves it unfocused and the page can still zoom', { timeout: 60000 }, async t => {
  const VIEWPORT = 'document.querySelector("meta[name=viewport]").content';
  const inbox = Array.from({ length: 12 }, (_, i) => `- [ ] Task ${i + 1}\n`).join('');
  const page = await openApp(t, [402, 500], { inbox }, { touch: true });
  await page.poll(ROWS, rows => rows.length === 12);
  const zoomable = await page.evaluate(VIEWPORT);
  await openCard(page, 'Task 1');
  const [x, y] = await page.evaluate('(r => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector("[data-list] .app__rename").getBoundingClientRect())');
  await page.touch.start(x, y);
  for (let step = 1; step <= 6; step++) await page.touch.move(x, y - step * 20);
  await page.touch.end();
  assert.equal(await page.poll('document.querySelector(".app__scroll").scrollTop > 0'), true, 'precondition: the drag did not scroll the list');
  assert.equal(await page.evaluate(FOCUSED), 'BODY', 'precondition: the drag gave the title field the keyboard');
  assert.equal(await page.evaluate(VIEWPORT), zoomable, 'a drag gives no field the keyboard, so the page can be pinched larger');
});

test('by touch, a drag that starts on the card\'s title field and scrolls nothing lets the page zoom once the finger lifts', { timeout: 60000 }, async t => {
  const VIEWPORT = 'document.querySelector("meta[name=viewport]").content';
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  const zoomable = await page.evaluate(VIEWPORT);
  await openCard(page, 'Call Sam');
  await page.evaluate('window.__events = []; for (const type of ["pointercancel", "click"]) document.addEventListener(type, () => window.__events.push(type), true); document.querySelector("[data-list] .app__rename").style.touchAction = "none"');
  const [x, y] = await page.evaluate('(r => [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector("[data-list] .app__rename").getBoundingClientRect())');
  await page.touch.start(x, y);
  for (let step = 1; step <= 6; step++) await page.touch.move(x, y - step * 20);
  await page.touch.end();
  assert.deepEqual(await page.evaluate('window.__events'), [], 'precondition: as in WKWebView, a drag that scrolls nothing ends with neither a pointercancel nor a click');
  assert.equal(await page.evaluate('document.querySelector(".app__scroll").scrollTop'), 0, 'precondition: the list scrolled');
  assert.equal(await page.evaluate(FOCUSED), 'BODY', 'precondition: the drag gave the title field the keyboard');
  assert.equal(await page.evaluate(VIEWPORT), zoomable, 'a drag gives no field the keyboard, so the page can be pinched larger');
});

for (const [drag, along] of [['a sideways drag along', [[100, 0], [50, 0], [0, 0], [-50, 0], [-100, 0]]], ['a short drag inside', [[0, 0], [10, 3], [20, 3]]]]) {
  test(`by touch, ${drag} the card's title field that lifts inside it leaves it unfocused and the page can still zoom`, { timeout: 60000 }, async t => {
    const VIEWPORT = 'document.querySelector("meta[name=viewport]").content';
    const page = await openTouch(t);
    await page.poll(ROWS, rows => rows.length === 3);
    const zoomable = await page.evaluate(VIEWPORT);
    await openCard(page, 'Call Sam');
    const box = await page.evaluate('(r => [r.left, r.top, r.width, r.height])(document.querySelector("[data-list] .app__rename").getBoundingClientRect())');
    const [[x, y], ...moves] = along.map(([across, down]) => [box[0] + box[2] / 2 + across, box[1] + box[3] / 2 + down]);
    for (const [mx, my] of moves) assert.ok(mx > box[0] && mx < box[0] + box[2] && my > box[1] && my < box[1] + box[3], 'precondition: the drag leaves the field\'s box ' + box);
    await page.touch.start(x, y);
    for (const [mx, my] of moves) await page.touch.move(mx, my);
    await page.touch.end();
    assert.equal(await page.evaluate('location.protocol'), 'http:', 'precondition: the drag swiped back to the blank page before the app');
    assert.equal(await page.evaluate(FOCUSED), 'BODY', 'precondition: the drag gave the title field the keyboard');
    assert.equal(await page.evaluate(VIEWPORT), zoomable, 'a drag gives no field the keyboard, so the page can be pinched larger');
  });
}

test('by touch, a tap on another task after a title was changed saves the title and opens that task\'s card', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: INBOX, tasks: TASKS }, { touch: true, writesLater: true });
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Buy milk');
  await touch(page, '[data-list] .app__rename');
  await page.evaluate(typeTitle('Buy oat milk #errand'));
  await touch(page, titleOfRow('Book flights'));
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('oat')), INBOX.replace('Buy milk', 'Buy oat milk'));
  assert.equal(await page.poll('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null', name => name === 'Rename: Book flights'), 'Rename: Book flights', 'the tapped task\'s card should open');
  assert.equal(await page.evaluate(FOCUSED), 'BODY', 'nothing should take focus, as with an unchanged title');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .app__card").length'), 1, 'one card is open at a time');
});

test('by touch, a swipe that closes the card\'s day picker gives the title field no keyboard, even when the field had it', { timeout: 60000 }, async t => {
  const inbox = Array.from({ length: 12 }, (_, i) => `- [ ] Task ${i + 1}\n`).join('');
  const page = await openApp(t, [402, 500], { inbox }, { touch: true });
  await page.poll(ROWS, rows => rows.length === 12);
  await openCard(page, 'Task 1');
  await touch(page, '[data-list] .app__rename');
  assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Task 1', 'precondition: the title field did not take the keyboard');
  await touch(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: When did not open the day picker');
  const [x, y] = await page.evaluate(`(r => [r.x + r.width / 2, r.y + r.height / 2])(${titleOfRow('Task 4')}.getBoundingClientRect())`);
  await page.touch.start(x, y);
  for (let step = 1; step <= 6; step++) await page.touch.move(x, y - step * 20);
  await page.touch.end();
  assert.equal(await page.poll('document.querySelector(".app__picker").hidden'), true, 'precondition: the swipe did not close the day picker');
  assert.notEqual(await page.evaluate(FOCUSED), 'Rename: Task 1', 'a swipe should not bring the keyboard back to the title field');
});

test('by touch, the card\'s day picker stays open under its button when the page scrolls back as the keyboard leaves', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await touch(page, '[data-list] .app__rename');
  assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Call Sam', 'precondition: the title field did not take the keyboard');
  assert.equal(await page.evaluate('document.body.append(Object.assign(document.createElement("div"), { style: "height: 100vh" })); scrollTo(0, 40); scrollY'), 40, 'precondition: the page did not scroll as iOS scrolls it for the keyboard');
  await touch(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: When did not open the day picker');
  await page.evaluate('scrollTo(0, 0)');
  await page.poll('scrollY', y => y === 0);
  const [hidden, gap] = await page.poll('new Promise(requestAnimationFrame).then(() => [document.querySelector(".app__picker").hidden, document.querySelector(".app__picker").getBoundingClientRect().top - document.querySelector("[data-list] .app__card-tools [data-card-open=when]").getBoundingClientRect().bottom])');
  assert.equal(hidden, false, 'the day picker should stay open when the page scrolls back as the keyboard leaves');
  assert.ok(Math.abs(gap - 4) < 1, 'the day picker should sit 4 px under its button after the scroll, not ' + gap);
});

test('by touch, the card\'s title field renames a task and a tag deleted in it leaves the file; a tap outside saves as Return does', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Buy milk');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename").value'), 'Buy milk #errand');
  await touch(page, '[data-list] .app__rename');
  await page.evaluate(typeTitle('Buy oat milk'));
  await touch(page, '.pt-view-h--large h2');
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('oat')), INBOX.replace('Buy milk #errand', 'Buy oat milk'));
  assert.equal(await page.poll(CARD_OPEN, open => !open), false);

  await openCard(page, 'Call Sam');
  await touch(page, '[data-list] .app__rename');
  await page.evaluate(typeTitle('Call Sam back'));
  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('back')), INBOX.replace('Buy milk #errand', 'Buy oat milk').replace('Call Sam', 'Call Sam back'));
  assert.equal(await page.poll(CARD_OPEN, open => !open), false);
});

test('by touch, Escape or a tap on the question about a replaced When leaves the tapped card open with the typed title', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  const typed = `Call the tiler when:${IN_A_WEEK} #call`;
  await page.evaluate(typeTitle(typed));
  await page.evaluate(key('Enter', 'document.querySelector("[data-list] .app__rename")'));
  assert.equal(await page.poll('document.querySelector("[data-overwrite]")?.open === true'), true, 'precondition: replacing a When did not ask');
  await touch(page, '[data-overwrite] h2');
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite]").open'), true, 'a tap on the question does not answer it');
  await page.evaluate(key('Escape', 'document.querySelector("[data-overwrite]")'));
  assert.equal(await page.evaluate(CARD_OPEN), true, 'Escape on the question should not close the card');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename").value'), typed);
  assert.equal(await page.evaluate(DISK('tasks')), TASKS);
});

test('by touch, Today in the card\'s When picker plans an Inbox task and Undo puts it back, and the × on a When chip removes a plan', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await page.evaluate('window.__focused = []; document.addEventListener("focusin", e => window.__focused.push(e.target.getAttribute("aria-label") ?? e.target.tagName))');
  await touch(page, '[data-list] .app__card [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: the picker did not open');
  await touch(page, '.pt-daypicker__today');
  const tasks = await page.poll(DISK('tasks'), text => text.includes('Sam'));
  const ref = tasks.match(/Call Sam when:\S+ \^([a-z0-9]{6})\n/)?.[1];
  assert.equal(tasks, TASKS + `- [ ] Call Sam when:${TODAY} ^${ref}\n`);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.equal((await page.evaluate(ALL_TOASTS)).at(-1), 'Moved to Today');
  assert.deepEqual((await page.evaluate('window.__focused')).filter(name => name.startsWith('Rename')), [], 'a day picked should not bring up the keyboard');
  await page.evaluate(UNDO);
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('Sam')), TASKS);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));

  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  await touch(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  await confirmOverwrite(page);
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('when:')), TASKS.replace(` when:${TODAY}`, ''));
  assert.equal((await page.evaluate(ALL_TOASTS)).at(-1), 'Moved to Anytime');
});

test('on a phone, the × on an Upcoming task\'s When chip asks to move it to Anytime, moves it there and the toast says so', { timeout: 60000 }, async t => {
  const tomorrow = dayFromToday(1);
  const page = await openTouch(t, { tasks: `- [ ] Paint the fence when:${tomorrow}\n` });
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="upcoming"]');
  await page.poll(ROWS, rows => rows[0] === 'Paint the fence');
  await openCard(page, 'Paint the fence');
  await touch(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  assert.equal(await page.poll('document.querySelector("[data-overwrite]")?.open === true'), true, 'precondition: clearing a set When did not ask');
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite] h2").textContent'), 'Change When from ' + movedDay(tomorrow, dayFromToday(0)) + ' to none and move to Anytime?', 'the question names the list the task moves to');
  await confirmOverwrite(page);
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('when:')), '- [ ] Paint the fence\n');
  assert.equal((await page.poll(ALL_TOASTS, toasts => toasts.length > 0)).at(-1), 'Moved to Anytime');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 0), [], 'the task should leave Upcoming');
  await touch(page, '.pt-tab[data-view="browse"]');
  await touch(page, '.app__browse [data-view="anytime"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Paint the fence']);
});

test('clearing When names no list when the task stays where it is: an Inbox task, or one due today', { timeout: 60000 }, async t => {
  const today = dayFromToday(0), tomorrow = dayFromToday(1);
  const page = await openTouch(t, { inbox: `- [ ] Buy milk when:${tomorrow}\n`, tasks: `- [ ] Pay rent when:${tomorrow} due:${today}\n` });
  const QUESTION = 'document.querySelector("[data-overwrite]")?.open ? document.querySelector("[data-overwrite] h2").textContent : null';
  await page.poll(ROWS, rows => rows[0] === 'Buy milk');
  await openCard(page, 'Buy milk');
  await touch(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  assert.equal(await page.poll(QUESTION), 'Change When from ' + movedDay(tomorrow, today) + ' to none?', 'an Inbox task stays in the Inbox');
  await confirmOverwrite(page);
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('when:')), '- [ ] Buy milk\n');

  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Pay rent');
  await openCard(page, 'Pay rent');
  await touch(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  assert.equal(await page.poll(QUESTION), 'Change When from ' + movedDay(tomorrow, today) + ' to none?', 'a task due today stays in Today');
});

test('on an iPad by touch, the card\'s Repeat opens the Repeat dialog headed with the task: a rule, its ends and Stop repeating write the repeat field', { timeout: 180000 }, async t => {
  const page = await openTouch(t, {}, TABLET);
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.app__side [data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  await touch(page, '[data-list] .app__card [data-card-open="repeat"]');
  assert.equal(await page.poll(REPEAT_OPEN), true, 'Repeat should open the dialog');
  assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Call the tiler', 'the dialog is headed with the task\'s title');
  await touch(page, '[data-repeat-form] .pt-btn--primary');
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('repeat:')), TASKS.replace('#call', '#call repeat:weekly'));
  assert.equal(await page.poll(REPEAT_OPEN, open => !open), false);
  assert.match(await page.evaluate(TEXT('[data-list] .pt-task__meta')), /Weekly/, 'the row shows the repeat label');

  const choose = async (fields, button = '[data-repeat-form] .pt-btn--primary') => {
    await openCard(page, 'Call the tiler');
    await touch(page, '[data-list] [data-chip="repeat"] .pt-chip__open');
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: the Repeat chip did not open the dialog');
    if (fields) await page.evaluate(setRepeat(fields));
    await touch(page, button);
    assert.equal(await page.poll('document.querySelector("[data-overwrite]").open'), true);
    assert.equal(await page.evaluate('document.querySelectorAll("dialog[open]").length'), 1);
    await confirmOverwrite(page);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false);
  };
  await choose({ ends: 'left', left: '3' });
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('3x')), TASKS.replace('#call', '#call repeat:weekly/3x'));
  await choose({ ends: 'until', until: IN_A_WEEK });
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('until-')), TASKS.replace('#call', '#call repeat:weekly/until-' + IN_A_WEEK));
  await choose({ ends: 'never' });
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('/')), TASKS.replace('#call', '#call repeat:weekly'));

  await openCard(page, 'Call the tiler');
  await touch(page, '[data-list] [data-chip="repeat"] .pt-chip__clear');
  await confirmOverwrite(page);
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('repeat:')), TASKS);
  assert.equal((await page.evaluate(ALL_TOASTS)).at(-1), 'Stopped repeating');
});

for (const [action, button, saved] of [
  ['OK', '[data-repeat-form] .pt-btn--primary', '- [ ] Buy milk repeat:2w\n'],
  ["Don't repeat", '[data-repeat-stop] button', '- [ ] Buy milk\n'],
]) {
  test(`Repeat by touch: ${action} asks alone and Cancel restores the choice`, { timeout: 60000 }, async t => {
    const inbox = '- [ ] Buy milk repeat:weekly\n';
    const page = await openTouch(t, { inbox });
    await page.poll(ROWS, rows => rows.length === 1);
    await openCard(page, 'Buy milk');
    await touch(page, '[data-chip="repeat"] .pt-chip__open');
    assert.equal(await page.poll(REPEAT_OPEN), true);
    await page.evaluate(setRepeat({ count: '2' }));
    await touch(page, button);
    assert.equal(await page.poll('document.querySelector("[data-overwrite]").open'), true);
    assert.equal(await page.evaluate('document.querySelectorAll("dialog[open]").length'), 1);
    assert.equal(await page.evaluate('[...document.querySelectorAll("[data-overwrite] button")].every(b => b.getBoundingClientRect().height >= 44)'), true);
    await touch(page, '[data-overwrite] .pt-btn--ghost');
    assert.equal(await page.poll(REPEAT_OPEN), true);
    assert.equal(await page.evaluate('document.querySelector("#repeat-count").value'), '2');
    assert.equal(await page.evaluate(DISK('inbox')), inbox);
    assert.equal(await page.evaluate(WRITES), 0);
    await touch(page, button);
    await confirmOverwrite(page);
    assert.equal(await page.poll(DISK('inbox'), text => text === saved), saved);
    assert.equal(await page.evaluate(WRITES), 1);
    assert.equal(await page.evaluate('document.querySelectorAll("dialog[open]").length'), 0);
  });
}

test('by touch, ticking a repeating task writes its next copy', { timeout: 60000 }, async t => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly');
  const page = await openTouch(t, { tasks });
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await touch(page, '[data-list] .pt-check');
  const written = await page.poll(DISK('tasks'), text => text !== tasks);
  assert.match(written, new RegExp(`^- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly \\^[a-z0-9]{6}\\n- \\[ \\] Paint the fence\\n$`));
  await touch(page, '.pt-tab[data-view="upcoming"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call the tiler'], 'the next copy shows in Upcoming');
});

async function swipeLeft(page, selector, share) {
  const [x, y, width] = await page.evaluate(`(r => [r.right - 20, r.y + r.height / 2, r.width])(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
  await page.touch.start(x, y);
  for (let step = 1; step <= 6; step++) await page.touch.move(x - width * share * step / 6, y);
  await page.touch.end();
}

test('by touch, a row shows no trash button, and a swipe left moves the task to Trash.md, and Undo brings it back', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-trash-btn").length'), 0, 'a row shows no trash button');
  await swipeLeft(page, '[data-list] li:nth-child(2) .pt-task', 0.6);
  assert.deepEqual(await page.evaluate(ALL_TOASTS), ['Moved to Trash']);
  const trash = await page.poll(DISK('trash'), Boolean);
  const ref = trash.match(/ \^([a-z0-9]{6})\n$/)?.[1];
  assert.equal(trash, `- [ ] Call Sam from:Inbox.md deleted:${TODAY} ^${ref}\n`);
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('Sam')), INBOX.replace('- [ ] Call Sam\n', ''));
  await page.evaluate(UNDO);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));
  assert.equal(await page.evaluate(DISK('trash')), '');
});

test('by touch, a short swipe left puts the row back and deletes nothing', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await swipeLeft(page, '[data-list] li:nth-child(2) .pt-task', 0.15);
  assert.equal(await page.poll('document.querySelector("[data-list] li[data-swipe]") === null'), true, 'the row should slide back');
  assert.equal(await page.evaluate('document.querySelector("[data-list] li:nth-child(2) .pt-task").style.transform'), '');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(CARD_OPEN), false, 'a swipe opens no card');
  assert.equal(await page.evaluate(DISK('trash')), '');
});

test('by touch, the card\'s Move to Trash button moves the task to Trash.md', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await touch(page, '.app__card [data-card-trash]');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Book flights']);
  assert.equal(await page.poll(DISK('trash'), Boolean).then(text => text.replace(/ \^[a-z0-9]{6}\n$/, '\n')), `- [ ] Call Sam from:Inbox.md deleted:${TODAY}\n`);
});

test('by touch, a Trash row opens no card and keeps Restore', { timeout: 60000 }, async t => {
  const page = await openTouch(t, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="browse"]');
  await touch(page, '[data-browse] [data-view="trash"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Rake the leaves'), ['Rake the leaves']);
  await touch(page, '[data-list] .pt-task__title');
  assert.equal(await page.evaluate(CARD_OPEN), false);
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-restore").getAttribute("aria-label")'), 'Restore: Rake the leaves');
});

for (const [device, size] of [['an iPhone', PHONE], ['an iPad', TABLET]]) {
  test(`on ${device}'s touch screen each control of a task's card is a finger's size`, { timeout: 60000 }, async t => {
    const page = await openTouch(t, { inbox: '- [ ] Call Sam when:2026-12-20 repeat:weekly\n' }, size);
    await page.poll(ROWS, rows => rows.length === 1);
    await openCard(page, 'Call Sam');
    const target = await page.evaluate('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--size-target"))');
    const sizes = await page.evaluate('[...document.querySelectorAll("[data-list] .app__card button")].map(b => [b.getAttribute("aria-label") ?? b.textContent, b.getBoundingClientRect().width, b.getBoundingClientRect().height])');
    assert.equal(sizes.length, 6, 'two chips with an × each, the Due day icon and Move to Trash: ' + JSON.stringify(sizes));
    for (const [name, width, height] of sizes) assert.ok(width >= target - RECT_ROUNDING_PX && height >= target - RECT_ROUNDING_PX, name + ' is ' + width + ' x ' + height + ', under ' + target + ' px');
    const offCentre = await page.evaluate('[...document.querySelectorAll("[data-list] .app__card button")].map(b => { const box = b.getBoundingClientRect(), icon = b.querySelector(".pt-icon").getBoundingClientRect(); return [b.getAttribute("aria-label"), box.left + box.right - icon.left - icon.right]; })');
    for (const [name, off] of offCentre.filter(([name]) => ['Due day', 'Move to Trash', 'Remove plan', 'Stop repeating'].includes(name))) assert.ok(Math.abs(off) <= 1, name + '\'s icon is ' + off / 2 + ' px off the centre of its box');
    assert.deepEqual(await page.evaluate('(probe => { probe.style.background = "var(--surface-2)"; document.body.append(probe); const fill = getComputedStyle(probe).backgroundColor; probe.remove(); return [...document.querySelectorAll("[data-list] .pt-chip")].map(c => getComputedStyle(c).backgroundColor === fill || getComputedStyle(c).backgroundColor); })(document.createElement("div"))'), [true, true], 'with no hover, a chip shows its fill, so its × reads as part of it');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the card should not make the page scroll sideways');
  });
}

test('at the largest text size each × on a task\'s card stays a finger\'s size, however long its chip', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { tasks: `- [ ] Call the tiler when:${TODAY} due:${TODAY} #call\n` }, { touch: true, bodyPx: LARGEST_TEXT_BODY_PX });
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await touch(page, '[data-list] .pt-task__body');
  assert.equal(await page.poll(CARD_OPEN), true, 'precondition: the card did not open');
  const target = await page.evaluate('parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--size-target"))');
  const sizes = await page.evaluate('[...document.querySelectorAll("[data-list] .pt-chip__clear")].map(b => [b.getAttribute("aria-label"), b.getBoundingClientRect().width, b.getBoundingClientRect().height])');
  assert.deepEqual(sizes.map(([name]) => name), ['Remove plan', 'Remove due day']);
  for (const [name, width, height] of sizes) assert.ok(width >= target - RECT_ROUNDING_PX && height >= target - RECT_ROUNDING_PX, name + ' is ' + width + ' x ' + height + ', under ' + target + ' px');
  assert.equal(await page.evaluate('(f => Math.round(parseFloat(getComputedStyle(f).lineHeight)) <= Math.round(f.getBoundingClientRect().height))(document.querySelector("[data-list] .app__rename"))'), true, 'the title field should be a line of its text tall');
});

test('on an iPad a secondary click on a row selects it and opens no menu and no card', { timeout: 60000 }, async t => {
  const page = await openTouch(t, {}, TABLET);
  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.evaluate(`${titleOfRow('Call Sam')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`), false, 'the web view\'s own menu should not show');
  assert.equal(await page.poll(FOCUSED, name => name !== 'BODY'), 'Complete: Call Sam');
  assert.equal(await page.evaluate(CARD_OPEN), false);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX);
});

test('on an iPad a tap opens the card too, and the keys still act on the selected row: Escape, Return, R, Delete and T', { timeout: 60000 }, async t => {
  const page = await openTouch(t, {}, TABLET);
  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.evaluate(SHOWS('.app__side')), true, 'precondition: the wide layout does not show');
  await openCard(page, 'Call Sam');
  await page.evaluate(key('Escape'));
  assert.equal(await page.poll(CARD_OPEN, open => !open), false, 'Escape should close the card');
  assert.equal(await page.evaluate(FOCUSED), 'Complete: Call Sam');

  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(FOCUSED, name => name.startsWith('Rename')), 'Rename: Call Sam', 'Return on a selected row should open its card with the keyboard in the title');
  await page.evaluate(typeTitle('Call Sam back'));
  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('back')), INBOX.replace('Call Sam', 'Call Sam back'));
  assert.equal(await page.poll(FOCUSED, name => name.startsWith('Complete')), 'Complete: Call Sam back');

  await page.evaluate(key('r'));
  assert.equal(await page.poll(REPEAT_OPEN), true, 'R should open the repeat dialog');
  await page.evaluate('document.querySelector("[data-repeat-cancel] button").click()');
  await page.poll(REPEAT_OPEN, open => !open);
  await page.poll(FOCUSED, name => name === 'Complete: Call Sam back');
  await page.evaluate(key('Delete'));
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('Sam')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.equal(await page.poll(FOCUSED, name => name === 'Complete: Book flights'), 'Complete: Book flights');
  await page.evaluate(key('t'));
  assert.match(await page.poll(DISK('tasks'), text => text.includes('flights')), new RegExp(`- \\[ \\] Book flights when:${TODAY} \\^[a-z0-9]{6}\\n$`));
});


const WIDE = SHOWS('.app__side');
const TITLE = TEXT('[data-head] h2');
const CURRENT_ITEM = 'document.querySelector("[data-side] [aria-current=true]")?.dataset.view ?? null';
const FOCUSED_TEXT = '(e => e.getAttribute("aria-label") ?? e.innerText ?? e.tagName)(document.activeElement)';
const press = key => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`;
const focusRow = title => `[...document.querySelectorAll('[data-list] li[data-row]')].find(li => li.querySelector('.pt-task__title').textContent === ${JSON.stringify(title)}).querySelector('.pt-check').focus({ preventScroll: true })`;
const typeIn = (selector, text, caret) => `(f => { f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); f.setSelectionRange(${caret[0]}, ${caret[1]}); })(document.querySelector(${JSON.stringify(selector)}))`;
const FIELD = selector => `(f => f && { value: f.value, focused: document.activeElement === f, caret: [f.selectionStart, f.selectionEnd] })(document.querySelector(${JSON.stringify(selector)}))`;
const NEW_TASK_FORM = `(f => ({ in: f.closest('[data-sheet]') ? 'sheet' : 'list', open: f.getClientRects().length > 0 && !f.closest('[inert]'), value: f.value,
  focused: document.activeElement === f, caret: [f.selectionStart, f.selectionEnd],
  behindReachable: !document.querySelector('main').inert && !document.querySelector('[data-tabs]').inert }))(document.querySelector('#composer-title'))`;

async function resize(page, [width, height]) {
  await page.resize(width, height);
  await page.evaluate('new Promise(requestAnimationFrame)');
  const wide = width >= 600;
  assert.equal(await page.poll(`innerWidth === ${width} && ${WIDE} === ${wide}`), true, 'precondition: the page did not take the ' + (wide ? 'sidebar' : 'phone') + ' layout at ' + width + ' wide');
}

test('a half-typed title typed in the sheet stays in the open form, with its caret, when the screen unfolds and folds again', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open');
  await page.evaluate(typeIn('#composer-title', 'Call the ti', [5, 8]));

  await resize(page, DUO_OPEN);
  assert.deepEqual(await page.poll(NEW_TASK_FORM, form => form.open && form.focused),
    { in: 'list', open: true, value: 'Call the ti', focused: true, caret: [5, 8], behindReachable: true });
  assert.equal(await page.evaluate(SHEET_OPEN), false, 'the sheet should not stay open behind the sidebar layout');

  await resize(page, DUO_CLOSED);
  assert.deepEqual(await page.poll(NEW_TASK_FORM, form => form.open && form.focused),
    { in: 'sheet', open: true, value: 'Call the ti', focused: true, caret: [5, 8], behindReachable: false });
  assert.equal(await page.evaluate('document.querySelector(".pt-fab").getAttribute("aria-expanded")'), 'true');
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n', 'a fold should save nothing');

  await page.evaluate('document.querySelector("#composer-title").closest("form").requestSubmit()');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call the ti']);
});

test('a half-typed title typed in the sidebar layout stays in the open form, with its caret, when the screen folds and unfolds again', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_OPEN, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(NEW_TASK_FORM, form => form.open).then(form => form.open), true, 'precondition: the form did not open');
  await page.evaluate(typeIn('#composer-title', 'Call the ti', [2, 2]));

  await resize(page, DUO_CLOSED);
  assert.deepEqual(await page.poll(NEW_TASK_FORM, form => form.open && form.focused),
    { in: 'sheet', open: true, value: 'Call the ti', focused: true, caret: [2, 2], behindReachable: false });
  assert.equal(await page.evaluate(SHEET_OPEN), true);

  await resize(page, DUO_OPEN);
  assert.deepEqual(await page.poll(NEW_TASK_FORM, form => form.open && form.focused),
    { in: 'list', open: true, value: 'Call the ti', focused: true, caret: [2, 2], behindReachable: true });
});

test('the keyboard stays on the new-task form\'s Cancel button when the screen unfolds and folds again', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open');
  await page.evaluate(typeIn('#composer-title', 'Call the ti', [5, 8]));
  await page.evaluate('[...document.querySelector("#composer-title").form.querySelectorAll("button")].find(b => b.textContent === "Cancel").focus()');
  assert.equal(await page.evaluate(FOCUSED_TEXT), 'Cancel', 'precondition: Cancel did not take the keyboard');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(FOCUSED_TEXT), await page.evaluate(FIELD('#composer-title')).then(f => f.value)], ['Cancel', 'Call the ti'], 'at ' + size.join(' x '));
  }
});

const HIGHLIGHT = `(nav => { const box = e => (r => [Math.round(r.top), Math.round(r.height)])(e.getBoundingClientRect());
  return { highlight: box(nav.querySelector('.pt-nav__ind')), current: box(nav.querySelector('[aria-current="true"]')) }; })(document.querySelector('[data-side] .pt-nav'))`;
const covers = ({ highlight, current }) => highlight[1] > 0 && highlight[0] === current[0] && highlight[1] === current[1];

test('the sidebar highlights the open list after the screen unfolds', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await resize(page, DUO_OPEN);
  const inbox = await page.poll(HIGHLIGHT, covers);
  assert.deepEqual(inbox.highlight, inbox.current, 'the highlight should cover Inbox');

  await resize(page, DUO_CLOSED);
  await tap(page, '.pt-tab[data-view="upcoming"]');
  assert.equal(await page.poll(TITLE, title => title === 'Upcoming'), 'Upcoming');
  await resize(page, DUO_OPEN);
  assert.equal(await page.evaluate(CURRENT_ITEM), 'upcoming');
  const upcoming = await page.poll(HIGHLIGHT, covers);
  assert.deepEqual(upcoming.highlight, upcoming.current, 'the highlight should cover Upcoming');
});

const titles = (count, word = 'Task') => Array.from({ length: count }, (_, i) => word + ' ' + (i + 1));
const lines = names => names.map(name => '- [ ] ' + name + '\n').join('');

test('unfolding from the Browse screen shows every row of the list that was open before it', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(6)) });
  await page.poll(ROWS, rows => rows.length === 6);
  await tap(page, '.pt-tab[data-view="browse"]');
  assert.equal(await page.poll(TITLE, title => title === 'Browse'), 'Browse');

  await resize(page, DUO_OPEN);
  assert.equal(await page.poll(TITLE, title => title === 'Inbox'), 'Inbox');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 6), titles(6));
});

test('the open list stays open through an unfold and a fold, Anytime and Trash from Browse too', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { tasks: '- [ ] Paint the fence\n', trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TITLE);
  await tap(page, '.pt-tab[data-view="today"]');
  assert.equal(await page.poll(TITLE, title => title === 'Today'), 'Today');
  await resize(page, DUO_OPEN);
  assert.deepEqual([await page.evaluate(TITLE), await page.evaluate(CURRENT_ITEM)], ['Today', 'today']);
  await resize(page, DUO_CLOSED);
  assert.deepEqual([await page.poll(TEXT('.pt-view-h--large h2')), await page.evaluate(CURRENT_TAB)], ['Today', 'today']);

  for (const [id, title, row] of [['anytime', 'Anytime', 'Paint the fence'], ['trash', 'Trash', 'Rake the leaves']]) {
    await tap(page, '.pt-tab[data-view="browse"]');
    assert.equal(await page.poll(TITLE, shown => shown === 'Browse'), 'Browse');
    await tap(page, `[data-browse] [data-view="${id}"]`);
    assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), [row]);
    await resize(page, DUO_OPEN);
    assert.deepEqual([await page.evaluate(TITLE), await page.evaluate(CURRENT_ITEM), await page.poll(ROWS, rows => rows.length > 0)], [title, id, [row]]);
    await resize(page, DUO_CLOSED);
    assert.deepEqual([await page.poll(TEXT('.pt-view-h--large h2')), await page.evaluate(CURRENT_TAB), await page.evaluate(TEXT('.pt-view-h--large .pt-back')), await page.evaluate(ROWS)],
      [title, 'browse', 'Browse', [row]]);
  }
});

const ROW_HEIGHTS = '[...document.querySelectorAll("[data-list] li[data-row]")].map(li => li.getBoundingClientRect().height)';
const FOLDS_OVER_TIME = `(li => { li.classList.add('is-leaving'); return li.getAnimations().some(a => a.transitionProperty === 'grid-template-rows'); })(document.querySelector('[data-list] li[data-row]'))`;

test('a title that wraps on the closed screen gives its lines back when the screen unfolds and takes them again when it folds, and a row still folds away over time', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(['Buy milk', 'Order floor tiles for the hallway and the downstairs bathroom']) });
  const [oneLine, wrapped] = await page.poll(ROW_HEIGHTS, heights => heights.length === 2);
  assert.ok(wrapped > oneLine, 'the long title should wrap on the closed screen');

  await resize(page, DUO_OPEN);
  assert.deepEqual(await page.evaluate(ROW_HEIGHTS), [oneLine, oneLine], 'the long title fits one line on the open screen, so its row should be one line high');

  await resize(page, DUO_CLOSED);
  assert.deepEqual(await page.evaluate(ROW_HEIGHTS), [oneLine, wrapped], 'the row should be as high as its wrapped title again');

  assert.equal(await page.evaluate(FOLDS_OVER_TIME), true, 'a leaving row should fold away over time, not in one step');
});

const SCROLLED = 'document.querySelector("[data-scroll]").scrollTop';

test('the selected row and the place the list is scrolled to stay through an unfold, a fold and a turn on its side', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(60)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate('document.querySelector("[data-scroll]").scrollTop = 600');
  await page.poll(ROWS, rows => rows.includes('Task 20'));
  await page.evaluate(focusRow('Task 20'));
  assert.equal(await page.evaluate(FOCUSED_TEXT), 'Complete: Task 20', 'precondition: the row did not take the keyboard');

  for (const size of [DUO_OPEN, DUO_CLOSED, PHONE_LANDSCAPE, PHONE]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(SCROLLED), await page.evaluate(FOCUSED_TEXT)], [600, 'Complete: Task 20'], 'at ' + size.join(' x '));
  }
});

const SCROLL_END = '(s => s.scrollHeight - s.clientHeight - s.scrollTop)(document.querySelector("[data-scroll]"))';

test('a list scrolled to its end stays at its end through an unfold, a fold and a turn on its side', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(60)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop = s.scrollHeight; }))(document.querySelector("[data-scroll]"))');
  assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'precondition: the list did not scroll to its end');

  for (const size of [DUO_OPEN, DUO_CLOSED, PHONE_LANDSCAPE, PHONE, PHONE_LANDSCAPE]) {
    await resize(page, size);
    assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'at ' + size.join(' x '));
  }
});

test('a list scrolled to its end in the same frame its height changed stays at its end through a fold and an unfold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_OPEN, { inbox: lines(titles(60)) });
  await page.poll(ROWS, rows => rows.length > 0);
  const heights = await page.evaluate(`(s => new Promise(scrolled => {
    const before = s.clientHeight;
    document.querySelector('[data-head]').style.paddingBottom = '40px';
    s.addEventListener('scroll', () => scrolled([before, s.clientHeight]), { once: true });
    s.scrollTop = s.scrollHeight;
  }))(document.querySelector('[data-scroll]'))`);
  assert.notEqual(heights[0], heights[1], 'precondition: the list did not change height in the frame it scrolled');
  assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'precondition: the list did not scroll to its end');

  for (const size of [DUO_CLOSED, DUO_OPEN]) {
    await resize(page, size);
    assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'at ' + size.join(' x '));
  }
});

test('a list scrolled to its end stays at its end when ten folds and unfolds come before the page draws once', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(60)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop = s.scrollHeight; }))(document.querySelector("[data-scroll]"))');
  assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'precondition: the list did not scroll to its end');

  const tenSizes = Array.from({ length: 10 }, (_, i) => i % 2 ? DUO_CLOSED : DUO_OPEN);
  for (const sizes of [tenSizes, [...tenSizes, DUO_OPEN]]) {
    const last = sizes.at(-1);
    await Promise.all(sizes.map(([width, height]) => page.resize(width, height)));
    assert.equal(await page.poll(`innerWidth === ${last[0]} && ${SCROLL_END}`, left => left === 0), 0, 'after ' + sizes.length + ' sizes ending at ' + last.join(' x '));
  }
});

test('a half-typed new name for a task stays in its field, unsaved, through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  await page.poll(ROWS, rows => rows.length === 2);
  await page.evaluate(focusRow('Call the tiler'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll(FIELD('.app__rename')).then(field => field?.value), 'Call the tiler', 'precondition: the title did not become a field');
  await page.evaluate(typeIn('.app__rename', 'Call the roo', [9, 12]));

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.evaluate(FIELD('.app__rename')), { value: 'Call the roo', focused: true, caret: [9, 12] }, 'at ' + size.join(' x '));
  }
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n- [ ] Call the tiler\n', 'a fold should save nothing');
});

const CARD_TITLE = '(f => f && { value: f.value, focused: document.activeElement === f, caret: [f.selectionStart, f.selectionEnd], card: !!f.closest(".pt-task.is-card") })(document.querySelector("[data-list] input.app__rename"))';

test('a task\'s card opened by a tap keeps its half-typed title, unsaved, through an unfold, a fold and a turn on its side', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  await page.poll(ROWS, rows => rows.length === 2);
  await tap(page, '[data-list] li:nth-child(1) .pt-task__title');
  assert.equal(await page.poll('document.querySelector("[data-list] .app__card") !== null'), true, 'precondition: a tap did not open the card');
  await page.poll('document.querySelector("[data-card-move]") === null');
  await tap(page, '[data-list] input.app__rename');
  assert.equal(await page.poll('document.activeElement?.matches("[data-list] input.app__rename") ?? false'), true, 'precondition: a tap on the title field did not give it the keyboard');
  await page.evaluate(typeIn('[data-list] input.app__rename', 'Buy oat mi', [4, 7]));

  for (const size of [DUO_OPEN, DUO_CLOSED, PHONE_LANDSCAPE, PHONE]) {
    await resize(page, size);
    assert.deepEqual(await page.evaluate(CARD_TITLE), { value: 'Buy oat mi', focused: true, caret: [4, 7], card: true }, 'at ' + size.join(' x '));
  }
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk\n- [ ] Call the tiler\n', 'a fold should save nothing');
});

const PICKER = `(p => ({ open: !p.hidden, day: document.activeElement?.closest('.app__picker') ? document.activeElement.dataset.pick : null,
  under: (r => Math.round(r.top) === Math.round(document.querySelector('[data-list] [data-card-open="when"]').getBoundingClientRect().bottom) + 4)(p.getBoundingClientRect()) }))(document.querySelector('.app__picker'))`;

test('an open day picker stays open under its button, with the keyboard on its day, when the screen unfolds and folds with the list scrolled to its end', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(40)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop = s.scrollHeight; }))(document.querySelector("[data-scroll]"))');
  assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'precondition: the list did not scroll to its end');
  await page.evaluate('[...document.querySelectorAll("[data-list] li[data-row]")].find(li => li.getBoundingClientRect().top > 120).querySelector(".pt-task__title").click()');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await page.poll('document.querySelector("[data-card-move]") === null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  const today = await page.poll(PICKER, picker => picker.open && picker.under && picker.day !== null).then(picker => picker.day);

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.poll(PICKER, picker => picker.open && picker.under), { open: true, day: today, under: true }, 'at ' + size.join(' x '));
  }

  const list = await page.evaluate(BOX('[data-scroll]'));
  await page.mouse.wheel(list.left + 20, list.top + 20, -100);
  assert.equal(await page.poll(PICKER, picker => !picker.open).then(picker => picker.open), false, 'a scroll of the list by hand should still close the picker');
});

test('a day picker stays open under its button when the page itself scrolls, as it does when the keyboard goes down', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE_LANDSCAPE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '[data-list] .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll(PICKER, picker => picker.open).then(picker => picker.open), true, 'precondition: When did not open the day picker');

  await page.evaluate('document.dispatchEvent(new Event("scroll"))');
  await page.evaluate('new Promise(requestAnimationFrame)');
  assert.equal(await page.evaluate(PICKER).then(picker => picker.open), true, 'a scroll of the page should not close the picker');
});

const DUO_CLOSED_TURNED = [DUO_CLOSED[1], DUO_CLOSED[0]];
const WHEN_AND_PICKER = `(() => {
  const when = document.querySelector('[data-list] [data-card-open="when"]').getBoundingClientRect(), list = document.querySelector('[data-scroll]').getBoundingClientRect();
  const picker = document.querySelector('.app__picker'), box = picker.getBoundingClientRect();
  return { open: !picker.hidden, day: document.activeElement?.closest('.app__picker') ? document.activeElement.dataset.pick : null,
    whenShown: when.top >= list.top && when.bottom <= list.bottom, pickerShown: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth };
})()`;

test('a day picker opened on a low row stays open and in sight, with its button, when the phone turns on its side and the closed Duo turns', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: lines(titles(20)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(`(bottom => [...document.querySelectorAll('[data-list] li[data-row]')].filter(li => li.getBoundingClientRect().bottom <= bottom).at(-1).querySelector('.pt-task__title').click())(document.querySelector('.pt-fab').getBoundingClientRect().top)`);
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  const today = await page.poll(WHEN_AND_PICKER, state => state.open && state.day !== null).then(state => state.day);

  for (const size of [PHONE_LANDSCAPE, PHONE, DUO_CLOSED_TURNED, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.poll(WHEN_AND_PICKER, state => state.whenShown && state.pickerShown), { open: true, day: today, whenShown: true, pickerShown: true }, 'at ' + size.join(' x '));
  }
});

test('a day picker stays in sight with its button when the closed Duo turns with its list scrolled, then unfolds and folds', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(titles(20)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(`[...document.querySelectorAll('[data-list] li[data-row]')].find(li => li.dataset.row === '0:Task 10').querySelector('.pt-task__title').click()`);
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  const today = await page.poll(WHEN_AND_PICKER, state => state.open && state.day !== null).then(state => state.day);

  for (const size of [DUO_CLOSED_TURNED, DUO_CLOSED, DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.poll(WHEN_AND_PICKER, state => state.whenShown && state.pickerShown), { open: true, day: today, whenShown: true, pickerShown: true }, 'at ' + size.join(' x '));
  }
});

test('a day picker stays open with the keyboard on its day when the half-open Duo turns with its list at its end, and the list scrolls again after the page has drawn', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_OPEN, { inbox: lines(titles(30)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(`[...document.querySelectorAll('[data-list] li[data-row]')].find(li => li.dataset.row === '0:Task 26').querySelector('.pt-task__title').click()`);
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop = s.scrollHeight; }))(document.querySelector("[data-scroll]"))');
  assert.equal(await page.poll(SCROLL_END, left => left === 0), 0, 'precondition: the list did not scroll to its end');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  const today = await page.poll(WHEN_AND_PICKER, state => state.open && state.day !== null).then(state => state.day);

  await resize(page, [DUO_OPEN[1], DUO_OPEN[0]]);
  await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))');
  assert.ok(await page.evaluate('document.querySelector("[data-scroll]").scrollTop') >= 70, 'precondition: the turned list has no room to scroll back 70 px');
  await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop -= 70; }))(document.querySelector("[data-scroll]"))');
  await page.evaluate('new Promise(requestAnimationFrame)');
  assert.deepEqual(await page.evaluate(WHEN_AND_PICKER), { open: true, day: today, whenShown: true, pickerShown: true }, 'a scroll the page makes after a turn should leave the picker open');
  assert.equal(await page.evaluate('document.activeElement.classList.contains("app__rename")'), false, 'the keyboard should stay on the picker\'s day, not go to the card\'s title');
});

const PHONE_INSETS = { top: 62, bottom: 34 };

test('a day picker on a phone stays inside the safe area, clear of the home indicator', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: lines(titles(40)) });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.insets(PHONE_INSETS);
  await page.evaluate('[...document.querySelectorAll("[data-list] li[data-row]")][8].querySelector(".pt-task__title").click()');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  const whenBottom = PHONE[1] - PHONE_INSETS.bottom - 300;
  await page.evaluate(`(s => s.scrollTop += document.querySelector('[data-list] [data-card-open="when"]').getBoundingClientRect().bottom - ${whenBottom})(document.querySelector('[data-scroll]'))`);
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: When did not open the day picker');
  const picker = await page.evaluate(BOX('.app__picker'));
  assert.ok(picker.top >= PHONE_INSETS.top && picker.bottom <= PHONE[1] - PHONE_INSETS.bottom, 'the picker should run between y ' + PHONE_INSETS.top + ' and y ' + (PHONE[1] - PHONE_INSETS.bottom) + ': it runs from ' + picker.top + ' to ' + picker.bottom);
});

test('the question Empty Trash asks stays, with the keyboard on Cancel, through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TITLE);
  await tap(page, '.pt-tab[data-view="browse"]');
  await tap(page, '[data-browse] [data-view="trash"]');
  assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 1 task forever?');
  assert.equal(await page.evaluate(FOCUSED_TEXT), 'Cancel', 'precondition: the question did not put the keyboard on Cancel');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(TEXT('[data-confirm] > span')), await page.evaluate(FOCUSED_TEXT)], ['Delete 1 task forever?', 'Cancel'], 'at ' + size.join(' x '));
  }
  assert.equal(await page.evaluate('window.__disk.trash.length > 0'), true, 'a fold should delete nothing');
});

test('an open Repeat dialog keeps its task and its choices through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Water the plants\n' });
  await page.poll(ROWS, rows => rows.length === 1);
  await page.evaluate(focusRow('Water the plants'));
  await page.evaluate(press('r'));
  assert.equal(await page.poll('document.querySelector("[data-repeat]").open'), true, 'precondition: the Repeat dialog did not open');
  await page.evaluate('(m => { m.value = "weekly"; m.dispatchEvent(new Event("change", { bubbles: true })); })(document.querySelector("#repeat-mode"))');
  await page.evaluate('document.querySelector("[data-weekday=wed]").click()');
  const REPEAT = `(d => ({ open: d.open, task: d.querySelector('[data-repeat-task]').textContent, mode: d.querySelector('#repeat-mode').value,
    days: [...d.querySelectorAll('[data-weekday][aria-pressed="true"]')].map(b => b.dataset.weekday), focusInside: d.contains(document.activeElement) }))(document.querySelector('[data-repeat]'))`;
  const chosen = { open: true, task: 'Water the plants', mode: 'weekly', days: ['wed'], focusInside: true };
  assert.deepEqual(await page.evaluate(REPEAT), chosen, 'precondition: the dialog did not take the choices');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.evaluate(REPEAT), chosen, 'at ' + size.join(' x '));
  }
  await page.evaluate('document.querySelector("[data-repeat-form]").requestSubmit()');
  assert.equal(await page.poll('window.__disk.inbox', text => text.includes('repeat:')).then(text => text.includes('repeat:')), true, 'OK after a fold should still save the rule');
});

test('the open keyboard shortcuts dialog keeps its find through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length === 1);
  await page.evaluate(focusRow('Buy milk'));
  await page.evaluate(press('?'));
  assert.equal(await page.poll('document.querySelector("[data-keys]").open'), true, 'precondition: the shortcuts dialog did not open');
  await page.evaluate(typeIn('#keys-find', 'today', [5, 5]));
  const KEYS = `(d => ({ open: d.open, find: ${FIELD('#keys-find')}, found: d.querySelectorAll('[data-keys-found] li').length }))(document.querySelector('[data-keys]'))`;
  const before = await page.evaluate(KEYS);
  assert.deepEqual([before.open, before.find, before.found > 0], [true, { value: 'today', focused: true, caret: [5, 5] }, true], 'precondition: the find did not run');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual(await page.evaluate(KEYS), before, 'at ' + size.join(' x '));
  }
});

test('the phone layout ends where the design system\'s breakpoint-compact token says', { timeout: 60000 }, async t => {
  const narrower = `new MutationObserver((_, seen) => { if (!document.documentElement) return; seen.disconnect(); document.documentElement.style.setProperty('--breakpoint-compact', '500px'); }).observe(document, { childList: true });`;
  const page = await openApp(t, [550, 800], { inbox: '- [ ] Buy milk\n', before: narrower });
  await page.poll(ROWS, rows => rows.length > 0);
  assert.equal(await page.evaluate(TEXT('[data-head] .pt-btn')).then(label => label?.startsWith('New task')), true, 'at 550 wide with the token at 500px the header should be the wide one');
});

const DUO_CLOSED_STRIP = { right: 84, bottom: 34 };
const BOX = selector => `(r => r && { left: r.left, right: r.right, top: r.top, bottom: r.bottom })(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`;
const TOKEN_PX = name => `(probe => { probe.style.width = 'var(--${name})'; const px = parseFloat(getComputedStyle(probe).width); probe.remove(); return px; })(document.body.appendChild(document.createElement('div')))`;

test('the closed iPhone Duo keeps a strip at its right for the clock: the tabs, the add button and the new-task form stay clear of it', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.insets(DUO_CLOSED_STRIP);
  const edge = DUO_CLOSED[0] - DUO_CLOSED_STRIP.right;
  assert.equal(await page.poll(BOX('.app__main'), main => main.right === edge).then(main => main.right), edge, 'precondition: the page did not take the inset');

  const bar = await page.evaluate(BOX('.pt-tabbar'));
  assert.deepEqual([bar.left, bar.right], [0, DUO_CLOSED[0]], 'the tab bar\'s ground should still reach both edges of the screen');
  const tabs = await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(tab => (r => [r.left, r.right])(tab.getBoundingClientRect()))');
  assert.deepEqual(tabs, [0, 1, 2, 3].map(i => [i * edge / 4, (i + 1) * edge / 4]), 'the four tabs should share the width left of the strip');

  const gap = await page.evaluate(TOKEN_PX('size-fab-gap'));
  const fab = await page.evaluate(BOX('.pt-fab'));
  assert.deepEqual([edge - fab.right, bar.top - fab.bottom], [gap, gap], 'the add button should sit size-fab-gap from the strip and from the tab bar');

  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open');
  const side = await page.evaluate(TOKEN_PX('space-4'));
  const sheet = await page.evaluate(BOX('.pt-sheet')), form = await page.evaluate(BOX('.pt-sheet form'));
  assert.deepEqual([sheet.left, sheet.right], [0, DUO_CLOSED[0]], 'the sheet\'s ground should still reach both edges of the screen');
  assert.deepEqual([form.left, form.right], [side, edge - side], 'the form should keep space-4 from the screen\'s left edge and from the strip');
});

const IPAD_NARROW_WINDOW = [375, 1376];
const appSaysKeyboardCovers = px => `dispatchEvent(new CustomEvent('plaintask:keyboard', { detail: ${px} }))`;
const SHEET_BUTTONS = '[...document.querySelectorAll(".pt-sheet .pt-composer__actions .pt-btn")].map(button => (r => ({ label: button.innerText, top: r.top, bottom: r.bottom }))(button.getBoundingClientRect()))';

test('the new-task sheet sits on what the app says the keyboard covers, so Cancel and Add task are above the keyboard\'s bar and above its keys', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-fab');
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: the sheet did not open');
  assert.equal(await page.poll(BOX('.pt-sheet'), sheet => sheet.bottom === DUO_CLOSED[1]).then(sheet => sheet.bottom), DUO_CLOSED[1], 'precondition: with no keyboard the sheet should end at the screen\'s end');

  for (const [size, covered, what] of [[DUO_CLOSED, 68, 'the keyboard\'s bar alone'], [IPAD_NARROW_WINDOW, 348, 'the keys in a narrow iPad window'], [DUO_CLOSED, 0, 'no keyboard']]) {
    await resize(page, size);
    await page.evaluate(appSaysKeyboardCovers(covered));
    const keyboardTop = size[1] - covered;
    assert.equal(await page.poll(BOX('.pt-sheet'), sheet => sheet.bottom === keyboardTop).then(sheet => sheet.bottom), keyboardTop, 'the sheet should end where ' + what + ' begins');
    const buttons = await page.evaluate(SHEET_BUTTONS);
    assert.deepEqual(buttons.map(button => button.label), ['Cancel', 'Add task'], 'precondition: the sheet holds both buttons');
    for (const button of buttons) assert.ok(button.top >= 0 && button.bottom <= keyboardTop, button.label + ' should be whole above ' + what + ': it runs from ' + button.top + ' to ' + button.bottom + ', and the keyboard begins at ' + keyboardTop);
  }
});

test('a closed new-task sheet stays out of sight while the keyboard is up for a task\'s card', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '[data-list] .pt-task__title');
  assert.equal(await page.poll('document.querySelector("[data-list] .app__card") !== null'), true, 'precondition: a tap did not open the card');
  await page.evaluate(appSaysKeyboardCovers(372));
  assert.equal(await page.poll('getComputedStyle(document.documentElement).getPropertyValue("--keyboard")'), '372px', 'precondition: the page did not take the keyboard\'s height');
  assert.equal(await page.evaluate(SHEET_OPEN), false, 'precondition: the sheet is closed');
  const sheet = await page.poll(BOX('.pt-sheet'), box => box.top >= DUO_CLOSED[1]);
  assert.ok(sheet.top >= DUO_CLOSED[1], 'the closed sheet should start below the screen, not at y ' + sheet.top);
});

const CARD_BOTTOMS = '["[data-list] input.app__rename", "[data-list] .app__card-tools"].map(selector => document.querySelector(selector).getBoundingClientRect().bottom)';

test('a task\'s card on a low row keeps its title field and its tools above the bar iOS shows for a hardware keyboard, on the last row too', { timeout: 60000 }, async t => {
  const BAR = 68;
  for (const [size, row] of [[PHONE_LANDSCAPE, 'low'], [PHONE_LANDSCAPE, 'last'], [DUO_OPEN, 'last']]) {
    const page = await openApp(t, size, { inbox: lines(titles(20)) });
    await page.poll(ROWS, rows => rows.length > 0);
    if (row === 'last') await page.evaluate('(s => new Promise(scrolled => { s.addEventListener("scroll", scrolled, { once: true }); s.scrollTop = s.scrollHeight; }))(document.querySelector("[data-scroll]"))');
    await page.evaluate(`(bottom => [...document.querySelectorAll('[data-list] li[data-row]')].filter(li => li.getBoundingClientRect().bottom <= bottom).at(-1).querySelector('.pt-task__title').click())(document.querySelector('[data-scroll]').getBoundingClientRect().bottom)`);
    await page.poll('document.querySelector("[data-list] .app__card") !== null');
    await page.evaluate('document.querySelector("[data-list] input.app__rename").focus()');
    await page.evaluate(appSaysKeyboardCovers(BAR));
    const barTop = size[1] - BAR;
    const shown = await page.poll(CARD_BOTTOMS, bottoms => bottoms.every(bottom => bottom <= barTop));
    assert.ok(shown.every(bottom => bottom <= barTop), `at ${size.join(' x ')} on the ${row} row the title field and the tools should end above the bar at y ${barTop}: they end at ${shown.join(' and ')}`);
    assert.equal(await page.evaluate('document.activeElement.classList.contains("app__rename")'), true, 'the title field keeps the keyboard');
  }
});

test('a field that takes the keyboard asks the app to measure the keyboard\'s bar again, since iOS does not report a bar that shows again', { timeout: 60000 }, async t => {
  const appListens = `window.webkit = { messageHandlers: { screen: { postMessage: message => (window.__asked ??= []).push(message) } } };`;
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n', before: appListens });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '[data-list] .pt-task__title');
  assert.equal(await page.poll('document.querySelector("[data-list] input.app__rename") !== null'), true, 'precondition: a tap did not open the card');
  if (!await page.evaluate('document.activeElement.classList.contains("app__rename")')) await tap(page, '[data-list] input.app__rename');
  assert.equal(await page.poll('document.activeElement.classList.contains("app__rename")'), true, 'precondition: the card\'s title field did not get the keyboard');
  assert.deepEqual(await page.evaluate('window.__asked'), [null], 'the card\'s title field taking the keyboard should ask the app once to measure the keyboard\'s bar');

  await page.evaluate('document.activeElement.blur(); window.__asked = []');
  await tap(page, '.pt-fab');
  assert.equal(await page.poll('document.activeElement?.closest(".pt-sheet") !== null'), true, 'precondition: the new-task field did not get the keyboard');
  assert.deepEqual(await page.evaluate('window.__asked'), [null], 'the new-task field taking the keyboard should ask the app once to measure the keyboard\'s bar');
});

test('a task\'s day picker on the closed iPhone Duo stays left of the strip that holds its clock', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.insets(DUO_CLOSED_STRIP);
  const edge = DUO_CLOSED[0] - DUO_CLOSED_STRIP.right;
  assert.equal(await page.poll(BOX('.app__main'), main => main.right === edge).then(main => main.right), edge, 'precondition: the page did not take the inset');
  await tap(page, '[data-list] .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: When did not open the day picker');
  const picker = await page.evaluate(BOX('.app__picker'));
  assert.ok(picker.left >= 0 && picker.right <= edge, 'the picker should run between the screen\'s left edge and the strip at x ' + edge + ': it runs from ' + picker.left + ' to ' + picker.right);
});

const LANDSCAPE_INSETS = { top: 20, right: 62, bottom: 21, left: 62 };

test('on a wide screen with space kept at its edges the sidebar\'s ground reaches the top, bottom and left edges, and its items and the list stay inside', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE_LANDSCAPE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.insets(LANDSCAPE_INSETS);
  const [width, height] = PHONE_LANDSCAPE, { top, right, bottom, left } = LANDSCAPE_INSETS;
  const sidebar = await page.evaluate(TOKEN_PX('size-sidebar'));
  assert.deepEqual(await page.poll(BOX('.app__side .pt-sidebar'), box => box.right === left + sidebar), { left: 0, right: left + sidebar, top: 0, bottom: height },
    'the sidebar\'s ground should run from the screen\'s left edge, top to bottom, and its right edge should be size-sidebar past the inset');

  const item = await page.evaluate(BOX('[data-side] .pt-nav-item')), last = await page.evaluate(BOX('[data-side] .pt-nav-item:last-of-type'));
  assert.deepEqual([item.left - left, sidebar + left - item.right], [8, 9], 'a sidebar item should keep the sidebar\'s own padding from the inset and from the sidebar\'s line');
  assert.ok(item.top >= top && last.bottom <= height - bottom, 'the sidebar\'s items should stay between the top and bottom insets');

  const main = await page.evaluate(BOX('.app__main')), head = await page.evaluate(BOX('[data-head] header')), list = await page.evaluate(BOX('[data-scroll]'));
  assert.deepEqual([main.left, main.right, head.top, list.bottom], [left + sidebar, width - right, top, height - bottom], 'the header and the list should fill the space inside the insets');
});

test('by touch, a confirmed due removal follows a title change out of Today', { timeout: 60000 }, async t => {
  const first = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  First task note\n`;
  const neighbor = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  Neighbor note\n`;
  const before = first + neighbor;
  const renamed = before.replace(`Pay rent when:${TODAY}`, `Pay rent when:${IN_A_WEEK}`);
  const expected = renamed.replace(` due:${IN_A_WEEK}`, '');
  const page = await openTouch(t, { inbox: '', tasks: before });
  await page.poll(TEXT('.pt-view-h h2'));
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows.length === 2);
  await openCard(page, 'Pay rent');
  await touch(page, '[data-list] .app__rename');
  const typed = `Pay rent when:${IN_A_WEEK}`;
  await page.evaluate(typeTitle(typed));
  await touch(page, '[data-list] [data-chip="due"] .pt-chip__clear');
  assert.equal(await page.poll('document.querySelector("[data-overwrite]").open'), true);
  await touch(page, '[data-overwrite] .pt-btn--ghost');
  assert.equal(await page.evaluate(DISK('tasks')), before, 'Cancel saves neither edit');
  assert.equal(await page.evaluate('window.__disk.calls.filter(command => command.startsWith("write_")).length'), 0);
  assert.equal(await page.evaluate('document.querySelector(".app__rename").value'), typed);
  await touch(page, '[data-list] [data-chip="due"] .pt-chip__clear');
  await confirmOverwrite(page);
  assert.equal(await page.poll(DISK('tasks'), text => text === expected), expected);
  assert.deepEqual(await page.evaluate(ROWS), ['Pay rent']);
  assert.equal(await page.evaluate(DISK('inbox')), '');
  assert.equal(await page.evaluate(DISK('trash')), '');
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), text => text === 'Undo'), 'Undo');
  await touch(page, '[data-toasts] .pt-toast:last-child button');
  assert.equal(await page.poll(DISK('tasks'), text => text === renamed), renamed, 'Undo restores the due day on the edited task only');
});
