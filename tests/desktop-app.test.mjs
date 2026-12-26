// Tauri's page-side API calls window.__TAURI_INTERNALS__.invoke(command, args); the stand-in below answers the same commands src-tauri/src/main.rs does.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GROUPS } from '../apps/desktop/src/shortcuts.ts';
import { dueLabel, movedDay, shortDate, upcomingGroup } from '../packages/core/src/dates.ts';
import { movedToast } from '../packages/core/src/folder.ts';
import { openSite } from './browser.mjs';
import { clockAnchor, dayFromToday, freezeNow } from './clock.mjs';
import { buildPage } from './mobile-page.mjs';

// Filled when the tests start, from the frozen clock, so a run that crosses midnight does not rebuild these on a new day.
let TODAY, TOMORROW, YESTERDAY, LATER, IN_A_WEEK, LONG_AGO, INBOX, TASKS, TRASH;
function fillDates() {
  TODAY = dayFromToday(0);
  TOMORROW = dayFromToday(1);
  YESTERDAY = dayFromToday(-1);
  LATER = dayFromToday(5);
  IN_A_WEEK = dayFromToday(7);
  LONG_AGO = dayFromToday(-400);
  INBOX = `# Inbox\n\n- [ ] Buy milk\n  - [ ] oat\n- [ ] Book flights when:${TOMORROW}\n- [ ] Typed for today when:${TODAY}\n- [x] Water the plants\n`;
  TASKS = `# Tasks\n\n- [ ] Call the tiler when:${TODAY} #call\n- [ ] Pay the invoice due:${YESTERDAY}\n- [ ] See the dentist when:${LATER}\n- [ ] Renew passport when:${YESTERDAY}T09:00\n- [ ] Plan the trip when:${TOMORROW}\n- [ ] Learn to sail when:someday\n- [ ] Sort the shed\n- [x] Mow the lawn done:${YESTERDAY}\n`;
  TRASH = `# Trash\n\n- [ ] Old shoes #home from:Tasks.md deleted:${LONG_AGO} ^abc123\n  size 9\n- [x] Old receipt done:${LONG_AGO} from:Inbox.md deleted:${YESTERDAY} ^def456\n- [ ] Old rope when:${TODAY} from:Tasks.md deleted:${YESTERDAY} ^ghi789\n`;
}

let SITE;
before(() => {
  fillDates();
  SITE = buildPage('desktop', 'desktop-app-' + process.pid);
});

after(() => {
  rmSync(fileURLToPath(new URL('../' + SITE, import.meta.url)), { recursive: true, force: true });
  if (process.env.PLAINTASK_TEST_NOW === undefined) return;
  const frozen = freezeNow();
  const advanced = frozen + (Date.now() - clockAnchor());
  console.log('test clock: frozen ' + new Date(frozen).toISOString() + ' (' + dayFromToday(0, frozen) + '), advancing ' + new Date(advanced).toISOString() + ' (' + dayFromToday(0, advanced) + ')');
});

/** A value written into the JavaScript these tests run in the page: JSON, with the characters JSON leaves alone but
    script source must not carry raw (a tag's brackets and slash, the two Unicode line ends) written as escapes. */
const ESCAPES = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
const js = value => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, c => ESCAPES[c]);

const syncState = sync => js({ records: {}, answers: {}, status: null, generation: 1, ...sync, requests: [], order: [], recordWrites: [], published: [], signOuts: [], emitted: [], held: null });
const SYNC_NET = `
    window.fetch = async (url, init = {}) => {
      const sync = window.__sync, at = new URL(url), method = (init.method ?? 'GET').toUpperCase(), route = method + ' ' + at.pathname + at.search;
      sync.requests.push({ route, body: init.body ? JSON.parse(init.body) : null, auth: new Headers(init.headers).get('authorization') });
      sync.order.push(route);
      const queued = sync.answers[route];
      const answer = Array.isArray(queued) ? (queued.length > 1 ? queued.shift() : queued[0]) : queued;
      if (answer === undefined) return new Response(JSON.stringify({ error: 'not_stubbed', message: 'The test gave no answer for ' + route + '.' }), { status: 500 });
      if (answer === 'offline') throw new TypeError('Load failed');
      if (answer.hold) { sync.held = route; await new Promise(resolve => { sync.release = resolve; }); sync.held = null; }
      return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
    };
    window.__sockets = [];
    window.WebSocket = class extends EventTarget {
      constructor(url, protocols) {
        super();
        Object.assign(this, { url, protocols, readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null });
        window.__sockets.push(this);
        setTimeout(() => { this.readyState = 1; this.tell(new Event('open')); });
      }
      tell(event) { this.dispatchEvent(event); this['on' + event.type]?.(event); }
      send() {}
      close(code = 1000) { if (this.readyState > 1) return; this.readyState = 3; this.tell(new CloseEvent('close', { code })); }
    };
    window.__notice = seq => { for (const socket of window.__sockets) if (socket.readyState === 1) socket.tell(new MessageEvent('message', { data: JSON.stringify({ seq }) })); };`;

/** Opens the app on a folder. `folder` null means none is chosen yet; `inbox` is the text of its Inbox.md ('' for no file), `tasks` that of its Tasks.md and `trash` that of its Trash.md;
    `tasksReadError` and `inboxWriteError` fail only the read of Tasks.md and the save of Inbox.md;
    `pick` is the folder the open panel will return; `folderError`, `readError` and `writeError` make finding the folder, reading the file or saving it fail with that message;
    `cliFolder` is the folder the `plaintask` command uses;
    `gone` true means the folder itself no longer exists, which read_inbox answers with null;
    `width` and `height` are the window's size;
    `beside` names the other files in the folder and `ignore` is the text of its .plaintask/ignore;
    `sync` holds the Pro sync `records` by name, the `status` file's text and the stub server's `answers` by route. */
function openApp(t, { width = 880, height = 620, folder = '/Users/test/Tasks', inbox = '', tasks = '', trash = '', pick = null, cliFolder = null, folderError = null, readError = null, writeError = null, tasksReadError = null, inboxWriteError = null, gone = false, beside = [], ignore = '', sync = {} } = {}) {
  const standIn = `window.__disk = ${js({ folder, inbox, tasks, trash, pick, cliFolder, chooseStarts: [], folderError, readError, writeError, tasksReadError, inboxWriteError, gone, beside, ignore, writes: [], taskWrites: [], trashWrites: [], syncWrites: [], calls: [], dock: null, menus: [] })};
    window.__sync = ${syncState(sync)};${SYNC_NET}
    const SYNCED = { 'Inbox.md': 'inbox', 'Tasks.md': 'tasks', 'Trash.md': 'trash' };
    // A toast closes 5 s after it shows (toast() in packages/design-system/components/bundle.js). In the whole pnpm test
    // a test's own waits can pass 5 s before it clicks Undo or counts toasts, so here a 5 s timer never fires and every toast stays up.
    const TOAST_LIFETIME = 5000, setTimer = window.setTimeout;
    window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args);
    const callbacks = new Map(), listeners = new Map(); let nextId = 1;
    /** What the Rust layer sends the window, such as "update-available". */
    window.__emit = (event, payload) => { for (const id of listeners.get(event) ?? []) callbacks.get(id)({ event, id, payload }); };
    window.__TAURI_INTERNALS__ = { transformCallback: cb => { const id = nextId++; callbacks.set(id, cb); return id; }, invoke: async (command, args) => {
      const disk = window.__disk;
      disk.calls.push(command);
      if (command === 'plugin:event|listen') { listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]); return args.handler; }
      if (command === 'check_for_updates' || command === 'restart_for_update') return null;
      if (command === 'folder') { if (disk.folderError) throw disk.folderError; return disk.folder; }
      if (command === 'cli_folder') return disk.cliFolder;
      if (command === 'choose_folder') { disk.chooseStarts.push(args.start ?? null); if (disk.pick) { disk.folder = disk.pick; disk.gone = false; } return disk.pick; }
      if (command === 'read_inbox') { if (disk.readError) throw disk.readError; return disk.gone ? null : disk.inbox; }
      if (command === 'write_inbox') { if (disk.writeError || disk.inboxWriteError) throw disk.writeError || disk.inboxWriteError; disk.inbox = args.text; disk.writes.push(args.text); return null; }
      if (command === 'read_tasks') { if (disk.readError || disk.tasksReadError) throw disk.readError || disk.tasksReadError; return disk.gone ? null : disk.tasks; }
      if (command === 'write_tasks') { if (disk.writeError) throw disk.writeError; disk.tasks = args.text; disk.taskWrites.push(args.text); return null; }
      if (command === 'read_trash') { if (disk.readError) throw disk.readError; return disk.gone ? null : disk.trash; }
      if (command === 'write_trash') { if (disk.writeError) throw disk.writeError; disk.trash = args.text; disk.trashWrites.push(args.text); return null; }
      if (command === 'remove_inbox') { disk.inbox = ''; return null; }
      if (command === 'remove_tasks') { disk.tasks = ''; return null; }
      if (command === 'remove_trash') { disk.trash = ''; return null; }
      if (command === 'read_root') return disk.gone ? null : { names: ['Inbox.md', 'Tasks.md', 'Trash.md'].filter(name => disk[SYNCED[name]] !== '').concat(disk.beside), ignore: disk.ignore };
      if (command === 'set_badge') { disk.dock = args.count; return null; }
      if (command === 'task_menu') { disk.menus.push(args.choices); return null; }
      if (command === 'acquire_write_lock' || command === 'release_write_lock') return null;
      if (command === 'ready' || command === 'first_frame') return null;
      if (command === 'sync_scan') return disk.gone ? null : Object.entries(SYNCED).filter(([, key]) => disk[key] !== '').map(([path, key]) => ({ path, size: new TextEncoder().encode(disk[key]).length, modified: 0 }));
      if (command === 'sync_read') return SYNCED[args.path] && disk[SYNCED[args.path]] !== '' ? disk[SYNCED[args.path]] : null;
      if (command === 'sync_write') { if (!SYNCED[args.path]) throw 'The test folder holds only Inbox.md, Tasks.md and Trash.md: ' + args.path; disk[SYNCED[args.path]] = args.text; disk.syncWrites.push(args.path); return null; }
      if (command === 'sync_remove') { if (SYNCED[args.path]) disk[SYNCED[args.path]] = ''; disk.syncWrites.push(args.path); return null; }
      const sync = window.__sync;
      if (command === 'plugin:event|emit' || command === 'plugin:event|emit_to') { sync.emitted.push(args.event); sync.order.push('emit ' + args.event); return null; }
      if (command === 'read_sync_record') return sync.records[args.name] ?? null;
      if (command === 'write_sync_record') { sync.records[args.name] = args.text; sync.recordWrites.push(args.name); sync.order.push('write ' + args.name); return null; }
      if (command === 'read_sync_status') return sync.status;
      if (command === 'publish_sync_status') { sync.published.push(args); return null; }
      if (command === 'sync_generation') return sync.generation;
      if (command === 'sign_out_sync') { if (args.generation != null && args.generation !== sync.generation) { sync.order.push('sign_out_sync from generation ' + args.generation); return null; } sync.signOuts.push(args.reason ?? null); sync.order.push('sign_out_sync'); sync.generation += 1; sync.records = {}; return null; }
      if (command === 'device_name') return 'Ada\\'s MacBook Air';
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, SITE, width, height, { before: standIn });
}

const TEXT = selector => `document.querySelector(${js(selector)})?.innerText ?? null`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const DRAWN = 'window.__disk.calls.includes("ready")';
const click = selector => `document.querySelector(${js(selector)}).click()`;
const press = key => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${js(key)}, bubbles: true, cancelable: true }))`;
const pressCommand = (key, shiftKey = false) => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${js(key)}, metaKey: true, shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`;
/** text typed into the new-task field */
const type = text => `(() => { const field = document.querySelector('[data-composer] input'); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;
/** Return in the new-task field: the browser submits a form on Return, which a made-up key event does not */
const RETURN = 'document.querySelector("[data-composer] form").requestSubmit()';
const COMPOSER_OPEN = '(c => !c.inert && !c.classList.contains("is-leaving"))(document.querySelector("[data-composer]"))';
const FOCUS = '(e => e.tagName + (e.name ? "[" + e.name + "]" : "") + (e.closest("[data-head]") ? " in header" : ""))(document.activeElement)';
const WRITES = 'window.__disk.writes';
const DOCK = 'window.__disk.dock';
const TASK_WRITES = 'window.__disk.taskWrites';
const TRASH_WRITES = 'window.__disk.trashWrites';
/** a task line as the app writes it once ticked */
const ticked = title => '- [x] ' + title + ' done:' + TODAY;
/** the date and tag text a row shows beside its title */
const SIDES = '[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-task__title").textContent, li.querySelector(".pt-task__meta")?.innerText ?? "", li.querySelector(".pt-task__side").innerText])';
const BADGES = '["inbox", "today"].map(id => document.querySelector(`[data-badge="${id}"]`).textContent)';

test('with no folder chosen, the app asks for one and shows the Inbox once it is picked', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null, pick: '/Users/test/Tasks', inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
  assert.deepEqual(await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'), [], 'no file should be read before a folder is chosen');

  await page.evaluate(click('[data-list] .pt-btn'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'after picking a folder the list should show its Inbox');
});

test('with no folder chosen and a plaintask command that has one, the app offers that folder and opens the panel on it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null, cliFolder: '/Users/test/Tasks', pick: '/Users/test/Tasks', inbox: '- [ ] Buy milk\n' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Use the plaintask command\'s folder?');
  assert.equal(await page.evaluate(TEXT('[data-list] strong + span')), 'Press Open in the folder panel to use /Users/test/Tasks');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Use this folder');
  assert.deepEqual(await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'), [], 'no file should be read before the person picks the folder');

  await page.evaluate(click('[data-list] .pt-btn'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'after the pick the list should show the folder\'s Inbox');
  assert.deepEqual(await page.evaluate('window.__disk.chooseStarts'), ['/Users/test/Tasks'], 'the panel should open on the command\'s folder');
});

test('a cancelled offer of the command\'s folder stays, and a command with no folder leaves the plain request', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null, cliFolder: '/Users/test/Tasks' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Use the plaintask command\'s folder?', 'precondition: the app did not offer the folder');
  await page.evaluate(click('[data-list] .pt-btn'));
  assert.ok(await page.poll('window.__disk.calls.includes("choose_folder")'), 'precondition: the button did not open the folder panel');
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Use the plaintask command\'s folder?', 'a cancelled panel should leave the offer');

  const plain = await openApp(t, { folder: null });
  assert.equal(await plain.poll(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
  await plain.evaluate(click('[data-list] .pt-btn'));
  assert.ok(await plain.poll('window.__disk.calls.includes("choose_folder")'), 'precondition: the button did not open the folder panel');
  assert.deepEqual(await plain.evaluate('window.__disk.chooseStarts'), [null], 'the panel should open where macOS puts it');
});

test('picking a folder with no Inbox.md replaces the request with the empty state', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null, pick: '/Users/test/Tasks', inbox: '' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Choose a folder for your tasks', 'precondition: the app did not ask for a folder');
  await page.evaluate(click('[data-list] .pt-btn'));
  assert.equal(await page.poll(TEXT('[data-list] strong'), text => text === 'Inbox zero'), 'Inbox zero');
  assert.equal(await page.evaluate('document.querySelector("[data-list] [data-choose]")'), null, 'the Choose folder button should be gone');
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'), 'New task N');
});

test('cancelling the folder panel leaves the app asking for a folder', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null, pick: null });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(click('[data-list] .pt-btn'));
  assert.ok(await page.poll('window.__disk.calls.includes("choose_folder")'), 'precondition: the button did not open the folder panel');
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
});

test('a folder with no Inbox.md shows the empty state and nothing is written to it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '' });
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty span:last-child')), 'New tasks you capture land here first.');
  assert.equal(await page.evaluate(TEXT('.pt-view-h h2')), 'Inbox');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '', 'an empty Inbox shows no count');
  assert.ok(!(await page.evaluate(DOCK)), 'an empty Inbox puts no count on the Dock icon');
  assert.deepEqual(await page.evaluate('window.__disk.writes'), [], 'opening a folder must not create or change Inbox.md');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector("[data-list] .pt-empty__mark")).animationName'), 'none', 'the empty-state tick must hold still');
});

test('the sidebar icons and the New task button sit on the half-pixel grid, so they draw sharp on a 2x screen', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '' });
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero', 'precondition: the page did not draw');
  const off = await page.evaluate(`[...document.querySelectorAll('.pt-nav-item, .pt-nav-item .pt-icon, [data-head] .pt-btn, [data-head] .pt-btn .pt-icon, [data-head] .pt-btn .pt-kbd')]
    .flatMap(e => { const r = e.getBoundingClientRect(); return [['top', r.top], ['height', r.height], ...(e.closest('[data-head]') ? [['left', r.left], ['width', r.width]] : [])].filter(([, v]) => v * 2 % 1).map(([k, v]) => (e.className.baseVal ?? e.className) + ' ' + k + ' ' + v); })`);
  assert.deepEqual(off, []);
});

test('the list is the file\'s open tasks, in file order, and the sidebar and the Dock icon count them', { timeout: 60000 }, async t => {
  const inbox = '---\ntags:\n- [ ] a YAML item, not a task\n---\n# Inbox\n\n- [ ] Order floor tiles due:2099-11-28 #call\n  - [ ] Measure the hallway\n- [x] Call the tiler\n- [ ] <b>Paint</b> & "prime"\n';
  const page = await openApp(t, { inbox });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Order floor tiles', '<b>Paint</b> & "prime"'],
    'only open tasks at the left margin are rows; a title is the line\'s words, shown as written and never run as HTML');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.poll(DOCK, n => n !== null), 2, 'the Dock icon counts open tasks only, not ticked ones');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-check").getAttribute("aria-label")'), 'Complete: Order floor tiles');
});

test('a task typed into the file in another editor shows when the window is used again', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the first task did not show');
  await page.evaluate('window.__disk.inbox = "- [ ] Buy milk\\n- [ ] Typed in Vim\\n"; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 1), ['Buy milk', 'Typed in Vim']);
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.poll(DOCK, n => n === 2), 2, 'the Dock icon should count the task typed in another editor');
});

test('a file that stops being readable takes the count off the Dock icon', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.equal(await page.poll(DOCK, n => n !== null), 1, 'precondition: the Dock icon did not count the task');
  await page.evaluate('window.__disk.readError = "Inbox.md was moved"; window.dispatchEvent(new Event("focus"))');
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md');
  assert.equal(await page.poll(DOCK, n => n === 0), 0);
});

test('a folder that is moved away says it cannot be found, offers the folder panel and is not shown as Inbox zero', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n', pick: '/Users/test/Moved' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler'], 'precondition: the list did not show the tasks');
  await page.evaluate('window.__disk.gone = true; window.dispatchEvent(new Event("focus"))');
  assert.equal(await page.poll(TEXT('[data-list] strong'), s => s !== null), 'Your task folder cannot be found');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '', 'the sidebar should not count tasks it cannot see');
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn")'), null, 'there should be no New task button');
  await page.evaluate(press('n'));
  assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'N should not open the form');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');

  await page.evaluate(click('[data-list] .pt-btn'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler'], 'after choosing the folder again the list should show its Inbox');
});

test('a task added after the folder is gone is not saved and the app says the folder cannot be found', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the list did not show the task');
  await page.evaluate(press('n'));
  assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: N did not open the form');
  await page.evaluate('window.__disk.gone = true');
  await page.evaluate(type('Call the tiler'));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-list] strong'), s => s !== null), 'Your task folder cannot be found');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
  assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form should close');
});

test('a folder that goes away between the read and the save shows the folder notice after the failed add', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', writeError: 'Could not save /Users/test/Tasks/Inbox.md: No such file or directory (os error 2)' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the list did not show the task');
  await page.evaluate('Object.defineProperty(window.__disk, "gone", { get: () => window.__disk.calls.includes("write_inbox") })');
  await page.evaluate(press('n'));
  assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: N did not open the form');
  await page.evaluate(type('Call the tiler'));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-list] strong'), s => s !== null), 'Your task folder cannot be found');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
});

test('a file that cannot be read says why and offers another folder', { timeout: 60000 }, async t => {
  const page = await openApp(t, { readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md');
  assert.match(await page.evaluate(TEXT('[data-list] .pt-empty')), /is not UTF-8 text, so Plaintask will not change it\./);
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose another folder');
});

test('a file that was unreadable is read again when the window is used again, and its tasks come back', { timeout: 60000 }, async t => {
  const page = await openApp(t, { readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.', inbox: '- [ ] Buy milk\n' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md', 'precondition: the read error did not show');
  await page.evaluate('window.__disk.readError = null; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'), 'New task N', 'the header should offer New task again');
});

test('a file that stays unreadable is read again on focus, and the same message stays put with the keyboard on its button', { timeout: 60000 }, async t => {
  const page = await openApp(t, { readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md', 'precondition: the read error did not show');
  await page.evaluate('window.__shown = document.querySelector("[data-list] .pt-empty"); document.querySelector("[data-list] .pt-btn").focus()');
  const reads = 'window.__disk.calls.filter(c => c === "read_inbox").length';
  const before = await page.evaluate(reads);
  await page.evaluate('window.dispatchEvent(new Event("focus"))');
  assert.ok(await page.poll(reads, n => n > before), 'focus should read the file again');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-empty") === window.__shown'), true, 'the same message should not be drawn again');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose another folder');
  assert.equal(await page.evaluate('document.activeElement === document.querySelector("[data-list] .pt-btn")'), true, 'the keyboard should stay on the button');

  await page.evaluate('window.__disk.readError = "/Users/test/Tasks/Inbox.md: Permission denied"; window.dispatchEvent(new Event("focus"))');
  assert.match(await page.poll(TEXT('[data-list] .pt-empty'), s => /Permission denied/.test(s ?? '')), /Permission denied/, 'a different reason should replace the message');
});

test('with no folder chosen, the window regaining focus reads no file', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Choose a folder for your tasks', 'precondition: the app did not ask for a folder');
  await page.evaluate('window.dispatchEvent(new Event("focus"))');
  await page.evaluate('new Promise(r => setTimeout(r, 200))');
  assert.deepEqual(await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'), []);
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
});

test('a folder choice that cannot be recalled says why and offers the folder panel', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folderError: 'Could not read the folder choice in /Users/test/Library: Permission denied' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open your task folder');
  assert.match(await page.evaluate(TEXT('[data-list] .pt-empty')), /Could not read the folder choice in \/Users\/test\/Library: Permission denied/);
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
  assert.ok(await page.poll(DRAWN), 'the window should still be asked for, so the message can be seen');
});

test('N opens the new-task form, Return adds the task as the last line of the file and the last row', { timeout: 60000 }, async t => {
  const inbox = '# Inbox\n\n- [ ] Buy milk\n- [x] Done already\n';
  const page = await openApp(t, { inbox });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the first task did not show');
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'), 'New task N', 'the header\'s button should name the action and its key');
  assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form starts closed and out of the Tab order');

  await page.evaluate(press('n'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'N should open the form');
  assert.equal(await page.evaluate(FOCUS), 'INPUT[title]', 'the task field should have the keyboard');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").placeholder'), 'e.g. Call the tiler');

  await page.evaluate(type('  Order floor tiles  '));
  await page.evaluate(RETURN);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 1), ['Buy milk', 'Order floor tiles']);
  assert.deepEqual(await page.evaluate(WRITES), [inbox + '- [ ] Order floor tiles\n'], 'the file should gain one line and keep every other byte');
  assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form should close after adding');
  assert.equal(await page.evaluate(FOCUS), 'BUTTON in header', 'the keyboard should return to the New task button');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.evaluate(DOCK), 2, 'the Dock icon should count the added task');
  assert.equal(await page.evaluate('document.querySelector("[data-list] li:last-child .pt-task").classList.contains("is-entering")'), true, 'the new row should play the enter animation');
});

test('the first task added to an empty Inbox replaces the empty state and creates the file', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '' });
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero', 'precondition: the empty state did not show');
  await page.evaluate(click('[data-head] .pt-btn'));
  await page.evaluate(type('Buy milk'));
  await page.evaluate(RETURN);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-empty")'), null, 'the empty state should be gone');
  assert.deepEqual(await page.evaluate(WRITES), ['- [ ] Buy milk\n']);
});

test('a file whose first line is --- with no closing --- shows its tasks, and a task added to it shows with no toast', { timeout: 60000 }, async t => {
  const inbox = '---\n- [ ] Buy milk\n- [ ] Call the tiler\n';
  const page = await openApp(t, { inbox });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler'], 'a --- that never closes is a rule, so the tasks below it are rows');
  await page.evaluate(press('n'));
  await page.evaluate(type('New one'));
  await page.evaluate(RETURN);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 2), ['Buy milk', 'Call the tiler', 'New one']);
  assert.deepEqual(await page.evaluate(WRITES), [inbox + '- [ ] New one\n']);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.textContent)'), [], 'adding a task that shows needs no toast');
});

test('a task added with the title of a task already listed plays the enter animation on the new row only', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk', 'Call the tiler'], 'precondition: the tasks did not show');
  await page.evaluate(press('n'));
  await page.evaluate(type('Buy milk'));
  await page.evaluate(RETURN);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 2), ['Buy milk', 'Call the tiler', 'Buy milk']);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-list] .pt-task")].map(e => e.classList.contains("is-entering"))'), [false, false, true]);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.textContent)'), []);
});

test('Return with no title keeps the form open, says what to do and writes nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(press('n'));
  await page.evaluate(type('   '));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'), 'true');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] form").classList.contains("is-shaking")'), true, 'the form should shake');
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.equal(await page.evaluate(FOCUS), 'INPUT[title]');
  assert.deepEqual(await page.evaluate(WRITES), []);

  await page.evaluate(type('B'));
  assert.equal(await page.evaluate(TEXT('[data-composer] .pt-error')), '', 'typing should clear the message');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'), null);
});

test('Escape and Cancel close the form without adding, and N typed in the field is a letter', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(press('N'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
  await page.evaluate(type('Not yet'));
  assert.equal(await page.evaluate(press('n')), true, 'N pressed in the field should be left to the field (not cancelled)');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), 'Not yet', 'the half-typed title should still be there');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(COMPOSER_OPEN, open => !open), false, 'Escape should close the form');
  assert.equal(await page.evaluate(FOCUS), 'BUTTON in header');

  await page.evaluate(press('n'));
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), '', 'the form should open empty the next time');
  await page.evaluate(click('[data-composer] .pt-btn--ghost'));
  assert.equal(await page.poll(COMPOSER_OPEN, open => !open), false, 'Cancel should close the form');
  assert.deepEqual(await page.evaluate(WRITES), []);
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
});

test('adding a task keeps what another editor wrote to the file since the app last read it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the first task did not show');
  await page.evaluate('window.__disk.inbox = "# Shopping\\r\\n- [ ] Buy milk\\r\\n- [ ] Typed in Vim\\r\\n"');
  await page.evaluate(press('n'));
  await page.evaluate(type('Added in the app'));
  await page.evaluate(RETURN);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 2), ['Buy milk', 'Typed in Vim', 'Added in the app']);
  assert.deepEqual(await page.evaluate(WRITES), ['# Shopping\r\n- [ ] Buy milk\r\n- [ ] Typed in Vim\r\n- [ ] Added in the app\r\n']);
});

