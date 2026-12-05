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
const PHONE_LANDSCAPE = [874, 402], DUO_CLOSED = [466, 678], DUO_OPEN = [951, 669];

function openApp(t, [width, height], { inbox = '', tasks = '', trash = '', before = '' } = {}) {
  const standIn = `window.__disk = ${JSON.stringify({ inbox, tasks, trash })};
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
  return openSite(t, 'apps/mobile/dist', width, height, { before: standIn + before });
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

const WIDE = SHOWS('.app__side');
const TITLE = TEXT('[data-head] h2');
const CURRENT_ITEM = 'document.querySelector("[data-side] [aria-current=true]")?.dataset.view ?? null';
const FOCUSED = '(e => e.getAttribute("aria-label") ?? e.innerText ?? e.tagName)(document.activeElement)';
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
  assert.equal(await page.evaluate(FOCUSED), 'Cancel', 'precondition: Cancel did not take the keyboard');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(FOCUSED), await page.evaluate(FIELD('#composer-title')).then(f => f.value)], ['Cancel', 'Call the ti'], 'at ' + size.join(' x '));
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
  const page = await openApp(t, DUO_CLOSED, { inbox: lines(['Buy milk', 'Order floor tiles for the hallway and the downstairs bathroom before the sale ends on Friday']) });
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
  assert.equal(await page.evaluate(FOCUSED), 'Complete: Task 20', 'precondition: the row did not take the keyboard');

  for (const size of [DUO_OPEN, DUO_CLOSED, PHONE_LANDSCAPE, PHONE]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(SCROLLED), await page.evaluate(FOCUSED)], [600, 'Complete: Task 20'], 'at ' + size.join(' x '));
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

test('the question Empty Trash asks stays, with the keyboard on Cancel, through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n' });
  await page.poll(TITLE);
  await tap(page, '.pt-tab[data-view="browse"]');
  await tap(page, '[data-browse] [data-view="trash"]');
  assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 1 task forever?');
  assert.equal(await page.evaluate(FOCUSED), 'Cancel', 'precondition: the question did not put the keyboard on Cancel');

  for (const size of [DUO_OPEN, DUO_CLOSED]) {
    await resize(page, size);
    assert.deepEqual([await page.evaluate(TEXT('[data-confirm] > span')), await page.evaluate(FOCUSED)], ['Delete 1 task forever?', 'Cancel'], 'at ' + size.join(' x '));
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

test('the open keyboard shortcuts dialog keeps its search through an unfold and a fold', { timeout: 60000 }, async t => {
  const page = await openApp(t, DUO_CLOSED, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length === 1);
  await page.evaluate(focusRow('Buy milk'));
  await page.evaluate(press('?'));
  assert.equal(await page.poll('document.querySelector("[data-keys]").open'), true, 'precondition: the shortcuts dialog did not open');
  await page.evaluate(typeIn('#keys-search', 'today', [5, 5]));
  const KEYS = `(d => ({ open: d.open, search: ${FIELD('#keys-search')}, found: d.querySelectorAll('[data-keys-found] li').length }))(document.querySelector('[data-keys]'))`;
  const before = await page.evaluate(KEYS);
  assert.deepEqual([before.open, before.search, before.found > 0], [true, { value: 'today', focused: true, caret: [5, 5] }, true], 'precondition: the search did not run');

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

  const gap = await page.evaluate(TOKEN_PX('size-fab-margin'));
  const fab = await page.evaluate(BOX('.pt-fab'));
  assert.deepEqual([edge - fab.right, bar.top - fab.bottom], [gap, gap], 'the add button should sit size-fab-margin from the strip and from the tab bar');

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
