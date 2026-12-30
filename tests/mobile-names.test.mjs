import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { openSite } from './browser.mjs';
import { buildPage, IPAD, IPHONE, openMobile, press, ROWS, tap } from './mobile-page.mjs';

let mobile, desktop;
before(() => {
  mobile = buildPage('mobile', 'mobile-names');
  desktop = buildPage('desktop', 'mobile-names');
});

const FILES = {
  inbox: '- [ ] Buy milk\n- [ ] Order floor tiles #home\n',
  tasks: '- [ ] Pay the deposit when:2026-12-01\n',
  trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n',
};
const DESKTOP = [880, 620];

function openDesktop(t) {
  const standIn = `window.__disk = ${JSON.stringify(FILES)};
    const setTimer = window.setTimeout;
    window.setTimeout = (callback, ms, ...args) => ms === 5000 ? 0 : setTimer(callback, ms, ...args);
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      if (command === 'plugin:event|listen') return args.handler;
      if (command === 'folder') return '/Users/test/Tasks';
      if (command === 'cli_folder') return null;
      if (command === 'read_inbox') return disk.inbox;
      if (command === 'read_tasks') return disk.tasks;
      if (command === 'read_trash') return disk.trash;
      if (command === 'write_inbox') { disk.inbox = args.text; return null; }
      if (command === 'write_tasks') { disk.tasks = args.text; return null; }
      if (command === 'write_trash') { disk.trash = args.text; return null; }
      if (command === 'remove_inbox') { disk.inbox = ''; return null; }
      if (command === 'remove_tasks') { disk.tasks = ''; return null; }
      if (command === 'remove_trash') { disk.trash = ''; return null; }
      if (command === 'read_root') return { names: [], ignore: '' };
      if (command === 'choose_folder') return null;
      if (command === 'acquire_write_lock' || command === 'release_write_lock') return null;
      if (command === 'set_badge' || command === 'task_menu' || command === 'ready' || command === 'first_frame') return null;
      if (command === 'check_for_updates' || command === 'restart_for_update') return null;
      if (command === 'read_sync_record') return null;
      if (command === 'publish_sync_status') return null;
      if (command === 'device_name') return 'Test Mac';
      if (command === 'sync_generation') return 1;
      if (command === 'sign_out_sync') throw 'This page is not signed in to Pro sync.';
      if (command === 'write_sync_record' || command === 'sync_scan' || command === 'sync_read' || command === 'sync_write' || command === 'sync_remove') throw 'This page is not signed in to Pro sync.';
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };`;
  return openSite(t, desktop, ...DESKTOP, { before: standIn, motion: 'reduce' });
}

const CONTROL_ROLES = new Set([
  'button',
  'checkbox',
  'textbox',
  'combobox',
  'tab',
  'switch',
  'link',
  'spinbutton',
  'menuitem',
  'Date',
]);
const NAMED_ROLES = new Set([...CONTROL_ROLES, 'dialog', 'navigation', 'tablist', 'group', 'heading']);

function inTreeOrder(nodes) {
  const byId = new Map(nodes.map((node) => [node.nodeId, node])),
    ordered = [];
  const visit = (node) => {
    ordered.push(node);
    for (const id of node.childIds ?? []) if (byId.has(id)) visit(byId.get(id));
  };
  for (const node of nodes) if (!byId.has(node.parentId)) visit(node);
  return ordered;
}
async function spokenNow(page, roles) {
  const nodes = inTreeOrder(await page.axTree());
  const flag = (node, name) =>
    node.properties?.some((p) => p.name === name && p.value.value !== false && p.value.value !== 'false');
  return nodes
    .filter((n) => !n.ignored && roles.has(n.role?.value))
    .map((n) => n.role.value + ': ' + (n.name?.value ?? '').trim() + (flag(n, 'selected') ? ', selected' : ''));
}
const TREE_SETTLES_WITHIN_READS = 20;
async function spoken(page, roles = NAMED_ROLES) {
  let last = await spokenNow(page, roles);
  for (let read = 0; read < TREE_SETTLES_WITHIN_READS; read++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const next = await spokenNow(page, roles);
    if (next.join('\n') === last.join('\n')) return next;
    last = next;
  }
  return last;
}
const controls = (page) => spoken(page, CONTROL_ROLES);

const LIST = (id) => '[data-tabs] [data-view="' + id + '"], [data-side] [data-view="' + id + '"]';
const SHARED_SCREENS = [
  { name: 'Inbox', reach: async () => {} },
  { name: 'Today', reach: (page) => tap(page, LIST('today')) },
  {
    name: 'Trash',
    reach: async (page) => {
      await tap(page, '[data-tabs] [data-view="browse"], [data-side] [data-view="trash"]');
      await tap(page, '[data-browse] [data-view="trash"], [data-side] [data-view="trash"][aria-current="true"]');
      await page.poll(ROWS, (rows) => rows.includes('Rake the leaves'));
    },
  },
  {
    name: 'Trash with its question',
    reach: async (page) => {
      await tap(page, '[data-tabs] [data-view="browse"], [data-side] [data-view="trash"]');
      await tap(page, '[data-browse] [data-view="trash"], [data-side] [data-view="trash"][aria-current="true"]');
      await tap(page, '[data-head] .pt-btn');
      await page.poll('!!document.querySelector("[data-confirm]")');
    },
  },
  {
    name: 'the new-task form',
    reach: async (page) => {
      await tap(page, '[data-tabs] .pt-fab, [data-head] .pt-btn:not([data-find-open])');
      await page.poll('document.activeElement?.name === "title"');
    },
  },
  {
    name: 'the Repeat dialog',
    reach: async (page) => {
      await page.evaluate('document.querySelector("[data-list] .pt-check").focus()');
      await press(page, 'r');
      await page.poll('document.querySelector("[data-repeat]").open');
    },
  },
  {
    name: 'the keyboard shortcuts dialog',
    reach: async (page) => {
      await press(page, '?');
      await page.poll('document.querySelector("[data-keys]").open');
    },
  },
  {
    name: 'a toast with Undo',
    reach: async (page) => {
      await tap(page, '[data-list] .pt-check');
      await page.poll('!!document.querySelector(".pt-toast button")');
    },
  },
];