test('a task that cannot be saved is not shown as added, and a toast says why', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', writeError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the first task did not show');
  await page.evaluate(press('n'));
  await page.evaluate(type('Order floor tiles'));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast')), 'Could not save /Users/test/Tasks/Inbox.md: Permission denied');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  assert.equal(await page.evaluate(COMPOSER_OPEN), true, 'the form should stay open with the title, so nothing typed is lost');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), 'Order floor tiles');
});

const tick = n => `document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-check")[${n}].click()`;
const STAYING = '[...document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-task__title")].map(e => e.textContent)';
const TOAST = '[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.querySelector("span").textContent)';
const STAYING_TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving)")].map(e => e.querySelector("span").textContent)';
const FOCUSED_ROW = 'document.activeElement.closest("[data-list] li")?.querySelector(".pt-task__title").textContent ?? null';
const THREE = '# Inbox\r\n\r\n- [ ] Buy milk\r\n- [ ] Call mum\r\n  - [ ] a checklist item the app leaves alone\r\n- [ ] Water plants\r\n';

test('ticking a task changes one character of the file at once, celebrates, folds the row away and offers Undo', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants'], 'precondition: the three tasks did not show');

  await page.evaluate(tick(1));
  assert.deepEqual(await page.poll(WRITES, w => w.length > 0), [THREE.replace('- [ ] Call mum', ticked('Call mum'))], 'the file should be saved before the row has folded away, with only the mark and the done date changed');
  assert.deepEqual(await page.evaluate('(row => [row.classList.contains("is-done"), row.querySelector(".pt-check").getAttribute("aria-checked"), row.querySelector(".pt-check").classList.contains("is-celebrating")])(document.querySelectorAll("[data-list] .pt-task")[1])'),
    [true, 'true', true], 'the row should be struck through, its checkbox ticked and celebrating, while it is still on screen');
  assert.deepEqual(await page.evaluate(TOAST), ['Completed']);
  assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Undo');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2', 'the count should drop at once');
  assert.equal(await page.evaluate(DOCK), 2, 'the Dock icon count should drop at once');

  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Water plants'], 'the ticked row should fold away and leave the list');
});

test('Undo puts the task back in its place and restores the file exactly', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(tick(1));
  assert.equal((await page.poll(WRITES, w => w.length === 1)).length, 1, 'precondition: the tick was not saved');

  await page.evaluate(click('[data-toasts] .pt-toast button'));
  assert.deepEqual(await page.poll(STAYING, rows => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants'], 'the task should be back between its neighbours');
  assert.equal(await page.evaluate('window.__disk.inbox'), THREE, 'after Undo the file should be byte for byte what it was');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
  assert.equal(await page.evaluate(DOCK), 3, 'Undo should put the Dock icon count back');
  await new Promise(r => setTimeout(r, 1300));   // longer than the hold and the fold: the cancelled fold must not take the row away after all
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants'], 'the restored row should still be there once the cancelled fold would have finished');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[1].getAttribute("aria-checked")'), 'false');
});

test('a double-click on Undo puts the task back once, and the second click does nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(tick(0));
  assert.equal((await page.poll(WRITES, w => w.length === 1)).length, 1, 'precondition: the tick was not saved');

  await page.evaluate('(b => { b.click(); b.click(); })(document.querySelector("[data-toasts] .pt-toast button"))');
  assert.deepEqual(await page.poll(STAYING, rows => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants'], 'the task should be back');
  await new Promise(r => setTimeout(r, 500));   // longer than the toast's exit: a second Undo would have saved by now
  assert.equal(await page.evaluate('window.__disk.writes.length'), 2, 'the second click should not save again');
  assert.equal(await page.evaluate('window.__disk.inbox'), THREE, 'the task should stay open in the file');
  assert.deepEqual(await page.evaluate(STAYING), ['Buy milk', 'Call mum', 'Water plants'], 'the task should stay on screen');
});

test('a long title with no space wraps inside its row, and its toast fits the window with Undo on screen', { timeout: 60000 }, async t => {
  const long = 'Read https://files.example.com/download/' + 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'.repeat(4);
  const page = await openApp(t, { inbox: '- [ ] ' + long + '\n- [ ] Call the tiler\n' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 2)).length, 2, 'precondition: the two tasks did not show');
  const [title, row] = await page.evaluate('["[data-list] .pt-task__title", "[data-list] .pt-task"].map(s => document.querySelector(s).getBoundingClientRect().right)');
  assert.ok(title <= row, `the title should end inside its row: title right ${title}, row right ${row}`);

  await page.evaluate(tick(0));
  const box = await page.poll('(t => t && [t.getBoundingClientRect().left, t.querySelector("button").getBoundingClientRect().right])(document.querySelector("[data-toasts] .pt-toast"))');
  assert.ok(box[0] >= 0 && box[1] <= 880, `the toast and its Undo button should be inside the 880 px window: left ${box[0]}, Undo right ${box[1]}`);
});

test('ticking the last open task shows the empty state', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [x] Done before\n- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the task did not show');
  await page.evaluate(tick(0));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero');
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [x] Done before\n' + ticked('Buy milk') + '\n');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '');
  assert.equal(await page.evaluate(DOCK), 0, 'no open tasks takes the count off the Dock icon');
});

test('j, k and the arrow keys move between rows, Space ticks, and the keyboard lands on the next row', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');

  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'j with no row focused should go to the first row');
  await page.evaluate(press('ArrowDown'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants', 'j on the last row should stay there');
  await page.evaluate(press('k'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum');
  await page.evaluate(press('ArrowUp'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk');

  await page.evaluate('document.activeElement.click()');   // what Space does on a focused button
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Call mum', 'Water plants'], 'precondition: the ticked row did not leave');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'after the row folds away the keyboard should be on the row that took its place');

  await page.evaluate(press('j'));
  await page.evaluate('document.activeElement.click()');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call mum'], 'precondition: the second ticked row did not leave');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'with no row below, the keyboard should move to the row above');
});

test('a mouse tick lands the keyboard on the next row even where a click does not focus a button, as in WebKit', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(`document.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }, true)`);

  const box = await page.evaluate(`(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])([...document.querySelectorAll("[data-list] li")].find(li => li.querySelector(".pt-task__title").textContent === 'Buy milk').querySelector(".pt-check").getBoundingClientRect())`);
  await page.mouse.click(box[0], box[1]);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Call mum', 'Water plants'], 'precondition: the ticked row did not leave');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'after a mouse tick the keyboard should be on the row that took its place');
});

test('a click on a task selects its row in the Inbox and in Today, without ticking it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE, tasks: '- [ ] Pay rent when:' + TODAY + '\n' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  const titleCentre = title => page.evaluate(`(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])([...document.querySelectorAll("[data-list] .pt-task__title")].find(e => e.textContent === ${js(title)}).getBoundingClientRect())`);

  const milk = await titleCentre('Buy milk');
  await page.mouse.click(milk[0], milk[1]);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'a click on an Inbox title should give its row the keyboard');

  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Pay rent'), ['Pay rent'], 'precondition: Command-2 did not show Today');
  const rent = await titleCentre('Pay rent');
  await page.mouse.click(rent[0], rent[1]);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay rent', 'a click on a Today title should give its row the keyboard');

  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)], [[], []], 'a click on a title should not tick the task or write anything');
});

test('each list keeps its selected task while another list is shown', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE, tasks: '- [ ] Pay rent when:' + TODAY + '\n' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'precondition: j, j should select the second Inbox row');

  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Pay rent'), ['Pay rent'], 'precondition: Command-2 did not show Today');
  assert.equal(await page.evaluate(FOCUSED_ROW), null, 'a list with no selected task yet should show no selection');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay rent', 'precondition: j should select the Today row');

  await page.evaluate(pressCommand('1'));
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: Command-1 did not show the Inbox');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'back in the Inbox, the task selected there should be selected again');

  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Pay rent'), ['Pay rent'], 'precondition: Command-2 did not show Today again');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay rent', 'back in Today, the task selected there should be selected again');
});

const FIELD_FOCUSED = 'document.activeElement === document.querySelector("[data-composer] input")';

test('N pressed while a ticked row folds away keeps the keyboard in the new-task field', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');

  await page.evaluate(press('j'));
  await page.evaluate('document.activeElement.click()');   // what Space does on a focused button
  // N during the fold, which starts 620 ms after the tick and runs 380 ms: the fold notes then that the row had the keyboard
  assert.equal(await page.poll('document.querySelector("[data-list] li.is-leaving") !== null'), true, 'precondition: the ticked row did not start to fold');
  await page.evaluate(press('n'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
  assert.equal(await page.evaluate(FIELD_FOCUSED), true, 'precondition: the task field did not get the keyboard');

  // the fold drops the row and moves the keyboard in the same callback
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Call mum', 'Water plants'], 'precondition: the ticked row did not leave');
  assert.equal(await page.evaluate(FIELD_FOCUSED), true, 'the fold should not take the keyboard from the task field');
});

test('two tasks ticked one straight after the other are both saved, and a second click on a ticked row does nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate('(checks => { checks[0].click(); checks[0].click(); checks[2].click(); })(document.querySelectorAll("[data-list] .pt-check"))');
  assert.deepEqual(await page.evaluate(TOAST), ['Completed', 'Completed']);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call mum']);
  assert.equal(await page.evaluate('window.__disk.inbox'), THREE.replace('- [ ] Buy milk', ticked('Buy milk')).replace('- [ ] Water plants', ticked('Water plants')));
  assert.equal(await page.evaluate('window.__disk.writes.length'), 2, 'the second click on the first row should not save again');
});

test('three tasks ticked in a row each keep their Undo, and the first can still be undone', { timeout: 60000 }, async t => {
  const FOUR = '- [ ] Buy milk\n- [ ] Call mum\n- [ ] Water plants\n- [ ] Rake leaves\n';
  const page = await openApp(t, { inbox: FOUR });
  assert.equal((await page.poll(ROWS, rows => rows.length === 4)).length, 4, 'precondition: the four tasks did not show');
  await page.evaluate('(checks => { checks[0].click(); checks[1].click(); checks[2].click(); })(document.querySelectorAll("[data-list] .pt-check"))');
  assert.deepEqual(await page.evaluate(TOAST), ['Completed', 'Completed', 'Completed'], 'a third tick should not take the first Undo away');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Rake leaves'], 'precondition: the ticked rows did not fold away');

  await page.evaluate(click('[data-toasts] .pt-toast button'));
  assert.deepEqual(await page.poll(STAYING, rows => rows.length === 2), ['Buy milk', 'Rake leaves'], 'Undo on the first toast should bring back the first task');
  assert.equal(await page.evaluate('window.__disk.inbox'), FOUR.replace('- [ ] Call mum', ticked('Call mum')).replace('- [ ] Water plants', ticked('Water plants')));
});

test('a stack of toasts taller than the window stays inside it, and the oldest Undo can be scrolled to and clicked', { timeout: 60000 }, async t => {
  const MANY = Array.from({ length: 15 }, (_, i) => '- [ ] Task ' + (i + 1) + '\n').join('');
  const page = await openApp(t, { inbox: MANY });
  assert.equal((await page.poll(ROWS, rows => rows.length === 15)).length, 15, 'precondition: the fifteen tasks did not show');
  await page.evaluate('(checks => { for (let i = 0; i < 14; i++) checks[i].click(); })(document.querySelectorAll("[data-list] .pt-check"))');
  assert.equal((await page.evaluate(TOAST)).length, 14, 'precondition: fourteen ticks should leave fourteen toasts');
  assert.deepEqual(await page.evaluate('(h => [h.scrollHeight > h.clientHeight, h.getBoundingClientRect().top >= 0, h.getBoundingClientRect().bottom <= innerHeight])(document.querySelector("[data-toasts]"))'),
    [true, true, true], 'the stack should scroll inside the window, not run off its top');
  assert.ok(await page.evaluate('(h => h.lastElementChild.getBoundingClientRect().bottom <= h.getBoundingClientRect().bottom + 1)(document.querySelector("[data-toasts]"))'), 'the newest toast should be in view');

  const reachable = '(b => { b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; })(document.querySelector("[data-toasts] .pt-toast button"))';
  assert.ok(await page.evaluate(reachable), 'the oldest toast\'s Undo should be on screen and under the pointer once scrolled to');
  await page.evaluate(click('[data-toasts] .pt-toast button'));
  assert.ok((await page.poll(STAYING, rows => rows.includes('Task 1'))).includes('Task 1'), 'Undo on the oldest toast should bring back the first task');
});

test('the mouse wheel scrolls a tall toast stack, and the oldest Undo can then be clicked where it is drawn', { timeout: 60000 }, async t => {
  const MANY = Array.from({ length: 15 }, (_, i) => '- [ ] Task ' + (i + 1) + '\n').join('');
  const page = await openApp(t, { inbox: MANY });
  assert.equal((await page.poll(ROWS, rows => rows.length === 15)).length, 15, 'precondition: the fifteen tasks did not show');
  await page.evaluate('(checks => { for (let i = 0; i < 14; i++) checks[i].click(); })(document.querySelectorAll("[data-list] .pt-check"))');
  assert.ok(await page.poll('(h => h.scrollHeight > h.clientHeight && h.scrollTop > 0)(document.querySelector("[data-toasts]"))'), 'precondition: the stack should overflow and show its newest toast');
  assert.equal((await page.poll(ROWS, rows => rows.length === 1)).length, 1, 'precondition: the ticked rows did not fold away');

  assert.equal(await page.evaluate('(c => { const r = c.getBoundingClientRect(); return c.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })(document.querySelector("[data-list] li:not([data-leaving]) .pt-check"))'), true,
    'the checkbox of the row left beside the stack should still be under the pointer');

  // the wheel turned over the gap between two toasts, where nothing but the host is drawn
  const gap = await page.evaluate('(ts => { const a = ts[ts.length - 2].getBoundingClientRect(), b = ts[ts.length - 1].getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round((a.bottom + b.top) / 2)]; })(document.querySelectorAll("[data-toasts] .pt-toast"))');
  await page.mouse.wheel(gap[0], gap[1], -2000);
  assert.deepEqual(await page.poll('(h => [h.scrollTop, h.children.length])(document.querySelector("[data-toasts]"))', ([top]) => top === 0), [0, 14],
    'the wheel should scroll the stack to its oldest toast while all fourteen are still up');

  const undo = await page.evaluate('(r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])(document.querySelector("[data-toasts] .pt-toast button").getBoundingClientRect())');
  await page.mouse.click(undo[0], undo[1]);
  assert.ok((await page.poll(STAYING, rows => rows.includes('Task 1'))).includes('Task 1'), 'a click on the oldest Undo should bring back the first task');
});

test('a tall toast stack with a long title stays inside the window, with every Undo inside it', { timeout: 60000 }, async t => {
  const long = 'Read https://files.example.com/download/' + 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'.repeat(4);
  const MANY = '- [ ] ' + long + '\n' + Array.from({ length: 14 }, (_, i) => '- [ ] Task ' + (i + 2) + '\n').join('');
  const page = await openApp(t, { inbox: MANY });
  assert.equal((await page.poll(ROWS, rows => rows.length === 15)).length, 15, 'precondition: the fifteen tasks did not show');
  await page.evaluate('(checks => { for (let i = 0; i < 14; i++) checks[i].click(); })(document.querySelectorAll("[data-list] .pt-check"))');
  assert.ok(await page.poll('(h => h.classList.contains("is-scrolling"))(document.querySelector("[data-toasts]"))'), 'precondition: the stack should overflow');
  const edges = await page.evaluate('(h => [h.getBoundingClientRect().left, h.getBoundingClientRect().right, ...[...h.querySelectorAll(".pt-toast button")].map(b => b.getBoundingClientRect().right)])(document.querySelector("[data-toasts]"))');
  assert.ok(edges.every(x => x >= 0 && x <= 880), `the stack and every Undo should be inside the 880 px window: ${edges.join(', ')}`);
});

test('with one toast up, a click on the list beside it still reaches the list', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(tick(0));
  assert.equal((await page.poll(TOAST, toasts => toasts.length === 1)).length, 1, 'precondition: the tick showed no toast');
  assert.equal(await page.poll('(h => { const r = h.getBoundingClientRect(); return document.elementFromPoint(r.x + 10, r.y + r.height / 2) === h; })(document.querySelector("[data-toasts]"))', hit => !hit), false,
    'the host beside a single toast should let the pointer through to the list');
});

test('ticking a task another editor has deleted says so and shows the file as it is', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate('window.__disk.inbox = "- [ ] Buy milk\\n- [ ] Something new\\n"');
  await page.evaluate(tick(1));
  assert.deepEqual(await page.poll(STAYING, rows => rows.includes('Something new')), ['Buy milk', 'Something new'], 'the list should be redrawn from the file');
  assert.ok((await page.evaluate(TOAST)).includes('"Call mum" is no longer in the file.'), 'a toast should say the task is gone');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
});

test('ticking a task in a file another editor has changed shows the file\'s other changes too', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate('window.__disk.inbox = "- [ ] Buy milk\\n- [ ] Something new\\n- [ ] Water plants\\n"');
  await page.evaluate(tick(0));
  // Both lists are read in one step, so no time passes between them in which the ticked row could finish folding.
  const drawn = await page.poll(`({ staying: ${STAYING}, all: ${ROWS} })`, lists => lists.staying.includes('Something new'));
  assert.deepEqual(drawn.staying, ['Something new', 'Water plants'], 'the list should show the task added elsewhere and not the one deleted elsewhere');
  assert.ok(drawn.all.includes('Buy milk'), 'the ticked row should still be folding away, not taken off early');
  assert.equal(await page.evaluate('window.__disk.inbox'), ticked('Buy milk') + '\n- [ ] Something new\n- [ ] Water plants\n');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.evaluate(DOCK), 2);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Something new', 'Water plants'], 'the ticked row should fold away');
});

test('a tick that cannot be saved says why and puts the row back unticked', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE, writeError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(tick(0));
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length === 1 && toasts[0] !== 'Completed'), ['Could not save /Users/test/Tasks/Inbox.md: Permission denied'], 'the toast that said the tick worked should go, with its Undo');
  assert.deepEqual(await page.evaluate(STAYING), ['Buy milk', 'Call mum', 'Water plants']);
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-check").getAttribute("aria-checked")'), 'false');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
});

const RENAME = '[data-list] input.app__rename';
const renameTo = text => `(() => { const field = document.querySelector(${js(RENAME)}); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;
const doubleClick = selector => `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`;
const EDITING = `document.querySelector(${js(RENAME)}) !== null`;

test('Return on a focused row edits its title in place, and Return again saves only the title', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'precondition: the second row does not have the keyboard');

  assert.equal(await page.evaluate(press('Enter')), false, 'Return on a row should be taken by the app, so it does not press the checkbox and tick the task');
  assert.equal(await page.poll(EDITING), true, 'Return should open a field for the title');
  assert.deepEqual(await page.evaluate(`(f => [f.value, f.selectionStart, f.selectionEnd, document.activeElement === f, f.getAttribute('aria-label')])(document.querySelector(${js(RENAME)}))`),
    ['Call mum', 0, 8, true, 'Rename: Call mum'], 'the field should hold the title, all selected, with the keyboard in it');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelectorAll("[data-list] .pt-task__title")[1]).display'), 'none', 'the field replaces the title while it is open');

  await page.evaluate(renameTo('  Call mum about Sunday  '));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[1] !== 'Call mum'), ['Buy milk', 'Call mum about Sunday', 'Water plants']);
  assert.deepEqual(await page.evaluate(WRITES), [THREE.replace('- [ ] Call mum', '- [ ] Call mum about Sunday')], 'only the title should change in the file');
  assert.equal(await page.evaluate(EDITING), false, 'the field should close');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum about Sunday', 'the keyboard should be back on the renamed row');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[1].getAttribute("aria-label")'), 'Complete: Call mum about Sunday');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
  assert.deepEqual(await page.evaluate(TOAST), [], 'a rename leaves the task in view, so there is no toast');
});

/** A click with an explicit click count. Detail 2 is the second click of a double-click, and this sends no dblclick:
    WebKit drops that event where the page sets user-select: none. */
const clickCount = (selector, detail) => `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: ${detail} }))`;

test('a double-click on a task row opens its edit view, and a single click only selects the row', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');

  const body = '[data-list] li:nth-child(2) .pt-task__body';
  await page.evaluate(clickCount(body, 1));
  assert.equal(await page.evaluate(EDITING), false, 'one click on a row should not open the edit view');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'one click should select the row');

  await page.evaluate(doubleClick(body));
  assert.equal(await page.poll(EDITING), true, 'a double-click on the row, not only its title, should open the edit view');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Call mum');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, editing => !editing), false, 'precondition: Escape did not close the field');

  await page.evaluate(clickCount('[data-list] li:nth-child(3) .pt-task', 2));
  assert.equal(await page.poll(EDITING), true, 'the second click of a double-click should open the edit view when dblclick does not fire');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Water plants');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, editing => !editing), false, 'precondition: Escape did not close the field');

  await page.evaluate(doubleClick('[data-list] .pt-check'));
  await page.evaluate(clickCount('[data-list] .pt-check', 2));
  assert.equal(await page.evaluate(EDITING), false, 'a double-click on the checkbox should tick the task and not open the edit view');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-check").getAttribute("aria-checked")'), 'true');
});

test('a double-click on a title edits it, and Escape leaves the task as it was', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(3) .pt-task__title'));
  assert.equal(await page.poll(EDITING), true, 'a double-click on the title should open the field');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Water plants');

  await page.evaluate(renameTo('Something else entirely'));
  assert.equal(await page.evaluate(press('j')), true, 'j typed in the field is a letter, not a move to the next row');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, editing => !editing), false, 'Escape should close the field');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants', 'the keyboard should be back on the row');
});

const CARD = '[data-list] .app__card';
const CHIPS = `[...document.querySelectorAll(${js(CARD + ' .pt-chip__open')})].map(chip => chip.getAttribute('aria-label'))`;
const TOOLS = `[...document.querySelectorAll(${js(CARD + ' .app__card-tool')})].map(tool => tool.getAttribute('aria-label'))`;
const PICKER_OPEN = '!document.querySelector(".app__picker").hidden';
/** Clicks Confirm when a save is asking before it replaces a field. A save that does not ask leaves this as a no-op. */
const ACCEPT_OVERWRITE = '(() => { const ask = document.querySelector("[data-overwrite]"); if (ask && ask.open) ask.querySelector(".pt-btn--primary").click(); })()';
/** Clicks a day in the open picker, a month on when the day is in the next one, and confirms when that day replaces one. */
const pickDay = date => `(() => { const picker = document.querySelector(".app__picker"), day = () => picker.querySelector(".pt-daypicker__grid [data-pick='${date}']");
  if (!day()) picker.querySelector("[data-month-step='1']").click(); day().click(); ${ACCEPT_OVERWRITE}; })()`;

test('a double-click opens the task\'s card: a chip for each field it has, an icon for each it has not, and Escape closes it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Paint the fence due:${TOMORROW} repeat:2w\n- [ ] Rake the leaves\n` });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Paint the fence', 'Rake the leaves'], 'precondition: the two tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) !== null`), true, 'a double-click should open the card');
  assert.equal(await page.evaluate(`document.activeElement === document.querySelector(${js(RENAME)})`), true, 'the title field should have the keyboard');
  assert.deepEqual(await page.evaluate(CHIPS), ['Due soon · Tomorrow', 'Repeat: Every 2 weeks'], 'the due day reads as the row does');
  assert.deepEqual(await page.evaluate(TOOLS), ['When', 'Move to Trash'], 'a field the task has not is an icon, and Move to Trash comes last');
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll(${js(CARD + ' .pt-chip__clear')})].map(x => x.getAttribute('aria-label'))`), ['Remove due day', 'Stop repeating']);
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector("[data-list] li:nth-child(1) .pt-task__side")).display'), 'none', 'the card\'s chips take the place of the row\'s dates');

  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) === null`), true, 'Escape should close the card');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-task.is-card")'), null);
  assert.deepEqual(await page.evaluate(TASK_WRITES), [], 'nothing should be written');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Paint the fence', 'the keyboard should be back on the row');
});

/** Where the card's shell and the rows around it are, in the same turn as the open or close: before the motion's next frame. */
const CARD_MOTION = `(() => {
  const shell = document.querySelector('.app__card-shell');
  const field = document.querySelector(${js(RENAME)});
  const rows = [...document.querySelectorAll('[data-list] li[data-row]')].map(li => li.style.transform);
  const delays = [...document.querySelectorAll('.app__card-rise')].map(el => parseFloat(getComputedStyle(el).animationDelay));
  return { shell: shell && shell.style.transform, rows, delays, focused: document.activeElement === field,
    selected: !!(field && field.selectionStart === 0 && field.selectionEnd === field.value.length),
    open: !!document.querySelector('.pt-task.is-card'), closing: !!document.querySelector('.pt-task.is-card-closing'),
    field: !!field };
})()`;
const motionMs = delays => delays.map(n => n > 1 ? Math.round(n) : Math.round(n * 1000));

test('the card grows out of its row and closes back into it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');

  const middle = await page.evaluate(`(() => { ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}; return ${CARD_MOTION}; })()`);
  assert.equal(middle.open, true, 'the middle row should open its card in the same turn');
  assert.equal(middle.focused, true, 'the title field should have the keyboard');
  assert.equal(middle.selected, true, 'the title should be selected');
  assert.match(middle.shell, /^scaleY\(0\.\d+\)$/, 'the shell should start scaled down to the row');
  assert.equal(middle.rows[0], '', 'the row above should stay put');
  assert.match(middle.rows[2], /^translateY\(-/, 'the row below should start up where it was, then slide down');
  assert.deepEqual(motionMs(middle.delays), [24, 48, 72, 96], 'the title, When, Due day and Repeat should follow 24ms apart');
  const growing = await page.evaluate(`new Promise(r => requestAnimationFrame(() => {
    const [anim] = document.querySelector('.app__card-shell').getAnimations();
    r(anim ? { from: anim.effect.getKeyframes()[0].transform, ms: anim.effect.getTiming().duration } : null);
  }))`);
  assert.ok(growing, 'the shell should be growing, not jumping to full size');
  assert.match(growing.from, /^scaleY\(0\.\d+\)$/, 'the shell should grow from the row\'s height');
  assert.ok(growing.ms > 0, 'the shell should take time to grow');

  await page.poll('document.querySelector(".app__card-shell")?.style.transform ?? ""', value => value === '');
  assert.equal(await page.evaluate(EDITING), true, 'the card should stay open once the motion ends');
  assert.equal(await page.evaluate('document.querySelector(".app__card-shell").style.transform'), '', 'the shell should finish at its full size');
  assert.equal(await page.evaluate('[...document.querySelectorAll("[data-card-move]")].length'), 0, 'a finished motion should not leave a row transformed');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'the keyboard should still be in the open row');

  await page.evaluate(press('Escape'));
  const closing = await page.evaluate(CARD_MOTION);
  assert.equal(closing.field, false, 'Escape should take the field away at once');
  assert.equal(closing.open, false, 'Escape should drop the open card at once');
  assert.equal(closing.closing, true, 'the shell should still be shrinking into the row');
  assert.match(closing.shell, /^scaleY\([1-9]/, 'closing should start from the open shell');
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell, [data-card-move]") === null');
  assert.equal(await page.evaluate('document.querySelector(".pt-task.is-card, .pt-task.is-card-closing, .app__card-shell, [data-card-move]")'), null, 'the close should finish back in the row');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call mum', 'the keyboard should be back on the row');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');

  const first = await page.evaluate(`(() => { ${doubleClick('[data-list] li:nth-child(1) .pt-task__title')}; return ${CARD_MOTION}; })()`);
  assert.match(first.shell, /^scaleY\(0\./, 'the first row should grow from its own box');
  assert.match(first.rows[1], /^translateY\(-/, 'the rows under the first should slide down');
  await page.evaluate(press('Escape'));
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell") === null');

  const last = await page.evaluate(`(() => { ${doubleClick('[data-list] li:nth-child(3) .pt-task__title')}; return ${CARD_MOTION}; })()`);
  assert.match(last.shell, /^scaleY\(0\./, 'the last row should grow from its own box');
  assert.equal(last.rows[0], '', 'a row above the last should not move');
  assert.equal(last.rows[1], '', 'only rows below the opened one slide');
  const rushed = await page.evaluate(`(() => { ${press('Escape')}; return ${CARD_MOTION}; })()`);
  assert.equal(rushed.field, false, 'Escape during the open should close the field at once');
  assert.equal(rushed.open, false, 'Escape during the open should not leave the card open');
  await page.poll('document.querySelector(".pt-task.is-card-closing, .app__card-shell") === null');
  assert.equal(await page.evaluate('document.querySelector(".pt-task.is-card, .pt-task.is-card-closing, .app__card-shell")'), null, 'a close during the open should still finish');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Water plants');

  await page.evaluate(`(() => {
    const was = window.matchMedia;
    window.matchMedia = query => query === '(prefers-reduced-motion: reduce)'
      ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }
      : was(query);
  })()`);
  const still = await page.evaluate(`(() => { ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}; return ${CARD_MOTION}; })()`);
  assert.equal(still.shell, '', 'reduced motion should not scale the shell');
  assert.deepEqual(still.rows, ['', '', ''], 'reduced motion should not slide the other rows');
  assert.equal(still.open, true, 'reduced motion should still open the card');
  assert.equal(still.focused, true, 'the title field should still take the keyboard');
  assert.equal(still.selected, true, 'the title should still be selected');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(CARD_MOTION + '.open'), false);
  assert.equal(await page.evaluate('document.querySelector(".pt-task.is-card-closing, .app__card-shell")'), null, 'reduced motion should close without a shrinking shell');
});

test('the card\'s When opens a day picker on today; a day picked there saves a changed title first, then plans the task for it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: '- [ ] Paint the fence\n' });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Paint the fence'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(renameTo('Paint the gate'));
  await page.evaluate(click(CARD + ' [data-card-open="when"]'));
  assert.equal(await page.poll(PICKER_OPEN), true, 'When should open the picker');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TODAY, 'the keyboard starts on today');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)}) !== null`), true, 'the card stays open under the picker');
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('when:')), `- [ ] Paint the gate when:${IN_A_WEEK}\n`);
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), [movedToast('anytime', 'tasks', { when: IN_A_WEEK }, TODAY)]);
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
  assert.equal(await page.evaluate(PICKER_OPEN), false, 'the picker should close');
});

