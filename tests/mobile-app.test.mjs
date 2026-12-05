// The mobile app's page (apps/mobile) in headless Chrome, at an iPhone's width and an iPad's. Its stand-in answers the
// commands apps/mobile/src-tauri/src/lib.rs does.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openSite } from './browser.mjs';

before(() => { execFileSync(process.execPath, [fileURLToPath(new URL('../apps/mobile/build.mjs', import.meta.url))], { stdio: 'inherit' }); });

const PHONE = [402, 874], TABLET = [1032, 1376];

function openApp(t, [width, height], { inbox = '', tasks = '', trash = '' } = {}, { touch = false } = {}) {
  const standIn = `window.__disk = ${JSON.stringify({ inbox, tasks, trash })};
    const TOAST_LIFETIME = 5000, setTimer = window.setTimeout;
    window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args);
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      if (command === 'folder') return '/private/var/mobile/Tasks';
      if (command === 'read_inbox') return disk.inbox;
      if (command === 'read_tasks') return disk.tasks;
      if (command === 'read_trash') return disk.trash;
      if (command === 'write_inbox') { disk.inbox = args.text; return null; }
      if (command === 'write_tasks') { disk.tasks = args.text; return null; }
      if (command === 'write_trash') { disk.trash = args.text; return null; }
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, 'apps/mobile/dist', width, height, { before: standIn, touch });
}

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
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(t => t.querySelector("span").textContent)'), ['Inbox', 'Today', 'Upcoming', 'Browse']);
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

test('a phone\'s Trash shows Empty Trash under its title, and it asks first', { timeout: 60000 }, async t => {
  const page = await openApp(t, PHONE, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TEXT('.pt-view-h h2'));
  await tap(page, '.pt-tab[data-view="browse"]');
  await tap(page, '[data-browse] [data-view="trash"]');
  assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 1 task forever?');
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

const dayFromToday = days => { const now = new Date(), d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const TODAY = dayFromToday(0), IN_A_WEEK = dayFromToday(7);
const INBOX = '- [ ] Buy milk #errand\n- [ ] Call Sam\n- [ ] Book flights\n';
const TASKS = `- [ ] Call the tiler when:${TODAY} #call\n- [ ] Paint the fence\n`;
const DISK = file => 'window.__disk.' + file;
const CARD = '[...document.querySelectorAll("[data-list] .pt-card")].filter(c => !c.querySelector(".pt-card__more").classList.contains("is-leaving")).map(c => c.querySelector(".pt-card__title").value)';
const CARDS_DRAWN = 'document.querySelectorAll("[data-list] .pt-card").length';
const TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].map(e => e.textContent)';
const UNDO = 'document.querySelector("[data-toasts] .pt-toast:last-child button").click()';
const FOCUSED = '(e => e.getAttribute("aria-label") ?? e.tagName)(document.activeElement)';
const TAB_NAMES = '[...document.querySelectorAll(".pt-tab")].map(t => [...t.querySelectorAll("span")].map(s => s.textContent).join(" ").trim())';
const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
const RING = `(grow => { const s = getComputedStyle(grow), reach = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset), r = grow.getBoundingClientRect(), card = grow.closest('.pt-card'), c = card.getBoundingClientRect();
  return { field: getComputedStyle(grow.querySelector('textarea')).outlineStyle, ring: s.outlineStyle, corners: s.borderTopLeftRadius,
    inside: r.left - reach > card.querySelector('.pt-check').getBoundingClientRect().right && r.top - reach > c.top && r.right + reach < c.right && r.bottom + reach < c.bottom }; })(document.querySelector('.pt-card__grow'))`;
const TOP = selector => `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top`;
const TARGET = 48;
const titleOfRow = title => `[...document.querySelectorAll("[data-list] .pt-task__open")].find(b => b.textContent === ${JSON.stringify(title)})`;
const key = (name, target = 'document.activeElement') => `${target}.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }))`;
const typeTitle = text => `(f => { f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('.pt-card__title'))`;
const setRepeat = fields => `(f => { for (const [name, value] of ${JSON.stringify(Object.entries(fields))}) { f[name].value = value; f[name].dispatchEvent(new Event(f[name].tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); } })(document.querySelector('[data-repeat-form]'))`;

