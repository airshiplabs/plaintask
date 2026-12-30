import { mobileSyncCommand } from './mobile-sync-commands.mjs';
import { openSite } from './browser.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const PHONE = [402, 874],
  TABLET = [1032, 1376];
const PHONE_LANDSCAPE = [874, 402],
  DUO_CLOSED = [466, 678],
  DUO_OPEN = [951, 669];

const IOS_DEFAULT_BODY_PX = 17;
const iosBodyTextIs = (px) =>
  `(report => { if (!report()) new MutationObserver((_, observer) => { if (report()) observer.disconnect(); }).observe(document, { childList: true }); })(() => { if (!document.documentElement) return false; document.documentElement.style.setProperty('--system-text-size', '${px}px'); return true; });`;

const KEEP_TOASTS =
  'const TOAST_LIFETIME = 5000, setTimer = window.setTimeout; window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args);';

const LARGEST_TEXT_BODY_PX = 53;

function openApp(
  t,
  [width, height],
  {
    inbox = '',
    tasks = '',
    trash = '',
    folderError = null,
    readError = null,
    inboxWriteError = null,
    bodyPx = null,
    before = '',
    openedView = null,
  } = {},
  { touch = false, bodyPx: textPx = bodyPx, writesLater = false } = {},
) {
  const standIn = `${textPx == null ? '' : iosBodyTextIs(textPx)}
    window.__disk = ${JSON.stringify({ inbox, tasks, trash, folderError, readError, inboxWriteError, openedView, gone: false, calls: [] })};
    ${touch ? KEEP_TOASTS : ''}
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      ${writesLater ? "if (command.startsWith('write_')) await new Promise(resolve => setTimeout(resolve));" : ''}
      if (command === 'opened_view') { const view = disk.openedView; disk.openedView = null; return view; }
      disk.calls.push(command);
      const answer = (${mobileSyncCommand.toString()})(command, args, disk);
      if (answer !== undefined) return answer;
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

const CAME_TO_FRONT = /const CAME_TO_FRONT: &str = "([^"]+)";/.exec(
  readFileSync(new URL('../apps/mobile/src-tauri/src/lib.rs', import.meta.url), 'utf8'),
)[1];

const TEXT = (selector) => `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`;
const SHOWS = (selector) =>
  `(e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')(document.querySelector(${JSON.stringify(selector)}))`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const CURRENT_TAB = 'document.querySelector(".pt-tab[aria-selected=true]")?.dataset.view ?? null';
const SHEET_OPEN = 'document.querySelector("[data-sheet]").classList.contains("is-open")';

/** A real click at the middle of the element, so whatever covers it gets the click instead. */
async function tap(page, selector) {
  const at = await page.evaluate(
    `(r => r && [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`,
  );
  assert.ok(at, 'precondition: the page has no ' + selector);
  await page.mouse.click(at[0], at[1]);
}

const NOTICE =
  '[...document.querySelectorAll("[data-list] .pt-empty > strong, [data-list] .pt-empty > span:not(.pt-empty__mark)")].map(e => e.textContent)';
const NOTICE_BUTTONS = 'document.querySelectorAll("[data-list] button, [data-choose]").length';
const WRITES = 'window.__disk.calls.filter(c => c.startsWith("write_")).length';
const TOASTS =
  '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving) > span")].map(e => e.textContent)';
const FOLDER_GONE = 'Your task folder cannot be found';
const READS = 'window.__disk.calls.filter(c => c === "read_inbox").length';
const READ_ONLY = 'Inbox.md is read-only or locked, so Plaintask will not change it.';
const STAYING =
  '[...document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-task__title")].map(e => e.textContent)';
const TOAST_TEXT_CUT_OFF =
  '[...document.querySelectorAll("[data-toasts] .pt-toast > span")].filter(s => s.scrollWidth > s.clientWidth || s.scrollHeight > s.clientHeight).map(s => s.textContent)';
export function checkStorage() {
  const EDITS = [
    ['tick', `document.querySelector('[data-list] li .pt-check').click()`, 'Completed'],
    [
      'delete',
      `(c => { c.focus(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); })(document.querySelector('[data-list] li .pt-check'))`,
      'Moved to Trash',
    ],
  ];

  for (const [device, size] of [
    ['a phone', PHONE],
    ['an iPad', TABLET],
  ]) {
    test(
      `a first launch on ${device} opens the Inbox with its empty state and asks for no folder`,
      { timeout: 60000 },
      async (t) => {
        const page = await openApp(t, size);
        assert.deepEqual(await page.poll(NOTICE, (lines) => lines.length > 0), [
          'Inbox zero',
          'New tasks you capture land here first.',
        ]);
        assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the empty Inbox should offer no folder to choose');
        assert.equal(await page.evaluate(WRITES), 0, 'opening the app should write nothing');
      },
    );

    test(
      `${device} says why when the place for its files cannot be opened, offers no folder and writes nothing`,
      { timeout: 60000 },
      async (t) => {
        const page = await openApp(t, size, {
          inbox: '- [ ] Buy milk\n',
          folderError: 'This device gave Plaintask no place for its files.',
        });
        assert.deepEqual(await page.poll(NOTICE, (lines) => lines.length > 0), [
          'Could not open your task folder',
          'This device gave Plaintask no place for its files.',
        ]);
        assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the app has no folder to choose');
        await page.evaluate(CAME_TO_FRONT + '; document.dispatchEvent(new Event("visibilitychange"))');
        await page.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }))');
        assert.deepEqual(await page.evaluate('window.__disk.calls'), ['folder'], 'nothing should be read or written');
        assert.deepEqual(await page.evaluate(ROWS), []);
      },
    );

    for (const [edit, act, success] of EDITS) {
      test(
        `a ${edit} on ${device} after its task folder is deleted shows that the folder cannot be found, with no toast that says it worked, and writes nothing`,
        { timeout: 60000 },
        async (t) => {
          const page = await openApp(t, size, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n' });
          assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk', 'Call the tiler']);
          await page.evaluate('window.__disk.gone = true');
          await page.evaluate(act);
          assert.deepEqual(await page.poll(NOTICE, (lines) => lines.length > 0), [
            FOLDER_GONE,
            'It may have been moved, renamed or deleted, or its disk is not connected.',
          ]);
          assert.deepEqual(await page.poll(TOASTS, (toasts) => !toasts.includes(success)), [FOLDER_GONE + '.']);
          assert.equal(await page.evaluate(NOTICE_BUTTONS), 0, 'the app has no folder to choose');
          assert.deepEqual(
            await page.evaluate(ROWS),
            [],
            'an empty list in place of the notice would say the tasks are gone',
          );
          const reads = await page.poll(READS, (now) => now >= 3);
          assert.equal(reads, 3, 'precondition: one read at the start, one before the save and one after it failed');
          await page.evaluate(CAME_TO_FRONT);
          assert.equal(await page.poll(READS, (now) => now > reads), 4, 'coming back should read the folder again');
          assert.deepEqual(
            await page.evaluate(NOTICE),
            [FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.'],
            'the notice should stay when the app comes back',
          );
          assert.equal(await page.evaluate(WRITES), 0, 'nothing should be written');
          assert.equal(
            await page.evaluate('window.__disk.calls.filter(c => c === "folder").length'),
            1,
            'the folder is opened, and so made again, at a launch only',
          );
        },
      );
    }

    for (const [edit, act, success] of EDITS) {
      test(
        `a ${edit} on ${device} that a read-only file refuses says why in a toast whose text is whole, with no toast that says it worked, and puts the row back`,
        { timeout: 60000 },
        async (t) => {
          const inbox = '- [ ] Buy milk\n- [ ] Call the tiler\n';
          const page = await openApp(t, size, { inbox, inboxWriteError: READ_ONLY, bodyPx: IOS_DEFAULT_BODY_PX });
          assert.equal(
            await page.poll('getComputedStyle(document.documentElement).fontSize', (root) => root === '16px'),
            '16px',
            'precondition: the page is not at the text size iOS starts with',
          );
          assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk', 'Call the tiler']);
          await page.evaluate(act);
          assert.deepEqual(
            await page.poll(TOASTS, (toasts) => toasts.length === 1 && toasts[0] !== success),
            [READ_ONLY],
            'the toast that said it worked should go when the save fails',
          );
          assert.deepEqual(await page.evaluate(TOAST_TEXT_CUT_OFF), [], 'the reason should show whole');
          assert.deepEqual(await page.poll(STAYING, (rows) => rows.length === 2), ['Buy milk', 'Call the tiler']);
          assert.equal(await page.evaluate('window.__disk.inbox'), inbox, 'Inbox.md should keep its bytes');
        },
      );
    }
  }

  test(
    "a day picked on a phone's card that a read-only file refuses says why, with no toast that says it worked",
    { timeout: 60000 },
    async (t) => {
      const inbox = '- [ ] Buy milk\n- [ ] Call the tiler\n';
      const page = await openApp(t, PHONE, { inbox, inboxWriteError: READ_ONLY });
      assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk', 'Call the tiler']);
      await tap(page, '[data-list] li:nth-child(1) .pt-task__title');
      await page.poll('document.querySelector("[data-list] .app__card") !== null');
      await tap(page, '[data-list] .app__card-tools [data-card-open="when"]');
      assert.equal(
        await page.poll('!document.querySelector(".app__picker").hidden'),
        true,
        'precondition: When did not open the day picker',
      );
      await tap(page, '.pt-daypicker__today');
      assert.deepEqual(await page.poll(TOASTS, (toasts) => toasts.length > 0), [READ_ONLY]);
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.deepEqual(await page.evaluate(TOASTS), [READ_ONLY], 'no toast should come after to say the task moved');
      assert.deepEqual(await page.evaluate(ROWS), ['Buy milk', 'Call the tiler']);
      assert.equal(await page.evaluate('window.__disk.inbox'), inbox);
      assert.equal(await page.evaluate('window.__disk.tasks'), '');
    },
  );

  test("when iOS puts the app's window back in front after it lost focus, the app sends the page the event it reads the files again on, and only then", () => {
    const read = (path) => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
    assert.equal(CAME_TO_FRONT, "window.dispatchEvent(new Event('focus'))");
    assert.match(
      read('src-tauri/src/lib.rs'),
      /if let WindowEvent::Focused\(focused\) = event \{\s*if away\.came_back\(\*focused\) \{\s*if let Some\(page\) = window\.get_webview_window\(window\.label\(\)\) \{\s*let _ = page\.eval\(CAME_TO_FRONT\);/,
    );
    assert.match(
      read('src/main.ts'),
      /if \(event\.target === window && event\.isTrusted\) event\.stopImmediatePropagation\(\);/,
      "the page should reread on no focus of WebKit's own, such as the one a first touch gives",
    );
  });

  test('the app is given its place on the device and no way to pick a folder', () => {
    const read = (path) => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
    const config = JSON.parse(read('src-tauri/tauri.conf.json'));
    assert.match(
      read('src-tauri/gen/apple/plaintask-mobile_iOS/plaintask-mobile_iOS.entitlements'),
      /<key>com\.apple\.security\.application-groups<\/key>\s*<array>\s*<string>group\.\$\(PRODUCT_BUNDLE_IDENTIFIER\)<\/string>\s*<\/array>/,
    );
    const project = read('src-tauri/gen/apple/project.yml');
    assert.match(
      project,
      /entitlements:\n\s+path: plaintask-mobile_iOS\/plaintask-mobile_iOS\.entitlements\n\s+properties:\n\s+com\.apple\.security\.application-groups: \[group\.\$\(PRODUCT_BUNDLE_IDENTIFIER\)\]/,
    );
    assert.ok(
      project.includes('PRODUCT_BUNDLE_IDENTIFIER: ' + config.identifier + '\n'),
      'project.yml and tauri.conf.json should name one bundle identifier',
    );
    assert.ok(
      read('src-tauri/gen/apple/plaintask-mobile.xcodeproj/project.pbxproj').includes(
        'PRODUCT_BUNDLE_IDENTIFIER = ' + config.identifier + ';',
      ),
      'project.pbxproj and tauri.conf.json should name one bundle identifier',
    );
    assert.match(
      read('src-tauri/src/lib.rs'),
      /format!\("group\.\{identifier\}"\)/,
      'lib.rs should make the group id from the bundle identifier',
    );
    for (const file of [
      'src-tauri/Cargo.toml',
      'src-tauri/capabilities/default.json',
      'src-tauri/src/lib.rs',
      'src/main.ts',
    ])
      assert.doesNotMatch(read(file), /choose_folder|chooseFolder|plugin-folder|tauri_plugin_folder/, file);
  });

  test('the app permits only production Sync alongside local IPC', () => {
    const read = (path) => readFileSync(new URL('../apps/mobile/' + path, import.meta.url), 'utf8');
    const csp = Object.fromEntries(
      JSON.parse(read('src-tauri/tauri.conf.json'))
        .app.security.csp.split(';')
        .map((d) => d.trim().split(/\s+/))
        .map(([name, ...sources]) => [name, sources]),
    );
    assert.deepEqual(csp['default-src'], ["'self'"]);
    assert.deepEqual(csp['connect-src'], [
      'ipc:',
      'http://ipc.localhost',
      'https://sync.plaintask.io',
      'wss://sync.plaintask.io',
    ]);
    assert.deepEqual(Object.keys(csp).sort(), ['connect-src', 'default-src', 'img-src']);
    assert.deepEqual(csp['img-src'], ["'self'", 'data:']);
    for (const file of [
      'src/main.ts',
      'src/sync-settings.ts',
      'src/index.html',
      'src/mobile.css',
      'src-tauri/src/lib.rs',
      'src-tauri/Cargo.toml',
    ])
      assert.doesNotMatch(
        read(file),
        /https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|reqwest|\bureq\b|hyper|TcpStream|UdpSocket/,
        file + ' should name no network call or address',
      );
  });
}

export {
  WRITES,
  TOASTS,
  NOTICE_BUTTONS,
  NOTICE,
  PHONE,
  TABLET,
  PHONE_LANDSCAPE,
  DUO_CLOSED,
  DUO_OPEN,
  LARGEST_TEXT_BODY_PX,
  openApp,
  CAME_TO_FRONT,
  TEXT,
  SHOWS,
  ROWS,
  CURRENT_TAB,
  SHEET_OPEN,
  tap,
};