test('a card action stops when its renamed task leaves the view, keeping the neighboring task unchanged', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call the tiler']);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  assert.equal(await page.poll(EDITING), true);
  await page.evaluate(renameTo(`Buy milk when:${TODAY}`));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  assert.equal(await page.poll(EDITING, editing => !editing), false);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp('^- \\[ \\] Buy milk when:' + TODAY + ' \\^[a-z0-9]+\\n$'));
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Call the tiler\n', 'the task that takes the old row must remain in the Inbox');
  assert.equal(await page.evaluate('window.__disk.trash'), '', 'the pending card action must stop after its task leaves the view');
  assert.deepEqual(await page.evaluate(ROWS), ['Call the tiler']);
});

test('a card action follows its renamed task when a changed day reorders Upcoming', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Buy milk when:${TOMORROW}\n- [ ] Call the tiler when:${LATER}\n` });
  await page.evaluate(click('[data-view="upcoming"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Call the tiler']);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  assert.equal(await page.poll(EDITING), true);
  await page.evaluate(renameTo(`Buy milk when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.ok(await page.poll('window.__disk.trash', text => text.includes('Buy milk')), 'Move to Trash must act on the renamed task');
  assert.equal(await page.evaluate('window.__disk.tasks'), `- [ ] Call the tiler when:${LATER}\n`);
  assert.doesNotMatch(await page.evaluate('window.__disk.trash'), /Call the tiler/);
});

test('changing when to a later day names Upcoming and that day, and changing it to today shows nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY}\n` });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show in Today');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__open'));
  await page.poll(PICKER_OPEN);
  await page.evaluate(click('.pt-daypicker__today'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('when:' + TODAY)), `- [ ] Renew passport when:${TODAY}\n`);
  assert.deepEqual(await page.evaluate(ROWS), ['Renew passport'], 'a when of today leaves the task in Today');
  assert.deepEqual(await page.evaluate(TOAST), [], 'a when that leaves the task in the list on screen shows no toast');

  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__open'));
  await page.poll(PICKER_OPEN);
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes(IN_A_WEEK)), `- [ ] Renew passport when:${IN_A_WEEK}\n`);
  assert.deepEqual(await page.evaluate(ROWS), [], 'the task should leave Today');
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), [movedToast('today', 'tasks', { when: IN_A_WEEK }, TODAY)]);
  assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Undo');
});

test('a when typed into a task that leaves the list says where it went, and Show opens that list', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: '- [ ] Sort the shed\n' });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Sort the shed'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  assert.equal(await page.poll(EDITING), true);
  await page.evaluate(renameTo(`Sort the shed when:${IN_A_WEEK}`));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('when:')), `- [ ] Sort the shed when:${IN_A_WEEK}\n`);
  assert.deepEqual(await page.evaluate(ROWS), [], 'the task should leave Anytime');
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), [movedToast('anytime', 'tasks', { when: IN_A_WEEK }, TODAY)]);
  assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(CURRENT, current => current[0] === 'upcoming'), ['upcoming']);
  assert.deepEqual(await page.poll(ROWS, rows => rows.includes('Sort the shed')), ['Sort the shed']);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Sort the shed');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-task").classList.contains("is-entering")'), true, 'Show should mark the row');
});

test('the day picker moves by arrow keys, and Escape closes it back to its button and then closes the card, with nothing written', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Paint the fence due:${IN_A_WEEK}\n` });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Paint the fence'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__open'));
  assert.equal(await page.poll(PICKER_OPEN), true);
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), IN_A_WEEK, 'the keyboard starts on the task\'s day, marked as chosen');
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-pressed")'), 'true');
  await page.evaluate(press('ArrowDown'));
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), dayFromToday(14), 'ArrowDown moves a week on, into the next month if it must');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(PICKER_OPEN), true, 'the page\'s own keys do nothing in the picker');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(PICKER_OPEN), false, 'Escape closes the picker');
  assert.equal(await page.evaluate('document.activeElement.closest("[data-chip]")?.dataset.chip'), 'due', 'the keyboard goes back to the chip');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) === null`), true, 'a second Escape closes the card');
  assert.deepEqual(await page.evaluate(TASK_WRITES), [], 'nothing should be written');
});

test('a chip\'s × removes its field, and the card closes', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Paint the fence due:${IN_A_WEEK} repeat:2w\n` });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Paint the fence'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('due:')), '- [ ] Paint the fence repeat:2w\n');
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), ['Due date removed']);
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
});

const OVERWRITE_OPEN = 'document.querySelector("[data-overwrite]")?.open === true';
const OVERWRITE_HEAD = 'document.querySelector("[data-overwrite] h2")?.textContent ?? ""';
const OVERWRITE_ITEMS = '[...document.querySelectorAll("[data-overwrite] li")].map(li => li.textContent)';
const question = (field, from, to) => 'Change ' + field + ' from ' + from + ' to ' + to + '?';
const tab = shift => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: ${shift}, bubbles: true, cancelable: true }))`;

test('replacing a When that already has a day asks first, and Confirm and Return apply it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY}\n` });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Renew passport when:${IN_A_WEEK}`;
  const asked = question('When', movedDay(YESTERDAY, TODAY), movedDay(IN_A_WEEK, TODAY));
  await page.evaluate(renameTo(typed));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true, 'a new day for a When that has one asks first');
  assert.equal(await page.evaluate(OVERWRITE_HEAD), asked);
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite]").getAttribute("aria-modal")'), 'true');
  assert.equal(await page.evaluate('document.querySelector("[data-overwrite]").getAttribute("aria-labelledby")'), 'overwrite-title');
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Confirm', 'the keyboard starts on Confirm');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector("[data-overwrite]")).animationName'), 'none', 'the dialog does not animate');
  await page.evaluate(tab(false));
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel', 'Tab stays inside the dialog');
  await page.evaluate(tab(true));
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Confirm', 'Shift+Tab stays inside the dialog');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-check") === document.activeElement'), false, 'the row behind the dialog does not take the keyboard');
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes(IN_A_WEEK)), `- [ ] Renew passport when:${IN_A_WEEK}\n`, 'Return confirms');
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false);
  assert.equal(await page.evaluate(EDITING), false, 'the card closes once the change is saved');
});

test('Return on Cancel keeps the file as it was', { timeout: 60000 }, async t => {
  const before = `- [ ] Renew passport when:${YESTERDAY}\n`;
  const page = await openApp(t, { tasks: before });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Renew passport when:${IN_A_WEEK}`;
  await page.evaluate(renameTo(typed));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
  await page.evaluate(tab(false));
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel', 'Tab moves to Cancel');
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Return on Cancel cancels');
  assert.equal(await page.evaluate('window.__disk.tasks'), before, 'the file is byte-identical');
  assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 0, 'nothing is written');
  assert.equal(await page.evaluate(EDITING), true, 'the card stays open');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed, 'the typed text stays');
});

test('Cancel and Escape keep the old metadata and the typed text', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n` });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  const typed = `Renew passport when:${IN_A_WEEK}`;
  await page.evaluate(renameTo(typed));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Escape cancels');
  assert.equal(await page.evaluate(EDITING), true, 'the card stays open');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed, 'the typed text stays');
  assert.equal(await page.evaluate('window.__disk.tasks'), `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n`, 'nothing is written');
  assert.equal(await page.evaluate('document.activeElement.matches(".app__rename")'), true, 'the keyboard is back in the title');

  await page.evaluate(press('Enter'));
  await page.evaluate(click('[data-overwrite] .pt-btn--ghost'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Cancel cancels');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), typed);
  assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 0);
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(EDITING, open => !open), false, 'Escape from the title still closes the card');

  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__clear'));
  assert.equal(await page.evaluate(OVERWRITE_HEAD), question('Due day', movedDay(TODAY, TODAY), 'none'), 'clearing a set due day asks');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(EDITING), true, 'Cancel leaves the card open');
  assert.equal(await page.evaluate('window.__disk.tasks'), `- [ ] Renew passport when:${YESTERDAY} due:${TODAY}\n`, 'the due day stays');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).value`), 'Renew passport', 'the title is unchanged');
});

test('clearing a When that takes the task to Anytime says so in the question and the toast', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${IN_A_WEEK}\n- [ ] Pay rent when:${YESTERDAY} due:${TODAY}\n` });
  await page.evaluate(click('[data-view="upcoming"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__clear'));
  assert.equal(await page.evaluate(OVERWRITE_HEAD), question('When', movedDay(IN_A_WEEK, TODAY), 'none and move to Anytime'));
  await page.evaluate(click('[data-overwrite] .pt-btn--primary'));
  assert.equal(await page.poll(TOAST, toasts => toasts.length > 0).then(toasts => toasts.at(-1)), 'Moved to Anytime');
  assert.equal(await page.evaluate('window.__disk.tasks'), `- [ ] Renew passport\n- [ ] Pay rent when:${YESTERDAY} due:${TODAY}\n`);

  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Pay rent']);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(click(CARD + ' [data-chip="when"] .pt-chip__clear'));
  assert.equal(await page.evaluate(OVERWRITE_HEAD), question('When', movedDay(YESTERDAY, TODAY), 'none'), 'a task its due day keeps in Today names no move');
});

test('a metadata field that was empty, or set to the value it has, is saved with no dialog', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Sort the shed\n- [ ] Renew passport when:${YESTERDAY}\n` });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Sort the shed'], 'precondition: the task with no day did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Sort the shed when:${IN_A_WEEK}`));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'adding a When asks nothing');
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('Sort the shed when:')), `- [ ] Sort the shed when:${IN_A_WEEK}\n- [ ] Renew passport when:${YESTERDAY}\n`);

  await page.evaluate(click('[data-view="today"]'));
  await page.poll(ROWS, rows => rows[0] === 'Renew passport');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Renew passport when:${YESTERDAY}`));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'typing the same day asks nothing');
  assert.equal(await page.evaluate('window.__disk.taskWrites.length'), 1, 'and writes nothing more');
  assert.equal(await page.evaluate(EDITING), false);
});

test('replacing weekly with 1w asks nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: '- [ ] Call the tiler repeat:weekly\n' });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call the tiler'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo('Call the tiler repeat:1w'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'weekly and 1w are the same rule');
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('repeat:1w')), '- [ ] Call the tiler repeat:1w\n');
});

test('one save that changes several metadata fields asks about every change in one dialog', { timeout: 60000 }, async t => {
  const later = dayFromToday(14);
  const page = await openApp(t, { tasks: `- [ ] Renew passport when:${YESTERDAY} due:${TODAY} repeat:weekly done:${YESTERDAY}\n` });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Renew passport when:${IN_A_WEEK} due:${later} repeat:daily done:${TODAY}`));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true);
  assert.equal(await page.evaluate(OVERWRITE_HEAD), 'Change these details?');
  assert.deepEqual(await page.evaluate(OVERWRITE_ITEMS), [
    question('When', movedDay(YESTERDAY, TODAY), movedDay(IN_A_WEEK, TODAY)),
    question('Due day', movedDay(TODAY, TODAY), movedDay(later, TODAY)),
    question('Repeat', 'Weekly', 'Daily'),
    question('Done', movedDay(YESTERDAY, TODAY), movedDay(TODAY, TODAY)),
  ]);
  await page.evaluate(click('[data-overwrite] .pt-btn--primary'));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('repeat:daily')), `- [ ] Renew passport when:${IN_A_WEEK} due:${later} repeat:daily done:${TODAY}\n`);
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false);
});

test('the card\'s Repeat opens the Repeat dialog for the task, and Return on a row opens the card', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) !== null`), true, 'Return should open the card');
  assert.deepEqual(await page.evaluate(CHIPS), [], 'a task with no fields has no chips');
  assert.deepEqual(await page.evaluate(TOOLS), ['When', 'Due day', 'Repeat', 'Move to Trash']);
  await page.evaluate(click(CARD + ' [data-card-open="repeat"]'));
  assert.equal(await page.poll('document.querySelector("[data-repeat]").open'), true, 'Repeat should open the Repeat dialog');
  assert.equal(await page.evaluate(TEXT('[data-repeat-task]')), 'Buy milk', 'the dialog should be headed with the task\'s title');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the card should close');
  assert.deepEqual(await page.evaluate(WRITES), [], 'an unchanged title is not written');
});

test('Today in the picker moves an Inbox task to Today, as T does', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-card-open="when"]'));
  await page.poll(PICKER_OPEN);
  await page.evaluate(click('.pt-daypicker__today'));
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('Buy milk')), new RegExp('- \\[ \\] Buy milk when:' + TODAY + ' \\^[a-z0-9]{6}\\r?\\n'));
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), ['Moved to Today']);
});

test('a saved title that draws the row the same, such as a tag moved before the words, still closes the card', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Order floor tiles #call\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Order floor tiles'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(renameTo('#call Order floor tiles'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(WRITES, writes => writes.length > 0), [], 'a tag keeps its place on the line, so the line does not change');
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) === null && document.querySelector(${js(RENAME)}) === null`), true, 'the card and its field should close');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector("[data-list] .pt-task__title")).display'), 'inline', 'the title should show again');
});

test('the rename field shows a task\'s tags after its words, and a tag deleted there is removed from the file', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '# Inbox\n\n- [ ] Buy milk\n- [ ] Order floor tiles #call\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Order floor tiles'], 'precondition: the two tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(2) .pt-task__title'));
  assert.equal(await page.poll(`document.querySelector(${js(RENAME)})?.value ?? null`), 'Order floor tiles #call', 'the field should hold the words, then the tag');

  await page.evaluate(renameTo('Order floor tiles'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(WRITES, w => w.length === 1), ['# Inbox\n\n- [ ] Buy milk\n- [ ] Order floor tiles\n'], 'the line should be saved without the tag');
});

test('Return on an empty title keeps the field open and marks it; leaving the field empty puts the old title back', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('   '));
  await page.evaluate(press('Enter'));
  assert.equal(await page.evaluate(EDITING), true, 'an empty title should not be saved, and what was typed should not be thrown away');
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).getAttribute('aria-invalid')`), 'true');
  assert.equal(await page.evaluate('document.querySelector("[data-list] .pt-task").classList.contains("is-shaking")'), true, 'the row should shake');

  await page.evaluate(renameTo('B'));
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)}).getAttribute('aria-invalid')`), null, 'typing should clear the mark');
  await page.evaluate(renameTo(''));
  await page.evaluate('document.activeElement.blur()');
  assert.equal(await page.poll(EDITING, editing => !editing), false, 'leaving the field should close it');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
  assert.deepEqual(await page.evaluate(WRITES), []);
});

test('clicking away from the field saves a changed title, and an unchanged title writes nothing', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll(EDITING, editing => !editing), false, 'Return on an unchanged title should close the field');
  assert.deepEqual(await page.evaluate(WRITES), [], 'an unchanged title should not be saved');

  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate('document.activeElement.blur()');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] !== 'Buy milk'), ['Buy oat milk', 'Call mum', 'Water plants']);
  assert.deepEqual(await page.evaluate(WRITES), [THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk')]);
});

test('renaming keeps what another editor wrote, and a task deleted elsewhere says so', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call mum\n' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 2)).length, 2, 'precondition: the two tasks did not show');
  await page.evaluate('window.__disk.inbox = "# Shopping\\n- [ ] Buy milk\\n- [ ] Typed in Vim\\n"');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.includes('Typed in Vim')), ['Buy oat milk', 'Typed in Vim'], 'the list should show the file as it now is');
  assert.deepEqual(await page.evaluate(WRITES), ['# Shopping\n- [ ] Buy oat milk\n- [ ] Typed in Vim\n']);

  await page.evaluate('window.__disk.inbox = "- [ ] Typed in Vim\\n"');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy soya milk'));
  await page.evaluate(press('Enter'));
  assert.ok((await page.poll(TOAST, toasts => toasts.length > 0)).includes('"Buy oat milk" is no longer in the file.'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Typed in Vim']);
  assert.equal((await page.evaluate(WRITES)).length, 1, 'the failed rename should write nothing');
});

test('a row whose title is being edited cannot be ticked by a click on its checkbox', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate('document.querySelector("[data-list] .pt-check").click()');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await page.evaluate('window.__disk.inbox.includes("[x]")'), false, 'the click should not tick the task while its title is open');
  assert.deepEqual(await page.evaluate(TOAST), []);
});

test('ticking another task while a title is open saves both, and the ticked row stays gone', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  // A real click on another checkbox blurs the field on mouse down, before the click itself.
  await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
  const both = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk').replace('- [ ] Water plants', ticked('Water plants'));
  assert.equal(await page.poll('window.__disk.inbox', inbox => inbox === both), both, 'the file should hold the new title and the tick');
  assert.deepEqual(await page.evaluate(STAYING), ['Buy oat milk', 'Call mum'], 'the ticked row should not be drawn again as open');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy oat milk', 'Call mum'], 'the ticked row should fold away');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.evaluate(DOCK), 2);
});

/** Holds each save until the test lets it through, so a test can click while one is on its way to the file. */
const HOLD_WRITES = `(() => { const invoke = window.__TAURI_INTERNALS__.invoke; window.__held = [];
  window.__TAURI_INTERNALS__.invoke = async (command, args) => {
    if (command === 'write_inbox') await new Promise(go => window.__held.push(go));
    return invoke(command, args);
  }; })()`;

test('a save that waits shows Saving… and then completes', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk'], 'precondition: the task did not show');
  await page.evaluate(HOLD_WRITES);
  await page.evaluate(tick(0));
  assert.equal(await page.poll(TEXT('[data-saving]'), text => text === 'Saving…'), 'Saving…', 'a save that is still waiting shows Saving…');
  await page.evaluate(LET_ONE_THROUGH);
  assert.match(await page.poll('window.__disk.inbox', inbox => inbox.includes('[x]')), /\[x\] Buy milk done:/, 'the save completes');
  assert.equal(await page.poll(TEXT('[data-saving]'), text => text === null), null, 'Saving… goes away once the save has finished');
});
const HELD = 'window.__held.length';
const LET_ONE_THROUGH = 'window.__held.shift()()';

test('ticks clicked while a rename and another tick are saving, then a reread, leave the list matching the file', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(HOLD_WRITES);
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
  assert.equal(await page.poll(HELD, n => n === 1), 1, 'precondition: the rename is not on its way to the file');
  await page.evaluate(LET_ONE_THROUGH);
  assert.equal(await page.poll(HELD, n => n === 1), 1, 'precondition: the first tick is not on its way to the file');
  // The rename's save is done and the first tick's is in flight: tick a third row now.
  await page.evaluate('document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-check")[1].click()');
  await page.evaluate(LET_ONE_THROUGH);
  assert.equal(await page.poll(HELD, n => n === 1), 1, 'precondition: the second tick is not on its way to the file');
  await page.evaluate(LET_ONE_THROUGH);
  const all = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk').replace('- [ ] Call mum', ticked('Call mum')).replace('- [ ] Water plants', ticked('Water plants'));
  assert.equal(await page.poll('window.__disk.inbox', inbox => inbox === all), all, 'the file should hold the new title and both ticks');
  assert.deepEqual(await page.poll(STAYING, rows => rows.length === 1), ['Buy oat milk'], 'neither ticked row should be drawn again as open');

  await page.evaluate('window.__disk.inbox += "- [ ] Typed in Vim\\r\\n"; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy oat milk', 'Typed in Vim'], 'the reread should leave the screen showing the file\'s open tasks');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
  assert.equal(await page.evaluate(DOCK), 2);
});

test('an Undo saved while the file stops being readable leaves the reason on screen, not a list', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(tick(1));
  assert.equal((await page.poll(WRITES, w => w.length === 1)).length, 1, 'precondition: the tick was not saved');
  await page.evaluate(HOLD_WRITES);
  await page.evaluate(click('[data-toasts] .pt-toast button'));
  assert.equal(await page.poll(HELD, n => n === 1), 1, 'precondition: the Undo is not on its way to the file');
  // The reread waits in the queue behind the Undo's save, so it fails after the save and before the Undo draws.
  await page.evaluate('window.__disk.readError = "Could not read /Users/test/Tasks/Inbox.md: Permission denied"; window.dispatchEvent(new Event("focus"))');
  await page.evaluate(LET_ONE_THROUGH);
  assert.equal(await page.poll('window.__disk.inbox', inbox => inbox === THREE), THREE, 'the Undo should still be saved');
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong'), s => s !== null), 'Could not open Inbox.md', 'the failed reread should say why');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty strong')), 'Could not open Inbox.md', 'the Undo should not draw a list over the reason');
  assert.deepEqual(await page.evaluate(ROWS), []);
  assert.deepEqual((await page.evaluate(TOAST)).filter(s => !s.startsWith('Completed')), [], 'no error toast should follow');
});

// specs/DesktopSession.tla found the next two: a read queued before an edit comes back after the person has acted.
const FAIL_NEXT_READ = `(() => { const invoke = window.__TAURI_INTERNALS__.invoke; let failed = false;
  window.__TAURI_INTERNALS__.invoke = (command, args) => {
    if (command === 'read_inbox' && !failed) { failed = true; return Promise.reject('Could not read /Users/test/Tasks/Inbox.md: Permission denied'); }
    return invoke(command, args);
  }; })()`;

test('a rename saved after a reread queued before it failed leaves the reason on screen, not a list', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  // One task: the reread is queued first and fails; the rename's save comes after it and succeeds.
  await page.evaluate(`${FAIL_NEXT_READ}; window.dispatchEvent(new Event("focus"));
    ${doubleClick('[data-list] li:nth-child(1) .pt-task__title')}; ${renameTo('Buy oat milk')}; ${press('Enter')}`);
  const renamed = THREE.replace('- [ ] Buy milk', '- [ ] Buy oat milk');
  assert.equal(await page.poll('window.__disk.inbox', inbox => inbox === renamed), renamed, 'the rename should still be saved');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty strong')), 'Could not open Inbox.md', 'the rename should not draw a list over the reason');
  assert.deepEqual(await page.evaluate(ROWS), []);

  await page.evaluate('window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy oat milk', 'Call mum', 'Water plants'], 'the next reread should draw the file');
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn")?.textContent.trim()'), 'New task N', 'the header should offer New task again');
});

test('a title being edited when a reread finds the folder gone closes, and the window still rereads on focus', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(`window.__disk.gone = true; window.dispatchEvent(new Event("focus")); ${doubleClick('[data-list] li:nth-child(2) .pt-task__title')}`);
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong'), s => s !== null), 'Your task folder cannot be found');
  assert.equal(await page.evaluate(EDITING), false, 'no title field should be left open');

  await page.evaluate('window.__disk.gone = false; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants'], 'focus should read the file again');
  await page.evaluate(doubleClick('[data-list] li:nth-child(2) .pt-task__title'));
  assert.equal(await page.poll(EDITING), true, 'a title should open for editing again');
  assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should have been written');
});

test('a rename and a tick that cannot be saved say why and leave the list as the file is', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE, writeError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied' });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy oat milk'));
  await page.evaluate('document.activeElement.blur(); document.querySelectorAll("[data-list] .pt-check")[2].click()');
  assert.equal((await page.poll(TOAST, toasts => toasts.filter(s => s.startsWith('Could not save')).length === 2)).filter(s => s.startsWith('Could not save')).length, 2, 'both failed saves should say why');
  assert.deepEqual(await page.poll(STAYING, rows => rows.length === 3), ['Buy milk', 'Call mum', 'Water plants']);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[2].getAttribute("aria-checked")'), 'false');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '3');
  assert.equal(await page.evaluate('window.__disk.inbox'), THREE);
});

test('a rename that would turn a word into the task\'s id says why and leaves the file as it was', { timeout: 60000 }, async t => {
  const inbox = '- [ ] Buy ^abc #call\n';
  const page = await openApp(t, { inbox });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy ^abc'], 'precondition: the task did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Buy ^abc'));
  await page.evaluate(press('Enter'));
  assert.equal((await page.poll(TOAST, toasts => toasts.some(s => s.includes('^abc')))).filter(s => s.includes('^abc')).length, 1, 'a toast should say the title cannot end with ^abc');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy ^abc']);
  assert.equal(await page.evaluate('window.__disk.inbox'), inbox);
});

test('a right-click shows no web page menu on the window, and the usual menu in the task field', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the task did not show');
  const rightClick = selector => `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`;
  assert.equal(await page.evaluate(rightClick('[data-list] .pt-task')), false, 'a right-click on a row should be cancelled');
  await page.evaluate(press('n'));
  assert.equal(await page.evaluate(rightClick('[data-composer] input')), true, 'a right-click in the task field should be left alone');
});