async function touch(page, target) {
  const expression = target.startsWith('[...') ? target : `document.querySelector(${JSON.stringify(target)})`;
  const at = await page.evaluate(`(r => r && [r.x + r.width / 2, r.y + r.height / 2])(${expression}?.getBoundingClientRect())`);
  assert.ok(at, 'precondition: the page has no ' + target);
  await page.touch.tap(at[0], at[1]);
}

async function openCard(page, title) {
  await touch(page, titleOfRow(title));
  assert.deepEqual(await page.poll(CARD, open => open.length === 1 && open[0].startsWith(title)), [await page.evaluate('document.querySelector(".pt-card__title").value')], 'precondition: the card of ' + title + ' did not open');
  await page.evaluate('document.querySelector(".pt-card__more").getAnimations().forEach(a => a.finish())');
}

const openTouch = (t, files, size = PHONE) => openApp(t, size, { inbox: INBOX, tasks: TASKS, ...files }, { touch: true });

test('a tap on a row\'s title opens its card in place: the title stays put, the rows under it move down and no field takes the keyboard', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.evaluate('matchMedia("(pointer: coarse)").matches'), true, 'precondition: the page does not see a touch screen');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-trash-btn").length'), 0, 'a collapsed row should have no Move to Trash button');
  const before = await page.evaluate(`[${TOP('[data-list] li:nth-child(2) .pt-task__open')}, ${TOP('[data-list] li:nth-child(3)')}]`);
  const row = await page.evaluate(`(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }))(document.querySelector('[data-list] li:nth-child(2) .pt-task').getBoundingClientRect())`);
  const titleLeft = await page.evaluate(`${titleOfRow('Call Sam')}.getBoundingClientRect().left`);
  assert.ok(row.bottom - row.top >= TARGET, 'a row should be at least ' + TARGET + 'px tall, and it is ' + (row.bottom - row.top));
  assert.deepEqual(await page.evaluate(`${JSON.stringify([[titleLeft + 1, row.top + 1], [row.right - 1, row.bottom - 1]])}.map(([x, y]) => document.elementFromPoint(x, y)?.closest('.pt-task__open')?.textContent)`), ['Call Sam', 'Call Sam'],
    'the title\'s button should take a touch anywhere from the title\'s left edge to the row\'s right edge, over the row\'s whole height');
  assert.equal(await page.evaluate(`getComputedStyle(${titleOfRow('Call Sam')}).webkitTapHighlightColor`), 'rgba(0, 0, 0, 0)', 'a tap on a row should not flash the grey tap highlight');

  await page.evaluate(`window.__unfolds = []; addEventListener('transitionrun', e => { if (e.target.matches('.pt-card__more')) window.__unfolds.push(e.propertyName + ' ' + getComputedStyle(e.target).height); })`);
  await page.touch.tap(row.right - 2, row.bottom - 2);
  assert.deepEqual(await page.poll(CARD, open => open.length === 1), ['Call Sam']);
  assert.ok((await page.poll('window.__unfolds', runs => runs.some(run => run.startsWith('grid-template-rows ')))).length > 0, 'the card\'s actions should unfold, not appear at full height');
  await page.evaluate('document.querySelector(".pt-card__more").getAnimations().forEach(a => a.finish())');
  assert.equal(await page.evaluate(TOP('[data-list] li:nth-child(2) .pt-card__title')), before[0], 'the title field should sit where the title was');
  assert.ok(await page.poll(TOP('[data-list] li:nth-child(3)'), top => top > before[1] + 40) > before[1] + 40, 'the next row should move down to make room');
  assert.equal(await page.evaluate(FOCUSED), 'Complete: Call Sam', 'the keyboard should be on the checkbox, not in the title field');
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the page should not scroll sideways');

  const shown = await controls(page);
  for (const name of ['checkbox: Complete: Call Sam', 'textbox: Rename: Call Sam', 'button: Today: Call Sam', 'button: Repeat: Call Sam', 'button: Move to Trash: Call Sam', 'button: Buy milk', 'button: Book flights'])
    assert.ok(shown.includes(name), 'no control "' + name + '" in ' + shown.join(', '));
  const nodes = await page.axTree();
  const collapsed = nodes.find(n => n.role?.value === 'button' && n.name?.value === 'Buy milk');
  assert.equal(collapsed.properties.find(p => p.name === 'expanded')?.value.value, false, 'a collapsed row\'s title should say it is collapsed');
  const open = nodes.find(n => n.role?.value === 'checkbox' && n.name?.value === 'Complete: Call Sam');
  assert.equal(open?.properties.find(p => p.name === 'expanded')?.value.value, true, 'the open card should say it is expanded');
});

