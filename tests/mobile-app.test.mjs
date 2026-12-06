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

const KEEP_TOASTS = 'const TOAST_LIFETIME = 5000, setTimer = window.setTimeout; window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args);';

function openApp(t, [width, height], { inbox = '', tasks = '', trash = '' } = {}, { touch = false } = {}) {
  const standIn = `window.__disk = ${JSON.stringify({ inbox, tasks, trash })};
    ${touch ? KEEP_TOASTS : ''}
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
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector(".pt-chip__clear")).opacity'), '1', 'with no hover, a chip\'s × always shows');
  await tap(page, '.pt-daypicker__today');
  assert.match(await page.poll('window.__disk.tasks ?? ""', text => text.includes('Buy milk')), /- \[ \] Buy milk repeat:weekly when:\d{4}-\d{2}-\d{2} \^[a-z0-9]{6}\n/, 'Today should move the task to Today');
});

const dayFromToday = days => { const now = new Date(), d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const TODAY = dayFromToday(0), IN_A_WEEK = dayFromToday(7);
const INBOX = '- [ ] Buy milk #errand\n- [ ] Call Sam\n- [ ] Book flights\n';
const TASKS = `- [ ] Call the tiler when:${TODAY} #call\n- [ ] Paint the fence\n`;
const DISK = file => 'window.__disk.' + file;
const CARD_OPEN = 'document.querySelector("[data-list] .app__card") !== null';
const TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].map(e => e.textContent)';
const UNDO = 'document.querySelector("[data-toasts] .pt-toast:last-child button").click()';
const FOCUSED = '(e => e.getAttribute("aria-label") ?? e.tagName)(document.activeElement)';
const TAB_NAMES = '[...document.querySelectorAll(".pt-tab")].map(t => [...t.querySelectorAll("span")].map(s => s.textContent).join(" ").trim())';
const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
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
  await touch(page, titleOfRow(title));
  assert.equal(await page.poll('document.querySelector("[data-list] .app__rename")?.getAttribute("aria-label") ?? null', name => name === 'Rename: ' + title), 'Rename: ' + title, 'precondition: the card of ' + title + ' did not open');
}

const openTouch = (t, files, size = PHONE) => openApp(t, size, { inbox: INBOX, tasks: TASKS, ...files }, { touch: true });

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

test('by touch, the card\'s title field renames a task and a tag deleted in it leaves the file; a tap outside saves as Return does', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Buy milk');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .app__rename").value'), 'Buy milk #errand');
  await page.evaluate(typeTitle('Buy oat milk'));
  await touch(page, '.pt-view-h--large h2');
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('oat')), INBOX.replace('Buy milk #errand', 'Buy oat milk'));
  assert.equal(await page.poll(CARD_OPEN, open => !open), false);

  await openCard(page, 'Call Sam');
  await page.evaluate(typeTitle('Call Sam back'));
  await page.evaluate(key('Enter'));
  assert.equal(await page.poll(DISK('inbox'), text => text.includes('back')), INBOX.replace('Buy milk #errand', 'Buy oat milk').replace('Call Sam', 'Call Sam back'));
  assert.equal(await page.poll(CARD_OPEN, open => !open), false);
});

test('by touch, Today in the card\'s When picker plans an Inbox task and Undo puts it back, and the × on a When chip removes a plan', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await openCard(page, 'Call Sam');
  await touch(page, '[data-list] .app__card [data-card-open="when"]');
  assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: the picker did not open');
  await touch(page, '.pt-daypicker__today');
  const tasks = await page.poll(DISK('tasks'), text => text.includes('Sam'));
  const ref = tasks.match(/Call Sam when:\S+ \^([a-z0-9]{6})\n/)?.[1];
  assert.equal(tasks, TASKS + `- [ ] Call Sam when:${TODAY} ^${ref}\n`);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', ''));
  assert.equal((await page.evaluate(TOASTS)).at(-1), 'Moved to Today: Call Sam');
  await page.evaluate(UNDO);
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('Sam')), TASKS);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));

  await touch(page, '.pt-tab[data-view="today"]');
  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await openCard(page, 'Call the tiler');
  await touch(page, '[data-list] [data-chip="when"] .pt-chip__clear');
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('when:')), TASKS.replace(` when:${TODAY}`, ''));
  assert.match((await page.evaluate(TOASTS)).at(-1), /: Call the tiler$/);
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
  assert.equal(await page.poll(DISK('tasks'), text => !text.includes('repeat:')), TASKS);
  assert.equal((await page.evaluate(TOASTS)).at(-1), 'Stopped repeating: Call the tiler');
});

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

test('by touch, a row\'s Move to Trash button moves the task to Trash.md, and Undo brings it back', { timeout: 60000 }, async t => {
  const page = await openTouch(t);
  await page.poll(ROWS, rows => rows.length === 3);
  await touch(page, '[data-list] li:nth-child(2) .pt-trash-btn');
  assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Trash: Call Sam']);
  const trash = await page.poll(DISK('trash'), Boolean);
  const ref = trash.match(/ \^([a-z0-9]{6})\n$/)?.[1];
  assert.equal(trash, `- [ ] Call Sam from:Inbox.md deleted:${TODAY} ^${ref}\n`);
  assert.equal(await page.poll(DISK('inbox'), text => !text.includes('Sam')), INBOX.replace('- [ ] Call Sam\n', ''));
  await page.evaluate(UNDO);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call Sam', 'Book flights']);
  assert.equal(await page.evaluate(DISK('inbox')), INBOX.replace('- [ ] Call Sam\n', `- [ ] Call Sam ^${ref}\n`));
  assert.equal(await page.evaluate(DISK('trash')), '');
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
    assert.equal(sizes.length, 5, 'two chips with an × each, and the Due day icon: ' + JSON.stringify(sizes));
    for (const [name, width, height] of sizes) assert.ok(width >= target && height >= target, name + ' is ' + width + ' x ' + height + ', under ' + target + ' px');
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'the card should not make the page scroll sideways');
  });
}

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