/** A long Inbox: `n` open tasks named "Task 0" to "Task n-1". */
const LONG = n => Array.from({ length: n }, (_, i) => '- [ ] Task ' + i).join('\n') + '\n';
const DRAWN_ROWS = 'document.querySelectorAll("[data-list] li").length';
const SCROLL = '[data-scroll]';
/** Scrolls the list to `top` px (or to its end when 'end'), as the wheel or the scroll bar would. */
const scrollList = top => `(s => { s.scrollTop = ${top === 'end' ? 's.scrollHeight' : top}; })(document.querySelector(${js(SCROLL)}))`;
/** Whether the element is drawn inside the list's scroll view, not under its top or bottom edge. */
const inView = selector => `(e => { const v = document.querySelector(${js(SCROLL)}).getBoundingClientRect(), r = e.getBoundingClientRect(); return r.top >= v.top - 1 && r.bottom <= v.bottom + 1; })(${selector})`;

test('a long Inbox draws only the rows near the view, and scrolling draws the rows that come into it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: LONG(2000) });
  assert.equal(await page.poll(TEXT('[data-badge="inbox"]'), s => s === '2000'), '2000', 'precondition: the sidebar did not count the 2,000 tasks');
  assert.equal((await page.evaluate(ROWS))[0], 'Task 0');
  assert.ok(await page.evaluate(DRAWN_ROWS) <= 80, 'only the rows near the view should be drawn');
  const [height, view] = await page.evaluate(`(s => [s.scrollHeight, s.clientHeight])(document.querySelector(${js(SCROLL)}))`);
  assert.ok(height > 2000 * 30, 'the list should scroll as far as 2,000 rows reach, not only as far as the drawn ones');
  assert.ok(view < height, 'precondition: the list does not scroll');

  await page.evaluate(scrollList('end'));
  assert.equal((await page.poll(ROWS, rows => rows.at(-1) === 'Task 1999')).at(-1), 'Task 1999', 'scrolled to its end, the list should draw its last task');
  assert.ok(await page.evaluate(inView('document.querySelector("[data-list] li:last-child")')), 'the last task should be in view');
  assert.ok(await page.evaluate(DRAWN_ROWS) <= 80, 'the rows scrolled past should no longer be drawn');

  await page.evaluate(scrollList(Math.round(height / 2)));
  const middle = await page.poll(ROWS, rows => !rows.includes('Task 1999') && !rows.includes('Task 0'));
  const at = Number(middle[0].slice(5));
  assert.ok(at > 800 && at < 1200, 'halfway down, the list should draw the tasks halfway through the file, not ' + middle[0]);
  assert.deepEqual(middle, Array.from({ length: middle.length }, (_, i) => 'Task ' + (at + i)), 'the drawn rows should be one run of tasks in file order');
});

test('in a long Inbox, j moves the keyboard past the rows drawn so far and the list scrolls to keep it in view', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: LONG(300) });
  assert.equal(await page.poll(TEXT('[data-badge="inbox"]'), s => s === '300'), '300', 'precondition: the 300 tasks did not show');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Task 0');
  for (let i = 0; i < 150; i++) await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Task 150');
  assert.ok(await page.evaluate(inView('document.activeElement')), 'the row with the keyboard should be in view');
  for (let i = 0; i < 20; i++) await page.evaluate(press('k'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Task 130');
  assert.ok(await page.evaluate(inView('document.activeElement')), 'the row with the keyboard should still be in view');
});

test('a task added to a long Inbox shows as its last row, scrolled into view', { timeout: 60000 }, async t => {
  const inbox = LONG(2000);
  const page = await openApp(t, { inbox });
  assert.equal(await page.poll(TEXT('[data-badge="inbox"]'), s => s === '2000'), '2000', 'precondition: the 2,000 tasks did not show');
  await page.evaluate(press('n'));
  await page.evaluate(type('Order floor tiles'));
  await page.evaluate(RETURN);
  assert.equal((await page.poll(ROWS, rows => rows.at(-1) === 'Order floor tiles')).at(-1), 'Order floor tiles');
  assert.deepEqual(await page.evaluate(WRITES), [inbox + '- [ ] Order floor tiles\n']);
  assert.ok(await page.evaluate(inView('document.querySelector("[data-list] li:last-child")')), 'the new row should be in view');
  assert.equal(await page.evaluate('document.querySelector("[data-list] li:last-child .pt-task").classList.contains("is-entering")'), true, 'the new row should play the enter animation');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2001');
});

test('a title being edited is saved when its row is scrolled out of the list', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: LONG(2000) });
  assert.equal(await page.poll(TEXT('[data-badge="inbox"]'), s => s === '2000'), '2000', 'precondition: the 2,000 tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.evaluate(renameTo('Task zero'));
  await page.evaluate(scrollList('end'));
  assert.equal((await page.poll(WRITES, w => w.length > 0))[0]?.split('\n')[0], '- [ ] Task zero', 'leaving the field by scrolling its row away should save the title, as clicking away does');
  assert.equal(await page.evaluate(EDITING), false);
  await page.evaluate(scrollList(0));
  assert.equal((await page.poll(ROWS, rows => rows[0] === 'Task zero'))[0], 'Task zero', 'scrolled back, the row should show the new title');
});

test('in a 10,000-task Inbox, adding a task and ticking one each take under 16 ms from the key press to the list changing', { timeout: 120000, skip: !process.env.PLAINTASK_PERF && 'run pnpm test:perf for the speed budget: it runs one test file at a time, so no other test shares the CPU' }, async t => {
  const inbox = Array.from({ length: 10000 }, (_, i) => '- [ ] Task number ' + i).join('\n') + '\n';
  const page = await openApp(t, { inbox });
  assert.equal(await page.poll(TEXT('[data-badge="inbox"]'), s => s === '10000'), '10000', 'precondition: the 10,000 tasks did not show');
  const median = async name => { const d = await page.evaluate(`performance.getEntriesByName(${js(name)}).map(e => e.duration).sort((a, b) => a - b)`); return d[Math.floor(d.length / 2)]; };

  for (let i = 0; i < 7; i++) {
    await page.evaluate(press('n'));
    await page.evaluate(type('Speed test ' + i));
    await page.evaluate(RETURN);
    assert.equal(await page.poll('performance.getEntriesByName("plaintask:add").length', n => n > i), i + 1, 'precondition: add number ' + i + ' did not finish');
  }
  // ticks in the middle of the file: scroll halfway, then click the middle drawn row each time
  await page.evaluate(scrollList(`s.scrollHeight / 2`));
  await page.poll(ROWS, rows => rows.some(r => /^Task number 5\d\d\d$/.test(r)));
  const MIDDLE = '(c => c[c.length >> 1].click())(document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-check"))';
  for (let i = 0; i < 7; i++) await page.evaluate(MIDDLE);
  const add = await median('plaintask:add'), ticked = await median('plaintask:tick');
  console.log('10,000 tasks: add median ' + add.toFixed(1) + ' ms, tick median ' + ticked.toFixed(1) + ' ms');
  assert.ok(add <= 16, 'adding took a median of ' + add.toFixed(1) + ' ms; the budget is 16 ms');
  assert.ok(ticked <= 16, 'ticking took a median of ' + ticked.toFixed(1) + ' ms; the budget is 16 ms');
});

const UPDATE_TOAST = '[data-toasts] .pt-toast[data-update]:not(.is-leaving)';
const UPDATE_TOASTS = `document.querySelectorAll(${js(UPDATE_TOAST)}).length`;
const INBOX_TITLES = ['Buy milk', 'Book flights', 'Typed for today'];
const TODAY_TITLES = ['Call the tiler', 'Pay the invoice', 'Renew passport'];
const UPCOMING_TITLES = ['Plan the trip', 'See the dentist'];
const ANYTIME_TITLES = ['Learn to sail', 'Sort the shed'];
const HEADER = '[document.querySelector(".pt-view-h h2").textContent, document.querySelector(".pt-view-h p")?.textContent ?? null]';
const CURRENT = '[...document.querySelectorAll(".pt-nav [aria-current=true]")].map(e => e.dataset.view)';
const LAST_TOAST_BUTTON = '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving) button")].at(-1).click()';
const SHORT_DATE = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}$/;
const show = list => click(`[data-view="${list}"]`);
const LIST_TOP = 'document.querySelector("[data-list]").getBoundingClientRect().top';
const TITLE_AND_DATE = '[...document.querySelectorAll(".pt-view-h h2, .pt-view-h p")].map(e => e.getBoundingClientRect().toJSON())';

test('the page keeps the frozen day, so a task for tomorrow is not in Today', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Call the tiler when:${TODAY}\n- [ ] Plan the trip when:${TOMORROW}\n` });
  assert.equal(await page.poll(DRAWN), true, 'precondition: the page never asked for its window');
  assert.equal(await page.evaluate('Date.now()'), freezeNow(), 'the page clock is the one the fixtures used');
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Call the tiler'], 'a task for tomorrow stays out of Today');
  const pageDay = await page.evaluate('((n, two) => n.getFullYear() + "-" + two(n.getMonth() + 1) + "-" + two(n.getDate()))(new Date(), n => String(n).padStart(2, "0"))');
  assert.equal(pageDay, TODAY);
  const rolled = dayFromToday(0, freezeNow() + 31_000);
  if (rolled !== TODAY) assert.notEqual(pageDay, rolled, 'thirty seconds later is the next day, and the page is still on the frozen one');
});

test('Upcoming shows one heading per day for a week, then per month, then per year, and a row under a day heading shows no day', { timeout: 60000 }, async t => {
  const days = [1, 1, 3, 10, 200, 800].map(n => dayFromToday(n));
  const titles = ['First tomorrow', 'Second tomorrow', 'At nine', 'In ten days', 'In two hundred days', 'In eight hundred days'];
  const whens = [days[0], days[1], days[2] + 'T09:00', ...days.slice(3)];
  const page = await openApp(t, { tasks: '# Tasks\n\n' + titles.map((title, at) => `- [ ] ${title} when:${whens[at]}\n`).join('') });
  await open(page, 'upcoming', titles);
  const rows = await page.evaluate('[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-group-h")?.textContent ?? null, li.querySelector(".pt-task__side").innerText])');
  const heading = date => (g => g.label + (g.note ? ' ' + g.note : ''))(upcomingGroup(date, TODAY));
  const expected = days.map((date, at) => at > 0 && upcomingGroup(date, TODAY).key === upcomingGroup(days[at - 1], TODAY).key ? null : heading(date));
  assert.deepEqual(rows.map(([h]) => h), expected, 'a group has one heading, over its first row');
  assert.deepEqual(rows.slice(0, 2).map(([, side]) => side), ['', ''], 'a row under a day heading does not repeat its day');
  assert.match(rows[2][1], / 09:00$/, 'a row with a time keeps its day and time');
  assert.equal(rows[3][1], shortDate(days[3], TODAY), 'a row under a month heading shows its day');
});

/** Opens the app on the two files above and waits for the Inbox. */
async function openViews(t, options = {}) {
  const page = await openApp(t, { inbox: INBOX, tasks: TASKS, ...options });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), INBOX_TITLES, 'precondition: the Inbox did not show');
  return page;
}
/** Shows a view and waits for its rows. */
async function open(page, view, titles) {
  await page.evaluate(show(view));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === titles.length && rows[0] === titles[0]), titles, 'precondition: ' + view + ' did not show');
}

test('the Inbox is Inbox.md line for line, and Today, Upcoming and Anytime are the tasks of Tasks.md', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  assert.deepEqual(await page.evaluate(SIDES), [['Buy milk', '', ''], ['Book flights', '', 'Tomorrow'], ['Typed for today', '', 'Today']],
    'a line of Inbox.md is in the Inbox whatever its dates say');
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3'], 'the sidebar counts the Inbox and Today');
  assert.deepEqual(await page.evaluate('["upcoming", "anytime"].map(id => document.querySelector(`[data-badge="${id}"]`).textContent)'), ['', ''], 'Upcoming and Anytime carry no count');
  assert.equal(await page.poll(DOCK, n => n !== null), 6, 'the Dock icon counts the Inbox and Today together');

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
  assert.equal(await page.evaluate('document.querySelector("[data-list] li[data-row] .pt-group-h").textContent'), 'Tomorrow ' + upcomingGroup(TOMORROW, TODAY).note, 'Upcoming is in order of day, not of line');
  assert.deepEqual(await page.evaluate(HEADER), ['Upcoming', null]);
  assert.equal(await page.evaluate(LIST_TOP), todayListTop, 'the list starts at the same height in Today as in Upcoming');

  await open(page, 'anytime', ANYTIME_TITLES);
  assert.deepEqual(await page.evaluate(SIDES), [['Learn to sail', '', 'Someday'], ['Sort the shed', '', '']], 'a task with no day, or for some day, is in Anytime');

  await open(page, 'inbox', INBOX_TITLES);
  assert.deepEqual(await page.evaluate(HEADER), ['Inbox', null]);
  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)], [[], []], 'showing and changing lists writes nothing');
});

test('each list with nothing in it shows its own empty state, and choosing a list closes the new-task form', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk'], 'precondition: the Inbox did not show');
  await page.evaluate(press('n'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
  await page.evaluate(show('today'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'All clear for today');
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty[role="status"]')), 'All clear for today');
  assert.equal(await page.evaluate('document.querySelector(".pt-empty strong").nextElementSibling === null'), true);
  assert.equal(await page.evaluate(COMPOSER_OPEN), false);
  await page.evaluate(show('upcoming'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong'), text => text !== 'All clear for today'), 'Nothing coming up');
  await page.evaluate(show('anytime'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong'), text => text !== 'Nothing coming up'), 'Nothing waiting');
  assert.deepEqual(await page.evaluate(BADGES), ['1', '']);
  assert.deepEqual(await page.evaluate('window.__disk.taskWrites'), [], 'a folder with no Tasks.md gets none until a task goes into it');
});

test('Command-1 to Command-5 show the Inbox, Today, Upcoming, Anytime and Trash, and no other number or modifier does', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  assert.equal(await page.evaluate(pressCommand('2')), false, 'Command-2 should be taken by the app');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === TODAY_TITLES[0]), TODAY_TITLES);
  assert.deepEqual(await page.evaluate(CURRENT), ['today']);
  await page.evaluate(pressCommand('3'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === UPCOMING_TITLES[0]), UPCOMING_TITLES);
  assert.deepEqual(await page.evaluate(CURRENT), ['upcoming']);
  await page.evaluate(pressCommand('4'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === ANYTIME_TITLES[0]), ANYTIME_TITLES);
  assert.deepEqual(await page.evaluate(CURRENT), ['anytime']);
  await page.evaluate(pressCommand('1'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === INBOX_TITLES[0]), INBOX_TITLES);
  assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);

  await page.evaluate(pressCommand('5'));
  assert.deepEqual(await page.poll(CURRENT, current => current[0] === 'trash'), ['trash']);
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
  await page.evaluate(pressCommand('1'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === INBOX_TITLES[0]), INBOX_TITLES);

  assert.equal(await page.evaluate(pressCommand('6')), true, 'Command-6 has no list, so the app should leave it alone');
  assert.equal(await page.evaluate(pressCommand('0')), true, 'Command-0 has no list, so the app should leave it alone');
  assert.equal(await page.evaluate(pressCommand('2', true)), true, 'Command-Shift-2 is not a list key');
  assert.equal(await page.evaluate(press('2')), true, '2 alone is not a list key');
  assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);
  assert.deepEqual(await page.evaluate(ROWS), INBOX_TITLES);
  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)], [[], []], 'changing lists writes nothing');
});

test('Command-2 with the new-task form open closes the form, and from a rename field it saves the title as a click on the sidebar does', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await page.evaluate(press('n'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: N did not open the form');
  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === TODAY_TITLES[0]), TODAY_TITLES, 'Command-2 typed in the new-task field should show Today');
  assert.equal(await page.evaluate(COMPOSER_OPEN), false);

  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  assert.equal(await page.poll(EDITING), true, 'precondition: a double-click did not open the rename field');
  await page.evaluate(renameTo('Call the plumber'));
  await page.evaluate(pressCommand('1'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === INBOX_TITLES[0]), INBOX_TITLES, 'Command-1 typed in the rename field should show the Inbox');
  assert.equal(await page.evaluate(EDITING), false);
  assert.deepEqual(await page.poll(TASK_WRITES, writes => writes.length === 1), [TASKS.replace(`Call the tiler when:${TODAY} #call`, `Call the plumber when:${TODAY}`)], 'the changed title should be saved, without the tag the typed text left out');
  assert.deepEqual(await page.evaluate(ROWS), INBOX_TITLES, 'the save should leave the Inbox showing, not draw the list the task is in');
  assert.deepEqual(await page.evaluate(CURRENT), ['inbox']);
  assert.deepEqual(await page.evaluate(TOAST), [], 'a save that works shows no message');
  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Call the plumber'), ['Call the plumber', ...TODAY_TITLES.slice(1)]);
  assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md should not be written');
});

const keyEvent = (type, key, mods = {}) => `document.activeElement.dispatchEvent(new KeyboardEvent(${js(type)}, { key: ${js(key)}, ...${js(mods)}, bubbles: true, cancelable: true }))`;
const HINTS = '[...document.querySelectorAll(".pt-nav-item")].map(item => [item.querySelector(".pt-nav-kbd").textContent, getComputedStyle(item.querySelector(".pt-nav-kbd")).visibility, getComputedStyle(item.querySelector(".pt-badge")).visibility])';
const shown = hints => hints.every(([, key, count]) => key === 'visible' && count === 'hidden');
const hidden = hints => hints.every(([, key, count]) => key === 'hidden' && count === 'visible');

test('holding Command shows each list\'s key in the sidebar in place of its count, and letting go puts the counts back', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  const keys = await page.evaluate('[1, 2, 3, 4, 5].map(n => window.Plaintask.shortcut(String(n)))');
  assert.deepEqual((await page.evaluate(HINTS)).map(([text]) => text), keys, 'each sidebar item should carry its key');
  assert.ok(hidden(await page.evaluate(HINTS)), 'the keys should be hidden until Command is held');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-nav-kbd")].map(e => e.getAttribute("aria-hidden"))'), ['true', 'true', 'true', 'true', 'true'], 'the keys should stay out of the items\' names');

  await page.evaluate(keyEvent('keydown', 'Meta', { metaKey: true }));
  assert.ok(await page.poll(HINTS, shown), 'holding Command should show the keys and hide the counts');
  await page.evaluate(pressCommand('2'));
  assert.deepEqual(await page.poll(CURRENT, current => current[0] === 'today'), ['today']);
  assert.ok(shown(await page.evaluate(HINTS)), 'the keys should stay while Command is still held');
  await page.evaluate(keyEvent('keyup', 'Meta'));
  assert.ok(await page.poll(HINTS, hidden), 'letting go of Command should hide the keys and show the counts');

  await page.evaluate(keyEvent('keydown', 'Meta', { metaKey: true }));
  assert.ok(await page.poll(HINTS, shown), 'precondition: the keys did not show');
  await page.evaluate('window.dispatchEvent(new Event("blur"))');
  assert.ok(await page.poll(HINTS, hidden), 'the keys should hide when the window loses focus, as after Command-Tab');

  await page.evaluate(keyEvent('keydown', 'Shift', { metaKey: true, shiftKey: true }));
  await new Promise(done => setTimeout(done, 500));
  assert.ok(hidden(await page.evaluate(HINTS)), 'Command with Shift is not a list key, so no key should show');
});

test('T on an Inbox row moves its lines to the end of Tasks.md with when:<today> and an id, and Undo puts them back where they were', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(press('t')), false, 'T on a row should be taken by the app');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Book flights', 'Typed for today'], 'the task should leave the Inbox');
  const [moved] = await page.evaluate(TASK_WRITES);
  const ref = moved.match(/ \^([a-z0-9]{6})\n/)?.[1];
  assert.ok(ref, 'the moved task should get an id of six characters: ' + moved);
  assert.equal(moved, TASKS + `- [ ] Buy milk when:${TODAY} ^${ref}\n  - [ ] oat\n`, 'its line and the line that belongs to it go to the end of Tasks.md');
  assert.deepEqual(await page.evaluate(WRITES), [INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', '')], 'Inbox.md loses those lines and nothing else');
  assert.ok(await page.evaluate('window.__disk.calls.indexOf("write_tasks") < window.__disk.calls.indexOf("write_inbox")'), 'Tasks.md is saved first, so a failure cannot lose the task');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Book flights', 'the keyboard should move to the row that took its place');
  assert.deepEqual(await page.evaluate(BADGES), ['2', '4']);
  assert.equal(await page.evaluate(DOCK), 6, 'a move from the Inbox to Today leaves the Dock count as it was');
  assert.deepEqual(await page.evaluate(TOAST), ['Moved to Today']);

  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), INBOX_TITLES, 'Undo should bring the task back to its place in the Inbox');
  assert.equal(await page.evaluate('window.__disk.inbox'), INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`), 'the lines are back where they were; the id stays');
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'Tasks.md is as it was');

  await page.evaluate(show('inbox'));
  await page.evaluate(press('k'));
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Typed for today', 'precondition: the third row does not have the keyboard');
  await page.evaluate(press('T'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Book flights']);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`\\n- \\[ \\] Typed for today when:${TODAY} \\^[a-z0-9]{6}\\n$`), 'a when already written for today is kept as it is');
  await open(page, 'today', [...TODAY_TITLES, 'Typed for today']);
});

test('a move whose second save fails puts the first file back, says why, and leaves the task in the Inbox', { timeout: 60000 }, async t => {
  const page = await openViews(t, { inboxWriteError: 'Inbox.md is read-only or locked, so Plaintask will not change it.' });
  await page.evaluate(press('j'));
  await page.evaluate(press('t'));
  assert.deepEqual(await page.poll(TOAST, toasts => toasts.length > 0), ['Inbox.md is read-only or locked, so Plaintask will not change it.']);
  assert.equal((await page.poll(TASK_WRITES, w => w.length === 2)).at(-1), TASKS, 'Tasks.md should be put back as it was');
  assert.deepEqual(await page.evaluate(ROWS), INBOX_TITLES);
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
});

test('T in Today takes a plan away, T in Upcoming and Anytime plans for today, and each move has Undo', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  for (let i = 0; i < 3; i++) await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Renew passport', 'precondition: the third Today row does not have the keyboard');
  await page.evaluate(press('t'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Call the tiler', 'Pay the invoice'], 'a task whose plan is taken away leaves Today');
  assert.equal((await page.evaluate(TASK_WRITES)).at(-1), TASKS.replace(` when:${YESTERDAY}T09:00`, ''), 'its when is removed and its line stays in Tasks.md');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay the invoice');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Anytime');
  assert.deepEqual(await page.evaluate(BADGES), ['3', '2']);
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), TODAY_TITLES, 'Undo should bring the task back');
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'Undo should restore the when as it was written, time included');

  await page.evaluate(press('k'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay the invoice', 'precondition: the overdue row does not have the keyboard');
  let writes = (await page.evaluate(TASK_WRITES)).length;
  await page.evaluate(press('t'));
  assert.equal((await page.poll(TASK_WRITES, w => w.length === writes + 1)).at(-1), TASKS.replace(`due:${YESTERDAY}`, `due:${YESTERDAY} when:${TODAY}`), 'T on a task that is in Today only by its due date plans it');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Planned for today');
  await page.evaluate(press('t'));
  assert.equal((await page.poll(TASK_WRITES, w => w.length === writes + 2)).at(-1), TASKS, 'T again removes the plan');
  assert.deepEqual(await page.evaluate(ROWS), TODAY_TITLES, 'a task that is due stays in Today without a plan');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Plan removed');

  await open(page, 'upcoming', UPCOMING_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('t'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['See the dentist']);
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS.replace(`Plan the trip when:${TOMORROW}`, `Plan the trip when:${TODAY}`), 'the when is changed in place');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Today');

  await open(page, 'anytime', ANYTIME_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  await page.evaluate(press('t'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Learn to sail']);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`- \\[ \\] Sort the shed when:${TODAY}\\n`));
  assert.deepEqual(await page.evaluate(WRITES), [], 'none of this touches Inbox.md');
  assert.deepEqual(await page.evaluate(BADGES), ['3', '5']);
});

test('a task is added to the file of the list that shows, with that list\'s day, and one that belongs in another list goes there with a toast', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  const add = async title => { await page.evaluate(press('n')); await page.evaluate(type(title)); await page.evaluate(RETURN); };
  await add('Feed the cat');
  assert.deepEqual(await page.poll(WRITES, w => w.length === 1), [INBOX + '- [ ] Feed the cat\n'], 'from the Inbox: the end of Inbox.md, with no when');
  assert.deepEqual(await page.evaluate(TASK_WRITES), []);

  await open(page, 'today', TODAY_TITLES);
  await add('Ring the bank');
  assert.deepEqual(await page.poll(TASK_WRITES, w => w.length === 1), [TASKS + `- [ ] Ring the bank when:${TODAY}\n`], 'from Today: the end of Tasks.md, for today');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 4), [...TODAY_TITLES, 'Ring the bank']);
  assert.deepEqual(await page.evaluate(TOAST), [], 'a task that shows where it was added needs no toast');

  await add(`Order the cake when:${LATER}`);
  assert.equal((await page.poll(TOAST, toasts => toasts.length === 1)).at(-1), movedToast('today', 'tasks', { when: LATER }, TODAY));
  assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3 && rows[0] === 'Plan the trip'), ['Plan the trip', 'See the dentist', 'Order the cake'], 'Show should open Upcoming');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Order the cake');
  assert.equal(await page.evaluate(`document.querySelector('[data-row="0:Order the cake"] .pt-task').classList.contains('is-entering')`), true, 'Show should mark the row');

  await add('Water the garden');
  assert.match((await page.poll(TASK_WRITES, w => w.length === 3)).at(-1), new RegExp(`- \\[ \\] Water the garden when:${TOMORROW}\\n$`), 'from Upcoming: for tomorrow');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 4), ['Plan the trip', 'Water the garden', 'See the dentist', 'Order the cake'], 'it shows in its place by day');

  await open(page, 'anytime', ANYTIME_TITLES);
  await add('Read the manual');
  assert.match((await page.poll(TASK_WRITES, w => w.length === 4)).at(-1), /- \[ \] Read the manual\n$/, 'from Anytime: no when');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), [...ANYTIME_TITLES, 'Read the manual']);
  assert.equal((await page.evaluate(WRITES)).length, 1, 'only the add from the Inbox wrote Inbox.md');

  await add(`when:${TODAY} #call`);
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.', 'fields and tags alone are not a task');
});