test('a title that wraps keeps its lines in the card, and the field grows with what is typed in it', { timeout: 60000 }, async t => {
  const long = 'Call the tiler about the bathroom floor, the grout colour, the delivery date for the second pallet and the refund';
  const page = await openTouch(t, { inbox: `- [ ] ${long}\n- [ ] Call Sam\n` });
  await page.poll(ROWS, rows => rows.length === 2);
  const HEIGHT = selector => `document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().height`;
  const HIDDEN = '(f => f.scrollHeight - f.clientHeight)(document.querySelector(".pt-card__title"))';
  const [top, height, line] = await page.evaluate(`[${TOP('[data-list] li:nth-child(1) .pt-task__open')}, ${HEIGHT('[data-list] li:nth-child(1) .pt-task__open')}, ${HEIGHT('[data-list] li:nth-child(2) .pt-task__open')}]`);
  assert.ok(height >= 2 * line, 'precondition: the title should wrap, and it is ' + height + 'px tall with ' + line + 'px lines');

  await openCard(page, long);
  assert.deepEqual(await page.evaluate(`[${TOP('.pt-card__title')}, ${HEIGHT('.pt-card__title')}]`), [top, height], 'the title field should hold the same lines in the same place as the title did');
  assert.equal(await page.evaluate(HIDDEN), 0, 'no line of the title should be cut off');

  await touch(page, '.pt-card__title');
  await page.evaluate(typeTitle(long + ' and whether the old tiles can go back to the shop'));
  assert.ok(await page.evaluate(HEIGHT('.pt-card__title')) >= height + line, 'the field should grow by a line');
  assert.equal(await page.evaluate(HIDDEN), 0, 'no line of the longer title should be cut off');
  await page.evaluate(key('Escape', 'document.querySelector(".pt-card__title")'));
  await page.poll(CARDS_DRAWN, n => n === 0);
  assert.equal(await page.evaluate(HEIGHT('[data-list] li:nth-child(1) .pt-task__open')), height, 'Escape should put the title back on its lines');
  assert.equal(await page.evaluate(DISK('inbox')), `- [ ] ${long}\n- [ ] Call Sam\n`);
});

test('one card is open at a time, and a tap outside it closes it', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Buy milk');
  await touch(page, titleOfRow('Book flights'));
  assert.deepEqual(await page.poll(CARD, open => open[0] === 'Book flights'), ['Book flights'], 'opening another card should close the first');
  assert.equal(await page.poll(CARDS_DRAWN, n => n === 1), 1, 'the closed card should be drawn as a row again');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call Sam']);

  await touch(page, '.pt-view-h h2');
  assert.equal(await page.poll(CARDS_DRAWN, n => n === 0), 0, 'a tap on the header should close the card');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX, 'opening and closing cards writes nothing');
});

