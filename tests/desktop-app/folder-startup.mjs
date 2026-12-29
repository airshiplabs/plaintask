import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROWS, click, openApp } from './harness.mjs';
import { COMPOSER_OPEN, DOCK, DRAWN, RETURN, TEXT, WRITES, press, type } from './selectors.mjs';

test(
  'with no folder chosen, the app asks for one and shows the Inbox once it is picked',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { folder: null, pick: '/Users/test/Tasks', inbox: '- [ ] Buy milk\n' });
    assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
    assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
    assert.deepEqual(
      await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'),
      [],
      'no file should be read before a folder is chosen',
    );

    await page.evaluate(click('[data-list] .pt-btn'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'after picking a folder the list should show its Inbox',
    );
  },
);

test(
  'with no folder chosen and a plaintask command that has one, the app offers that folder and opens the panel on it',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      folder: null,
      cliFolder: '/Users/test/Tasks',
      pick: '/Users/test/Tasks',
      inbox: '- [ ] Buy milk\n',
    });
    assert.equal(await page.poll(TEXT('[data-list] strong')), "Use the plaintask command's folder?");
    assert.equal(
      await page.evaluate(TEXT('[data-list] strong + span')),
      'Press Open in the folder panel to use /Users/test/Tasks',
    );
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Use this folder');
    assert.deepEqual(
      await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'),
      [],
      'no file should be read before the person picks the folder',
    );

    await page.evaluate(click('[data-list] .pt-btn'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      "after the pick the list should show the folder's Inbox",
    );
    assert.deepEqual(
      await page.evaluate('window.__disk.chooseStarts'),
      ['/Users/test/Tasks'],
      "the panel should open on the command's folder",
    );
  },
);

test(
  "a cancelled offer of the command's folder stays, and a command with no folder leaves the plain request",
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { folder: null, cliFolder: '/Users/test/Tasks' });
    assert.equal(
      await page.poll(TEXT('[data-list] strong')),
      "Use the plaintask command's folder?",
      'precondition: the app did not offer the folder',
    );
    await page.evaluate(click('[data-list] .pt-btn'));
    assert.ok(
      await page.poll('window.__disk.calls.includes("choose_folder")'),
      'precondition: the button did not open the folder panel',
    );
    assert.equal(
      await page.evaluate(TEXT('[data-list] strong')),
      "Use the plaintask command's folder?",
      'a cancelled panel should leave the offer',
    );

    const plain = await openApp(t, { folder: null });
    assert.equal(await plain.poll(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
    await plain.evaluate(click('[data-list] .pt-btn'));
    assert.ok(
      await plain.poll('window.__disk.calls.includes("choose_folder")'),
      'precondition: the button did not open the folder panel',
    );
    assert.deepEqual(
      await plain.evaluate('window.__disk.chooseStarts'),
      [null],
      'the panel should open where macOS puts it',
    );
  },
);

test('picking a folder with no Inbox.md replaces the request with the empty state', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { folder: null, pick: '/Users/test/Tasks', inbox: '' });
  assert.equal(
    await page.poll(TEXT('[data-list] strong')),
    'Choose a folder for your tasks',
    'precondition: the app did not ask for a folder',
  );
  await page.evaluate(click('[data-list] .pt-btn'));
  assert.equal(await page.poll(TEXT('[data-list] strong'), (text) => text === 'Inbox zero'), 'Inbox zero');
  assert.equal(
    await page.evaluate('document.querySelector("[data-list] [data-choose]")'),
    null,
    'the Choose folder button should be gone',
  );
  assert.equal(await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'), 'New task N');
});

test('cancelling the folder panel leaves the app asking for a folder', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { folder: null, pick: null });
  assert.ok(await page.poll(DRAWN), 'precondition: the page never asked for its window');
  await page.evaluate(click('[data-list] .pt-btn'));
  assert.ok(
    await page.poll('window.__disk.calls.includes("choose_folder")'),
    'precondition: the button did not open the folder panel',
  );
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
});

test('a folder with no Inbox.md shows the empty state and nothing is written to it', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '' });
  assert.equal(await page.poll(TEXT('[data-list] .pt-empty strong')), 'Inbox zero');
  assert.equal(
    await page.evaluate(TEXT('[data-list] .pt-empty span:last-child')),
    'New tasks you capture land here first.',
  );
  assert.equal(await page.evaluate(TEXT('.pt-view-h h2')), 'Inbox');
  assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '', 'an empty Inbox shows no count');
  assert.ok(!(await page.evaluate(DOCK)), 'an empty Inbox puts no count on the Dock icon');
  assert.deepEqual(
    await page.evaluate('window.__disk.writes'),
    [],
    'opening a folder must not create or change Inbox.md',
  );
  assert.equal(
    await page.evaluate('getComputedStyle(document.querySelector("[data-list] .pt-empty__mark")).animationName'),
    'none',
    'the empty-state tick must hold still',
  );
});