test('a task created with a when leaves for the list that day belongs to, and the move toast names it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk'], 'precondition: the Inbox did not show');
  const add = async title => { await page.evaluate(press('n')); await page.evaluate(type(title)); await page.evaluate(RETURN); };
  const toastCount = () => page.evaluate(STAYING_TOASTS + '.length');
  const lastButton = () => page.evaluate('[...document.querySelectorAll("[data-toasts] .pt-toast button")].at(-1).textContent');
  await add(`Renew passport when:${IN_A_WEEK}`);
  assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n', 'the Inbox file stays as it was');
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('Renew passport')), new RegExp(`^- \\[ \\] Renew passport when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n$`));
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk'], 'the task leaves the Inbox');
  assert.deepEqual(await page.evaluate(BADGES), ['1', ''], 'Upcoming is not counted on the Inbox or Today');
  assert.deepEqual(await page.poll(STAYING_TOASTS, toasts => toasts.length === 1), [movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY)]);
  assert.equal(await page.evaluate(TEXT('[data-toasts] .pt-toast button')), 'Show');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(CURRENT, current => current[0] === 'upcoming'), ['upcoming']);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport']);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Renew passport');
  assert.equal(await page.evaluate(`document.querySelector('[data-row="0:Renew passport"] .pt-task').classList.contains('is-entering')`), true, 'Show should mark the row');

  await open(page, 'inbox', ['Buy milk']);
  await add(`Call the tiler when:${TODAY}`);
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === 1)).at(-1), movedToast('inbox', 'tasks', { when: TODAY }, TODAY));
  assert.equal(await lastButton(), 'Show');
  await add(`File the papers when:${YESTERDAY}`);
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === 2)).at(-1), 'Moved to Today', 'a past when is Today');
  await add('Learn to sail when:someday');
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === 3)).at(-1), 'Moved to Anytime');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  const stayed = await toastCount();
  await add(`Pay rent due:${TODAY}`);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy milk', 'Pay rent'], 'a due alone stays in the Inbox');
  assert.equal(await toastCount(), stayed, 'a task that stays in the list on screen shows no toast');
  await add('Water plants when:notaday');
  assert.deepEqual(await page.poll(ROWS, rows => rows.includes('Water plants when:notaday')), ['Buy milk', 'Pay rent', 'Water plants when:notaday'], 'a when this writer does not know is words');
  assert.equal(await toastCount(), stayed);
  assert.match(await page.evaluate('window.__disk.inbox'), new RegExp(`^- \\[ \\] Buy milk\\n- \\[ \\] Pay rent due:${TODAY}\\n- \\[ \\] Water plants when:notaday\\n$`));

  await add(`Book flights when:${LATER}`);
  await add(`See the dentist when:${IN_A_WEEK}`);
  assert.equal(await page.poll(STAYING_TOASTS, toasts => toasts.length === stayed + 2).then(toasts => toasts.length), stayed + 2, 'two tasks created one after another each say where they went');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Book flights when:${LATER} \\^[a-z0-9]{6}\\n- \\[ \\] See the dentist when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n$`));
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Pay rent', 'Water plants when:notaday']);

  await open(page, 'today', ['Call the tiler', 'File the papers']);
  const beforeToday = await toastCount();
  await add(`Ring the bank when:${TODAY}`);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Call the tiler', 'File the papers', 'Ring the bank']);
  assert.equal(await toastCount(), beforeToday, 'a when of today leaves the task in Today');
  await add(`Order the cake when:${IN_A_WEEK}`);
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === beforeToday + 1)).at(-1), movedToast('today', 'tasks', { when: IN_A_WEEK }, TODAY));
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`- \\[ \\] Ring the bank when:${TODAY}\\n- \\[ \\] Order the cake when:${IN_A_WEEK}\\n$`), 'a task added outside the Inbox gets no id');

  const otherDay = dayFromToday(4);
  await open(page, 'upcoming', ['Book flights', 'Renew passport', 'See the dentist', 'Order the cake']);
  const beforeUpcoming = await toastCount();
  await add(`Paint the fence when:${otherDay}`);
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Paint the fence'), ['Paint the fence', 'Book flights', 'Renew passport', 'See the dentist', 'Order the cake']);
  assert.equal(await toastCount(), beforeUpcoming, 'another later day stays in Upcoming');
  await add(`Mow the lawn when:${TODAY}`);
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === beforeUpcoming + 1)).at(-1), 'Moved to Today');

  await open(page, 'inbox', ['Buy milk', 'Pay rent', 'Water plants when:notaday']);
  await add('Sort the shed');
  assert.deepEqual(await page.poll(ROWS, rows => rows.at(-1) === 'Sort the shed'), ['Buy milk', 'Pay rent', 'Water plants when:notaday', 'Sort the shed']);
  const beforePick = await toastCount();
  await page.evaluate(doubleClick('[data-row="0:Sort the shed"] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-card-open="when"]'));
  await page.poll(PICKER_OPEN);
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('Sort the shed')), new RegExp(`Sort the shed when:${IN_A_WEEK} \\^[a-z0-9]{6}\\n`));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Buy milk', 'Pay rent', 'Water plants when:notaday'], 'a day picked on a task just created moves it out of the Inbox');
  assert.equal((await page.poll(STAYING_TOASTS, toasts => toasts.length === beforePick + 1)).at(-1), movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY));
  assert.equal(await lastButton(), 'Undo', 'a picked when keeps Undo, as it does on a task that was already there');
});

test('a title made only of when: tokens is refused', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk'], 'precondition: the Inbox did not show');
  const add = async title => { await page.evaluate(press('n')); await page.evaluate(type(title)); await page.evaluate(RETURN); };
  await add('when:tomorrow   when:today');
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-invalid")'), 'true');
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.deepEqual(await page.evaluate(WRITES), []);
  assert.deepEqual(await page.evaluate(TASK_WRITES), []);

  await page.evaluate(type('  when:today when:tomorrow when:monday  '));
  await page.evaluate(RETURN);
  assert.equal(await page.poll(TEXT('[data-composer] .pt-error')), 'Give the task a name first.');
  assert.equal(await page.evaluate(COMPOSER_OPEN), true);
  assert.deepEqual(await page.evaluate(WRITES), []);

  await page.evaluate(type('Call the tiler when:tomorrow when:today'));
  await page.evaluate(RETURN);
  assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n');
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('Call the tiler')), new RegExp(`^- \\[ \\] Call the tiler when:${TOMORROW} \\^[a-z0-9]{6}\\n$`));
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);
  assert.equal(await page.poll(COMPOSER_OPEN, open => !open), false);
});

test('a when word is taken out of a new task\'s name', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', tasks: `- [ ] Plan the trip when:${IN_A_WEEK}\n` });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk'], 'precondition: the Inbox did not show');
  const add = async title => { await page.evaluate(press('n')); await page.evaluate(type(title)); await page.evaluate(RETURN); };
  const [y, m, d] = TODAY.split('-').map(Number);
  const week = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const weekday = offset => week[new Date(Date.UTC(y, m - 1, d + offset)).getUTCDay()];
  const onDay = dayFromToday(3);

  await add('Call mom when:tomorrow');
  assert.equal(await page.poll('window.__disk.inbox'), '- [ ] Buy milk\n', 'the Inbox file stays as it was');
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('Call mom')), new RegExp(`Call mom when:${TOMORROW} \\^[a-z0-9]{6}\\n`));
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === movedToast('inbox', 'tasks', { when: TOMORROW }, TODAY))).at(-1), movedToast('inbox', 'tasks', { when: TOMORROW }, TODAY));
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk']);

  await add('Ring the bank when:today');
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === 'Moved to Today')).at(-1), 'Moved to Today');
  await add(`See the vet when:${weekday(3)}`);
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('See the vet')), new RegExp(`See the vet when:${onDay} \\^[a-z0-9]{6}\\n`));
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === movedToast('inbox', 'tasks', { when: onDay }, TODAY))).at(-1), movedToast('inbox', 'tasks', { when: onDay }, TODAY));
  await add('Learn to sail when:someday');
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === 'Moved to Anytime')).at(-1), 'Moved to Anytime');
  const passportDay = dayFromToday(11);
  await add(`Renew passport when:${passportDay}`);
  const passportWhere = movedToast('inbox', 'tasks', { when: passportDay }, TODAY);
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === passportWhere)).at(-1), passportWhere);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Renew passport when:${passportDay}`));
  assert.doesNotMatch(await page.evaluate('window.__disk.tasks'), /when:tomorrow|when:today/);

  await add('Water plants when:notaday');
  assert.deepEqual(await page.poll(ROWS, rows => rows.at(-1) === 'Water plants when:notaday'), ['Buy milk', 'Water plants when:notaday']);

  await open(page, 'today', ['Ring the bank']);
  const beforeToday = (await page.evaluate(TOAST)).length;
  await add('Fold laundry when:today');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Ring the bank', 'Fold laundry']);
  assert.equal((await page.evaluate(TOAST)).length, beforeToday, 'a when of today leaves the task in Today');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Fold laundry when:${TODAY}\n$`));

  await add('Pack the bag when:tomorrow');
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === movedToast('today', 'tasks', { when: TOMORROW }, TODAY))).at(-1), movedToast('today', 'tasks', { when: TOMORROW }, TODAY));

  const upcoming = ['Call mom', 'Pack the bag', 'See the vet', 'Plan the trip', 'Renew passport'];
  await open(page, 'upcoming', upcoming);
  const beforeUpcoming = (await page.evaluate(TOAST)).length;
  await add('Oil the hinge when:tomorrow');
  assert.deepEqual(await page.poll(ROWS, rows => rows[2] === 'Oil the hinge'), ['Call mom', 'Pack the bag', 'Oil the hinge', ...upcoming.slice(2)]);
  assert.equal((await page.evaluate(TOAST)).length, beforeUpcoming, 'another later day stays in Upcoming');
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Oil the hinge when:${TOMORROW}\n$`));
  assert.doesNotMatch(await page.evaluate('window.__disk.tasks'), /when:tomorrow/);

  await add('Mend the gate when:nextweek');
  assert.deepEqual(await page.poll(ROWS, rows => rows.includes('Mend the gate when:nextweek')), ['Call mom', 'Pack the bag', 'Oil the hinge', 'Mend the gate when:nextweek', ...upcoming.slice(2)]);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Mend the gate when:nextweek when:${TOMORROW}\n$`));

  await open(page, 'anytime', ['Learn to sail']);
  await add('Read the manual when:tomorrow');
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1) === movedToast('anytime', 'tasks', { when: TOMORROW }, TODAY))).at(-1), movedToast('anytime', 'tasks', { when: TOMORROW }, TODAY));
  assert.deepEqual(await page.evaluate(ROWS), ['Learn to sail']);
  assert.match(await page.evaluate('window.__disk.tasks'), new RegExp(`Read the manual when:${TOMORROW}\n$`));
  await add('Sort the shed when:notaday');
  assert.deepEqual(await page.poll(ROWS, rows => rows.at(-1) === 'Sort the shed when:notaday'), ['Learn to sail', 'Sort the shed when:notaday']);
  assert.match(await page.evaluate('window.__disk.tasks'), /Sort the shed when:notaday\n$/);
});

test('ticking a task in Today completes it in Tasks.md, lowers the Today and Dock counts, and Undo brings it back', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(click('[data-list] .pt-check'));
  assert.deepEqual(await page.evaluate(BADGES), ['3', '2'], 'the Today count should drop at once, and the Inbox count stay');
  assert.deepEqual(await page.poll(TASK_WRITES, w => w.length === 1), [TASKS.replace(`- [ ] Call the tiler when:${TODAY} #call`, `- [x] Call the tiler when:${TODAY} #call done:${TODAY}`)]);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Pay the invoice', 'Renew passport']);
  assert.equal(await page.poll(DOCK, n => n === 5), 5);
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), TODAY_TITLES);
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'Undo should restore the file exactly');
  assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md is not touched');
});

test('renaming a task keeps its dates and tags, in the file its list is read from', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll(`document.querySelector(${js(RENAME)})?.value ?? null`), 'Book flights', 'the field should hold the words only');
  await page.evaluate(renameTo('Book trains'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(WRITES, w => w.length === 1), [INBOX.replace('Book flights', 'Book trains')]);
  assert.deepEqual((await page.evaluate(SIDES))[1], ['Book trains', '', 'Tomorrow']);

  await open(page, 'upcoming', UPCOMING_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  await page.poll(`document.querySelector(${js(RENAME)}) !== null`);
  await page.evaluate(renameTo('Plan the holiday'));
  await page.evaluate(press('Enter'));
  assert.deepEqual(await page.poll(TASK_WRITES, w => w.length === 1), [TASKS.replace('Plan the trip', 'Plan the holiday')]);
});

test('a Tasks.md that cannot be read says so by name, and nothing is shown or written', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: INBOX, tasksReadError: '/Users/test/Tasks/Tasks.md is not UTF-8 text, so Plaintask will not change it.' });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Tasks.md');
  assert.deepEqual(await page.evaluate(ROWS), []);
  assert.deepEqual(await page.evaluate(BADGES), ['', '']);
});

test('when the day changes, the lists are drawn for the new day the next time the window is used', { timeout: 60000 }, async t => {
  const page = await openApp(t, { tasks: `- [ ] Book flights when:${TOMORROW}\n` });
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero', 'precondition: the Inbox did not show');
  await page.evaluate(show('today'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong'), text => text !== 'Inbox zero'), 'All clear for today', 'precondition: a task for tomorrow is in Today');
  const before = (await page.evaluate(HEADER))[1];
  await page.evaluate('(Real => { window.Date = class extends Real { constructor(...args) { if (args.length) super(...args); else super(Real.now() + 36 * 3600 * 1000); } }; })(Date); window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Book flights']);
  assert.deepEqual(await page.evaluate(BADGES), ['', '1']);
  assert.notEqual((await page.evaluate(HEADER))[1], before, 'the header should show the new date');
  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)], [[], []], 'a new day writes nothing');
});

const CALLS = command => `window.__disk.calls.filter(c => c === ${js(command)}).length`;


test('a folder opened with the app or chosen in Settings replaces the list or the request for a folder', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the Inbox did not show');
  await page.evaluate('window.__disk.folder = "/Users/test/Other"; window.__disk.inbox = "- [ ] Call the tiler\\n"; window.__emit("folder-changed", "/Users/test/Other")');
  assert.deepEqual(await page.poll(ROWS, rows => rows[0] === 'Call the tiler'), ['Call the tiler'], 'the list should show the opened folder\'s Inbox');

  const none = await openApp(t, { folder: null });
  assert.equal(await none.poll(TEXT('[data-list] strong')), 'Choose a folder for your tasks', 'precondition: the app did not ask for a folder');
  await none.evaluate('window.__disk.folder = "/Users/test/Tasks"; window.__disk.inbox = "- [ ] Buy milk\\n"; window.__emit("folder-changed", "/Users/test/Tasks")');
  assert.deepEqual(await none.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'the request should give way to the opened folder\'s Inbox');
});

test('an update the check finds is offered in a toast that stays; Update opens the update window', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the Inbox did not show');
  assert.ok(await page.evaluate('window.__disk.calls.indexOf("plugin:event|listen") < window.__disk.calls.indexOf("ready")'), 'the window should listen for updates before it says it is ready, which starts the checks');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.poll(TEXT(UPDATE_TOAST + ' span')), 'Plaintask 0.3.0 is available');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.evaluate(UPDATE_TOASTS), 1, 'a second check that finds the same version should not add a second toast');
  await new Promise(resolve => setTimeout(resolve, 5600));
  assert.equal(await page.evaluate(UPDATE_TOASTS), 1, 'the toast should still show after the 5 s other toasts last');
  await page.evaluate(click(UPDATE_TOAST + ' button:not(.app__toast-close)'));
  assert.equal(await page.poll(CALLS('check_for_updates'), n => n === 1), 1, 'Update should open the update window');
  assert.equal(await page.evaluate(UPDATE_TOASTS), 0, 'the toast should go once Update is clicked');
});

test('a closed update toast comes back with the next check that finds the update', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.poll(UPDATE_TOASTS, n => n === 1), 1, 'precondition: no update toast');
  await page.evaluate(click(UPDATE_TOAST + ' .app__toast-close'));
  assert.equal(await page.evaluate(UPDATE_TOASTS), 0, 'Close should take the toast away');
  assert.equal(await page.evaluate(CALLS('check_for_updates')), 0, 'Close should not open the update window');
  await page.evaluate('window.__emit("update-available", "0.3.0")');
  assert.equal(await page.poll(UPDATE_TOASTS, n => n === 1), 1, 'the next check should offer it again');
});

test('an installed update restarts the app at once, or waits while the new-task form is open', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk'], 'precondition: the Inbox did not show');
  await page.evaluate(click('[data-head] .pt-btn'));
  assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: the form did not open');
  await page.evaluate(type('Call mum'));
  await page.evaluate('window.__emit("update-restart", null)');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await page.evaluate(CALLS('restart_for_update')), 0, 'the restart should wait while the form is open');
  await page.evaluate(RETURN);
  assert.equal(await page.poll(CALLS('restart_for_update'), n => n === 1), 1, 'the restart should happen once the task is added and the form closes');
  assert.deepEqual(await page.evaluate(WRITES), ['- [ ] Buy milk\n- [ ] Call mum\n'], 'the task typed before the restart should be saved');

  const closed = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await closed.poll(DRAWN), 'precondition: the page never asked for its window');
  await closed.evaluate('window.__emit("update-restart", null)');
  assert.equal(await closed.poll('window.__disk.calls.filter(c => c === "restart_for_update").length', n => n === 1), 1, 'with the form closed the restart should happen at once');
});

/** Opens the About window. `checkError` makes opening the update window fail with that message. */
function openAbout(t, { checkError = null } = {}) {
  const standIn = `window.__about = ${js({ checkError, calls: [] })};
    window.__TAURI_INTERNALS__ = {
      invoke: async command => {
        const about = window.__about;
        about.calls.push(command);
        if (command === 'app_version') return '0.2.0';
        if (command === 'check_for_updates') { if (about.checkError) throw about.checkError; return null; }
        throw new Error('the page asked for a command the app does not have: ' + command);
      } };`;
  return openSite(t, SITE, 300, 320, { before: standIn, page: 'about.html' });
}
const STATUS = TEXT('[data-status]');
const BUTTON = TEXT('[data-button] .pt-btn');

test('About shows the version, and Check for Updates opens the update window', { timeout: 60000 }, async t => {
  const page = await openAbout(t);
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0');
  assert.equal(await page.evaluate(BUTTON), 'Check for Updates');
  assert.deepEqual(await page.evaluate('window.__about.calls.filter(c => c === "check_for_updates")'), [], 'opening About should not check by itself');
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.equal(await page.poll('window.__about.calls.filter(c => c === "check_for_updates").length', n => n === 1), 1);
  assert.equal(await page.evaluate(STATUS), '');
});

test('About fits its window, with the button and status inside it', { timeout: 60000 }, async t => {
  const page = await openAbout(t, { checkError: 'updates need the built app' });
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0', 'precondition: the version did not show');
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.ok(await page.poll(STATUS, s => s?.startsWith('Could')), 'precondition: the status did not show');
  const bottom = await page.evaluate('Math.ceil(document.querySelector("[data-status]").getBoundingClientRect().bottom)');
  const height = await page.evaluate('window.innerHeight');
  assert.ok(bottom <= height, `the status ends at ${bottom}px, below the ${height}px window`);
});

test('About says why the update window could not open', { timeout: 60000 }, async t => {
  const page = await openAbout(t, { checkError: 'updates need the built app' });
  assert.equal(await page.poll(TEXT('[data-version]')), 'Version 0.2.0', 'precondition: the version did not show');
  await page.evaluate(click('[data-button] .pt-btn'));
  assert.equal(await page.poll(STATUS, s => s?.startsWith('Could')), 'Could not check for updates: updates need the built app');
});

/** Opens the Settings window. `folder` is the app's task folder and `cliFolder` the `plaintask` command's, null for none;
    `pick` is the folder the open panel will return; `linkError` and `cliError` make linking the command, or reading its folder, fail with that message;
    `sync` holds the Pro sync `records` by name, the `status` file's text and the stub server's `answers` by route. */