test('the card\'s title field renames the task: Return saves and closes, Escape closes without saving, a tap outside saves', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  const field = await page.evaluate(`(r => ({ left: r.left, top: r.top, bottom: r.bottom }))(document.querySelector('.pt-card__title').getBoundingClientRect())`);
  const reach = (TARGET - (field.bottom - field.top)) / 2 - 1;
  assert.deepEqual(await page.evaluate(`${JSON.stringify([field.top - reach, field.bottom + reach])}.map(y => document.elementFromPoint(${field.left + 4}, y)?.closest('.pt-card__grow')?.querySelector('textarea').getAttribute('aria-label'))`), ['Rename: Call Sam', 'Rename: Call Sam'],
    'the title field should take a touch in a band ' + TARGET + 'px tall');
  await page.touch.tap(field.left + 4, field.top - reach);
  assert.equal(await page.poll(FOCUSED, name => name === 'Rename: Call Sam'), 'Rename: Call Sam', 'a tap on the title field\'s band should give it the keyboard');
  assert.deepEqual(await page.poll('(f => [f.selectionStart, f.selectionEnd])(document.activeElement)', caret => caret[0] === 8), [8, 8], 'the caret should be after the last letter');
  assert.deepEqual(await page.evaluate(RING), { field: 'none', ring: 'solid', corners: await page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--radius-sm").trim()'), inside: true },
    'the focused title should wear one ring with the focus corners, drawn round the field, clear of the checkbox and inside the card');
  await page.evaluate(typeTitle('Call Sam about the roof'));
  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('roof')), INBOX.replace('Call Sam', 'Call Sam about the roof'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam about the roof', 'Book flights'], 'Return should close the card');

  await openCard(page, 'Book flights');
  await touch(page, '.pt-card__title');
  await page.poll(FOCUSED, name => name === 'Rename: Book flights');
  await page.evaluate(typeTitle('Book trains'));
  await page.evaluate(key('Escape'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam about the roof', 'Book flights'], 'Escape should close the card with the old title');
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('Call Sam', 'Call Sam about the roof'), 'Escape writes nothing');

  await openCard(page, 'Book flights');
  await touch(page, '.pt-card__title');
  await page.poll(FOCUSED, name => name === 'Rename: Book flights');
  await page.evaluate(typeTitle('Book trains'));
  await touch(page, '.pt-view-h h2');
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('trains')), '- [ ] Buy milk #errand\n- [ ] Call Sam about the roof\n- [ ] Book trains\n', 'a tap outside the card should save the title');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam about the roof', 'Book trains']);

  await openCard(page, 'Book trains');
  await touch(page, '.pt-card__title');
  await page.poll(FOCUSED, name => name === 'Rename: Book trains');
  await page.evaluate(typeTitle('   '));
  await page.evaluate(key('Enter'));
  assert.equal(await page.evaluate('document.querySelector(".pt-card__title").getAttribute("aria-invalid")'), 'true', 'Return on an empty title should mark the field');
  assert.deepEqual(await page.evaluate(CARD), ['   '], 'and keep the card open');
});

test('a tag deleted in the card\'s title field is removed from the file', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, titleOfRow('Buy milk'));
  assert.deepEqual(await page.poll(CARD, open => open.length === 1), ['Buy milk #errand'], 'the field should hold the tags after the words');
  assert.equal(await page.evaluate(TEXT('.pt-card .pt-task__meta')), '#errand', 'the card should show the tag as the row does');
  await touch(page, '.pt-card__title');
  await page.poll(FOCUSED, name => name === 'Rename: Buy milk');
  await page.evaluate(typeTitle('Buy milk'));
  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('#')), INBOX.replace(' #errand', ''));
  assert.equal(await page.poll('document.querySelectorAll("[data-list] .pt-tag").length', n => n === 0), 0);
});

test('Today on an Inbox card moves the task to Tasks.md with when:<today> as T does, and Undo puts it back', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  assert.equal(await page.evaluate('document.querySelector(".pt-card__today").getAttribute("aria-pressed")'), 'false');
  await touch(page, '.pt-card__today');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Book flights']);
  const tasks = await page.evaluate(DISK('tasks'));
  const ref = tasks.match(/ \^([a-z0-9]{6})\n$/)?.[1];
  assert.equal(tasks, TASKS + `- [ ] Call Sam when:${TODAY} ^${ref}\n`);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Today: Call Sam']);
  assert.deepEqual(await page.evaluate(TAB_NAMES), ['Inbox 2', 'Today 2', 'Upcoming', 'Browse']);

  await page.evaluate(UNDO);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));
  assert.equal(await page.evaluate(DISK('tasks')), TASKS);
  assert.equal(await page.evaluate(CARDS_DRAWN), 0, 'the task should come back as a row');
});

