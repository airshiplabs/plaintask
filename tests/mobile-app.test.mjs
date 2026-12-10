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

const IOS_DEFAULT_BODY_PX = 17;
const iosBodyTextIs = px => `(font => Object.defineProperty(CSSStyleDeclaration.prototype, 'font', { ...font, set(value) { if (value === '-apple-system-body') this.fontSize = '${px}px'; else font.set.call(this, value); } }))(Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'font'));`;

function openApp(t, [width, height], { inbox = '', tasks = '', trash = '', folderError = null, readError = null, inboxWriteError = null, bodyPx = null } = {}) {
  const standIn = `${bodyPx === null ? '' : iosBodyTextIs(bodyPx)}
    window.__disk = ${JSON.stringify({ inbox, tasks, trash, folderError, readError, inboxWriteError, gone: false, calls: [] })};
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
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
  return openSite(t, 'apps/mobile/dist', width, height, { before: standIn, touch: true });
}

const CAME_TO_FRONT = /const CAME_TO_FRONT: &str = "([^"]+)";/.exec(readFileSync(new URL('../apps/mobile/src-tauri/src/lib.rs', import.meta.url), 'utf8'))[1];

const TEXT = selector => `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`;
const SHOWS = selector => `(e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')(document.querySelector(${JSON.stringify(selector)}))`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const CURRENT_TAB = 'document.querySelector(".pt-tab[aria-current=true]")?.dataset.view ?? null';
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
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(t => t.innerText.trim())'), ['Inbox', 'Today', 'Upcoming', 'Browse']);
  assert.equal(await page.evaluate(CURRENT_TAB), 'inbox');
  assert.equal(await page.evaluate(TEXT('.pt-view-h--large h2')), 'Inbox');
  assert.equal(await page.evaluate(SHOWS('.pt-fab')), true);
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the page should not scroll sideways');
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

const NOTICE = '[...document.querySelectorAll("[data-list] .pt-empty > strong, [data-list] .pt-empty > span:not(.pt-empty__mark)")].map(e => e.textContent)';
const NOTICE_BUTTONS = 'document.querySelectorAll("[data-list] button, [data-choose]").length';
const WRITES = 'window.__disk.calls.filter(c => c.startsWith("write_")).length';
const TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving) > span")].map(e => e.textContent)';
const FOLDER_GONE = 'Your task folder cannot be found';
const READS = 'window.__disk.calls.filter(c => c === "read_inbox").length';
const READ_ONLY = 'Inbox.md is read-only or locked, so Plaintask will not change it.';
const STAYING = '[...document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-task__title")].map(e => e.textContent)';
const TOAST_TEXT_CUT_OFF = '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].filter(s => s.scrollWidth > s.clientWidth || s.scrollHeight > s.clientHeight).map(s => s.textContent)';
const EDITS = [['tick', '.pt-check', 'Completed: Buy milk'], ['delete', '[aria-label="Move to Trash: Buy milk"]', 'Moved to Trash: Buy milk']];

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

  for (const [edit, control, success] of EDITS) {
    test(`a ${edit} on ${device} after its task folder is deleted shows that the folder cannot be found, with no toast that says it worked, and writes nothing`, { timeout: 60000 }, async t => {
      const page = await openApp(t, size, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
      assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
      await page.evaluate('window.__disk.gone = true');
      await page.evaluate(`document.querySelector('[data-list] li ${control}').click()`);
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

  for (const [edit, control, success] of EDITS) {
    test(`a ${edit} on ${device} that a read-only file refuses says why in a toast whose text is whole, with no toast that says it worked, and puts the row back`, { timeout: 60000 }, async t => {
      const inbox = '- [ ] Buy milk\n- [ ] Call the tiler\n';
      const page = await openApp(t, size, { inbox, inboxWriteError: READ_ONLY, bodyPx: IOS_DEFAULT_BODY_PX });
      assert.equal(await page.poll('getComputedStyle(document.documentElement).fontSize', root => root === '16px'), '16px', 'precondition: the page is not at the text size iOS starts with');
      assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler']);
      await page.evaluate(`document.querySelector('[data-list] li ${control}').click()`);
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
    assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length > 0), ['Completed: Buy milk']);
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
  for (const tab of ['Inbox', 'Today', 'Upcoming', 'Browse']) assert.ok(inbox.some(c => c.endsWith(': ' + tab)), 'no control named ' + tab + ' in ' + inbox.join(', '));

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

test('a tap on a task opens its card, a tap elsewhere closes it, and a tap on a checkbox still completes its task', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { inbox: '- [ ] Buy milk\n- [ ] Call mum\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call mum']);
  await tap(page, '[data-list] li:nth-child(1) .pt-task__title');
  assert.equal(await page.poll('document.querySelector("[data-list] .app__card") !== null'), true, 'a tap should open the card');
  assert.equal(await page.evaluate('document.activeElement === document.querySelector("[data-list] input.app__rename")'), true, 'the title field should have the keyboard');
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

test('a phone asks before a When is cleared and names no move to Anytime', { timeout: 60000 }, async t => {
  const today = dayFromToday(0), next = dayFromToday(7);
  const page = await openApp(t, PHONE, { tasks: `- [ ] Renew passport when:${next}\n` });
  await tap(page, '.pt-tab[data-view="upcoming"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport']);
  await tap(page, '[data-list] .pt-task__title');
  await page.poll('document.querySelector("[data-list] .app__card") !== null');
  await tap(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  assert.equal(await page.poll('document.querySelector("[data-overwrite]")?.open === true'), true);
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite] h2").textContent'), 'Change When from ' + movedDay(next, today) + ' to none?');
});