function openSettings(t, { folder = '/Users/test/Tasks', cliFolder = null, pick = null, linkError = null, cliError = null, sync = {} } = {}) {
  const standIn = `window.__settings = ${js({ folder, cliFolder, pick, linkError, cliError, calls: [] })};
    window.__sync = ${syncState(sync)};${SYNC_NET}
    const callbacks = new Map(), listeners = new Map(); let nextId = 1;
    window.__emit = (event, payload) => { for (const id of listeners.get(event) ?? []) callbacks.get(id)({ event, id, payload }); };
    window.__TAURI_INTERNALS__ = { transformCallback: cb => { const id = nextId++; callbacks.set(id, cb); return id; }, invoke: async (command, args) => {
      const app = window.__settings;
      app.calls.push(command);
      if (command === 'plugin:event|listen') { listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]); return args.handler; }
      if (command === 'task_folder') return app.folder;
      if (command === 'cli_folder') { if (app.cliError) throw app.cliError; return app.cliFolder; }
      if (command === 'choose_folder') { if (app.pick) app.folder = app.pick; return app.pick; }
      if (command === 'link_cli') { if (app.linkError) throw app.linkError; if (!app.folder) throw 'No task folder is chosen yet.'; return (app.cliFolder = app.folder); }
      const sync = window.__sync;
      if (command === 'plugin:event|emit' || command === 'plugin:event|emit_to') { sync.emitted.push(args.event); sync.order.push('emit ' + args.event); return null; }
      if (command === 'read_sync_record') return sync.records[args.name] ?? null;
      if (command === 'write_sync_record') { sync.records[args.name] = args.text; sync.recordWrites.push(args.name); sync.order.push('write ' + args.name); return null; }
      if (command === 'read_sync_status') return sync.status;
      if (command === 'publish_sync_status') { sync.published.push(args); return null; }
      if (command === 'sync_generation') return sync.generation;
      if (command === 'sign_out_sync') { if (args.generation != null && args.generation !== sync.generation) { sync.order.push('sign_out_sync from generation ' + args.generation); return null; } sync.signOuts.push(args.reason ?? null); sync.order.push('sign_out_sync'); sync.generation += 1; sync.records = {}; return null; }
      if (command === 'device_name') return 'Ada\\'s MacBook Air';
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, SITE, 520, 280, { before: standIn, page: 'settings.html' });
}
const SETTING = (row, part) => TEXT(`[data-row="${row}"] [data-${part}]`);
const SETTINGS = `['folder', 'cli'].map(row => document.querySelector('[data-row="' + row + '"] [data-value]').textContent)`;
const SETTINGS_CALLS = command => `window.__settings.calls.filter(c => c === ${js(command)}).length`;
const SHOWN = values => values[0] !== '';

test('Settings shows the task folder and the folder the plaintask command uses, each with one button', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { cliFolder: '/Users/test/Other' });
  assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', '/Users/test/Other']);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("h2")].map(h => h.textContent)'), ['Task folder', 'Command line', 'Connect an agent', 'Pro sync']);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".pt-btn")].map(b => b.textContent)'), ['Change…', 'Link', 'Copy command', 'Copy configuration', 'I\'m using Codex', 'Sign in…']);
  assert.deepEqual([await page.evaluate(SETTINGS_CALLS('choose_folder')), await page.evaluate(SETTINGS_CALLS('link_cli'))], [0, 0], 'opening Settings should change nothing');

  const none = await openSettings(t, { folder: null });
  assert.deepEqual(await none.poll(SETTINGS, SHOWN), ['No folder chosen yet.', 'The plaintask command has no folder yet.']);
});

test('Change… in Settings opens the folder panel and shows the folder picked there', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { pick: '/Users/test/Other' });
  assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', 'The plaintask command has no folder yet.'], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="folder"] .pt-btn'));
  assert.equal(await page.poll(SETTING('folder', 'value'), path => path !== '/Users/test/Tasks'), '/Users/test/Other');
  assert.equal(await page.evaluate(SETTINGS_CALLS('choose_folder')), 1);
  assert.equal(await page.evaluate(SETTINGS_CALLS('link_cli')), 0, 'a new task folder should not link the command by itself');

  const cancelled = await openSettings(t);
  assert.deepEqual(await cancelled.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', 'The plaintask command has no folder yet.'], 'precondition: the folders did not show');
  await cancelled.evaluate(click('[data-row="folder"] .pt-btn'));
  assert.equal(await cancelled.poll(SETTINGS_CALLS('choose_folder'), n => n === 1), 1, 'precondition: the button did not open the folder panel');
  assert.equal(await cancelled.evaluate(SETTING('folder', 'value')), '/Users/test/Tasks', 'a cancelled panel should leave the folder as it is');
});

test('Link in Settings makes the task folder the plaintask command\'s folder and says so in the window', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { cliFolder: '/Users/test/Other' });
  assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', '/Users/test/Other'], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.equal(await page.poll(SETTING('cli', 'status'), said => said !== ''), 'Linked. The plaintask command uses the task folder.');
  assert.deepEqual(await page.evaluate(SETTINGS), ['/Users/test/Tasks', '/Users/test/Tasks']);
  assert.equal(await page.evaluate(SETTINGS_CALLS('link_cli')), 1);
  await page.evaluate('window.dispatchEvent(new Event("focus"))');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(await page.evaluate(SETTING('cli', 'status')), 'Linked. The plaintask command uses the task folder.', 'the result should stay while it is still so');
  await page.evaluate('window.__settings.folder = "/Users/test/Third"; window.__emit("folder-changed", "/Users/test/Third")');
  assert.equal(await page.poll(SETTING('cli', 'status'), said => said === ''), '', 'the result should go once the task folder is another one');
  assert.deepEqual(await page.evaluate(SETTINGS), ['/Users/test/Third', '/Users/test/Tasks']);
});

test('a link from Settings that fails, or is asked for before a folder is chosen, says why in the window', { timeout: 60000 }, async t => {
  const refused = 'Could not write in /Users/test/.config/plaintask: Operation not permitted. In a terminal, run: plaintask folder \'/Users/test/Tasks\'';
  const page = await openSettings(t, { linkError: refused });
  assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', 'The plaintask command has no folder yet.'], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.equal(await page.poll(SETTING('cli', 'status'), said => said !== ''), refused);
  assert.equal(await page.evaluate(SETTING('cli', 'value')), 'The plaintask command has no folder yet.');

  const none = await openSettings(t, { folder: null });
  assert.deepEqual(await none.poll(SETTINGS, SHOWN), ['No folder chosen yet.', 'The plaintask command has no folder yet.'], 'precondition: the folders did not show');
  await none.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.equal(await none.poll(SETTING('cli', 'status'), said => said !== ''), 'No task folder is chosen yet.');
});

test('Settings shows a folder changed from outside it: one opened with the app, and the command\'s when the window is used again', { timeout: 60000 }, async t => {
  const page = await openSettings(t);
  assert.deepEqual(await page.poll(SETTINGS, SHOWN), ['/Users/test/Tasks', 'The plaintask command has no folder yet.'], 'precondition: the folders did not show');
  await page.evaluate('window.__settings.folder = "/Users/test/Other"; window.__emit("folder-changed", "/Users/test/Other")');
  assert.equal(await page.poll(SETTING('folder', 'value'), path => path !== '/Users/test/Tasks'), '/Users/test/Other');
  await page.evaluate('window.__settings.cliFolder = "/Users/test/Tasks"; window.dispatchEvent(new Event("focus"))');
  assert.equal(await page.poll(SETTING('cli', 'value'), path => path.startsWith('/')), '/Users/test/Tasks');
});

test('Settings says why the command\'s folder could not be read, and still shows the task folder', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { cliError: 'Could not read /Users/test/.config/plaintask/folder: Permission denied (os error 13)' });
  assert.equal(await page.poll(SETTING('cli', 'status'), said => said !== ''), 'Could not read /Users/test/.config/plaintask/folder: Permission denied (os error 13)');
  assert.equal(await page.evaluate(SETTING('folder', 'value')), '/Users/test/Tasks');
});

const LAST_LINE = 'Math.ceil(document.querySelector(\'[data-row="cli"] [data-status]\').getBoundingClientRect().bottom)';

test('Settings fits its window, with the result of a link inside it', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { folder: '/Users/test/Documents/Plaintask/My tasks', cliFolder: '/Users/test/Tasks' });
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.ok(await page.poll(SETTING('cli', 'status'), said => said !== ''), 'precondition: the result did not show');
  const [bottom, height] = [await page.evaluate(LAST_LINE), await page.evaluate('window.innerHeight')];
  assert.ok(bottom <= height, `the last line ends at ${bottom}px, below the ${height}px window`);
});

test('Settings wraps paths and a refusal too long for its window, and scrolls down to the last line', { timeout: 60000 }, async t => {
  const long = '/Users/test/Library/Mobile Documents/com~apple~CloudDocs/Notes and plans/Plaintask/My tasks';
  const refused = `Could not write in /Users/test/.config/plaintask: Operation not permitted. In a terminal, run: plaintask folder '${long}'`;
  const page = await openSettings(t, { folder: long, cliFolder: long + '/A_folder_name_with_no_space_in_it_that_is_wider_than_the_window_by_itself', linkError: refused });
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(click('[data-row="cli"] .pt-btn'));
  assert.equal(await page.poll(SETTING('cli', 'status'), said => said !== ''), refused, 'precondition: the refusal did not show');
  const [width, height, scrolled] = await page.evaluate('[window.innerWidth, window.innerHeight, document.querySelector("[data-settings]").scrollWidth]');
  assert.ok(scrolled <= width, `the page is ${scrolled}px wide in a ${width}px window`);
  assert.ok(await page.evaluate(LAST_LINE) > height, 'precondition: the refusal fits, so nothing needs to scroll');
  await page.evaluate('document.querySelector("[data-settings]").scrollTo(0, 100000)');
  assert.ok(await page.evaluate(LAST_LINE) <= height, 'the last line should be reachable by scrolling');
});

/** Keeps what the page copies in `window.__copied`; `refuse` makes each copy fail, as WebKit does without a click. */
const CLIPBOARD = refuse => `window.__copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
  if (${refuse}) throw new DOMException('The request is not allowed.', 'NotAllowedError');
  window.__copied.push(text);
} } })`;
const AGENT = part => `document.querySelector('[data-row="agent"] ${part}')`;
const AGENT_SAID = said => said !== '';

test('Settings shows how to connect an agent app, and copies the command and the config as shown', { timeout: 60000 }, async t => {
  const page = await openSettings(t);
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(CLIPBOARD(false));
  const json = '{\n  "mcpServers": {\n    "plaintask": {\n      "command": "plaintask-mcp"\n    }\n  }\n}';
  const codex = '[mcp_servers.plaintask]\ncommand = "plaintask-mcp"';
  assert.equal(await page.evaluate(AGENT('[data-install]') + '.textContent'), 'npm install --global plaintask');
  assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), json);
  assert.match(await page.evaluate(AGENT('[data-where]') + '.textContent'), /\.mcp\.json in your project for Claude Code or ~\/\.cursor\/mcp\.json for Cursor/);

  await page.evaluate(click('[data-row="agent"] [data-copy-install] .pt-btn'));
  assert.equal(await page.poll(SETTING('agent', 'status'), AGENT_SAID), 'Copied.');
  await page.evaluate(click('[data-row="agent"] [data-switch] .pt-btn'));
  assert.equal(await page.evaluate(SETTING('agent', 'status')), '', 'a new config is not copied yet');
  assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), codex);
  assert.match(await page.evaluate(AGENT('[data-where]') + '.textContent'), /~\/\.codex\/config\.toml/);
  assert.equal(await page.evaluate(AGENT('[data-switch]') + '.textContent'), 'I\'m using another app');
  await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
  assert.equal(await page.poll(SETTING('agent', 'status'), AGENT_SAID), 'Copied.');
  await page.evaluate(click('[data-row="agent"] [data-switch] .pt-btn'));
  assert.equal(await page.evaluate(AGENT('[data-config]') + '.textContent'), json);
  await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
  assert.equal(await page.poll(SETTING('agent', 'status'), AGENT_SAID), 'Copied.');
  assert.deepEqual(await page.evaluate('window.__copied'), ['npm install --global plaintask', codex, json]);
});

test('a copy in Settings that fails says to select the text', { timeout: 60000 }, async t => {
  const page = await openSettings(t);
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  await page.evaluate(CLIPBOARD(true));
  await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
  assert.equal(await page.poll(SETTING('agent', 'status'), AGENT_SAID), 'Could not copy. Select the text and press ⌘C.');
  assert.equal(await page.evaluate(`getComputedStyle(${AGENT('[data-config]')}).userSelect`), 'text');
});

const WINDOW_HEIGHT = Number(/inner_size\(520\.0, (\d+)\.0\)/.exec(readFileSync(new URL('../apps/desktop/src-tauri/src/settings.rs', import.meta.url), 'utf8'))[1]) - 32;

test('the Settings window shows every row without scrolling when Pro sync is off', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { folder: '/Users/test/Documents/Plaintask/My tasks', cliFolder: '/Users/test/Tasks' });
  assert.ok((await page.poll(SETTINGS, SHOWN))[0], 'precondition: the folders did not show');
  assert.equal(await page.poll(SETTING('sync', 'value'), value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
  await page.evaluate(CLIPBOARD(false));
  await page.evaluate(click('[data-row="agent"] [data-copy-config] .pt-btn'));
  assert.equal(await page.poll(SETTING('agent', 'status'), AGENT_SAID), 'Copied.');
  const needed = await page.evaluate('document.querySelector("[data-settings]").scrollHeight');
  assert.ok(needed <= WINDOW_HEIGHT, `Settings needs ${needed}px and its window gives the page ${WINDOW_HEIGHT}px: change inner_size in settings.rs`);
});

const ACCOUNT_KEY = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
const SEALED = 'AQcHBwcHBwcHBwcHB2AMLqZCRZlQS-HQhgctAf5WW0s5zg1UMN2lr81Y-XBIs3TKI6rx-zXb9uYYALDGGQ';
const RECOVERY_WORDS = 'legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth title';
const INBOX_ID = 'MK3nG8dQm6ZikRFFxJgpOJgfcn6Wp9fdmqblxi7lQyI';
const INBOX_BOX = 'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgD-Bu_-iUVawrzksDyVxhZBkjQ6WrJdVYYWqNoQILp8RHWXwT-8RCo';
const INBOX_BOX_2 = 'AQcHBwcHBwcHBwcHBxlDUyChHFek1O76qB98fjPPpEgD-Bu_-iUVawrzksDyVxhZBkjQ6WrJegv9GfkGMx3IKO9UnOwadcGGVfY6phD2KLdkExBmvCsEBQ';
const MAC_NAMES = {
  'dev-a': 'AQcHBwcHBwcHBwcHByMFQiXoHlOr1cPt6Rk4HXafHALNbOn9pmALN2VnZU-ixg',
  'dev-b': 'AQcHBwcHBwcHBwcHBzEVVmbyUT6j--DhC0JLTH0Bt-nunxqkM9jXBg',
  'dev-c': 'AQcHBwcHBwcHBwcHBy0NRyLWX33q2-js7xjfQlw2O5MBATmn59_JjEY',
};
const TOKEN = 'pt1.cus_test.secret';
const DEVICE = JSON.stringify({ token: TOKEN, device: 'dev-a', accountKey: ACCOUNT_KEY, folder: '/Users/test/Tasks' });
const MACS = { status: 200, body: { devices: [
  { id: 'dev-a', name: MAC_NAMES['dev-a'], signedIn: true, lastSeen: 0, current: true },
  { id: 'dev-b', name: MAC_NAMES['dev-b'], signedIn: true, lastSeen: 0, current: false },
  { id: 'dev-c', name: MAC_NAMES['dev-c'], signedIn: false, lastSeen: 0, current: false },
] } };
const SIGN_IN = {
  'POST /v1/sign-in-code': { status: 202, body: {} },
  'POST /v1/sign-in': { status: 200, body: { token: TOKEN, device: 'dev-a' } },
  'GET /v1/devices': MACS,
  'PUT /v1/devices/dev-a/name': { status: 204 },
};
const refusal = (status, error, extra = {}) => ({ status, body: { error, message: 'The server refused with ' + error + '.', ...extra } });

const SYNC = '[data-row="sync"]';
const SYNC_VALUE = SETTING('sync', 'value');
const SYNC_SAID = SETTING('sync', 'status');
const SHOWN_WORDS = `(document.querySelector('${SYNC} [data-words]')?.innerText ?? '').match(/[a-z]+/g) ?? []`;
const SYNC_ROUTES = 'window.__sync.requests.map(r => r.route)';
const RECORD = name => `window.__sync.records[${js(name)}] ?? null`;
const syncButton = label => `[...document.querySelectorAll('${SYNC} .pt-btn')].find(b => b.textContent === ${js(label)}).click()`;
const fill = (selector, text) => `(() => { const field = document.querySelector('${SYNC} ' + ${js(selector)}); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); field.form.requestSubmit(); })()`;
const wordsOf = record => { const words = JSON.parse(record).words; return words === undefined ? undefined : (Array.isArray(words) ? words : words.split(/\s+/)); };

async function signInTo(page) {
  assert.equal(await page.poll(SYNC_VALUE, value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
  await page.evaluate(syncButton('Sign in…'));
  assert.ok(await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`), 'Sign in… did not ask for the email');
  await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
  assert.ok(await page.poll(`document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`), 'Send code did not ask for the sign-in code');
  await page.evaluate(fill('input[autocomplete="one-time-code"]', '123456'));
}

test('Settings signs this Mac in to Pro sync with the email, the code and the 24 words', { timeout: 120000 }, async t => {
  const first = await openSettings(t, { sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': refusal(404, 'none'), 'PUT /v1/account-key': { status: 201, hold: true } } } });
  await signInTo(first);
  assert.equal(await first.poll('window.__sync.held'), 'PUT /v1/account-key', 'the first Mac did not store a sealed account key');
  const asked = await first.evaluate('window.__sync.requests');
  assert.deepEqual(asked.filter(r => r.route.startsWith('POST')).map(r => [r.route, r.body]), [['POST /v1/sign-in-code', { email: 'ada@example.com' }], ['POST /v1/sign-in', { email: 'ada@example.com', code: '123456' }]]);
  assert.equal(asked.find(r => r.route === 'PUT /v1/account-key').auth, 'Bearer ' + TOKEN);
  assert.deepEqual(await first.evaluate(SHOWN_WORDS), [], 'the words showed before the server stored the key');
  assert.equal(await first.evaluate(RECORD('device.json')), null, 'device.json was written before the server stored the key');
  await first.evaluate('window.__sync.release()');
  const shown = await first.poll(SHOWN_WORDS, words => words.length === 24);
  assert.equal(shown.length, 24, 'the 24 words did not show once the key was stored');
  const kept = await first.evaluate(RECORD('device.json'));
  assert.ok(kept, 'device.json was not written');
  assert.deepEqual(wordsOf(kept), shown, 'device.json does not hold the words until the tick');
  assert.deepEqual([JSON.parse(kept).token, JSON.parse(kept).device, JSON.parse(kept).folder], [TOKEN, 'dev-a', '/Users/test/Tasks']);
  assert.deepEqual(await first.evaluate('window.__sync.emitted'), [], 'the main window was told to sync before the words were written down');

  const reopened = await openSettings(t, { sync: { records: { 'device.json': kept }, answers: { 'GET /v1/devices': MACS } } });
  assert.deepEqual(await reopened.poll(SHOWN_WORDS, words => words.length === 24), shown, 'a window closed before the tick did not show the words again');
  await reopened.evaluate(`document.querySelector('${SYNC} input[type="checkbox"]').click()`);
  const ticked = await reopened.poll(RECORD('device.json'), record => record !== null && wordsOf(record) === undefined);
  assert.equal(wordsOf(ticked), undefined, 'the tick did not drop the words from device.json');
  assert.equal(JSON.parse(ticked).accountKey, JSON.parse(kept).accountKey);
  assert.deepEqual(await reopened.poll('window.__sync.order.filter(step => !step.includes(" /v1/"))', order => order.includes('emit sync-account')), ['write device.json', 'emit sync-account']);
  assert.deepEqual(await reopened.poll(SHOWN_WORDS, words => words.length === 0), [], 'the words stayed on screen after the tick');

  const second = await openSettings(t, { sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': { status: 200, body: { sealed: SEALED } } } } });
  await signInTo(second);
  assert.ok(await second.poll(`document.querySelector('${SYNC} textarea') !== null`), 'the second Mac did not ask for the 24 words');
  assert.deepEqual(await second.evaluate(SHOWN_WORDS), [], 'the second Mac showed words of its own');
  assert.equal(await second.evaluate('window.__sync.requests.some(r => r.route === "PUT /v1/account-key")'), false, 'the second Mac stored a key over the first');
  const wrong = [
    [RECOVERY_WORDS.replace('sausage worth useful', 'sausage plaintask useful'), 'Word 7 is not a recovery key word.'],
    [Array(24).fill('abandon').join(' '), 'These words do not make a recovery key. Check each word.'],
    [Array(23).fill('zoo').join(' ') + ' vote', 'These words do not open this account\'s key.'],
  ];
  for (const [words, said] of wrong) {
    await second.evaluate(`document.querySelector('${SYNC} [data-status]').textContent = ''`);
    await second.evaluate(fill('textarea', words));
    assert.equal(await second.poll(SYNC_SAID, text => text !== ''), said, words);
    assert.equal(await second.evaluate(RECORD('device.json')), null, 'wrong words wrote device.json: ' + words);
  }
  await second.evaluate(fill('textarea', RECOVERY_WORDS));
  const opened = await second.poll(RECORD('device.json'));
  assert.ok(opened, 'the right words did not write device.json');
  assert.equal(JSON.parse(opened).accountKey, ACCOUNT_KEY, 'the words did not open the sealed account key');
  assert.equal(wordsOf(opened), undefined, 'the second Mac kept words it was given');
  assert.deepEqual(await second.poll('window.__sync.emitted', emitted => emitted.length > 0), ['sync-account']);

  const racing = await openSettings(t, { sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': [refusal(404, 'none'), { status: 200, body: { sealed: SEALED } }], 'PUT /v1/account-key': refusal(409, 'taken') } } });
  await signInTo(racing);
  assert.ok(await racing.poll(`document.querySelector('${SYNC} textarea') !== null`), 'a Mac that lost the race for the key did not ask for the first Mac\'s words');
  assert.deepEqual(await racing.evaluate(SHOWN_WORDS), [], 'a Mac that lost the race showed its own words');
  await racing.evaluate(fill('textarea', RECOVERY_WORDS));
  assert.equal(JSON.parse(await racing.poll(RECORD('device.json')) ?? '{}').accountKey, ACCOUNT_KEY);

  const none = await openSettings(t, { folder: null, sync: { answers: SIGN_IN } });
  assert.equal(await none.poll(SYNC_VALUE, value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
  await none.evaluate(syncButton('Sign in…'));
  assert.equal(await none.poll(SYNC_SAID, text => text !== ''), 'Choose a task folder first.');
  assert.deepEqual(await none.evaluate(SYNC_ROUTES), []);
});

test('a sync write re-reads the window, and one during a rename re-reads when the rename ends', { timeout: 60000 }, async t => {
  const page = await openApp(t, { sync: { records: { 'device.json': DEVICE }, answers: {
    'GET /v1/uploads?after=0': { status: 200, body: { seq: 1, files: [{ id: INBOX_ID, version: 1, device: 'dev-b', box: INBOX_BOX }], more: false } },
    'GET /v1/uploads?after=1': { status: 200, body: { seq: 1, files: [], more: false } },
    'GET /v1/devices': MACS,
    'PUT /v1/devices/dev-a/name': { status: 204 },
  } } });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy oat milk'], 'the pulled Inbox.md did not show');
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy oat milk\n');

  await page.evaluate(press('j'));
  await page.evaluate(press('Enter'));
  assert.equal(await page.poll(EDITING), true, 'precondition: the rename field did not open');
  await page.evaluate(renameTo('Buy oat milk and bread'));
  await page.evaluate(`window.__sync.answers['GET /v1/uploads?after=1'] = ${js({ status: 200, body: { seq: 2, files: [{ id: INBOX_ID, version: 2, device: 'dev-b', box: INBOX_BOX_2 }], more: false } })}; window.__notice(2)`);
  assert.equal(await page.poll('window.__disk.inbox', text => text.includes('Call mom')), '- [ ] Buy oat milk\n- [ ] Call mom\n', 'the second pull was not written');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await page.evaluate(`document.querySelector(${js(RENAME)})?.value ?? null`), 'Buy oat milk and bread', 'the sync write redrew over the open rename');
  await page.evaluate(press('Escape'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Buy oat milk', 'Call mom'], 'the window did not re-read once the rename ended');
});

test('two sign-in changes heard at once leave one sync engine running', { timeout: 60000 }, async t => {
  const page = await openApp(t, { sync: { records: { 'device.json': DEVICE }, answers: {
    'GET /v1/uploads?after=0': { status: 200, body: { seq: 0, files: [], more: false } },
    'PUT /v1/devices/dev-a/name': { status: 204 },
  } } });
  const OPEN = 'window.__sockets.filter(socket => socket.readyState === 1).length';
  const HELD = 'window.__heldNames.length';
  assert.equal(await page.poll(OPEN, open => open === 1), 1, 'precondition: the engine the launch started did not open its socket');
  await page.evaluate(`(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__heldNames = [];
    window.__TAURI_INTERNALS__.invoke = (command, args) => command === 'device_name'
      ? new Promise(resolve => window.__heldNames.push(() => resolve(invoke(command, args))))
      : invoke(command, args);
  })()`);
  await page.evaluate(`window.__emit('sync-account'); window.__emit('sync-account')`);
  assert.equal(await page.poll(HELD, held => held === 2), 2, 'precondition: the two starts did not both ask for this Mac\'s name');
  await page.evaluate('window.__heldNames[1]()');
  assert.equal(await page.poll(OPEN, open => open === 1), 1, 'precondition: the later start did not open a socket');
  await page.evaluate('window.__heldNames[0]()');

  const before = await page.evaluate(`(() => { const before = window.__sockets.length; window.__emit('sync-account'); return before; })()`);
  assert.equal(await page.poll(HELD, held => held === 3), 3, 'precondition: a third start did not ask for this Mac\'s name');
  await page.evaluate('window.__heldNames[2]()');
  const NEWEST_OPEN = `window.__sockets.length > ${before} && window.__sockets.slice(${before}).every(socket => socket.readyState === 1)`;
  assert.ok(await page.poll(NEWEST_OPEN), 'precondition: the third start did not open a socket');
  assert.equal(await page.evaluate(OPEN), 1, 'an engine an earlier start made was never stopped');
});

test('a signed_out notice heard after this Mac already signed out does not sign it out again', { timeout: 60000 }, async t => {
  const page = await openApp(t, { sync: { records: { 'device.json': DEVICE }, answers: {
    'GET /v1/uploads?after=0': { status: 200, body: { seq: 0, files: [], more: false } },
    'PUT /v1/devices/dev-a/name': { status: 204 },
  } } });
  const OPEN = 'window.__sockets.filter(socket => socket.readyState === 1).length';
  assert.equal(await page.poll(OPEN, open => open === 1), 1, 'precondition: the engine did not open its socket');

  await page.evaluate(`window.__sync.generation = 2; for (const socket of window.__sockets) if (socket.readyState === 1) socket.tell(new MessageEvent('message', { data: JSON.stringify({ error: 'signed_out', message: 'This Mac is signed out of Pro sync.' }) }))`);

  assert.deepEqual(await page.poll('window.__sync.order.filter(step => step.startsWith("sign_out_sync"))', steps => steps.length > 0), ['sign_out_sync from generation 1'], 'the engine did not say which generation it signed out from');
  assert.deepEqual(await page.evaluate('window.__sync.signOuts'), [], 'a sign-out from an older generation wrote the signed-out error');
});

const SIDEBAR_SYNC = '(e => e && [e.getAttribute("role"), e.textContent])(document.querySelector("[data-sync-status]"))';
const syncStatus = (state, message = '') => `({ v: 1, state: ${js(state)}, message: ${js(message)}, folder: '/Users/test/Tasks', since: Date.now(), synced: Date.now(), updated: Date.now() })`;
const SIGNED_OUT = 'This Mac was signed out of Pro sync. Sign in again in Settings.';

test('the sidebar foot and Settings show the sync status line', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(`window.__emit('sync-status', ${syncStatus('syncing')})`);
  assert.deepEqual(await page.poll(SIDEBAR_SYNC, line => line?.[1] === 'Syncing…'), ['status', 'Syncing…']);
  await page.evaluate(`window.__emit('sync-status', ${syncStatus('error', SIGNED_OUT)})`);
  assert.deepEqual(await page.poll(SIDEBAR_SYNC, line => line?.[1] !== 'Syncing…'), ['status', 'Sync error: ' + SIGNED_OUT]);

  const status = JSON.stringify({ v: 1, state: 'error', message: SIGNED_OUT, folder: '/Users/test/Tasks', since: Date.now(), synced: 0, updated: Date.now() });
  const settings = await openSettings(t, { sync: { records: { 'device.json': DEVICE }, status, answers: { 'GET /v1/devices': MACS } } });
  assert.equal(await settings.poll(SYNC_VALUE, value => value?.startsWith('Sync error')), 'Sync error: ' + SIGNED_OUT, 'Settings did not show the status file\'s line at open');
  await settings.evaluate(`window.__emit('sync-status', ${syncStatus('syncing')})`);
  assert.equal(await settings.poll(SYNC_VALUE, value => value === 'Syncing…'), 'Syncing…', 'Settings missed the sync-status event');
});

test('Settings says each sign-in refusal in plain words', { timeout: 120000 }, async t => {
  const cases = [
    ['no customer', { 'POST /v1/sign-in-code': refusal(404, 'no_customer') }, 'no_customer',
      said => assert.equal(said, 'No Plaintask Pro subscription uses this email. Use the email you paid with. If you paid in the last few minutes, try again in a minute.')],
    ['too many codes', { 'POST /v1/sign-in-code': refusal(429, 'too_many', { retryAfter: 1800 }) }, 'too_many', said => assert.match(said, /minute/)],
    ['email failed', { 'POST /v1/sign-in-code': refusal(502, 'email_failed') }, 'email_failed', said => assert.match(said, /try again in a few minutes/i)],
    ['Stripe unavailable', { 'POST /v1/sign-in-code': refusal(503, 'stripe_unavailable') }, 'stripe_unavailable', said => assert.match(said, /try again in a few minutes/i)],
    ['a wrong code', { 'POST /v1/sign-in': refusal(401, 'wrong_code', { left: 3 }) }, 'wrong_code', said => assert.match(said, /\b3\b/)],
    ['too many code checks', { 'POST /v1/sign-in': refusal(429, 'too_many', { retryAfter: 1800 }) }, 'too_many', said => assert.match(said, /minute/)],
    ['try again', { 'POST /v1/sign-in': refusal(503, 'try_again') }, 'try_again', said => assert.match(said, /new code/i)],
  ];
  for (const [name, answers, code, check] of cases) {
    const page = await openSettings(t, { sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': refusal(404, 'none'), ...answers } } });
    assert.equal(await page.poll(SYNC_VALUE, value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
    await page.evaluate(syncButton('Sign in…'));
    assert.ok(await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`), name + ': Sign in… did not ask for the email');
    await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
    if (answers['POST /v1/sign-in']) {
      assert.ok(await page.poll(`document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`), name + ': Send code did not ask for the code');
      await page.evaluate(fill('input[autocomplete="one-time-code"]', '123456'));
    }
    const said = await page.poll(SYNC_SAID, text => text !== '');
    assert.notEqual(said, '', name + ': Settings said nothing');
    check(said);
    assert.equal(said.includes(code), false, name + ': Settings showed the code ' + code);
    assert.equal(/[{}]|The server refused|123456/.test(said), false, name + ': Settings showed a raw answer: ' + said);
  }

  const noAt = await openSettings(t, { sync: { answers: SIGN_IN } });
  assert.equal(await noAt.poll(SYNC_VALUE, value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
  await noAt.evaluate(syncButton('Sign in…'));
  assert.ok(await noAt.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`), 'Sign in… did not ask for the email');
  await noAt.evaluate(`(() => { const field = document.querySelector('${SYNC} input[type="email"]'); field.type = 'text'; field.value = 'ada.example.com'; field.dispatchEvent(new Event('input', { bubbles: true })); field.form.requestSubmit(); })()`);
  const said = await noAt.poll(SYNC_SAID, text => text !== '');
  assert.notEqual(said, '', 'an email with no @ got no answer');
  assert.equal(said.includes('bad_email'), false, said);
  assert.deepEqual(await noAt.evaluate(SYNC_ROUTES), [], 'an email with no @ was sent');
});

test('Settings keeps the code form and sends nothing for a sign-in code that is not 6 digits', { timeout: 60000 }, async t => {
  const page = await openSettings(t, { sync: { answers: { ...SIGN_IN, 'GET /v1/account-key': refusal(404, 'none') } } });
  assert.equal(await page.poll(SYNC_VALUE, value => value === 'Off'), 'Off', 'precondition: Settings did not show Pro sync as Off');
  await page.evaluate(syncButton('Sign in…'));
  assert.ok(await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`), 'Sign in… did not ask for the email');
  await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
  const CODE_FIELD = `document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`;
  assert.ok(await page.poll(CODE_FIELD), 'Send code did not ask for the sign-in code');
  for (const typo of ['12345', '12a456']) {
    await page.evaluate(`document.querySelector('${SYNC} [data-status]').textContent = ''`);
    await page.evaluate(fill('input[autocomplete="one-time-code"]', typo));
    const said = await page.poll(SYNC_SAID, text => text !== '');
    assert.match(said, /6 digits/, typo + ': Settings did not say a sign-in code has 6 digits');
    assert.doesNotMatch(said, /expired|new code/i, typo + ': Settings sent the person back for a new code');
    assert.equal(await page.evaluate(CODE_FIELD), true, typo + ': Settings left the code form');
  }
  assert.deepEqual(await page.evaluate(SYNC_ROUTES), ['POST /v1/sign-in-code'], 'a code that is not 6 digits was sent');
});

const MAC_LIST = `[...document.querySelectorAll('${SYNC} [data-macs] li')].map(li => [li.textContent, li.querySelector('.pt-btn')?.textContent ?? null])`;
const signOutMac = index => `document.querySelectorAll('${SYNC} [data-macs] li')[${index}].querySelector('.pt-btn').click()`;
const SIGN_OUT_STEPS = 'window.__sync.order.filter(step => step.startsWith("DELETE") || step === "sign_out_sync" || step === "emit sync-account")';

test('Settings lists each Mac and signs one out', { timeout: 120000 }, async t => {
  const answers = { 'GET /v1/devices': MACS, 'DELETE /v1/devices/dev-a': { status: 204 }, 'DELETE /v1/devices/dev-b': { status: 204 } };
  const page = await openSettings(t, { sync: { records: { 'device.json': DEVICE }, answers } });
  const macs = await page.poll(MAC_LIST, list => list.length === 3);
  assert.equal(macs.length, 3, 'Settings did not list the three Macs');
  assert.deepEqual(macs.map(([text, button]) => [['Ada\'s MacBook Air', 'Studio iMac', 'Old Mac mini'].find(name => text.includes(name)) ?? text, button]),
    [['Ada\'s MacBook Air', 'Sign out'], ['Studio iMac', 'Sign out'], ['Old Mac mini', null]]);

  await page.evaluate(signOutMac(1));
  assert.deepEqual(await page.poll(SIGN_OUT_STEPS, steps => steps.length > 0), ['DELETE /v1/devices/dev-b']);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(await page.evaluate(SIGN_OUT_STEPS), ['DELETE /v1/devices/dev-b'], 'signing out another Mac touched this Mac\'s records');
  assert.notEqual(await page.evaluate(RECORD('device.json')), null);

  await page.evaluate(signOutMac(0));
  assert.deepEqual(await page.poll(SIGN_OUT_STEPS, steps => steps.length === 4), ['DELETE /v1/devices/dev-b', 'DELETE /v1/devices/dev-a', 'sign_out_sync', 'emit sync-account']);
  assert.equal(await page.poll(SYNC_VALUE, value => value === 'Off'), 'Off');

  const offline = await openSettings(t, { sync: { records: { 'device.json': DEVICE }, answers: { ...answers, 'DELETE /v1/devices/dev-a': 'offline' } } });
  assert.equal((await offline.poll(MAC_LIST, list => list.length === 3)).length, 3, 'precondition: the Macs did not show');
  await offline.evaluate(signOutMac(0));
  assert.deepEqual(await offline.poll(SIGN_OUT_STEPS, steps => steps.length === 3), ['DELETE /v1/devices/dev-a', 'sign_out_sync', 'emit sync-account'], 'with no network, this Mac did not sign out');
  assert.equal(await offline.poll(SYNC_SAID, text => text !== ''), 'This Mac stays in the Mac list until another Mac signs it out.');
});

const KEYS_OPEN = 'document.querySelector("[data-keys]").open';
const KEYS_SHOWN = '[...document.querySelectorAll("[data-keys] li")].map(li => li.querySelector("span + span").textContent)';
const KEY_GROUPS = '[...document.querySelectorAll("[data-keys] h3")].map(h => h.textContent)';
const narrowKeys = text => `(() => { const field = document.querySelector('[data-keys] input'); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

/** Keys that move the keyboard itself, so a pointer has nothing to match: every other shortcut names its control. */
const KEYBOARD_ONLY = ['Show keyboard shortcuts', 'Next task', 'Previous task'];

test('each keyboard shortcut has a control that does the same with a pointer, on screen in a list or an open card', { timeout: 60000 }, async t => {
  const shortcuts = GROUPS.flatMap(group => group.shortcuts);
  for (const { does, click } of shortcuts.filter(one => one.click === null)) {
    assert.ok(KEYBOARD_ONLY.includes(does), `"${does}" is keyboard-only: give it a control a mouse can use, and its selector as click in apps/desktop/src/shortcuts.ts`);
  }
  const page = await openApp(t, { tasks: '- [ ] Paint the fence\n' });
  await page.evaluate(click('[data-view="anytime"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Paint the fence'], 'precondition: the task did not show');
  const found = async () => page.evaluate(`${js(shortcuts.map(one => one.click).filter(Boolean))}.filter(selector => document.querySelector(selector) !== null)`);
  const inList = await found();
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  const inCard = await found();
  for (const { does, click: selector } of shortcuts.filter(one => one.click !== null)) {
    assert.ok(inList.includes(selector) || inCard.includes(selector), `"${does}": nothing on screen matches ${selector}. Name the control a mouse uses for it in apps/desktop/src/shortcuts.ts`);
  }
});

test('? opens the keyboard shortcuts, a find narrows them, and Escape closes them', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'precondition: the first row did not get the keyboard');

  assert.equal(await page.evaluate(press('?')), false, '? should be taken by the app');
  assert.equal(await page.evaluate(KEYS_OPEN), true);
  assert.equal(await page.evaluate(FOCUS), 'INPUT[shortcuts]', 'the find field should have the keyboard');
  assert.equal((await page.evaluate(KEYS_SHOWN)).length, 17, 'every shortcut should show before a find');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-keys] .app__keys-hint")].map(e => e.textContent)'), ['New', 'Find', 'Today', 'Plan', 'due', 'Repeat'],
    'the word each letter stands for is marked');
  assert.deepEqual(await page.evaluate(KEY_GROUPS), ['General', 'Moving between tasks', 'On the focused task', 'Views']);

  await page.evaluate(narrowKeys('today'));
  assert.deepEqual(await page.evaluate(KEYS_SHOWN), ['Plan for Today', 'Show Today']);
  assert.deepEqual(await page.evaluate(KEY_GROUPS), ['On the focused task', 'Views'], 'a group with no match should not show');
  await page.evaluate(narrowKeys('zzzz'));
  assert.equal(await page.evaluate(TEXT('[data-keys] [role="status"]')), 'No shortcuts match "zzzz"');

  assert.equal(await page.evaluate(press('?')), true, '? typed in the find field should be left to the field');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(KEYS_OPEN), false, 'Escape should close the shortcuts');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard should go back to the row it was on');

  await page.evaluate(press('?'));
  assert.equal(await page.evaluate('document.querySelector("[data-keys] input").value'), '', 'the find should be empty when the shortcuts open again');
  assert.equal((await page.evaluate(KEYS_SHOWN)).length, 17);
});

test('while the keyboard shortcuts are open no other shortcut acts, and ? in the Task field is text', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');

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
});

test('the Close button closes the keyboard shortcuts, so a touch screen with no Escape can close them', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: THREE });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(press('j'));
  await page.evaluate(press('?'));
  assert.equal(await page.evaluate(KEYS_OPEN), true, 'precondition: the shortcuts did not open');

  const close = await page.evaluate('(b => b && (r => [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)])(b.getBoundingClientRect()))(document.querySelector(\'[data-keys] button[aria-label="Close"]\'))');
  assert.ok(close, 'the shortcuts should have a Close button');
  await page.mouse.click(close[0], close[1]);
  assert.equal(await page.evaluate(KEYS_OPEN), false, 'a click on Close should close the shortcuts');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard should go back to the row it was on');
});

test('? opens the keyboard shortcuts while no folder is chosen', { timeout: 60000 }, async t => {
  const page = await openApp(t, { folder: null });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', metaKey: true, bubbles: true, cancelable: true }))`);
  assert.equal(await page.evaluate(KEYS_OPEN), false, '? with Command held should be left alone');
  await page.evaluate(press('?'));
  assert.equal(await page.evaluate(KEYS_OPEN), true);
});

const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
const REPEAT_PANEL = '[...document.querySelectorAll("[data-repeat] .app__repeat-panel > .app__repeat-line > :not([hidden])")].map(e => e.matches("input, select") ? "[" + e.value + "]" : e.textContent).join(" ")';
const setRepeat = (mode, count, unit) => `(() => { const f = document.querySelector("[data-repeat-form]"); f.mode.value = ${js(mode)}; f.mode.dispatchEvent(new Event("change", { bubbles: true })); f.count.value = ${js(count)}; ${unit ? `f.unit.value = ${js(unit)};` : ''} f.count.dispatchEvent(new Event("input", { bubbles: true })); })()`;
const REPEAT_OK = `(() => { document.querySelector("[data-repeat-form]").requestSubmit(); ${ACCEPT_OVERWRITE}; })()`;

for (const [action, button, saved] of [
  ['OK', '[data-repeat-form] .pt-btn--primary', '- [ ] Buy milk repeat:2w\n'],
  ["Don't repeat", '[data-repeat-stop] button', '- [ ] Buy milk\n'],
]) {
  test(`Repeat with the keyboard: ${action} asks alone and Escape restores the choice`, { timeout: 60000 }, async t => {
    const inbox = '- [ ] Buy milk repeat:weekly\n';
    const page = await openApp(t, { inbox });
    assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Buy milk']);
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
    assert.deepEqual(await page.poll(WRITES, writes => writes.length > 0), [saved]);
    assert.equal(await page.poll(FOCUSED_ROW), 'Buy milk');
  });
}

test('R on a row opens the repeat dialog, its mode and count write repeat to the task, and Undo takes it back', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(press('r')), false, 'R on a row should be taken by the app');
  assert.equal(await page.evaluate(REPEAT_OPEN), true);
  assert.equal(await page.evaluate(FOCUS), 'SELECT[mode]', 'the keyboard starts on the mode menu');
  assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Call the tiler', 'the task\'s title is the heading');
  assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[1\] week Ends \[never\] Next: .+, …$/, 'a task that does not repeat starts on every week with no end, with its next dates');
  assert.equal(await page.evaluate('document.querySelector("[data-repeat-stop]").hidden'), true, 'a task that does not repeat has no "Don\'t repeat"');
  await page.evaluate(REPEAT_OK);
  const repeating = TASKS.replace('#call', '#call repeat:weekly');
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('repeat:')), repeating);
  assert.equal(await page.evaluate(REPEAT_OPEN), false);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Call the tiler', 'the keyboard goes back to the row');
  assert.match((await page.evaluate(SIDES))[0][1], /Weekly/, 'the row shows how it repeats');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats weekly');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('repeat:')), TASKS, 'Undo takes the repeat away');

  await page.evaluate(press('r'));
  await page.evaluate(setRepeat('monthly', '3'));
  assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[3\] months Ends \[never\] Next: /);
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('repeat:')), TASKS.replace('#call', '#call repeat:3m'));

  await page.evaluate(press('r'));
  assert.equal(await page.evaluate('document.querySelector("#repeat-mode").value + " " + document.querySelector("#repeat-count").value'), 'monthly 3', 'the dialog opens on the task\'s rule');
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
  assert.match(await page.evaluate(REPEAT_PANEL), /^Wait \[10\] \[d\] after completion Ends \[never\] Next: .+, if done today$/);
  await page.evaluate('document.querySelector("[data-repeat-form]").requestSubmit()');
  assert.equal(await page.evaluate(OVERWRITE_OPEN), true, 'replacing a repeat asks first');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(OVERWRITE_OPEN), false, 'Escape keeps the old repeat');
  assert.equal(await page.evaluate(REPEAT_OPEN), true, 'and leaves the Repeat dialog open');
  assert.equal(await page.evaluate('document.querySelector("#repeat-mode").value'), 'after', 'with the choice still in it');
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS.replace('#call', '#call repeat:3m'), 'nothing is written');
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('after-')), TASKS.replace('#call', '#call repeat:after-10d'));
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats 10 days after done');

  await page.evaluate(press('r'));
  await page.evaluate(click('[data-repeat-stop] button'));
  await page.evaluate(ACCEPT_OVERWRITE);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('repeat:')), TASKS, '"Don\'t repeat" removes the field');

  await page.evaluate(press('r'));
  await page.evaluate(setRepeat('daily', '2'));
  await page.evaluate(click('[data-repeat-cancel] button'));
  assert.equal(await page.evaluate(REPEAT_OPEN), false, 'Cancel closes the dialog');
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS, 'and writes nothing');
});