test('Today is pressed on a card in Today and takes the plan away, and it plans a task from Anytime', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  assert.equal(await page.evaluate('document.querySelector(".pt-card__today").getAttribute("aria-pressed")'), 'true', 'a task planned for today should show Today pressed');
  await touch(page, '.pt-card__today');
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('when:')), '- [ ] Call the tiler #call\n- [ ] Paint the fence\n');
  assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Anytime: Call the tiler']);
  await page.evaluate(UNDO);
  const planned = `- [ ] Call the tiler #call when:${TODAY}\n- [ ] Paint the fence\n`;
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('when:')), planned, 'Undo writes the plan back as the desktop app does, after the tags');

  await touch(page, '.pt-tab[data-view="browse"]');
  await touch(page, '[data-browse] [data-view="anytime"]');
  await page.poll(ROWS, rows => rows[0] === 'Paint the fence');
  await openCard(page, 'Paint the fence');
  await touch(page, '.pt-card__today');
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('fence when:')), planned.replace('Paint the fence', 'Paint the fence when:' + TODAY));
  assert.deepEqual((await page.evaluate(TOASTS)).at(-1), 'Moved to Today: Paint the fence');
});

test('Repeat on a card opens the repeat dialog headed with the task, and its rule, ends and Don\'t repeat write the task\'s repeat field', { timeout: 180000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  assert.equal(await page.evaluate(TEXT('.pt-card__repeat')), 'Repeat');
  const choose = async (fields, button = '[data-repeat-form] .pt-btn--primary') => {
    await touch(page, '.pt-card__repeat');
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: the repeat dialog did not open');
    if (fields) await page.evaluate(setRepeat(fields));
    await touch(page, button);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false);
  };

  await touch(page, '.pt-card__repeat');
  assert.equal(await page.poll(REPEAT_OPEN), true);
  assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Call the tiler', 'the dialog is headed with the task\'s title');
  assert.equal(await page.evaluate('document.activeElement.tagName'), 'H2', 'the keyboard should be on the heading: a menu that has it opens by itself in the iOS web view');
  await touch(page, '[data-repeat-form] .pt-btn--primary');
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('repeat:')), TASKS.replace('#call', '#call repeat:weekly'));
  assert.equal(await page.poll(TEXT('.pt-card__repeat'), label => label === 'Weekly'), 'Weekly', 'the card stays open and its Repeat button shows the rule');
  assert.equal(await page.evaluate('document.querySelector(".pt-card__repeat").getAttribute("aria-label")'), 'Repeat: Call the tiler');
  assert.deepEqual(await page.evaluate(TOASTS), ['Repeats weekly: Call the tiler']);

  await choose({ ends: 'left', left: '3' });
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('3x')), TASKS.replace('#call', '#call repeat:weekly/3x'));
  assert.equal(await page.poll(TEXT('.pt-card__repeat'), label => label.includes('3')), 'Weekly, 3 times left');

  await choose({ ends: 'until', until: IN_A_WEEK });
  assert.equal(await page.poll(DISK('tasks'), text => text.includes('until-')), TASKS.replace('#call', '#call repeat:weekly/until-' + IN_A_WEEK));

  await choose({ ends: 'never' });
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('/')), TASKS.replace('#call', '#call repeat:weekly'));

  await choose(null, '[data-repeat-stop] button');
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('repeat:')), TASKS);
  assert.equal(await page.poll(TEXT('.pt-card__repeat'), label => label === 'Repeat'), 'Repeat');
  assert.equal((await page.evaluate(TOASTS)).at(-1), 'Stopped repeating: Call the tiler');
});

