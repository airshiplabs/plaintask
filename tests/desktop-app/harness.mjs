// Tauri's page-side API calls window.__TAURI_INTERNALS__.invoke(command, args); the stand-in below answers the same commands src-tauri/src/main.rs does.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openSite } from '../browser.mjs';
import { clockAnchor, dayFromToday, freezeNow } from '../clock.mjs';
import { buildPage } from '../mobile-page.mjs';

// Filled when the tests start, from the frozen clock, so a run that crosses midnight does not rebuild these on a new day.
export let TODAY, TOMORROW, YESTERDAY, LATER, IN_A_WEEK, LONG_AGO, INBOX, TASKS, TRASH;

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
  rmSync(fileURLToPath(new URL('../../' + SITE, import.meta.url)), { recursive: true, force: true });
  if (process.env.PLAINTASK_TEST_NOW === undefined) return;
  const frozen = freezeNow();
  const advanced = frozen + (Date.now() - clockAnchor());
  console.log(
    'test clock: frozen ' +
      new Date(frozen).toISOString() +
      ' (' +
      dayFromToday(0, frozen) +
      '), advancing ' +
      new Date(advanced).toISOString() +
      ' (' +
      dayFromToday(0, advanced) +
      ')',
  );
});

/** A value written into the JavaScript these tests run in the page: JSON, with the characters JSON leaves alone but
    script source must not carry raw (a tag's brackets and slash, the two Unicode line ends) written as escapes. */
const ESCAPES = { '<': '\\u003C', '>': '\\u003E', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };

export const js = (value) => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (c) => ESCAPES[c]);

const syncState = (sync) =>
  js({
    records: {},
    answers: {},
    status: null,
    generation: 1,
    ...sync,
    requests: [],
    order: [],
    recordWrites: [],
    published: [],
    signOuts: [],
    emitted: [],
    held: null,
  });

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
export function openApp(
  t,
  {
    width = 880,
    height = 620,
    folder = '/Users/test/Tasks',
    inbox = '',
    tasks = '',
    trash = '',
    pick = null,
    cliFolder = null,
    folderError = null,
    readError = null,
    writeError = null,
    tasksReadError = null,
    inboxWriteError = null,
    gone = false,
    beside = [],
    ignore = '',
    sync = {},
  } = {},
) {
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

export const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';

export const click = (selector) => `document.querySelector(${js(selector)}).click()`;

export const INBOX_TITLES = ['Buy milk', 'Book flights', 'Typed for today'];

export const show = (list) => click(`[data-view="${list}"]`);

/** Opens the app on the two files above and waits for the Inbox. */
export async function openViews(t, options = {}) {
  const page = await openApp(t, { inbox: INBOX, tasks: TASKS, ...options });
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === 3),
    INBOX_TITLES,
    'precondition: the Inbox did not show',
  );
  return page;
}

/** Shows a view and waits for its rows. */
export async function open(page, view, titles) {
  await page.evaluate(show(view));
  assert.deepEqual(
    await page.poll(ROWS, (rows) => rows.length === titles.length && rows[0] === titles[0]),
    titles,
    'precondition: ' + view + ' did not show',
  );
}

/** Opens the About window. `checkError` makes opening the update window fail with that message. */
export function openAbout(t, { checkError = null } = {}) {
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

/** Opens the Settings window. `folder` is the app's task folder and `cliFolder` the `plaintask` command's, null for none;
    `pick` is the folder the open panel will return; `linkError` and `cliError` make linking the command, or reading its folder, fail with that message;
    `sync` holds the Pro sync `records` by name, the `status` file's text and the stub server's `answers` by route. */
export function openSettings(
  t,
  {
    folder = '/Users/test/Tasks',
    cliFolder = null,
    pick = null,
    width = 600,
    height = 568,
    linkError = null,
    cliError = null,
    sync = {},
  } = {},
) {
  const standIn = `window.__settings = ${js({ folder, cliFolder, pick, linkError, cliError, calls: [] })};
    window.__sync = ${syncState(sync)};${SYNC_NET}
    const callbacks = new Map(), listeners = new Map(); let nextId = 1;
    window.__emit = (event, payload) => { for (const id of listeners.get(event) ?? []) callbacks.get(id)({ event, id, payload }); };
    window.__settings.closeGuards = () => listeners.get('tauri://close-requested')?.length ?? 0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener: (event,id) => listeners.set(event, listeners.get(event).filter(i=>i!==id))};
    window.isTauri = true; window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'settings' } }, transformCallback: cb => { const id = nextId++; callbacks.set(id, cb); return id; }, invoke: async (command, args) => {
      const app = window.__settings;
      app.calls.push(command);
      if (window.__sync.holdCommand === command) {
        window.__sync.holdCommand = null;
        await new Promise(resolve => { app.resume = resolve; });
      }
      if (command === 'task_folder' && window.__sync.earlyTab) {
        window.__sync.earlyTab = false;
        document.querySelector('#sync-tab').click();
      }
      if (command === 'plugin:window|destroy') { app.destroyed = true; return null; }
      if (command === 'plugin:event|unlisten') return null;
      if (command === 'plugin:window|set_title' && args.label === 'settings') { app.title = args.value; return null; }
      if (command === 'plugin:event|listen') { listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]); return args.handler; }
      if (command === 'task_folder') return app.folder;
      if (command === 'cli_folder') { if (app.cliError) throw app.cliError; return app.cliFolder; }
      if (command === 'choose_folder') { if (app.pick) app.folder = app.pick; return app.pick; }
      if (command === 'link_cli') { if (app.linkError) throw app.linkError; if (!app.folder) throw 'No task folder is chosen yet.'; return (app.cliFolder = app.folder); }
      const sync = window.__sync;
      if (command === 'plugin:event|emit' || command === 'plugin:event|emit_to') { if (sync.emitError) throw sync.emitError; sync.emitted.push(args.event); sync.order.push('emit ' + args.event); return null; }
      if (command === 'read_sync_record') return sync.records[args.name] ?? null;
      if (command === 'write_sync_record') { if (sync.writeError) throw sync.writeError; sync.records[args.name] = args.text; sync.recordWrites.push(args.name); sync.order.push('write ' + args.name); return null; }
      if (command === 'read_sync_status') return sync.status;
      if (command === 'publish_sync_status') { sync.published.push(args); return null; }
      if (command === 'sync_generation') return sync.generation;
      if (command === 'sign_out_sync') { if (sync.signOutError) throw sync.signOutError; if (args.generation != null && args.generation !== sync.generation) { sync.order.push('sign_out_sync from generation ' + args.generation); return null; } sync.signOuts.push(args.reason ?? null); sync.order.push('sign_out_sync'); sync.generation += 1; sync.records = {}; return null; }
      if (command === 'device_name') return 'Ada\\'s MacBook Air';
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, SITE, width, height, { before: standIn, page: 'settings.html' });
}