test(
  'the sidebar icons and the New task button sit on the half-pixel grid, so they draw sharp on a 2x screen',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '' });
    assert.equal(
      await page.poll(TEXT('[data-list] .pt-empty strong')),
      'Inbox zero',
      'precondition: the page did not draw',
    );
    const off =
      await page.evaluate(`[...document.querySelectorAll('.pt-nav-item, .pt-nav-item .pt-icon, [data-head] .pt-btn, [data-head] .pt-btn .pt-icon, [data-head] .pt-btn .pt-kbd')]
    .flatMap(e => { const r = e.getBoundingClientRect(); return [['top', r.top], ['height', r.height], ...(e.closest('[data-head]') ? [['left', r.left], ['width', r.width]] : [])].filter(([, v]) => v * 2 % 1).map(([k, v]) => (e.className.baseVal ?? e.className) + ' ' + k + ' ' + v); })`);
    assert.deepEqual(off, []);
  },
);

test(
  "the list is the file's open tasks, in file order, and the sidebar and the Dock icon count them",
  { timeout: 60000 },
  async (t) => {
    const inbox =
      '---\ntags:\n- [ ] a YAML item, not a task\n---\n# Inbox\n\n- [ ] Order floor tiles due:2099-11-28 #call\n  - [ ] Measure the hallway\n- [x] Call the tiler\n- [ ] <b>Paint</b> & "prime"\n';
    const page = await openApp(t, { inbox });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Order floor tiles', '<b>Paint</b> & "prime"'],
      "only open tasks at the left margin are rows; a title is the line's words, shown as written and never run as HTML",
    );
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
    assert.equal(await page.poll(DOCK, (n) => n !== null), 2, 'the Dock icon counts open tasks only, not ticked ones');
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-check").getAttribute("aria-label")'),
      'Complete: Order floor tiles',
    );
  },
);

test(
  'a task typed into the file in another editor shows when the window is used again',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the first task did not show',
    );
    await page.evaluate(
      'window.__disk.inbox = "- [ ] Buy milk\\n- [ ] Typed in Vim\\n"; window.dispatchEvent(new Event("focus"))',
    );
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 1), ['Buy milk', 'Typed in Vim']);
    assert.equal(await page.evaluate(TEXT('[data-badge="inbox"]')), '2');
    assert.equal(
      await page.poll(DOCK, (n) => n === 2),
      2,
      'the Dock icon should count the task typed in another editor',
    );
  },
);

test('a file that stops being readable takes the count off the Dock icon', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
  assert.equal(await page.poll(DOCK, (n) => n !== null), 1, 'precondition: the Dock icon did not count the task');
  await page.evaluate('window.__disk.readError = "Inbox.md was moved"; window.dispatchEvent(new Event("focus"))');
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md');
  assert.equal(await page.poll(DOCK, (n) => n === 0), 0);
});

test(
  'a folder that is moved away says it cannot be found, offers the folder panel and is not shown as Inbox zero',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n- [ ] Call the tiler\n', pick: '/Users/test/Moved' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk', 'Call the tiler'],
      'precondition: the list did not show the tasks',
    );
    await page.evaluate('window.__disk.gone = true; window.dispatchEvent(new Event("focus"))');
    assert.equal(await page.poll(TEXT('[data-list] strong'), (s) => s !== null), 'Your task folder cannot be found');
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
    assert.equal(
      await page.evaluate(TEXT('[data-badge="inbox"]')),
      '',
      'the sidebar should not count tasks it cannot see',
    );
    assert.equal(
      await page.evaluate('document.querySelector("[data-head] .pt-btn")'),
      null,
      'there should be no New task button',
    );
    await page.evaluate(press('n'));
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'N should not open the form');
    assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');

    await page.evaluate(click('[data-list] .pt-btn'));
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk', 'Call the tiler'],
      'after choosing the folder again the list should show its Inbox',
    );
  },
);

test(
  'a task added after the folder is gone is not saved and the app says the folder cannot be found',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, { inbox: '- [ ] Buy milk\n' });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the list did not show the task',
    );
    await page.evaluate(press('n'));
    assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: N did not open the form');
    await page.evaluate('window.__disk.gone = true');
    await page.evaluate(type('Call the tiler'));
    await page.evaluate(RETURN);
    assert.equal(await page.poll(TEXT('[data-list] strong'), (s) => s !== null), 'Your task folder cannot be found');
    assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
    assert.equal(await page.evaluate(COMPOSER_OPEN), false, 'the form should close');
  },
);