test('a row shows how its task repeats, and ticking it on its card writes the next copy', { timeout: 60000 }, async t => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly');
  const page = await openTouch(t, { tasks });
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  assert.match(await page.evaluate(TEXT('[data-list] .pt-task__meta')), /Weekly/, 'the row shows the repeat label');
  await openCard(page, 'Call the tiler');
  await touch(page, '.pt-card .pt-check');
  const written = await page.poll(DISK('tasks'), text => text !== tasks);
  assert.match(written, new RegExp(`^- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly \\^[a-z0-9]{6}\\n- \\[ \\] Paint the fence\\n$`));
  assert.deepEqual(await page.evaluate(TOASTS), ['Completed: Call the tiler']);
  await touch(page, '.pt-tab[data-view="upcoming"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call the tiler'], 'the next copy shows in Upcoming');
  assert.equal(await page.evaluate(CARDS_DRAWN), 0, 'the copy is a row, not an open card');
});

test('Move to Trash on a card moves the task to Trash.md as the row\'s button did, and Undo brings it back', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await touch(page, '.pt-card__trash');
  assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Trash: Call Sam']);
  const trash = await page.poll(DISK('trash'), Boolean);
  const ref = trash.match(/ \^([a-z0-9]{6})\n$/)?.[1];
  assert.equal(trash, `- [ ] Call Sam from:Inbox.md deleted:${TODAY} ^${ref}\n`);
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('Sam')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Book flights']);

  await page.evaluate(UNDO);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));
  assert.equal(await page.evaluate(DISK('trash')), '');
  assert.equal(await page.evaluate(CARDS_DRAWN), 0);
});

test('Trash rows do not open a card: they keep Restore', { timeout: 60000 }, async t => {
  const page = await openTouch(t, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '.pt-tab[data-view="browse"]');
  await touch(page, '[data-browse] [data-view="trash"]');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Rake the leaves'), ['Rake the leaves']);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-task__open").length'), 0);
  await touch(page, '[data-list] .pt-task__title');
  assert.equal(await page.evaluate(CARDS_DRAWN), 0);
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-restore").getAttribute("aria-label")'), 'Restore: Rake the leaves');
});

test('the tab bar counts the Inbox and Today as the sidebar does, blank at zero', { timeout: 60000 }, async t => {
  const page = await openTouch(t, { tasks: '- [ ] Paint the fence\n' });
  await page.poll(ROWS, rows => rows.length === 3);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-tab")].map(t => [...t.querySelectorAll("span")].map(s => s.textContent))'), [['Inbox', '3'], ['Today', ''], ['Upcoming'], ['Browse']]);
  const shown = await controls(page);
  for (const name of ['button: Inbox 3', 'button: Today', 'button: Upcoming', 'button: Browse']) assert.ok(shown.includes(name), 'no control "' + name + '" in ' + shown.join(', '));
  const tab = await page.evaluate('(r => r.height)(document.querySelector(".pt-tab[data-view=inbox]").getBoundingClientRect())');
  assert.equal(await page.evaluate('(r => r.height)(document.querySelector(".pt-tab[data-view=upcoming]").getBoundingClientRect())'), tab, 'a count should not make its tab taller');

  await touch(page, '[data-list] .pt-check');
  assert.deepEqual(await page.poll(TAB_NAMES, names => names[0] === 'Inbox 2'), ['Inbox 2', 'Today', 'Upcoming', 'Browse']);
});

test('on an iPad the card opens by tap too, and the keys still act on the selected row: Return, T, R and Delete', { timeout: 60000 }, async t => {
  const page = await openTouch(t, {}, TABLET);
  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.evaluate(SHOWS('.app__side')), true, 'precondition: the wide layout does not show');
  await openCard(page, 'Call Sam');
  await page.evaluate(key('Escape'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam', 'Book flights'], 'Escape should close the card');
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
  await page.evaluate(key('Delete'));
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('Sam')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.equal(await page.poll(FOCUSED, name => name === 'Complete: Book flights'), 'Complete: Book flights');
  await page.evaluate(key('t'));
  assert.match(await page.poll(DISK('tasks'), text => text.includes('flights')), new RegExp(`- \\[ \\] Book flights when:${TODAY} \\^[a-z0-9]{6}\\n$`));
});