async function on(open, screen) {
  const page = await open();
  await page.poll(ROWS, (rows) => rows.length > 0);
  await screen.reach(page);
  return page;
}
const heardOnDesktop = new Map();
async function onDesktop(t, screen) {
  if (!heardOnDesktop.has(screen.name))
    heardOnDesktop.set(screen.name, await spoken(await on(() => openDesktop(t), screen)));
  return heardOnDesktop.get(screen.name);
}
const isControl = (line) => CONTROL_ROLES.has(line.slice(0, line.indexOf(':')));

test(
  "an iPad's page tells a screen reader what the desktop page does, on every screen",
  { timeout: 120000 },
  async (t) => {
    for (const screen of SHARED_SCREENS) {
      await t.test(screen.name, async (t) => {
        const desktopSays = await onDesktop(t, screen),
          ipadSays = await spoken(await on(() => openMobile(t, mobile, IPAD, FILES), screen));
        assert.ok(desktopSays.length > 0, 'precondition: the desktop page shows no control');
        const expected = desktopSays.flatMap((line) =>
          line === 'button: Trash' ? [line, 'button: Settings', 'heading: Plaintask'] : [line],
        );
        assert.deepEqual(ipadSays, expected);
      });
    }
  },
);

const bare = (line) =>
  line
    .replace(/^(button|tab): (Inbox|Today) \d+(, selected)?$/, '$1: $2$3')
    .replace(/^button: New task N$/, 'button: New task');
const TABS = ['tab: Inbox', 'tab: Today', 'tab: Upcoming', 'tab: Browse'];
const selected = (name) => TABS.map((tab) => (tab === 'tab: ' + name ? tab + ', selected' : tab));

const PHONE_ONLY = {
  Inbox: [...selected('Inbox'), 'button: New task'],
  Today: [...selected('Today'), 'button: New task'],
  Trash: [...selected('Browse'), 'button: Back to Browse'],
  'Trash with its question': [...selected('Browse'), 'button: Back to Browse'],
  'the new-task form': [],
  'the Repeat dialog': [],
  'the keyboard shortcuts dialog': [],
  'a toast with Undo': [...selected('Inbox'), 'button: New task'],
};
const NOT_ON_A_PHONE = new Set([
  'button: Inbox',
  'button: Today',
  'button: Upcoming',
  'button: Anytime',
  'button: Trash',
  'button: New task',
]);

test(
  "a phone's page gives each control the desktop page's role and name, and its own controls the names a phone has",
  { timeout: 120000 },
  async (t) => {
    for (const screen of SHARED_SCREENS) {
      await t.test(screen.name, async (t) => {
        const desktopControls = (await onDesktop(t, screen)).filter(isControl).map(bare);
        const onPhone = (await controls(await on(() => openMobile(t, mobile, IPHONE, FILES), screen))).map(bare);
        const modal = screen.name.startsWith('the ');
        const shared = desktopControls.filter((line) =>
          modal
            ? !NOT_ON_A_PHONE.has(line) && line !== 'button: Find' && !/^(checkbox|button: Move to Trash)/.test(line)
            : !NOT_ON_A_PHONE.has(line),
        );
        const settings = modal ? [] : ['button: Settings'];
        assert.deepEqual([...onPhone].sort(), [...shared, ...PHONE_ONLY[screen.name], ...settings].sort());
      });
    }
  },
);

test(
  "a phone's Browse lists Anytime and Trash under the desktop sidebar's names, with Browse the selected tab",
  { timeout: 60000 },
  async (t) => {
    const page = await openMobile(t, mobile, IPHONE, FILES);
    await page.poll(ROWS, (rows) => rows.length > 0);
    await tap(page, '[data-tabs] [data-view="browse"]');
    await page.poll('!document.querySelector("[data-browse]").hidden');
    assert.deepEqual(
      (await spoken(page)).map(bare).sort(),
      [
        'heading: Browse',
        'navigation: Views',
        'button: Anytime',
        'button: Trash',
        'button: Settings',
        'heading: Plaintask',
        'navigation: Lists',
        'tablist: Tabs',
        ...selected('Browse'),
      ].sort(),
    );
  },
);

test(
  'the tab bar is a tab list, and the selected tab moves with the list that shows',
  { timeout: 60000 },
  async (t) => {
    const page = await openMobile(t, mobile, IPHONE, FILES);
    await page.poll(ROWS, (rows) => rows.length > 0);
    const tabs = async () => (await spoken(page, new Set(['tablist', 'tab']))).map(bare);
    assert.deepEqual(await tabs(), ['tablist: Tabs', ...selected('Inbox')]);
    await tap(page, '[data-tabs] [data-view="upcoming"]');
    assert.deepEqual(await tabs(), ['tablist: Tabs', ...selected('Upcoming')]);
  },
);