const MENU_LABELS = 'window.__disk.menus.at(-1)?.map(choice => choice?.label ?? "-") ?? null';
const chooseFromMenu = id => `window.__emit("task-menu", ${js(id)})`;
const rightClickRow = title => `[...document.querySelectorAll("[data-list] li[data-row]")].find(li => li.querySelector(".pt-task__title").textContent === ${js(title)}).querySelector(".pt-task").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`;
/** Right-click a row and pick `id` from its menu until the day picker is open. Undo draws the rows again, so a
    right-click can land on a row that is going away: try again, but never while a card is open, as a right-click
    there would act on the card the last one opened. */
const openFromMenu = (title, id) => `(() => { if (${PICKER_OPEN}) return true; if (!document.querySelector(${js(CARD)})) { ${rightClickRow(title)}; ${chooseFromMenu(id)}; } return ${PICKER_OPEN}; })()`;

test('When… and Due… in a row\'s menu open the task\'s card with that day picker; a When day moves an Inbox task out of the Inbox, a Due day leaves it, and Undo takes each back', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  assert.equal(await page.evaluate(rightClickRow('Buy milk')), false, 'the right-click is the app\'s, not the web page menu');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})`), null, 'the right-click opens the menu, not the card');
  await page.evaluate(chooseFromMenu('when'));
  assert.equal(await page.poll(PICKER_OPEN), true, 'When… opens the day picker');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`), 'Buy milk', 'on the task\'s card');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TODAY, 'the keyboard starts on today');
  await page.evaluate(pickDay(IN_A_WEEK));
  const moved = await page.poll('window.__disk.tasks', text => text.includes('Buy milk'));
  assert.match(moved, new RegExp('- \\[ \\] Sort the shed\\n- \\[x\\] Mow the lawn done:' + YESTERDAY + '\\n- \\[ \\] Buy milk when:' + IN_A_WEEK + ' \\^[a-z0-9]{6}\\n  - \\[ \\] oat\\n$'),
    'the task and its lines go to the end of Tasks.md with the day and an id');
  assert.equal(await page.evaluate('window.__disk.inbox'), INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', ''));
  assert.equal((await page.poll(TOAST, toasts => toasts.length > 0)).at(-1), movedToast('inbox', 'tasks', { when: IN_A_WEEK }, TODAY));
  await page.evaluate(LAST_TOAST_BUTTON);
  const ref = /\^([a-z0-9]{6})/.exec(moved)[1];
  assert.equal(await page.poll('window.__disk.inbox', text => text.includes('Buy milk')), INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`),
    'Undo puts the task back where it was; the id stays, as after T');
  assert.equal(await page.evaluate('window.__disk.tasks'), TASKS);

  await page.poll(ROWS, rows => rows.length === 3);
  assert.equal(await page.poll(openFromMenu('Book flights', 'due')), true, 'Due… opens the day picker, once the rows Undo drew again are in place');
  await page.evaluate(pickDay(IN_A_WEEK));
  const inbox = INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`);
  assert.equal(await page.poll('window.__disk.inbox', text => text.includes('due:')), inbox.replace(`when:${TOMORROW}`, `when:${TOMORROW} due:${IN_A_WEEK}`),
    'a Due day keeps the task in the Inbox');
  assert.equal((await page.poll(TOAST, toasts => toasts.at(-1)?.startsWith('Due'))).at(-1), 'Due ' + shortDate(IN_A_WEEK, TODAY));
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll('window.__disk.inbox', text => !text.includes('due:')), inbox);
  await page.poll(TOAST, toasts => toasts.length === 0);

  assert.equal(await page.poll(openFromMenu('Book flights', 'when')), true, 'When… opens the day picker');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TOMORROW, 'the picker opens on the task\'s day');
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(PICKER_OPEN), false, 'Escape closes the picker');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(`document.querySelector(${js(CARD)}) === null`), true, 'a second Escape closes the card');
  assert.equal(await page.evaluate('window.__disk.inbox'), inbox, 'and nothing is written');
});

test('P and D on a row open its card with the When or Due day picker, and a day picked there is written to that task', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(press('p')), false, 'P on a row should be taken by the app');
  assert.equal(await page.poll(PICKER_OPEN), true, 'P opens the day picker');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`), 'Call the tiler #call', 'on the focused task\'s card');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TODAY, 'the When picker starts on the task\'s day');
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes(`Call the tiler when:${IN_A_WEEK}`)), TASKS.replace(`Call the tiler when:${TODAY}`, `Call the tiler when:${IN_A_WEEK}`));
  await page.poll(`document.querySelector(${js(CARD)}) === null`);

  await open(page, 'today', ['Pay the invoice', 'Renew passport']);
  await page.evaluate(press('k'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Pay the invoice');
  assert.equal(await page.evaluate(press('d')), false, 'D on a row should be taken by the app');
  assert.equal(await page.poll(PICKER_OPEN), true, 'D opens the day picker');
  assert.equal(await page.evaluate(`document.querySelector(${js(CARD)})?.closest("li").querySelector(".app__rename").value`), 'Pay the invoice', 'on the focused task\'s card');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), YESTERDAY, 'the Due picker starts on the task\'s due day');
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.match(await page.poll('window.__disk.tasks', text => text.includes(`Pay the invoice due:${IN_A_WEEK}`)), new RegExp(`Pay the invoice due:${IN_A_WEEK}\\n`), 'the due day is written to the focused task');
});

const TRASH_READS = 'window.__disk.calls.filter(command => command === "read_trash").length';
const toastsOnceRefusedAndReadAgain = async (page, reads) => { await page.poll(TRASH_READS, count => count >= reads + 2); return page.evaluate(TOAST); };

test('a day from the card or the menu, and a title from the card, that cannot be saved each say why with no toast that says it worked', { timeout: 60000 }, async t => {
  const refused = 'Could not save /Users/test/Tasks/Inbox.md: Permission denied';
  const page = await openApp(t, { inbox: THREE, writeError: refused });
  assert.equal((await page.poll(ROWS, rows => rows.length === 3)).length, 3, 'precondition: the three tasks did not show');
  await page.evaluate(doubleClick('[data-list] li:nth-child(1) .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  await page.evaluate(click(CARD + ' [data-card-open="when"]'));
  assert.equal(await page.poll(PICKER_OPEN), true, 'precondition: When did not open the picker');
  let reads = await page.evaluate(TRASH_READS);
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.deepEqual(await toastsOnceRefusedAndReadAgain(page, reads), [refused], 'a When day from the card');

  await page.evaluate(rightClickRow('Call mum'));
  await page.evaluate(chooseFromMenu('due'));
  assert.equal(await page.poll(PICKER_OPEN), true, 'precondition: Due… did not open the picker');
  reads = await page.evaluate(TRASH_READS);
  await page.evaluate(pickDay(IN_A_WEEK));
  assert.deepEqual(await toastsOnceRefusedAndReadAgain(page, reads), [refused, refused], 'a Due day from the menu');

  await page.evaluate(doubleClick('[data-list] li:nth-child(3) .pt-task__title'));
  await page.evaluate(renameTo('Water the ferns'));
  reads = await page.evaluate(TRASH_READS);
  await page.evaluate(press('Enter'));
  assert.deepEqual(await toastsOnceRefusedAndReadAgain(page, reads), [refused, refused, refused], 'a title from the card');
  assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call mum', 'Water plants']);
  assert.equal(await page.evaluate('window.__disk.inbox'), THREE);
  assert.equal(await page.evaluate('window.__disk.tasks'), '');
});

const setEnds = (ends, value) => `(() => { const f = document.querySelector("[data-repeat-form]"); f.ends.value = ${js(ends)}; f.ends.dispatchEvent(new Event("change", { bubbles: true })); const field = f[${js(ends)}]; if (field) { field.value = ${js(value ?? '')}; field.dispatchEvent(new Event("input", { bubbles: true })); } })()`;

test('the repeat dialog ends a rule on a date or after a number of times, and opens on the end a task has', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('r'));
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("#repeat-ends option")].map(o => o.textContent)'), ['never', 'on date', 'after']);
  await page.evaluate(setEnds('left', '0'));
  assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[1\] week Ends \[left\] \[0\] times Next: $/, 'no dates while the times are not a number');
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), 'Enter a whole number from 1 to 999.');
  assert.equal(await page.evaluate(FOCUS), 'INPUT[left]', 'the keyboard goes to the times');
  assert.equal(await page.evaluate(REPEAT_OPEN), true);
  await page.evaluate(setEnds('left', '1'));
  assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')) + '|' + await page.evaluate('document.querySelector("#repeat-left").getAttribute("aria-invalid")'), '|null', 'a number of times that is one again takes the error away');
  assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[1\] week Ends \[left\] \[1\] time Next: [^,…]+$/, 'one time: the task\'s own day and no more');
  await page.evaluate(setEnds('left', '3'));
  assert.match(await page.evaluate(REPEAT_PANEL), /^Every \[1\] week Ends \[left\] \[3\] times Next: [^,]+, [^,]+, [^,…]+$/, 'three times, three dates, no "…"');
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('repeat:')), TASKS.replace('#call', '#call repeat:weekly/3x'));
  assert.match((await page.evaluate(SIDES))[0][1], /Weekly, 3 times left/, 'the row shows the times left');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Repeats weekly, 3 times left');

  await page.evaluate(press('r'));
  assert.equal(await page.evaluate('document.querySelector("#repeat-ends").value + " " + document.querySelector("#repeat-left").value'), 'left 3', 'the dialog opens on the task\'s end');
  await page.evaluate(setEnds('until', ''));
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), 'Enter the last day it repeats.');
  assert.equal(await page.evaluate(FOCUS), 'INPUT[until]');
  await page.evaluate(setEnds('never'));
  assert.equal(await page.evaluate(TEXT('[data-repeat-form] .pt-error')), '', 'an error about a field that is no longer shown goes');
  await page.evaluate(setEnds('until', IN_A_WEEK));
  assert.match(await page.evaluate(REPEAT_PANEL), new RegExp(`^Every \\[1\\] week Ends \\[until\\] \\[${IN_A_WEEK}\\] Next: [^,]+, [^,…]+$`), 'the end date is the last date shown');
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.poll('window.__disk.tasks', text => text.includes('until-')), TASKS.replace('#call', '#call repeat:weekly/until-' + IN_A_WEEK));
  assert.match((await page.evaluate(TOAST)).at(-1), /^Repeats weekly until \d{1,2} [A-Z][a-z]{2} \d{4}$/);

  await page.evaluate(press('r'));
  assert.equal(await page.evaluate('document.querySelector("#repeat-ends").value + " " + document.querySelector("#repeat-until").value'), 'until ' + IN_A_WEEK);
  await page.evaluate(setEnds('never'));
  await page.evaluate(REPEAT_OK);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('/')), TASKS.replace('#call', '#call repeat:weekly'), '"never" removes the end and keeps the rule');
});

test('in the smallest window the app allows, the repeat dialog stays inside the window and OK can be clicked', { timeout: 60000 }, async t => {
  const DIALOG = `(() => { const d = document.querySelector("[data-repeat]").getBoundingClientRect(), ok = document.querySelector("[data-repeat-form] .pt-btn--primary"), r = ok.getBoundingClientRect();
    return { top: Math.round(d.top), bottom: Math.round(d.bottom), window: innerHeight, ok: [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)], okInReach: ok.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; })()`;
  for (const rule of ['after-10d/3x', 'weekly@mon,thu/3x', 'monthly@1,15,lastfri/until-2999-01-01']) {
    const page = await openViews(t, { tasks: TASKS.replace('#call', '#call repeat:' + rule), width: 640, height: 400 });
    await open(page, 'today', TODAY_TITLES);
    await page.evaluate(press('j'));
    await page.evaluate(press('r'));
    const at = await page.evaluate(DIALOG);
    assert.ok(at.top >= 0 && at.bottom <= at.window, rule + ': the dialog spans ' + at.top + ' to ' + at.bottom + ' in a window ' + at.window + ' tall');
    assert.equal(at.okInReach, true, rule + ': OK is in the window, with nothing over it');
    await page.mouse.click(...at.ok);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, rule + ': a click on OK closes the dialog');
  }
  const page = await openViews(t, { tasks: TASKS.replace('#call', '#call repeat:weekly/3x') });
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('r'));
  assert.equal((await page.evaluate(DIALOG)).top, 96, 'in the window\'s first size the dialog starts where it did');
});

test('ticking a repeating task on its last time closes it with no copy, and Undo puts its rule back', { timeout: 60000 }, async t => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly/2x');
  const page = await openViews(t, { tasks });
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(tick(0));
  const counted = await page.poll('window.__disk.tasks', text => text !== tasks);
  assert.match(counted, new RegExp(`\\n- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly/1x \\^[a-z0-9]{6}\\n`), 'the copy has one time fewer');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('^')), tasks);

  const last = TASKS.replace('#call', '#call repeat:weekly/1x');
  const lastPage = await openViews(t, { tasks: last });
  await open(lastPage, 'today', TODAY_TITLES);
  await lastPage.evaluate(tick(0));
  assert.equal(await lastPage.poll('window.__disk.tasks', text => text !== last), last.replace('- [ ] Call the tiler', '- [x] Call the tiler').replace('#call repeat:weekly/1x', '#call done:' + TODAY), 'the last time: closed, no copy');
  await lastPage.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await lastPage.poll('window.__disk.tasks', text => text.includes('repeat:')), last, 'Undo reopens it with its rule');
});

test('ticking a repeating task writes its next copy under it, which shows in its list, and Undo removes the copy', { timeout: 60000 }, async t => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly');
  const page = await openViews(t, { tasks });
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(tick(0));
  const written = await page.poll('window.__disk.tasks', text => text !== tasks);
  assert.match(written, new RegExp(`\\n- \\[x\\] Call the tiler when:${TODAY} #call done:${TODAY}\\n- \\[ \\] Call the tiler when:${IN_A_WEEK} #call repeat:weekly \\^[a-z0-9]{6}\\n- \\[ \\] Pay the invoice`));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Pay the invoice', 'Renew passport']);
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('^')), tasks, 'Undo reopens the task with its repeat and removes the copy');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), TODAY_TITLES);
});

test('Undo clicked before a repeating tick is saved still removes the next copy', { timeout: 60000 }, async t => {
  const tasks = TASKS.replace('#call', '#call repeat:weekly');
  const page = await openViews(t, { tasks });
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(`${tick(0)}; ${LAST_TOAST_BUTTON}`);
  await page.poll(TASK_WRITES, writes => writes.length === 2);
  assert.equal(await page.evaluate('window.__disk.tasks'), tasks, 'the task is open with its repeat and the copy is gone');
});