test(
  'a folder that goes away between the read and the save shows the folder notice after the failed add',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      inbox: '- [ ] Buy milk\n',
      writeError: 'Could not save /Users/test/Tasks/Inbox.md: No such file or directory (os error 2)',
    });
    assert.deepEqual(
      await page.poll(ROWS, (rows) => rows.length > 0),
      ['Buy milk'],
      'precondition: the list did not show the task',
    );
    await page.evaluate(
      'Object.defineProperty(window.__disk, "gone", { get: () => window.__disk.calls.includes("write_inbox") })',
    );
    await page.evaluate(press('n'));
    assert.ok(await page.poll(COMPOSER_OPEN), 'precondition: N did not open the form');
    await page.evaluate(type('Call the tiler'));
    await page.evaluate(RETURN);
    assert.equal(await page.poll(TEXT('[data-list] strong'), (s) => s !== null), 'Your task folder cannot be found');
    assert.deepEqual(await page.evaluate(WRITES), [], 'nothing should be written');
  },
);

test('a file that cannot be read says why and offers another folder', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, {
    readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.',
  });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open Inbox.md');
  assert.match(
    await page.evaluate(TEXT('[data-list] .pt-empty')),
    /is not UTF-8 text, so Plaintask will not change it\./,
  );
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose another folder');
});

test(
  'a file that was unreadable is read again when the window is used again, and its tasks come back',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.',
      inbox: '- [ ] Buy milk\n',
    });
    assert.equal(
      await page.poll(TEXT('[data-list] strong')),
      'Could not open Inbox.md',
      'precondition: the read error did not show',
    );
    await page.evaluate('window.__disk.readError = null; window.dispatchEvent(new Event("focus"))');
    assert.deepEqual(await page.poll(ROWS, (rows) => rows.length > 0), ['Buy milk']);
    assert.equal(
      await page.evaluate('document.querySelector("[data-head] .pt-btn").textContent.trim()'),
      'New task N',
      'the header should offer New task again',
    );
  },
);

test(
  'a file that stays unreadable is read again on focus, and the same message stays put with the keyboard on its button',
  { timeout: 60000 },
  async (t) => {
    const page = await openApp(t, {
      readError: '/Users/test/Tasks/Inbox.md is not UTF-8 text, so Plaintask will not change it.',
    });
    assert.equal(
      await page.poll(TEXT('[data-list] strong')),
      'Could not open Inbox.md',
      'precondition: the read error did not show',
    );
    await page.evaluate(
      'window.__shown = document.querySelector("[data-list] .pt-empty"); document.querySelector("[data-list] .pt-btn").focus()',
    );
    const reads = 'window.__disk.calls.filter(c => c === "read_inbox").length';
    const before = await page.evaluate(reads);
    await page.evaluate('window.dispatchEvent(new Event("focus"))');
    assert.ok(await page.poll(reads, (n) => n > before), 'focus should read the file again');
    assert.equal(
      await page.evaluate('document.querySelector("[data-list] .pt-empty") === window.__shown'),
      true,
      'the same message should not be drawn again',
    );
    assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose another folder');
    assert.equal(
      await page.evaluate('document.activeElement === document.querySelector("[data-list] .pt-btn")'),
      true,
      'the keyboard should stay on the button',
    );

    await page.evaluate(
      'window.__disk.readError = "/Users/test/Tasks/Inbox.md: Permission denied"; window.dispatchEvent(new Event("focus"))',
    );
    assert.match(
      await page.poll(TEXT('[data-list] .pt-empty'), (s) => /Permission denied/.test(s ?? '')),
      /Permission denied/,
      'a different reason should replace the message',
    );
  },
);

test('with no folder chosen, the window regaining focus reads no file', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, { folder: null });
  assert.equal(
    await page.poll(TEXT('[data-list] strong')),
    'Choose a folder for your tasks',
    'precondition: the app did not ask for a folder',
  );
  await page.evaluate('window.dispatchEvent(new Event("focus"))');
  await page.evaluate('new Promise(r => setTimeout(r, 200))');
  assert.deepEqual(await page.evaluate('window.__disk.calls.filter(c => c === "read_inbox")'), []);
  assert.equal(await page.evaluate(TEXT('[data-list] strong')), 'Choose a folder for your tasks');
});

test('a folder choice that cannot be recalled says why and offers the folder panel', { timeout: 60000 }, async (t) => {
  const page = await openApp(t, {
    folderError: 'Could not read the folder choice in /Users/test/Library: Permission denied',
  });
  assert.equal(await page.poll(TEXT('[data-list] strong')), 'Could not open your task folder');
  assert.match(
    await page.evaluate(TEXT('[data-list] .pt-empty')),
    /Could not read the folder choice in \/Users\/test\/Library: Permission denied/,
  );
  assert.equal(await page.evaluate(TEXT('[data-list] .pt-btn')), 'Choose folder');
  assert.ok(await page.poll(DRAWN), 'the window should still be asked for, so the message can be seen');
});