test('the repeat dialog names days: weekday toggles, "on the" lines for months, and one line with a month for years', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('r'));
  await page.evaluate(click('[data-weekday="mon"]'));
  await page.evaluate(click('[data-weekday="thu"]'));
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-weekday][aria-pressed=true]")].map(b => b.textContent)'), ['Mon', 'Thu']);
  await page.evaluate(REPEAT_OK);
  const tasks = await page.poll('window.__disk.tasks', text => text.includes('repeat:'));
  assert.match(tasks, new RegExp(`- \\[ \\] Call the tiler when:(\\d{4}-\\d{2}-\\d{2}) #call repeat:weekly@mon,thu\\n`), 'the rule names the days');
  const moved = /Call the tiler when:(\S+)/.exec(tasks)[1];
  assert.ok([1, 4].includes(new Date(moved + 'T12:00').getDay()), 'when moves to a Monday or Thursday: ' + moved);
  assert.ok(moved >= TODAY, 'on or after the day it was planned');
  const said = moved > TODAY ? movedToast('today', 'tasks', { when: moved }, TODAY) : 'Repeats weekly on Mon, Thu';
  assert.equal((await page.evaluate(TOAST)).at(-1), said, 'a when that leaves Today says where the task went');
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll('window.__disk.tasks', text => !text.includes('repeat:')), TASKS, 'Undo puts the rule and the when back');

  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await page.evaluate('document.querySelector("[data-list] li .pt-check").focus()');
  await page.evaluate(press('r'));
  await page.evaluate(setRepeat('monthly', '1'));
  await page.evaluate(click('[data-day-add]'));
  await page.evaluate(click('[data-day-add]'));
  await page.evaluate(`(() => { const rows = document.querySelectorAll("[data-day-row]"); rows[1].querySelector("[data-which]").value = "last"; rows[1].querySelector("[data-kind]").value = "fri"; rows[1].querySelector("[data-kind]").dispatchEvent(new Event("change", { bubbles: true })); })()`);
  assert.match(await page.evaluate(TEXT('[data-repeat-next]')), /, …$/);
  await page.evaluate(REPEAT_OK);
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('repeat:')), /#call repeat:monthly@1,lastfri\n/);
  await page.evaluate(LAST_TOAST_BUTTON);
  await page.poll('window.__disk.tasks', text => !text.includes('repeat:'));

  await page.poll(ROWS, rows => rows[0] === 'Call the tiler');
  await page.evaluate('document.querySelector("[data-list] li .pt-check").focus()');
  await page.evaluate(press('r'));
  await page.evaluate(setRepeat('yearly', '1'));
  await page.evaluate(click('[data-day-add]'));
  assert.equal(await page.evaluate('document.querySelectorAll("[data-day-add]").length'), 0, 'a yearly rule names one day');
  await page.evaluate(`(() => { const row = document.querySelector("[data-day-row]"); row.querySelector("[data-which]").value = "25"; row.querySelector("[data-month]").value = "may"; row.querySelector("[data-month]").dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await page.evaluate(REPEAT_OK);
  assert.match(await page.poll('window.__disk.tasks', text => text.includes('repeat:')), /Call the tiler when:\d{4}-05-25 #call repeat:yearly@may-25\n/, 'when moves to 25 May');
});

const TRASH_TITLES = ['Old receipt', 'Old rope', 'Old shoes'];
const HEAD_BUTTONS = '[...document.querySelectorAll("[data-head] .pt-btn:not([data-find-open])")].map(b => b.textContent.trim())';
const headButton = label => `[...document.querySelectorAll("[data-head] .pt-btn")].find(b => b.textContent.trim() === ${js(label)}).click()`;
const ASKS = 'document.querySelector("[data-confirm] span")?.textContent ?? null';
const TOASTS = '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving)")].map(e => e.innerText.replace(/\\s+/g, " ").trim())';

test('Delete on a row moves its lines to the end of Trash.md with from, deleted and an id, and Undo puts them back where they were', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: TRASH });
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'precondition: the first row did not get the keyboard');
  assert.equal(await page.evaluate(press('Delete')), false, 'Delete on a row should be taken by the app');
  assert.deepEqual(await page.evaluate(BADGES), ['2', '3'], 'the Inbox count should drop at once');
  assert.deepEqual(await page.evaluate(TOASTS), ['Moved to Trash Undo']);

  const [moved] = await page.poll(TRASH_WRITES, w => w.length === 1);
  const ref = /\^([a-z0-9]{6})\n  - \[ \] oat\n$/.exec(moved)?.[1];
  assert.equal(moved, TRASH + `- [ ] Buy milk from:Inbox.md deleted:${TODAY} ^${ref}\n  - [ ] oat\n`, 'its line and the line that belongs to it go to the end of Trash.md');
  assert.deepEqual(await page.poll(WRITES, w => w.length === 1), [INBOX.replace('- [ ] Buy milk\n  - [ ] oat\n', '')]);
  assert.ok(await page.evaluate('window.__disk.calls.indexOf("write_trash") < window.__disk.calls.indexOf("write_inbox")'), 'Trash.md is saved first, so a failure cannot lose the task');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Book flights', 'Typed for today']);
  assert.equal(await page.poll(FOCUSED_ROW, title => title === 'Book flights'), 'Book flights', 'the keyboard should move to the next row');
  assert.equal(await page.poll(DOCK, n => n === 5), 5);

  await page.evaluate(LAST_TOAST_BUTTON);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), INBOX_TITLES, 'Undo should put the row back in its place');
  assert.equal(await page.evaluate('window.__disk.inbox'), INBOX.replace('- [ ] Buy milk\n', `- [ ] Buy milk ^${ref}\n`), 'back on the lines it left, keeping its id');
  assert.equal(await page.evaluate('window.__disk.trash'), TRASH, 'Trash.md is as it was');
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
});

test('Backspace and the card\'s Move to Trash button delete a task of Tasks.md, and a deleted task leaves every list', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await open(page, 'today', TODAY_TITLES);
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-trash-btn, [data-list] [data-card-trash]").length'), 0, 'a row shows no trash button');
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(`document.querySelector(${js(CARD)}) !== null`);
  assert.equal(await page.evaluate('document.querySelector(".app__card [data-card-trash]").getAttribute("aria-label")'), 'Move to Trash');
  await page.evaluate(click('.app__card [data-card-trash]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Pay the invoice', 'Renew passport']);
  assert.match((await page.poll(TRASH_WRITES, w => w.length === 1))[0], new RegExp('^- \\[ \\] Call the tiler when:' + TODAY + ' #call from:Tasks\\.md deleted:' + TODAY + ' \\^[a-z0-9]{6}\\n$'));
  assert.deepEqual(await page.evaluate(BADGES), ['3', '2']);

  await page.evaluate(press('Backspace'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Renew passport']);
  const tasks = (await page.poll(TASK_WRITES, w => w.length === 2)).at(-1);
  assert.equal(tasks, TASKS.replace(`- [ ] Call the tiler when:${TODAY} #call\n`, '').replace(`- [ ] Pay the invoice due:${YESTERDAY}\n`, ''));
  assert.deepEqual(await page.evaluate(WRITES), [], 'Inbox.md is not touched');

  await page.evaluate(show('trash'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Call the tiler', 'Pay the invoice'], 'both show in Trash, in the order they were deleted on the same day');
});

test('Trash shows the deleted tasks under one heading per day, newest first, with Restore and no checkbox, count or New task', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: TRASH });
  assert.equal(await page.evaluate(TEXT('[data-view="trash"]')), 'Trash', 'the sidebar item should carry no count');
  await open(page, 'trash', TRASH_TITLES);
  assert.deepEqual(await page.evaluate(HEADER), ['Trash', null]);
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash'], 'Trash has no New task button');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-list] .pt-check, [data-list] .pt-trash-btn").length'), 0);
  const groups = await page.evaluate('[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-group-h")?.textContent ?? null, li.querySelector(".pt-task__title").textContent, li.querySelector(".pt-restore").getAttribute("aria-label")])');
  assert.deepEqual(groups.map(([, title, restore]) => [title, restore]), TRASH_TITLES.map(title => [title, 'Restore: ' + title]));
  assert.match(groups[0][0], /^Yesterday (Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}( \d{4})?$/);
  assert.equal(groups[1][0], null, 'a day has one heading, over its first row');
  assert.match(groups[2][0], /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2} \d{4}$/);
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3'], 'a deleted task planned for today is not counted in Today');

  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Old receipt', 'j should move to the first row');
  for (const key of ['n', 'Enter', 't', 'r', 'Delete', 'Backspace']) await page.evaluate(press(key));
  await page.evaluate('document.querySelector("[data-list] .pt-task__title").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))');
  assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'N should not open the form in Trash');
  assert.equal(await page.evaluate('document.querySelector("[data-repeat]").open || document.querySelector("[data-list] input") !== null'), false, 'a deleted task cannot be renamed or made to repeat');
  assert.deepEqual(await page.evaluate(ROWS), TRASH_TITLES);
  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES), await page.evaluate(TRASH_WRITES)], [[], [], []], 'nothing is written');
});

test('Restore moves a task to the end of the list it was deleted from, without from and deleted', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: TRASH });
  await open(page, 'trash', TRASH_TITLES);
  await page.evaluate(press('j'));
  await page.evaluate(press('j'));
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Old rope');
  await page.evaluate('document.activeElement.click()');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 2), ['Old receipt', 'Old shoes']);
  assert.deepEqual(await page.poll(TASK_WRITES, w => w.length === 1), [TASKS + `- [ ] Old rope when:${TODAY} ^ghi789\n`]);
  assert.deepEqual(await page.poll(TRASH_WRITES, w => w.length === 1), [TRASH.replace(`- [ ] Old rope when:${TODAY} from:Tasks.md deleted:${YESTERDAY} ^ghi789\n`, '')]);
  assert.ok(await page.evaluate('window.__disk.calls.indexOf("write_tasks") < window.__disk.calls.indexOf("write_trash")'), 'the list is saved first, so a failure cannot lose the task');
  assert.deepEqual(await page.evaluate(TOASTS), ['Restored']);
  assert.equal(await page.poll(FOCUSED_ROW, title => title === 'Old shoes'), 'Old shoes', 'the keyboard should stay in the list');
  assert.deepEqual(await page.poll(BADGES, b => b[1] === '4'), ['3', '4'], 'it is planned for today, so Today counts it again');

  await page.evaluate(click('[data-list] .pt-restore'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 1), ['Old shoes']);
  assert.deepEqual(await page.poll(WRITES, w => w.length === 1), [INBOX + `- [x] Old receipt done:${LONG_AGO} ^def456\n`], 'a ticked task goes back ticked');
  await open(page, 'today', [...TODAY_TITLES, 'Old rope']);
});

test('a delete that cannot be saved says why, puts the row back and leaves the files as they were', { timeout: 60000 }, async t => {
  const page = await openViews(t, { inboxWriteError: 'Could not save /Users/test/Tasks/Inbox.md: Permission denied' });
  await page.evaluate(press('j'));
  await page.evaluate(press('Delete'));
  assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length === 1 && !toasts[0].startsWith('Moved to Trash')), ['Could not save /Users/test/Tasks/Inbox.md: Permission denied'], 'the toast that said the delete worked should go, with its Undo');
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), INBOX_TITLES);
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
  assert.deepEqual([await page.evaluate('window.__disk.inbox'), await page.evaluate('window.__disk.trash')], [INBOX, ''], 'Trash.md is put back as it was');
});

test('Empty Trash asks in the header first, Cancel and Escape take the question away, and Delete forever removes every task and keeps the other lines', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: TRASH });
  await open(page, 'trash', TRASH_TITLES);
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn").className'), 'pt-btn pt-btn--ghost');

  await page.evaluate(headButton('Empty Trash'));
  assert.equal(await page.evaluate(ASKS), 'Delete 3 tasks forever?');
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Cancel', 'Delete forever'], 'the question takes the button\'s place');
  assert.equal(await page.evaluate('document.querySelector("[data-confirm] .pt-btn--danger").textContent'), 'Delete forever');
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Cancel', 'the keyboard starts on Cancel, so Return deletes nothing');
  await page.evaluate(headButton('Cancel'));
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
  assert.equal(await page.evaluate('document.activeElement.textContent'), 'Empty Trash', 'the keyboard goes back to the button');

  await page.evaluate(headButton('Empty Trash'));
  assert.equal(await page.evaluate(press('Escape')), false, 'Escape should be taken by the app');
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
  await page.evaluate(headButton('Empty Trash'));
  await page.evaluate(show('inbox'));
  await open(page, 'trash', TRASH_TITLES);
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash'], 'leaving Trash takes the question away');
  assert.deepEqual(await page.evaluate(ROWS), TRASH_TITLES);
  assert.deepEqual(await page.evaluate(TRASH_WRITES), [], 'nothing is deleted until Delete forever');

  await page.evaluate(headButton('Empty Trash'));
  await page.evaluate('document.querySelector("[data-confirm] .pt-btn--danger").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }))');
  assert.deepEqual([await page.evaluate(ASKS), await page.evaluate(TRASH_WRITES)], ['Delete 3 tasks forever?', []], 'the second click of a double-click on Empty Trash lands on Delete forever, and deletes nothing');
  await page.evaluate(headButton('Delete forever'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
  assert.deepEqual(await page.evaluate(TRASH_WRITES), ['# Trash\n\n'], 'every task and the line that belongs to one is gone, and the heading stays');
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), [], 'an empty Trash has no Empty Trash button');
  assert.deepEqual(await page.evaluate(TOASTS), [], 'no toast, and no Undo');
  assert.deepEqual([await page.evaluate(WRITES), await page.evaluate(TASK_WRITES)], [[], []], 'the other files are not written');
  assert.deepEqual(await page.evaluate(BADGES), ['3', '3']);
});

test('the Empty Trash question counts the tasks as they are now, and goes with the last one', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: `- [ ] One from:Inbox.md deleted:${TODAY} ^aaaaaa\n- [ ] Two from:Inbox.md deleted:${TODAY} ^bbbbbb\n` });
  await open(page, 'trash', ['One', 'Two']);
  await page.evaluate(headButton('Empty Trash'));
  assert.equal(await page.evaluate(ASKS), 'Delete 2 tasks forever?');
  await page.evaluate(click('[data-list] .pt-restore'));
  assert.equal(await page.poll(ASKS, asks => asks !== 'Delete 2 tasks forever?'), 'Delete 1 task forever?');
  await page.evaluate(click('[data-list] .pt-restore'));
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
  assert.deepEqual([await page.evaluate(ASKS), await page.evaluate(HEAD_BUTTONS)], [null, []]);

  const none = await openViews(t);
  await none.evaluate(show('trash'));
  assert.equal(await none.poll(TEXT('[data-list] .pt-empty strong')), 'Trash is empty');
  assert.deepEqual(await none.evaluate(HEAD_BUTTONS), [], 'a folder with no Trash.md has no Empty Trash button');
});

test('an Empty Trash that cannot be saved says why and keeps the tasks', { timeout: 60000 }, async t => {
  const page = await openViews(t, { trash: TRASH, writeError: 'Could not save /Users/test/Tasks/Trash.md: Permission denied' });
  await open(page, 'trash', TRASH_TITLES);
  await page.evaluate(headButton('Empty Trash'));
  await page.evaluate(headButton('Delete forever'));
  assert.deepEqual(await page.poll(TOASTS, toasts => toasts.length === 1), ['Could not save /Users/test/Tasks/Trash.md: Permission denied']);
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), TRASH_TITLES);
  assert.deepEqual(await page.evaluate(HEAD_BUTTONS), ['Empty Trash']);
  assert.equal(await page.evaluate('window.__disk.trash'), TRASH);
});

test('a right-click on a row opens the task\'s menu, and each choice does what its key or button does', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  assert.equal(await page.evaluate(rightClickRow('Buy milk')), false, 'the web page menu should not open');
  assert.deepEqual(await page.poll(MENU_LABELS), ['When…', 'Due…', 'Repeat…', '-', 'Rename', 'Complete', '-', 'Move to Trash']);
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard moves to the row the menu is for');

  await page.evaluate(chooseFromMenu('repeat'));
  assert.equal(await page.evaluate(REPEAT_OPEN), true, 'Repeat… opens the repeat dialog');
  assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Buy milk');
  await page.evaluate(click('[data-repeat-cancel] button'));

  await page.evaluate(rightClickRow('Book flights'));
  await page.evaluate(chooseFromMenu('rename'));
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Rename: Book flights', 'Rename opens the card\'s title field');
  await page.evaluate(press('Escape'));

  await page.evaluate(rightClickRow('Buy milk'));
  await page.evaluate(chooseFromMenu('complete'));
  assert.equal(await page.poll(WRITES, writes => writes.length > 0).then(w => w.at(-1)), INBOX.replace('- [ ] Buy milk', ticked('Buy milk')));
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Completed');

  await page.evaluate(rightClickRow('Book flights'));
  await page.evaluate(chooseFromMenu('trash'));
  assert.match(await page.poll('window.__disk.trash', text => text.includes('Book flights')), /^- \[ \] Book flights when:\S+ from:Inbox\.md deleted:/);
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Moved to Trash');

  await page.evaluate(show('trash'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.includes('Book flights')), ['Book flights']);
  await page.evaluate(rightClickRow('Book flights'));
  assert.deepEqual(await page.poll(MENU_LABELS, labels => labels?.length === 1), ['Restore'], 'a Trash row offers Restore only');
  await page.evaluate(chooseFromMenu('restore'));
  assert.equal(await page.poll('window.__disk.trash', text => !text.includes('Book flights')), '');
  assert.equal((await page.evaluate(TOAST)).at(-1), 'Restored');
});

test('a day picker opened from the task menu while an Undo toast is leaving stays open', { timeout: 60000 }, async t => {
  const page = await openViews(t);
  await page.poll(openFromMenu('Book flights', 'due'));
  await page.evaluate(pickDay(IN_A_WEEK));
  await page.poll(TOAST, toasts => toasts.at(-1)?.startsWith('Due'));
  await page.evaluate(LAST_TOAST_BUTTON);
  assert.equal(await page.poll(openFromMenu('Book flights', 'when')), true, 'precondition: When… did not open the day picker');
  await page.poll(TOAST, toasts => toasts.length === 0);
  await page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
  assert.equal(await page.evaluate(PICKER_OPEN), true, 'the toast stack scrolling as the toast goes leaves the picker open');
  assert.equal(await page.evaluate('document.activeElement.dataset.pick'), TOMORROW, 'with the keyboard on the task\'s day');
});

const MARKS = within => `[...document.querySelectorAll(${js(within + ' .pt-rich__mark')})].map(m => (m.classList.contains('pt-rich__mark--invalid') ? '!' : '') + m.textContent)`;
const OFFERS = within => `[...document.querySelectorAll(${js(within + ' [role="option"] span')})].map(e => e.textContent)`;
const typeInto = (selector, text) => `(() => { const field = document.querySelector(${js(selector)}); field.focus(); field.value = ${js(text)}; field.setSelectionRange(field.value.length, field.value.length); field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

test('the Task field marks typed fields and tags, offers days and tags, Tab takes one, and Return captures with the date', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk #errand\n' });
  await page.poll(ROWS, rows => rows.length === 1);
  await page.evaluate(press('N'));
  assert.equal(await page.poll(COMPOSER_OPEN), true, 'precondition: the form did not open');

  await page.evaluate(typeInto('[data-composer] input', 'Pay rent due:tom'));
  assert.deepEqual(await page.evaluate(MARKS('[data-composer]')), ['!due:tom'], 'a day not yet whole is marked as not a value');
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), ['tomorrow']);
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").getAttribute("aria-expanded")'), 'true');

  assert.equal(await page.evaluate(press('Tab')), false, 'Tab should take the suggestion');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), 'Pay rent due:tomorrow ');
  assert.deepEqual(await page.evaluate(MARKS('[data-composer]')), ['due:tomorrow']);
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), [], 'a finished value offers nothing');

  await page.evaluate(typeInto('[data-composer] input', 'Pay rent due:tomorrow #e'));
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), ['#errand'], 'the folder\'s tags are offered after #');
  await page.evaluate(press('ArrowDown'));
  assert.equal(await page.evaluate(press('Enter')), false, 'Return on a chosen suggestion takes it and does not add the task');
  assert.equal(await page.evaluate('document.querySelector("[data-composer] input").value'), 'Pay rent due:tomorrow #errand ');
  assert.equal(await page.evaluate(COMPOSER_OPEN), true, 'the form stays open');

  await page.evaluate(RETURN);
  await page.poll(ROWS, rows => rows.length === 2);
  assert.equal((await page.evaluate(WRITES)).at(-1), `- [ ] Buy milk #errand\n- [ ] Pay rent due:${TOMORROW} #errand\n`);
});

test('Escape closes the suggestions first and the form second', { timeout: 60000 }, async t => {
  const page = await openApp(t);
  await page.evaluate(press('N'));
  await page.poll(COMPOSER_OPEN);
  await page.evaluate(typeInto('[data-composer] input', 'Call du'));
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), ['due:']);
  await page.evaluate(press('Escape'));
  assert.deepEqual(await page.evaluate(OFFERS('[data-composer]')), []);
  assert.equal(await page.evaluate(COMPOSER_OPEN), true, 'the first Escape only closes the suggestions');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(COMPOSER_OPEN, open => !open), false);
});

const FIND_OPEN = 'document.querySelector("[data-find]").open';
const FOUND = '[...document.querySelectorAll("[data-find] .pt-found__item")].map(e => e.querySelector(".pt-found__title").textContent + " | " + e.querySelector("small").textContent)';

test('⌘F opens Find: words, #tags and due: day words narrow the tasks as you type, and Return shows the first one in its list', { timeout: 60000 }, async t => {
  const page = await openApp(t, {
    inbox: '- [ ] Buy milk #errand\n- [ ] Call Sam #work\n',
    tasks: `- [ ] Pay rent due:${TOMORROW} #home\n- [ ] Read the brief #work\n- [x] Post the parcel #errand done:${TODAY}\n`,
  });
  await page.poll(ROWS, rows => rows.length === 2);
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
  assert.equal(await page.evaluate('document.querySelector("[data-view][aria-current=true]").dataset.view'), 'anytime', 'and shows the task\'s list');
  assert.equal(await page.evaluate(FOCUSED_ROW), 'Read the brief', 'with the keyboard on its row');
});

test('the header\'s Find button and F open Find, and Escape closes it', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length === 1);
  await page.evaluate(click('[data-head] [data-find-open]'));
  assert.equal(await page.evaluate(FIND_OPEN), true);
  await page.evaluate(press('Escape'));
  assert.equal(await page.evaluate(FIND_OPEN), false);  await page.evaluate(press('f'));
  assert.equal(await page.evaluate(FIND_OPEN), true, 'F opens Find too');
});

test('a confirmed due removal follows a title change out of Today', { timeout: 60000 }, async t => {
  const first = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  First task note\n`;
  const neighbors = `- [ ] Call the tiler when:${TODAY}\n- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  Second task note\n`;
  const before = '# Tasks\n\n' + first + neighbors;
  const renamed = before.replace(`Pay rent when:${TODAY}`, `Pay rent when:${LATER}`);
  const expected = renamed.replace(` due:${IN_A_WEEK}`, '');
  const page = await openApp(t, { tasks: before });
  await page.evaluate(click('[data-view="today"]'));
  assert.deepEqual(await page.poll(ROWS, rows => rows.length === 3), ['Pay rent', 'Call the tiler', 'Pay rent']);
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
  assert.equal(await page.poll('window.__disk.tasks', text => text === expected), expected, 'both confirmed edits reach the same task');
  assert.deepEqual(await page.evaluate(ROWS), ['Call the tiler', 'Pay rent']);
  assert.equal(await page.evaluate('window.__disk.inbox'), '');
  assert.equal(await page.evaluate('window.__disk.trash'), '');
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), text => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  assert.equal(await page.poll('window.__disk.tasks', text => text === renamed), renamed, 'Undo restores the due day and keeps the saved title');
});

test('a picked due day follows a title change out of Today', { timeout: 60000 }, async t => {
  const picked = dayFromToday(14);
  const neighbors = `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n  Neighbor note\n`;
  const page = await openApp(t, { tasks: `- [ ] Pay rent when:${TODAY} due:${IN_A_WEEK}\n` + neighbors });
  await page.evaluate(click('[data-view="today"]'));
  await page.poll(ROWS, rows => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Pay rent when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-chip="due"] .pt-chip__open'));
  assert.equal(await page.poll(PICKER_OPEN), true);
  await page.evaluate(pickDay(picked));
  const expected = `- [ ] Pay rent when:${IN_A_WEEK} due:${picked}\n` + neighbors;
  assert.equal(await page.poll('window.__disk.tasks', text => text === expected), expected);
  assert.deepEqual(await page.evaluate(ROWS), ['Pay rent']);
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), text => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  const undone = `- [ ] Pay rent when:${IN_A_WEEK} due:${IN_A_WEEK}\n` + neighbors;
  assert.equal(await page.poll('window.__disk.tasks', text => text === undone), undone);
});

test('clearing repeat follows a title change that moves an Inbox task to Tasks', { timeout: 60000 }, async t => {
  const neighbor = '- [ ] Call parents repeat:weekly ^def456\n  Neighbor note\n';
  const tasks = '- [ ] Call parents repeat:weekly ^ghi789\n';
  const page = await openApp(t, { inbox: '- [ ] Call parents repeat:weekly ^abc123\n' + neighbor, tasks });
  await page.poll(ROWS, rows => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Call parents when:${IN_A_WEEK}`));
  await page.evaluate(click(CARD + ' [data-chip="repeat"] .pt-chip__clear'));
  assert.equal(await page.poll(OVERWRITE_OPEN), true);
  await page.evaluate(ACCEPT_OVERWRITE);
  const moved = `- [ ] Call parents when:${IN_A_WEEK} ^abc123\n`;
  assert.equal(await page.poll('window.__disk.tasks', text => text === tasks + moved), tasks + moved);
  assert.equal(await page.evaluate('window.__disk.inbox'), neighbor);
  assert.equal(await page.evaluate('window.__disk.trash'), '');
  assert.equal(await page.poll(TEXT('[data-toasts] .pt-toast:last-child button'), text => text === 'Undo'), 'Undo');
  await page.evaluate(click('[data-toasts] .pt-toast:last-child button'));
  const undone = tasks + moved.replace(' ^abc123', ' repeat:weekly ^abc123');
  assert.equal(await page.poll('window.__disk.tasks', text => text === undone), undone, 'Undo restores the rule on the moved task');
  assert.equal(await page.evaluate('window.__disk.inbox'), neighbor);
});

test('a moved task with a duplicate title never trashes the other task', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk #first\n- [ ] Call the tiler\n- [ ] Buy milk #second\n' });
  await page.poll(ROWS, rows => rows.length === 3);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Buy milk #first when:${TODAY}`));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.poll(EDITING, editing => !editing);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Call the tiler\n- [ ] Buy milk #second\n');
  assert.equal(await page.evaluate('window.__disk.trash'), '');
});

test('renaming to an existing title keeps the card action on that task', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Call the tiler #first\n- [ ] Buy milk #second\n' });
  await page.poll(ROWS, rows => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo('Buy milk #first'));
  await page.evaluate(click(CARD + ' [data-card-trash]'));
  await page.poll(EDITING, editing => !editing);
  assert.equal(await page.evaluate('window.__disk.inbox'), '- [ ] Buy milk #second\n');
  assert.match(await page.evaluate('window.__disk.trash'), /#first/);
});

test('Return keeps focus on the previous row when the last task leaves Inbox', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
  await page.poll(ROWS, rows => rows.length === 2);
  await page.evaluate(doubleClick('[data-list] li:last-child .pt-task__title'));
  await page.poll(EDITING);
  await page.evaluate(renameTo(`Call the tiler when:${TODAY}`));
  await page.evaluate(press('Enter'));
  await page.poll(EDITING, editing => !editing);
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Complete: Buy milk');
});

const COPIES = '[...document.querySelectorAll("[data-copies] p")].map(p => p.textContent)';
const INBOX_COPY = 'Inbox 2.md looks like a conflict copy of Inbox.md, so its tasks are not shown. Move the tasks you need into Inbox.md.';

test('a conflict copy beside Inbox.md is named above the list in every view, and nothing is written', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', beside: ['Inbox 2.md'] });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.deepEqual(await page.evaluate(COPIES), [INBOX_COPY]);
  assert.equal(await page.evaluate('document.querySelector("[data-copies]").getBoundingClientRect().bottom <= document.querySelector("[data-list]").getBoundingClientRect().top'), true, 'the warning should sit above the list');
  await page.evaluate(click('[data-view="today"]'));
  assert.equal(await page.poll(TEXT('.pt-view-h h2'), title => title === 'Today'), 'Today');
  assert.deepEqual(await page.evaluate(COPIES), [INBOX_COPY], 'the warning should stay in another view');
  assert.deepEqual(await page.evaluate('window.__disk.writes'), [], 'a warning must not change a file');
});

test('the conflict copy warning comes and goes with the copy when the window is used again', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.deepEqual(await page.evaluate(COPIES), [], 'a folder with no copy has no warning');
  assert.equal(await page.evaluate('getComputedStyle(document.querySelector("[data-copies]")).display'), 'none', 'with no copy the warning takes no space');
  await page.evaluate('window.__disk.beside = ["Inbox 2.md"]; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(COPIES, said => said.length > 0), [INBOX_COPY]);
  await page.evaluate('window.__disk.beside = []; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(COPIES, said => said.length === 0), []);
  await page.evaluate('window.__disk.beside = ["Inbox 2.md"]; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(COPIES, said => said.length > 0), [INBOX_COPY]);
  await page.evaluate('window.__disk.gone = true; window.dispatchEvent(new Event("focus"))');
  assert.deepEqual(await page.poll(COPIES, said => said.length === 0), [], 'a folder that is gone has no warning');
});

test('no warning shows for a kept file, a copy with no original, or a copy of a project', { timeout: 60000 }, async t => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n', beside: ['Inbox 2.md', 'Tasks 2.md', 'Phase.md', 'Phase 2.md'], ignore: '!keep Inbox 2.md\n' });
  assert.deepEqual(await page.poll(ROWS, rows => rows.length > 0), ['Buy milk']);
  assert.ok(await page.evaluate('window.__disk.calls.includes("read_root")'), 'precondition: the page never asked for the file names');
  assert.deepEqual(await page.evaluate(COPIES), []);
});
