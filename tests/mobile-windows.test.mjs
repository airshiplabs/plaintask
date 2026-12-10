import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openSite } from './browser.mjs';

before(() => { execFileSync(process.execPath, [fileURLToPath(new URL('../apps/mobile/build.mjs', import.meta.url))], { stdio: 'inherit' }); });

const INBOX = readFileSync(new URL('../.claude/skills/inspect-ui-pixels/seeds/Inbox.md', import.meta.url), 'utf8');
const LONG_TITLE = INBOX.split('\n').find(line => line.includes('Call the tiler')).slice('- [ ] '.length);
const TRASH = ['Rake the leaves', 'Sweep the path', 'Oil the gate'].map((title, i) => '- [ ] ' + title + ' from:Inbox.md deleted:2026-11-30 ^k3x9a' + i + '\n').join('');
const DISK = { inbox: INBOX, tasks: '- [ ] Paint the fence\n', trash: TRASH };

const WIDTHS = [375, 402, 511, 599, 600, 639, 744, 1032, 1366];
const SHORTEST = 320, TALLEST = 1024, SMALLEST_IPAD_WINDOW = 486;
const SIZES = WIDTHS.flatMap((width, i) => (i % 2 ? [TALLEST, SHORTEST] : [SHORTEST, TALLEST]).map(height => [width, height]))
  .concat([375, 599, 600].map(width => [width, SMALLEST_IPAD_WINDOW]));

const TOAST_NEVER_LEAVES = `{ const TOAST_LIFETIME = 5000, setTimer = window.setTimeout;
  window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args); }`;
const BODY_TEXT_AT_THE_IOS_DEFAULT = `{ const computed = window.getComputedStyle;
  window.getComputedStyle = (el, ...rest) => el.localName === 'span' && el.parentElement === document.body && !el.childNodes.length ? { fontSize: '17px' } : computed.call(window, el, ...rest); }`;

async function openApp(t, [width, height], { inbox = '', tasks = '', trash = '', insets } = {}) {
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
    } };` + TOAST_NEVER_LEAVES + BODY_TEXT_AT_THE_IOS_DEFAULT;
  const page = await openSite(t, 'apps/mobile/dist', width, height, { before: standIn });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (insets) await page.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.poll('document.querySelector("[data-head] h2") !== null && getComputedStyle(document.documentElement).fontSize === "16px" && matchMedia("(pointer: coarse)").matches');
  return page;
}

async function patiently(page, expression, ok = Boolean) {
  let value;
  for (let polls = 0; polls < 6; polls++) { value = await page.poll(expression, ok); if (ok(value)) break; }
  return value;
}

const AT_REST = 'document.getAnimations().every(a => !Number.isFinite(a.effect?.getComputedTiming().endTime))';

async function resize(page, [width, height]) {
  const [wasWide, wasTall] = await page.evaluate('[innerWidth, innerHeight]');
  if (wasWide === width && wasTall === height) return;
  const heard = await page.evaluate('window.__resizes ??= (addEventListener("resize", () => window.__resizes++), 0)');
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const size = await patiently(page, '[innerWidth, innerHeight, document.querySelector(".app").offsetWidth, document.querySelector(".app").offsetHeight, window.__resizes]',
    ([w, h, drawnWide, drawnTall, resizes]) => w === width && h === height && drawnWide === width && drawnTall === height && resizes > heard);
  assert.deepEqual(size.slice(0, 4), [width, height, width, height], 'precondition: the window did not take its new size');
  assert.ok(size[4] > heard, 'precondition: the page did not hear of its new size');
}

const TEXT = selector => `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const BOX = selector => `(r => r && { left: r.left, top: r.top, right: r.right, bottom: r.bottom })(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`;
const SHEET_OPEN = 'document.querySelector("[data-sheet]").classList.contains("is-open")';
const KEYS_OPEN = 'document.querySelector("[data-keys]").open';
const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
const FOCUSED_ROW = 'document.activeElement.closest("li[data-row]")?.querySelector(".pt-task__title").textContent ?? null';
const press = (key, modifiers = {}) => `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(modifiers)} }))`;
const command = key => press(key, { metaKey: true });
const focusRow = title => `[...document.querySelectorAll("[data-list] li[data-row]")].find(li => li.querySelector(".pt-task__title").textContent === ${JSON.stringify(title)}).querySelector(".pt-check").focus()`;
const QUESTION_BUTTON_HEIGHTS = '[...document.querySelectorAll("[data-confirm] .pt-btn")].map(button => Math.round(button.getBoundingClientRect().height))';
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

async function toastAtRest(page) {
  assert.ok(await patiently(page, BOX('.pt-toast')), 'precondition: no toast showed');
  assert.equal(await patiently(page, AT_REST), true, 'precondition: an animation did not end');
  return page.evaluate(BOX('.pt-toast'));
}

async function tap(page, selector) {
  const at = await page.evaluate(`(r => r && [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`);
  assert.ok(at, 'precondition: the page has no ' + selector);
  await page.mouse.click(at[0], at[1]);
}

function layoutFaults() {
  const vw = innerWidth, vh = innerHeight, round = n => Math.round(n * 10) / 10;
  const name = el => { const steps = []; for (let n = el; n && n !== document.body && steps.length < 3; n = n.parentElement) steps.unshift(n.localName + (n.classList[0] ? '.' + n.classList[0] : '')); return steps.join(' > '); };
  const layer = el => el.closest('.pt-sheet-dialog__head, .pt-sheet-dialog__actions, dialog[open], .pt-toast, .pt-sheet, .pt-fab, .pt-tabbar, .app__picker') ?? document.body;
  const modal = document.querySelector('dialog[open]');
  const sheetOpen = document.querySelector('[data-sheet]')?.classList.contains('is-open');
  const reachable = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('[inert]') && (!modal || modal.contains(el));
  const ownText = el => {
    const nodes = [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim());
    if (!nodes.length) return null;
    const range = document.createRange();
    range.setStartBefore(nodes[0]); range.setEndAfter(nodes.at(-1));
    return range.getBoundingClientRect();
  };
  const shown = (el, box) => {
    let { left, top, right, bottom } = box;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const style = getComputedStyle(n), r = n.getBoundingClientRect();
      if (style.overflowX !== 'visible') { left = Math.max(left, r.left); right = Math.min(right, r.right); }
      if (style.overflowY !== 'visible') { top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom); }
    }
    return right > left && bottom > top ? { left, top, right, bottom } : null;
  };
  const faults = [], texts = [];
  if (document.documentElement.scrollWidth > vw) faults.push('the page scrolls sideways: ' + document.documentElement.scrollWidth + ' in ' + vw);
  for (const el of document.body.querySelectorAll('*')) {
    if (!reachable(el) || el.matches('.pt-scrim, .pt-sheet-host, .pt-burst, .pt-burst *')) continue;
    if (el.closest('.pt-sheet') && !sheetOpen) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.left < -0.5 || r.right > vw + 0.5) faults.push(name(el) + ' runs off the side: ' + round(r.left) + ' to ' + round(r.right) + ' in ' + vw);
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) faults.push(name(el) + ' scrolls sideways: ' + el.scrollWidth + ' in ' + el.clientWidth);
    if (el.matches('dialog[open], .pt-toast, .pt-sheet, .pt-fab, .pt-tabbar, .app__picker') && (r.top < -0.5 || r.bottom > vh + 0.5)) faults.push(name(el) + ' runs off the top or bottom: ' + round(r.top) + ' to ' + round(r.bottom) + ' in ' + vh);
    const control = el.matches('button, input, select') ? shown(el.parentElement, r) : null;
    if (control && (control.left > r.left + 0.5 || control.right < r.right - 0.5)) faults.push(name(el) + ' is cut off at the side: ' + round(control.left) + ' to ' + round(control.right) + ' of ' + round(r.left) + ' to ' + round(r.right));
    const text = ownText(el);
    if (!text || text.width <= 0) continue;
    const seen = shown(el, text);
    if (seen) texts.push({ el, text: seen });
    if ((text.left < r.left - 1 || text.right > r.right + 1) && style.overflowX === 'visible') faults.push(name(el) + ' text runs out of its box: ' + round(text.left) + ' to ' + round(text.right) + ' in ' + round(r.left) + ' to ' + round(r.right));
  }
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
    const a = texts[i], b = texts[j];
    if (a.el.contains(b.el) || b.el.contains(a.el) || layer(a.el) !== layer(b.el)) continue;
    const wide = Math.min(a.text.right, b.text.right) - Math.max(a.text.left, b.text.left), tall = Math.min(a.text.bottom, b.text.bottom) - Math.max(a.text.top, b.text.top);
    if (wide > 1 && tall > 1) faults.push(name(a.el) + ' text overlaps ' + name(b.el) + ' text by ' + round(wide) + ' x ' + round(tall));
  }
  const fab = document.querySelector('.pt-fab'), fabBox = fab?.checkVisibility() ? fab.getBoundingClientRect() : null;
  for (const toast of document.querySelectorAll('.pt-toast')) {
    const r = toast.getBoundingClientRect();
    if (fabBox && Math.min(r.right, fabBox.right) - Math.max(r.left, fabBox.left) > 0.5 && Math.min(r.bottom, fabBox.bottom) - Math.max(r.top, fabBox.top) > 0.5) faults.push('a toast covers the add button');
  }
  return faults;
}
const FAULTS = '(' + layoutFaults + ')()';

async function faultsAtEachSize(page, arrange = async () => {}) {
  const found = [];
  for (const size of SIZES) {
    await resize(page, size);
    await arrange(size);
    assert.equal(await patiently(page, AT_REST), true, 'precondition: an animation did not end');
    for (const fault of await page.evaluate(FAULTS)) found.push(size.join(' x ') + ': ' + fault);
  }
  return found;
}

test('in the narrowest sidebar window, Trash asks its question clear of the title', { timeout: 180000 }, async t => {
  for (const size of [[600, 900], [639, 900]]) {
    const page = await openApp(t, size, DISK);
    await page.evaluate(command('5'));
    assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
    await tap(page, '[data-head] .pt-btn');
    assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 3 tasks forever?');
    const title = await page.evaluate(BOX('[data-head] h2')), question = await page.evaluate(BOX('[data-confirm]'));
    assert.equal(overlap(title, question), false, size.join(' x ') + ': the question ' + JSON.stringify(question) + ' should not cover the title ' + JSON.stringify(title));
    assert.deepEqual(await page.evaluate(FAULTS), [], size.join(' x '));
    const [cancel, forever] = await page.evaluate(QUESTION_BUTTON_HEIGHTS);
    assert.equal(forever, cancel, size.join(' x ') + ': Delete forever should keep its label on one line, as Cancel does');
  }
});

const NARROWEST_WINDOW = 320, WIDEST_IPAD_WINDOW = 1376, COMPACT = 600;
const QUESTION_PLACE = `(() => {
  const title = document.querySelector('[data-head] h2').getBoundingClientRect(), question = document.querySelector('[data-confirm]').getBoundingClientRect();
  return { onTheTitlesLine: question.top < title.bottom && question.bottom > title.top, titleLeft: title.left, questionLeft: question.left };
})()`;

async function askToEmptyTrash(t, size) {
  const page = await openApp(t, size, DISK);
  await page.evaluate(command('5'));
  assert.equal(await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash'), 'Empty Trash');
  const emptyTrash = await page.evaluate(BOX('[data-head] .pt-btn'));
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 3 tasks forever?');
  return { page, emptyTrash };
}

test('at every window width, Trash asks its question on the title\'s line or on a line of its own that starts at the title\'s left edge', { timeout: 300000 }, async t => {
  const misplaced = [], ownLine = [];
  for (const [from, to] of [[NARROWEST_WINDOW, COMPACT - 1], [COMPACT, WIDEST_IPAD_WINDOW]]) {
    const { page } = await askToEmptyTrash(t, [from, 900]);
    for (let width = from; width <= to; width++) {
      await resize(page, [width, 900]);
      const place = await page.evaluate(QUESTION_PLACE);
      if (!place.onTheTitlesLine) ownLine.push(width);
      if (!place.onTheTitlesLine && Math.abs(place.questionLeft - place.titleLeft) > 0.5) misplaced.push(width + ': the question starts at ' + place.questionLeft + ' and the title at ' + place.titleLeft);
    }
  }
  assert.deepEqual(misplaced, []);
  assert.ok(ownLine.includes(NARROWEST_WINDOW) && ownLine.includes(COMPACT) && !ownLine.includes(WIDEST_IPAD_WINDOW), 'precondition: the sweep should meet both places of the question: ' + ownLine.length + ' widths had it on its own line');
});

test('on a phone, the question Trash asks starts where its Empty Trash button was', { timeout: 180000 }, async t => {
  const { page, emptyTrash } = await askToEmptyTrash(t, [402, 874]);
  const question = await page.evaluate(BOX('[data-confirm]'));
  assert.deepEqual({ left: question.left, top: question.top }, { left: emptyTrash.left, top: emptyTrash.top });
});

test('the keyboard shortcuts dialog keeps every group inside itself in a short window and in a narrow one', { timeout: 180000 }, async t => {
  for (const size of [[744, 402], [600, 375], [1032, 320], [375, 486]]) {
    const page = await openApp(t, size, DISK);
    await page.evaluate(press('?'));
    assert.equal(await page.poll(KEYS_OPEN), true, 'precondition: ? did not open the dialog');
    const groups = await page.evaluate(`(found => [...found.querySelectorAll('section')].filter(s => s.getBoundingClientRect().right > found.getBoundingClientRect().right + 0.5).map(s => s.querySelector('h3').textContent))(document.querySelector('[data-keys-found]'))`);
    assert.deepEqual(groups, [], size.join(' x ') + ': groups to the right of the dialog');
    assert.deepEqual(await page.evaluate(FAULTS), [], size.join(' x '));
  }
});

test('toasts stay inside the safe area of a landscape window', { timeout: 180000 }, async t => {
  const insets = { top: 0, left: 62, bottom: 21, right: 62 }, [width, height] = [874, 402];
  const page = await openApp(t, [width, height], { ...DISK, insets });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(focusRow(LONG_TITLE));
  await page.evaluate('document.activeElement.click()');
  const toast = await toastAtRest(page);
  assert.ok(toast.left >= insets.left && toast.right <= width - insets.right, 'the toast ' + JSON.stringify(toast) + ' should sit between the side insets');
  assert.ok(toast.bottom <= height - insets.bottom, 'the toast ' + JSON.stringify(toast) + ' should sit above the bottom inset');
  const host = await page.evaluate(BOX('[data-toasts]'));
  assert.ok(host.left >= insets.left && host.right <= width - insets.right, 'the toast stack ' + JSON.stringify(host) + ' should sit between the side insets');
});

test('a long toast leaves the add button free on a phone', { timeout: 180000 }, async t => {
  for (const size of [[375, 667], [402, 874], [599, 375]]) {
    const page = await openApp(t, size, DISK);
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow(LONG_TITLE));
    await page.evaluate('document.activeElement.click()');
    assert.equal(await page.poll(TEXT('.pt-toast > span')), 'Completed: ' + LONG_TITLE);
    const toast = await toastAtRest(page), fab = await page.evaluate(BOX('.pt-fab')), tabs = await page.evaluate(BOX('.pt-tabbar'));
    assert.equal(overlap(toast, fab), false, size.join(' x ') + ': the toast ' + JSON.stringify(toast) + ' should not cover the add button ' + JSON.stringify(fab));
    assert.equal(overlap(toast, tabs), false, size.join(' x ') + ': the toast should not cover the tab bar');
    await tap(page, '.pt-fab');
    assert.equal(await page.poll(SHEET_OPEN), true, size.join(' x ') + ': a tap on the add button should open the sheet while the toast shows');
  }
});

const TOKEN_PX = `Object.fromEntries(['--size-fab-gap', '--size-toast-gap', '--space-3', '--space-4'].map(name => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.width = 'var(' + name + ')';
  const px = parseFloat(getComputedStyle(probe).width);
  probe.remove();
  return [name, px];
}))`;

test('the add button and the toast stack sit where their tokens say', { timeout: 180000 }, async t => {
  const phoneInsets = { top: 59, left: 0, bottom: 34, right: 0 }, [phoneWide] = [402];
  const phone = await openApp(t, [phoneWide, 874], { ...DISK, insets: phoneInsets });
  await phone.poll(ROWS, rows => rows.length > 0);
  await phone.evaluate(focusRow(LONG_TITLE));
  await phone.evaluate('document.activeElement.click()');
  const onPhone = { token: await phone.evaluate(TOKEN_PX), toast: await toastAtRest(phone), fab: await phone.evaluate(BOX('.pt-fab')), tabs: await phone.evaluate(BOX('.pt-tabbar')) };
  assert.equal(phoneWide - onPhone.fab.right, onPhone.token['--size-fab-gap'], 'the add button should sit size-fab-gap from the edge');
  assert.equal(onPhone.tabs.top - onPhone.fab.bottom, onPhone.token['--size-fab-gap'], 'the add button should sit size-fab-gap above the tab bar');
  assert.equal(onPhone.fab.top - onPhone.toast.bottom, onPhone.token['--space-3'], 'the toast should sit space-3 above the add button');

  const padInsets = { top: 24, left: 0, bottom: 20, right: 0 }, [padWide, padTall] = [834, 1194];
  const pad = await openApp(t, [padWide, padTall], { ...DISK, insets: padInsets });
  await pad.poll(ROWS, rows => rows.length > 0);
  await pad.evaluate(focusRow(LONG_TITLE));
  await pad.evaluate('document.activeElement.click()');
  const onPad = { token: await pad.evaluate(TOKEN_PX), toast: await toastAtRest(pad), host: await pad.evaluate(BOX('[data-toasts]')) };
  assert.equal(padTall - padInsets.bottom - onPad.toast.bottom, onPad.token['--size-toast-gap'], 'the toast should sit size-toast-gap above the bottom inset');
  assert.deepEqual([onPad.host.left, padWide - onPad.host.right], [onPad.token['--space-4'], onPad.token['--space-4']], 'the toast stack should sit space-4 inside each side');
});

const SAFE_AREAS = [
  { name: 'iPhone landscape', size: [874, 402], insets: { top: 0, left: 62, bottom: 21, right: 62 } },
  { name: 'iPad window', size: [1032, 768], insets: { top: 24, left: 0, bottom: 20, right: 0 } },
];
const SPACE_PX = `Object.fromEntries(['--space-2', '--space-4', '--space-6', '--size-toast-gap'].map(name => {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.width = 'var(' + name + ')';
  const px = parseFloat(getComputedStyle(probe).width);
  probe.remove();
  return [name, px];
}))`;
const near = (a, b) => Math.abs(a - b) <= 0.5;
const ON_SCREEN_KEYBOARD_PX = 200, SHORT = 500;

test('the shortcuts and Repeat dialogs sit inside the safe area and above the on-screen keyboard', { timeout: 180000 }, async t => {
  for (const { name, size: [width, height], insets } of SAFE_AREAS) {
    for (const keyboard of [0, ON_SCREEN_KEYBOARD_PX]) {
      const at = name + ', keyboard ' + keyboard + ': ';
      const page = await openApp(t, [width, height], { ...DISK, insets });
      await page.poll(ROWS, rows => rows.length > 0);
      await page.evaluate(`document.documentElement.style.setProperty('--keyboard', '${keyboard}px')`);
      const px = await page.evaluate(SPACE_PX), floor = height - Math.max(insets.bottom, keyboard);

      await page.evaluate(press('?'));
      assert.equal(await page.poll(KEYS_OPEN), true, 'precondition: ? did not open the dialog');
      const keys = await page.evaluate(BOX('[data-keys]'));
      assert.deepEqual([keys.left, keys.top, keys.right, keys.bottom].map(Math.round),
        [insets.left + px['--space-6'], insets.top + px['--space-6'], width - insets.right - px['--space-6'], floor - px['--space-6']].map(Math.round),
        at + 'the shortcuts dialog should fill the safe area above the keyboard, space-6 in from each side');
      await page.evaluate(press('Escape'));
      assert.equal(await page.poll(KEYS_OPEN, open => !open), false, 'precondition: Escape did not close the shortcuts');

      await page.evaluate(focusRow('Buy milk'));
      await page.evaluate(press('r'));
      assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
      const repeat = await page.evaluate(BOX('[data-repeat]'));
      if (height < SHORT) {
        assert.deepEqual([repeat.left, repeat.top, repeat.right, repeat.bottom].map(Math.round), [0, insets.top + px['--space-2'], width, height - keyboard].map(Math.round),
          at + 'the Repeat sheet should run from space-2 under the top inset down to the keyboard, side to side');
        const buttons = await page.evaluate('[...document.querySelectorAll("[data-repeat] .app__repeat-actions .pt-btn")].filter(b => b.checkVisibility()).map(b => (r => [r.left, r.right, r.bottom])(b.getBoundingClientRect()))');
        for (const [left, right, bottom] of buttons) assert.ok(left >= insets.left - 0.5 && right <= width - insets.right + 0.5 && bottom <= floor + 0.5, at + 'the sheet\'s buttons should sit inside the safe area and above the keyboard: ' + [left, right, bottom]);
        continue;
      }
      const marginTop = await page.evaluate('parseFloat(getComputedStyle(document.querySelector("[data-repeat]")).marginTop)');
      assert.ok(near(repeat.top, insets.top + marginTop), at + 'the Repeat dialog should start its top margin below the top inset: ' + JSON.stringify(repeat));
      assert.ok(repeat.bottom <= floor - px['--space-4'] + 0.5, at + 'the Repeat dialog should end space-4 above the keyboard and the bottom inset: ' + JSON.stringify(repeat));
      assert.ok(near(repeat.left - insets.left, width - insets.right - repeat.right), at + 'the Repeat dialog should sit centred between the side insets: ' + JSON.stringify(repeat));
    }
  }
});

const MANY_LONG_TASKS = Array.from({ length: 20 }, (_, i) => '- [ ] ' + (i + 1) + ' ' + LONG_TITLE + '\n').join('');
const COMPLETE_EVERY_ROW = `(async () => {
  const toasts = document.querySelector('[data-toasts]');
  for (let shown = 0; ; shown++) {
    const check = document.querySelector('[data-list] li[data-row] .pt-check:not([aria-checked="true"])');
    if (!check) return shown;
    check.click();
    for (let waited = 0; toasts.children.length <= shown && waited < 40; waited++) await new Promise(done => setTimeout(done, 50));
  }
})()`;

test('an overflowing toast stack scrolls inside the safe area', { timeout: 180000 }, async t => {
  const windows = [...SAFE_AREAS, { name: 'iPhone', size: [375, 667], insets: { top: 59, left: 0, bottom: 34, right: 0 } }];
  for (const { name, size: [width, height], insets } of windows) {
    const page = await openApp(t, [width, height], { inbox: MANY_LONG_TASKS, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(COMPLETE_EVERY_ROW);
    assert.equal(await patiently(page, AT_REST), true, 'precondition: an animation did not end');
    assert.equal(await patiently(page, '(h => h.scrollHeight > h.clientHeight && h.classList.contains("is-scrolling"))(document.querySelector("[data-toasts]"))'), true, 'precondition: ' + name + ': the toasts did not overflow their stack');
    const px = await page.evaluate(SPACE_PX), host = await page.evaluate(BOX('[data-toasts]'));
    assert.ok(near(host.top, insets.top + px['--size-toast-gap']), name + ': the stack should start size-toast-gap below the top inset: ' + JSON.stringify(host));
    assert.ok(host.left >= insets.left + px['--space-4'] - 0.5 && host.right <= width - insets.right - px['--space-4'] + 0.5, name + ': the stack should stay space-4 inside the side insets: ' + JSON.stringify(host));
  }
});

const REPEAT_LINE_FAULTS = `(() => {
  const faults = [], box = el => el.getBoundingClientRect();
  const shown = [...document.querySelectorAll('[data-repeat] .app__repeat-line')].filter(line => line.checkVisibility());
  for (const line of shown) {
    const label = line.querySelector(':scope > .app__repeat-label');
    const fields = [...line.children].filter(el => el !== label && el.checkVisibility());
    if (!label || !fields.length) continue;
    const firstField = Math.min(...fields.map(el => box(el).top));
    if (box(label).bottom > firstField + 0.5) faults.push(label.textContent + ' should sit above its fields');
    if (line.matches('.app__repeat-weekdays') && new Set(fields.map(el => Math.round(box(el).top))).size !== 1) faults.push('the weekdays should share one row');
    if (line.matches('.app__repeat-weekdays') && !(Math.abs(box(fields.at(-1)).right - box(line).right) <= 0.5)) faults.push('the weekdays should fill the row');
  }
  const add = document.querySelector('[data-repeat] [data-day-add]');
  const panel = add?.closest('.app__repeat-panel');
  if (add?.checkVisibility() && Math.abs(box(add).left - (box(panel).left + parseFloat(getComputedStyle(panel).paddingLeft))) > 0.5) faults.push('Add a day should line up with the fields');
  return faults;
})()`;

const REPEAT_HEAD = `(() => {
  const label = document.querySelector('[data-repeat] .app__repeat-head > .app__repeat-label').getBoundingClientRect(), menu = document.querySelector('#repeat-mode').getBoundingClientRect();
  return { labelText: document.querySelector('[data-repeat] .app__repeat-head > .app__repeat-label').textContent, besideItsMenu: label.right <= menu.left && label.top >= menu.top && label.bottom <= menu.bottom };
})()`;

test('on a phone the Repeat dialog puts the label of each line of a panel above its fields, and keeps Repeat beside its menu', { timeout: 180000 }, async t => {
  for (const size of [[375, 667], [402, 874]]) {
    const page = await openApp(t, size, DISK);
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow('Buy milk'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    for (const mode of REPEAT_MODES) {
      await page.evaluate(chooseMode(mode));
      await page.evaluate(ENDS_ON_A_DATE);
      assert.deepEqual(await page.evaluate(REPEAT_LINE_FAULTS), [], size.join(' x ') + ', ' + mode);
      assert.deepEqual(await page.evaluate(REPEAT_HEAD), { labelText: 'Repeat', besideItsMenu: true }, size.join(' x ') + ', ' + mode);
    }
  }
});

const REPEAT_MODES = ['after', 'daily', 'weekly', 'monthly', 'yearly'];
const chooseMode = mode => `(menu => { menu.value = ${JSON.stringify(mode)}; menu.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#repeat-mode'))`;
const ADD_A_DAY = 'document.querySelector("[data-repeat] [data-day-add]")?.click()';
const REPEAT_ENDS = ['never', 'until', 'left'];
const chooseEnds = ends => `(menu => { menu.value = ${JSON.stringify(ends)}; menu.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('#repeat-ends'))`;
const ENDS_ON_A_DATE = chooseEnds('until');
const IPHONE_SE_ZOOMED = [320, 568];

test('the Repeat dialog fits a phone-width window in every mode', { timeout: 180000 }, async t => {
  for (const size of [IPHONE_SE_ZOOMED, [375, 667], [402, 874], [599, 486]]) {
    const page = await openApp(t, size, DISK);
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow('Buy milk'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    for (const mode of REPEAT_MODES) {
      await page.evaluate(chooseMode(mode));
      await page.evaluate(ADD_A_DAY);
      await page.evaluate(ENDS_ON_A_DATE);
      assert.deepEqual(await page.evaluate(FAULTS), [], size.join(' x ') + ', ' + mode);
    }
  }
});

test('the Repeat dialog fits the narrowest sidebar window with side insets in every mode', { timeout: 180000 }, async t => {
  const insets = { top: 24, left: 16, bottom: 20, right: 16 };
  for (const size of [[600, 466], [600, 1024]]) {
    const page = await openApp(t, size, { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow('Buy milk'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    for (const mode of REPEAT_MODES) {
      await page.evaluate(chooseMode(mode));
      await page.evaluate(ADD_A_DAY);
      await page.evaluate(ENDS_ON_A_DATE);
      assert.deepEqual(await page.evaluate(FAULTS), [], size.join(' x ') + ', ' + mode);
    }
  }
});

const REPEAT_FULL_WIDTH_FROM = 640, WIDTHS_APART_ONCE_FULL_WIDTH = 16;
const REPEAT_FAULTS_IN_EVERY_MODE = `(() => {
  const choose = (menu, value) => { menu.value = value; menu.dispatchEvent(new Event('change', { bubbles: true })); };
  const found = [];
  for (const mode of ${JSON.stringify(REPEAT_MODES)}) {
    choose(document.querySelector('#repeat-mode'), mode);
    document.querySelector('[data-repeat] [data-day-add]')?.click();
    choose(document.querySelector('#repeat-ends'), 'until');
    for (const fault of ${FAULTS}) found.push(mode + ': ' + fault);
  }
  return found;
})()`;

test('at every window width from 320 to 640, and at every 16th up to 1376 where the Repeat dialog keeps one width, the dialog has nothing cut off or scrolling sideways in any mode', { timeout: 300000 }, async t => {
  const page = await openApp(t, [NARROWEST_WINDOW, 900], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(focusRow('Buy milk'));
  await page.evaluate(press('r'));
  assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
  const found = [], dialogWidths = new Set();
  for (let width = NARROWEST_WINDOW; width <= WIDEST_IPAD_WINDOW; width += width < REPEAT_FULL_WIDTH_FROM ? 1 : WIDTHS_APART_ONCE_FULL_WIDTH) {
    await resize(page, [width, 900]);
    for (const fault of await page.evaluate(REPEAT_FAULTS_IN_EVERY_MODE)) found.push(width + ': ' + fault);
    if (width >= REPEAT_FULL_WIDTH_FROM) dialogWidths.add(await page.evaluate('document.querySelector("[data-repeat]").offsetWidth'));
  }
  assert.deepEqual(found, []);
  assert.equal(dialogWidths.size, 1, 'precondition: from ' + REPEAT_FULL_WIDTH_FROM + ' wide the dialog should keep one width, so the widths skipped hold nothing new: ' + [...dialogWidths]);
});

const PHONES_ON_THEIR_SIDE = [[852, 393], [874, 402], [667, 375]], INSETS_ON_ITS_SIDE = { top: 0, left: 62, bottom: 21, right: 62 };
const SMALL_WINDOWS = [[375, SMALLEST_IPAD_WINDOW], IPHONE_SE_ZOOMED, [NARROWEST_WINDOW, SHORTEST], [WIDEST_IPAD_WINDOW, SHORTEST]];
const TWO_FRAMES = 'new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)))';
const INSETS_OF_THE_SMALLEST_IPAD_WINDOW = { top: 32, left: 0, bottom: 10, right: 0 };
const DAYS_ADDED = [0, 1, 3];
const NO_INSETS = { top: 0, left: 0, bottom: 0, right: 0 };
const SPACE_2 = 'parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--space-2"))';
const SPACE_4 = 'parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--space-4"))';
const SHEET_FAULTS = (insets, mode) => `(() => {
  const choose = (menu, value) => { menu.value = value; menu.dispatchEvent(new Event('change', { bubbles: true })); };
  const dialog = document.querySelector('[data-repeat]'), body = dialog.querySelector('[data-repeat-form]'), panel = dialog.querySelector('.app__repeat-panel');
  const head = dialog.querySelector('h2'), actions = dialog.querySelector('.app__repeat-actions');
  const box = el => el.getBoundingClientRect(), off = (a, b) => Math.abs(a - b) > 0.5;
  const insets = ${JSON.stringify(insets)}, top = insets.top + ${SPACE_2};
  const found = [];
  const mode = ${JSON.stringify(mode)};
  for (const ends of ${JSON.stringify(REPEAT_ENDS)}) for (const days of ${JSON.stringify(DAYS_ADDED)}) {
    const at = mode + ', ends ' + ends + ', ' + days + ' days added: ';
    choose(dialog.querySelector('#repeat-mode'), mode);
    for (let i = 0; i < days; i++) dialog.querySelector('[data-day-add]')?.click();
    choose(dialog.querySelector('#repeat-ends'), ends);
    body.scrollTop = 0;
    const sheet = box(dialog);
    if (off(sheet.left, 0) || off(sheet.right, innerWidth) || off(sheet.top, top) || off(sheet.bottom, innerHeight)) found.push(at + 'the sheet should run from space-2 under the top inset to the bottom, side to side: ' + JSON.stringify(sheet.toJSON()));
    for (const el of [dialog, panel]) if (el.scrollHeight > el.clientHeight + 1) found.push(at + el.localName + '.' + el.classList[0] + ' scrolls: only the form between the heading and the buttons should');
    for (const fault of ${FAULTS}) found.push(at + fault);
    const headAt = box(head), actionsAt = box(actions), menuRow = box(dialog.querySelector('.app__repeat-head'));
    if (off(menuRow.top - headAt.bottom, ${SPACE_4}) || off(box(panel).top - menuRow.bottom, ${SPACE_4})) found.push(at + 'the heading, the Repeat menu and the panel should be space-4 apart: ' + [headAt.bottom, menuRow.top, menuRow.bottom, box(panel).top]);
    if (off(actionsAt.bottom, sheet.bottom - parseFloat(getComputedStyle(dialog).paddingBottom))) found.push(at + 'the buttons should sit at the bottom of the sheet: ' + actionsAt.bottom + ' in ' + sheet.bottom);
    for (const button of actions.querySelectorAll('.pt-btn')) {
      if (!button.checkVisibility()) continue;
      const r = box(button);
      if (r.left < insets.left - 0.5 || r.right > innerWidth - insets.right + 0.5 || r.bottom > innerHeight - insets.bottom + 0.5) found.push(at + button.textContent.trim() + ' is not inside the safe area: ' + JSON.stringify(r.toJSON()));
    }
    for (const line of dialog.querySelectorAll('.app__repeat-head, .app__repeat-line, [data-day-add]')) {
      if (!line.checkVisibility()) continue;
      const name = line.textContent.trim().slice(0, 24) || line.className;
      body.scrollTop += box(line).top - box(head).bottom;
      const r = box(line);
      if (r.top < box(head).bottom - 0.5 || r.bottom > box(actions).top + 0.5) found.push(at + name + ' cannot be scrolled whole between the heading and the buttons: ' + r.top + ' to ' + r.bottom + ' between ' + box(head).bottom + ' and ' + box(actions).top);
      if (r.left < insets.left - 0.5 || r.right > innerWidth - insets.right + 0.5) found.push(at + name + ' runs into a side inset: ' + r.left + ' to ' + r.right);
      if (off(box(head).top, headAt.top) || off(box(actions).top, actionsAt.top)) found.push(at + 'the heading or the buttons moved when the form scrolled to ' + name);
    }
    body.scrollTop = 0;
  }
  return found;
})()`;

const PHONE_INSETS_ON_ITS_SIDE = { iPhoneMini: { top: 0, left: 50, bottom: 21, right: 50 }, iPhone14: { top: 0, left: 47, bottom: 21, right: 47 } };
const SHEET_WINDOWS = [
  ...Array.from({ length: 14 }, (_, i) => ({ size: [375, 500 + 10 * i], insets: INSETS_OF_THE_SMALLEST_IPAD_WINDOW })),
  { size: [375, SMALLEST_IPAD_WINDOW], insets: INSETS_OF_THE_SMALLEST_IPAD_WINDOW },
  { size: [812, 375], insets: PHONE_INSETS_ON_ITS_SIDE.iPhoneMini },
  { size: [844, 390], insets: PHONE_INSETS_ON_ITS_SIDE.iPhone14 },
  ...PHONES_ON_THEIR_SIDE.map(size => ({ size, insets: INSETS_ON_ITS_SIDE })),
  ...[...PHONES_ON_THEIR_SIDE, [375, SMALLEST_IPAD_WINDOW], [NARROWEST_WINDOW, SHORTEST], IPHONE_SE_ZOOMED].map(size => ({ size, insets: NO_INSETS })),
];

test('under 600 wide or 500 tall, Repeat opens as a full-height sheet: the heading and the buttons stay put and every line of the form can be scrolled whole between them, in every mode with days added', { timeout: 600000 }, async t => {
  const found = [];
  for (const insets of new Set(SHEET_WINDOWS.map(w => w.insets))) await t.test(JSON.stringify(insets), async t => {
    const sizes = SHEET_WINDOWS.filter(w => w.insets === insets).map(w => w.size);
    const page = await openApp(t, sizes[0], { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow('Buy milk'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    for (const size of sizes) {
      await resize(page, size);
      await page.evaluate(TWO_FRAMES);
      for (const mode of REPEAT_MODES) for (const fault of await page.evaluate(SHEET_FAULTS(insets, mode))) found.push(size.join(' x ') + ' ' + JSON.stringify(insets) + ', ' + fault);
    }
  });
  assert.deepEqual(found, []);
});

test('the Repeat sheet opens scrolled to its top for the next task after it was scrolled for another', { timeout: 180000 }, async t => {
  const page = await openApp(t, [375, 520], { ...DISK, insets: INSETS_OF_THE_SMALLEST_IPAD_WINDOW });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(focusRow('Buy milk'));
  await page.evaluate(press('r'));
  assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
  await page.evaluate(chooseMode('monthly'));
  for (let i = 0; i < 3; i++) await page.evaluate(ADD_A_DAY);
  const scrolled = await page.evaluate('["[data-repeat-form]", "[data-repeat] .app__repeat-panel"].map(sel => (el => (el.scrollTop = el.scrollHeight, el.scrollTop))(document.querySelector(sel)))');
  assert.ok(scrolled.some(top => top > 0), 'precondition: the sheet had nothing to scroll');
  await page.evaluate('document.querySelector("[data-repeat-cancel] button").click()');
  assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'precondition: Cancel did not close the dialog');
  await page.evaluate(focusRow('Order floor tiles'));
  await page.evaluate(press('r'));
  assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog again');
  assert.equal(await page.evaluate(TEXT('[data-repeat] h2')), 'Order floor tiles');
  assert.deepEqual(await page.evaluate('["[data-repeat]", "[data-repeat-form]", "[data-repeat] .app__repeat-panel"].map(sel => document.querySelector(sel).scrollTop)'), [0, 0, 0], 'the sheet should open at its top');
});

const REGULAR_REPEAT = `(dialog => ({ radius: getComputedStyle(dialog).borderTopLeftRadius === getComputedStyle(document.documentElement).getPropertyValue('--radius-lg').trim(), grabber: getComputedStyle(dialog, '::before').content }))(document.querySelector('[data-repeat]'))`;

test('in a window 600 wide and 500 tall or more, Repeat stays a dialog with no grabber', { timeout: 180000 }, async t => {
  for (const size of [[600, 500], [1032, 1376], [1366, 1024]]) {
    const page = await openApp(t, size, DISK);
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(focusRow('Buy milk'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    assert.deepEqual(await page.evaluate(REGULAR_REPEAT), { radius: true, grabber: 'none' }, size.join(' x '));
  }
});

const IPHONE_PORTRAIT = { size: [402, 874], insets: { top: 62, left: 0, bottom: 34, right: 0 } };
const A_POINT_ON_THE_LOWEST_TITLE = `(() => {
  const scroll = document.querySelector('[data-scroll]');
  scroll.scrollTop = scroll.scrollHeight;
  const frame = scroll.getBoundingClientRect();
  for (const title of [...document.querySelectorAll('[data-list] li[data-row] .pt-task__title')].reverse()) {
    const r = title.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 40);
    for (let y = Math.max(r.top, frame.top) + 4; y < Math.min(r.bottom, frame.bottom) - 4; y += 4) if (document.elementFromPoint(x, y)?.closest('.pt-task__title') === title) return [x, y];
  }
  return null;
})()`;
const SCROLLED_TO_THE_END = '(scroll => (scroll.scrollTop = scroll.scrollHeight, scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1))(document.querySelector("[data-scroll]"))';

test('the day picker of a task\'s card opens inside the safe area of a small window, under a row at the top and over one at the bottom', { timeout: 300000 }, async t => {
  const windows = [...PHONES_ON_THEIR_SIDE.map(size => ({ size, insets: INSETS_ON_ITS_SIDE })), IPHONE_PORTRAIT, ...SMALL_WINDOWS.map(size => ({ size, insets: NO_INSETS }))];
  const found = [];
  for (const { size: [width, height], insets } of windows) for (const row of ['top', 'bottom']) {
    let at = width + ' x ' + height + ', a row at the ' + row + ': ';
    const page = await openApp(t, [width, height], { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    assert.equal(await patiently(page, AT_REST), true, 'precondition: ' + at + 'the list did not come to rest');
    if (row === 'top') await tap(page, '[data-list] .pt-task__title');
    else {
      await page.evaluate(A_POINT_ON_THE_LOWEST_TITLE);
      assert.equal(await patiently(page, SCROLLED_TO_THE_END), true, 'precondition: ' + at + 'the list did not scroll to its end');
      assert.equal(await patiently(page, AT_REST), true, 'precondition: ' + at + 'the list did not come to rest after its scroll');
      await page.evaluate(TWO_FRAMES);
      const centre = await page.evaluate(A_POINT_ON_THE_LOWEST_TITLE);
      assert.ok(centre, 'precondition: ' + at + 'no row in view');
      at += 'the tap at ' + centre.map(Math.round) + ' was on ' + await page.evaluate(`(el => el ? el.outerHTML.slice(0, 160) : 'nothing')(document.elementFromPoint(${centre[0]}, ${centre[1]}))`) + '; ';
      await page.mouse.click(centre[0], centre[1]);
    }
    assert.equal(await page.poll('document.querySelector("[data-list] .app__card [data-card-open=when]") !== null'), true, 'precondition: ' + at + 'the tap did not open the card');
    assert.equal(await patiently(page, AT_REST), true, 'precondition: ' + at + 'the card did not come to rest');
    await tap(page, '[data-list] .app__card [data-card-open="when"]');
    assert.equal(await page.poll('!document.querySelector(".app__picker").hidden'), true, 'precondition: ' + at + 'When did not open the day picker');
    const picker = await page.evaluate(BOX('.app__picker'));
    const safe = { left: insets.left, top: insets.top, right: width - insets.right, bottom: height - insets.bottom };
    if (picker.left < safe.left - 0.5 || picker.top < safe.top - 0.5 || picker.right > safe.right + 0.5 || picker.bottom > safe.bottom + 0.5) found.push(at + 'the picker ' + JSON.stringify(picker) + ' is not inside the safe area ' + JSON.stringify(safe));
    for (const fault of await page.evaluate(FAULTS)) found.push(at + fault);
  }
  assert.deepEqual(found, []);
});

const SETTLE_FRAMES = 10, COUNTED_FRAMES = 30;
const MOVES_AFTER_IT_SETTLED = `(async () => {
  const scroll = document.querySelector('[data-scroll]'), frame = () => new Promise(drawn => requestAnimationFrame(drawn));
  for (let i = 0; i < ${SETTLE_FRAMES}; i++) await frame();
  let moves = 0, was = scroll.scrollTop;
  for (let i = 0; i < ${COUNTED_FRAMES}; i++) { await frame(); if (scroll.scrollTop !== was) moves++; was = scroll.scrollTop; }
  return moves;
})()`;

test('with Reduce Motion on, a list scrolled to its end in a short window stays still', { timeout: 600000 }, async t => {
  const windows = [
    ...[[320, 340], [320, 360], [320, 375], [320, 393], [320, 466], [375, 320], [375, 340], [375, 360], [375, 420]].map(size => ({ size, insets: NO_INSETS })),
    ...[[600, 360], [600, 375], [600, 393], [600, 486], [640, 393], [667, 360], [667, 375]].map(size => ({ size, insets: INSETS_ON_ITS_SIDE })),
    { size: [402, 486], insets: IPHONE_PORTRAIT.insets },
  ];
  const found = [];
  for (const { size, insets } of windows) await t.test(size.join(' x '), async t => {
    const page = await openApp(t, size, { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    assert.equal(await patiently(page, AT_REST), true, 'precondition: ' + size.join(' x ') + ': the list did not come to rest');
    assert.equal(await page.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true, 'precondition: Reduce Motion is not on');
    await page.evaluate(SCROLLED_TO_THE_END);
    const moves = await page.evaluate(MOVES_AFTER_IT_SETTLED);
    if (moves > 0) found.push(size.join(' x ') + ': the list moved in ' + moves + ' of ' + COUNTED_FRAMES + ' frames after it reached its end');
  });
  for (const { size, insets } of PHONES_ON_THEIR_SIDE.flatMap(size => [{ size, insets: NO_INSETS }, { size, insets: INSETS_ON_ITS_SIDE }])) await t.test(size.join(' x ') + ' with a card', async t => {
    const at = size.join(' x ') + (insets === NO_INSETS ? '' : ' with insets') + ', text at 32px, a card open at the end: ';
    const page = await openApp(t, size, { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate('document.documentElement.style.fontSize = "32px"');
    assert.equal(await patiently(page, AT_REST), true, 'precondition: ' + at + 'the list did not come to rest');
    await page.evaluate(A_POINT_ON_THE_LOWEST_TITLE);
    await page.evaluate(MOVES_AFTER_IT_SETTLED);
    const centre = await page.evaluate(A_POINT_ON_THE_LOWEST_TITLE);
    assert.ok(centre, 'precondition: ' + at + 'no row in view');
    await page.mouse.click(centre[0], centre[1]);
    if (!await page.poll('document.querySelector("[data-list] .app__card") !== null')) { found.push(at + 'the tap opened no card'); return; }
    await page.evaluate(SCROLLED_TO_THE_END);
    const moves = await page.evaluate(MOVES_AFTER_IT_SETTLED);
    if (moves > 0) found.push(at + 'the list moved in ' + moves + ' of ' + COUNTED_FRAMES + ' frames after it reached its end');
  });
  assert.deepEqual(found, []);
});

const R_KEY = { key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82, text: 'r' }, TAB_KEY = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, ESCAPE_KEY = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
async function strike(page, key) {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}
const NOTE_EACH_MENU_THAT_TAKES_THE_KEYBOARD = `window.__menusFocused = []; document.addEventListener('focusin', e => { if (e.target instanceof HTMLSelectElement) window.__menusFocused.push(e.target.id); })`;
const HAS_THE_KEYBOARD = '(el => el.matches("[data-repeat]") ? "the Repeat dialog" : el.id ? "#" + el.id : el.localName)(document.activeElement)';
const REPEAT_FOCUS_RING = 'getComputedStyle(document.querySelector("[data-repeat]")).outlineStyle';

test('R opens the Repeat dialog with the keyboard on the dialog and on no menu, since iOS opens a menu that takes the keyboard', { timeout: 180000 }, async t => {
  for (const size of [[1032, 1376], [375, 1376]]) {
    const at = size.join(' x ') + ': ';
    const page = await openApp(t, size, DISK);
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(NOTE_EACH_MENU_THAT_TAKES_THE_KEYBOARD);
    await page.evaluate(focusRow('Buy milk'));
    await strike(page, R_KEY);
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    assert.equal(await page.evaluate(HAS_THE_KEYBOARD), 'the Repeat dialog', at + 'the keyboard should start on the dialog');
    assert.deepEqual(await page.evaluate('window.__menusFocused'), [], at + 'no menu should take the keyboard while the dialog opens');
    assert.equal(await page.evaluate(REPEAT_FOCUS_RING), 'none', at + 'the dialog should draw no focus ring around itself');
    await strike(page, TAB_KEY);
    assert.equal(await page.poll(HAS_THE_KEYBOARD, has => has === '#repeat-mode'), '#repeat-mode', at + 'Tab should move the keyboard to the dialog\'s first control');
    await strike(page, ESCAPE_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, at + 'Escape should close the dialog');
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', at + 'the keyboard should go back to the task\'s row');
  }
});

const SHIFT_TAB_KEY = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 };
const FOCUSED_IN_THE_SHEET = `(() => {
  const el = document.activeElement, dialog = document.querySelector('[data-repeat]');
  const head = dialog.querySelector('h2').getBoundingClientRect(), actions = dialog.querySelector('.app__repeat-actions');
  const r = el.getBoundingClientRect(), name = el.id ? '#' + el.id : (el.getAttribute('aria-label') || el.textContent.trim().slice(0, 16) || el.localName);
  const hidden = !actions.contains(el) && (r.top < head.bottom - 0.5 || r.bottom > actions.getBoundingClientRect().top + 0.5);
  return { name, hidden, at: [r.top, r.bottom, head.bottom, actions.getBoundingClientRect().top].map(Math.round) };
})()`;
const SHEETS_TABBED_THROUGH = [
  { size: [932, 430], insets: { top: 0, left: 59, bottom: 21, right: 59 } },
  { size: [874, 402], insets: INSETS_ON_ITS_SIDE },
  { size: [874, 402], insets: INSETS_ON_ITS_SIDE, keyboard: 209 },
  { size: [1032, SMALLEST_IPAD_WINDOW], insets: INSETS_OF_THE_SMALLEST_IPAD_WINDOW },
  { size: [375, SMALLEST_IPAD_WINDOW], insets: INSETS_OF_THE_SMALLEST_IPAD_WINDOW },
  { size: IPHONE_SE_ZOOMED, insets: NO_INSETS },
  { size: [599, 499], insets: NO_INSETS },
  { size: [1366, 400], insets: NO_INSETS },
  { size: [956, 440], insets: NO_INSETS },
  { ...IPHONE_PORTRAIT, keyboard: 336 },
];

test('Tab and Shift-Tab bring each control of the Repeat sheet into view between its heading and its buttons, with the on-screen keyboard up too', { timeout: 300000 }, async t => {
  const found = [];
  for (const { size, insets, keyboard = 0 } of SHEETS_TABBED_THROUGH) await t.test(size.join(' x ') + ', keyboard ' + keyboard, async t => {
    const at = size.join(' x ') + ' ' + JSON.stringify(insets) + ', keyboard ' + keyboard + ': ';
    const page = await openApp(t, size, { ...DISK, insets });
    await page.poll(ROWS, rows => rows.length > 0);
    await page.evaluate(`document.documentElement.style.setProperty('--keyboard', '${keyboard}px')`);
    await page.evaluate(focusRow('Buy milk'));
    await strike(page, R_KEY);
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: ' + at + 'R did not open the dialog');
    await page.evaluate(chooseMode('monthly'));
    for (let i = 0; i < 3; i++) await page.evaluate(ADD_A_DAY);
    await page.evaluate('document.querySelector("[data-repeat-form]").scrollTop = 0; document.querySelector("[data-repeat]").focus()');
    const visit = async (key, last) => {
      const names = [];
      for (let i = 0; i < 40; i++) {
        await strike(page, key);
        await page.evaluate(TWO_FRAMES);
        const { name, hidden, at: where } = await page.evaluate(FOCUSED_IN_THE_SHEET);
        names.push(name);
        if (hidden) found.push(at + (key === TAB_KEY ? 'Tab' : 'Shift-Tab') + ' left ' + name + ' at ' + where[0] + ' to ' + where[1] + ', outside the form\'s view from ' + where[2] + ' to ' + where[3]);
        if (name === last) return names;
      }
      assert.fail('precondition: ' + at + 'the keys never reached ' + last + ': ' + names.join(', '));
    };
    const forward = await visit(TAB_KEY, 'OK');
    assert.ok(forward.includes('#repeat-ends') && forward.includes('Add a day'), 'precondition: ' + at + 'Tab skipped Ends or Add a day: ' + forward.join(', '));
    await visit(SHIFT_TAB_KEY, '#repeat-mode');
  });
  assert.deepEqual(found, []);
});

const IOS_OPENS_A_MENU_THAT_TAKES_THE_KEYBOARD = `{ window.__menusOpened = []; let keyed = false, keyedInATextField = false;
  const menuLike = el => el instanceof HTMLSelectElement || el.type === 'date', name = el => el.id || el.getAttribute('aria-label');
  const typesText = el => el instanceof HTMLInputElement && !menuLike(el) && !['button', 'checkbox', 'radio', 'submit'].includes(el.type);
  addEventListener('keydown', e => { keyed = true; keyedInATextField = typesText(e.target); setTimeout(() => { keyed = false; }); }, true);
  addEventListener('keydown', e => { if (!e.defaultPrevented && ['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key) && menuLike(e.target)) window.__menusOpened.push(e.key + ' on ' + name(e.target)); });
  document.addEventListener('focusin', e => { if ((keyed || keyedInATextField) && menuLike(e.target)) window.__menusOpened.push('focus on ' + name(e.target)); }); }`;
const keyOf = (name, code, windowsVirtualKeyCode, text) => ({ key: name, code, windowsVirtualKeyCode, ...(text && { text }) });
const ENTER_KEY = keyOf('Enter', 'Enter', 13, '\r'), UP_KEY = keyOf('ArrowUp', 'ArrowUp', 38), DOWN_KEY = keyOf('ArrowDown', 'ArrowDown', 40);
const numberKey = n => keyOf(n, 'Digit' + n, 48 + Number(n), n);
const FOCUSED_CONTROL = '(el => el.matches("[data-repeat]") ? "the Repeat dialog" : el.id ? "#" + el.id : el.getAttribute("aria-label") || el.textContent.trim())(document.activeElement)';
const AFTER_THE_PAGE_MOVES_THE_KEYBOARD = 'new Promise(done => setTimeout(done))';
async function strikeAndSettle(page, pressed) {
  await strike(page, pressed);
  await page.evaluate(AFTER_THE_PAGE_MOVES_THE_KEYBOARD);
}
async function tabTo(page, control, backwards = false) {
  const passed = [];
  for (let i = 0; i < 40; i++) {
    await strikeAndSettle(page, backwards ? SHIFT_TAB_KEY : TAB_KEY);
    passed.push(await page.evaluate(FOCUSED_CONTROL));
    if (passed.at(-1) === control) return passed;
  }
  assert.fail('Tab never reached ' + control + ': ' + passed.join(', '));
}
async function openRepeatByKeys(t, size, title) {
  const page = await openApp(t, size, { ...DISK, insets: size[0] < 600 ? INSETS_OF_THE_SMALLEST_IPAD_WINDOW : undefined });
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(IOS_OPENS_A_MENU_THAT_TAKES_THE_KEYBOARD);
  await page.evaluate(focusRow(title));
  await strike(page, R_KEY);
  assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
  return page;
}
const LINE_OF = title => `window.__disk.inbox.split('\\n').find(line => line.startsWith('- [ ] ' + ${JSON.stringify(title)}))`;
const KEYS_ONLY_WINDOWS = [[375, SMALLEST_IPAD_WINDOW], [1032, 1376]];

const OPEN_LISTS = '[...document.querySelectorAll("[data-repeat] .pt-menu:not([hidden])")].length';
const NAME_OF = selector => `document.querySelector(${JSON.stringify(selector)}).getAttribute("aria-label")`;
const HOME_KEY = keyOf('Home', 'Home', 36), END_KEY = keyOf('End', 'End', 35);
async function tabPastClosedMenus(page, control, backwards = false) {
  const passed = [];
  for (let i = 0; i < 40; i++) {
    await strikeAndSettle(page, backwards ? SHIFT_TAB_KEY : TAB_KEY);
    passed.push(await page.evaluate(FOCUSED_CONTROL));
    assert.equal(await page.evaluate(OPEN_LISTS), 0, 'Tab should open no menu: ' + passed.join(', '));
    if (passed.at(-1) === control) return passed;
  }
  assert.fail('Tab never reached ' + control + ': ' + passed.join(', '));
}
async function pickByKeys(page, menu, opener, moves, picker, name) {
  await tabPastClosedMenus(page, menu, !menu.startsWith('#'));
  await strikeAndSettle(page, opener);
  assert.equal(await page.evaluate(OPEN_LISTS), 1, opener.key + ' on ' + menu + ' should open its menu');
  assert.equal(await page.evaluate('document.activeElement.getAttribute("role")'), 'option', opener.key + ' should put the keyboard on the chosen item');
  for (const move of moves) await strikeAndSettle(page, move);
  await strikeAndSettle(page, picker);
  assert.equal(await page.evaluate(OPEN_LISTS), 0, picker.key + ' should close the menu');
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), name, picker.key + ' should pick, name the button by its field and value, and give it the keyboard back');
}
const TOMORROW = `(d => (d.setDate(d.getDate() + 1), [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')))(new Date())`;

test('with a hardware keyboard, Tab passes the Repeat form\'s menus closed, and Return, Space or Down opens one, the arrow keys move, and Return or Space picks, in each mode', { timeout: 180000 }, async t => {
  for (const size of KEYS_ONLY_WINDOWS) await t.test(size.join(' x '), async t => {
    const page = await openRepeatByKeys(t, size, 'Buy milk');
    const visited = await tabPastClosedMenus(page, 'OK');
    for (const control of ['#repeat-mode', '#repeat-count', 'Monday', 'Sunday', '#repeat-ends', 'Cancel', 'OK']) assert.ok(visited.includes(control), 'Tab should reach ' + control + ': ' + visited.join(', '));
    assert.deepEqual(await page.evaluate(`['#repeat-mode', '#repeat-ends'].map(m => document.querySelector(m).getAttribute('aria-label'))`), ['Repeat: weekly', 'Ends: never']);
    await tabPastClosedMenus(page, '#repeat-count');
    await strike(page, numberKey('2'));
    await tabPastClosedMenus(page, 'Tuesday');
    await strike(page, SPACE_KEY);
    await pickByKeys(page, '#repeat-ends', DOWN_KEY, [DOWN_KEY, DOWN_KEY], ENTER_KEY, 'Ends: after');
    await tabPastClosedMenus(page, '#repeat-left');
    await strike(page, numberKey('3'));
    await strike(page, ENTER_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'Return in Times should apply the form');
    assert.equal(await page.poll(LINE_OF('Buy milk'), line => line?.includes('repeat:')), '- [ ] Buy milk repeat:2w@tue/3x');

    await page.evaluate(focusRow('Order floor tiles'));
    await strike(page, R_KEY);
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    await pickByKeys(page, '#repeat-mode', ENTER_KEY, [UP_KEY], SPACE_KEY, 'Repeat: daily');
    await tabPastClosedMenus(page, '#repeat-count');
    await strike(page, numberKey('3'));
    await tabPastClosedMenus(page, '#repeat-ends');
    await strikeAndSettle(page, SPACE_KEY);
    await strikeAndSettle(page, DOWN_KEY);
    await strikeAndSettle(page, SPACE_KEY);
    assert.equal(await page.evaluate(NAME_OF('#repeat-ends')), 'Ends: on date', 'Space should open the menu and pick');
    await tabPastClosedMenus(page, '#repeat-until');
    await strikeAndSettle(page, UP_KEY);
    await strikeAndSettle(page, UP_KEY);
    await tabPastClosedMenus(page, 'OK');
    await strike(page, ENTER_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'Return on OK should apply the form');
    assert.equal(await page.poll(LINE_OF('Order floor tiles'), line => line?.includes('repeat:')), '- [ ] Order floor tiles #home #home/bathroom repeat:3d/until-' + await page.evaluate(TOMORROW));

    await page.evaluate(focusRow('Book the plumber'));
    await strike(page, R_KEY);
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    await pickByKeys(page, '#repeat-mode', DOWN_KEY, [HOME_KEY], ENTER_KEY, 'Repeat: after completion');
    await tabPastClosedMenus(page, '#repeat-count');
    await strike(page, numberKey('9'));
    await pickByKeys(page, '#repeat-unit', DOWN_KEY, [END_KEY, UP_KEY], ENTER_KEY, 'Unit: months');
    await tabPastClosedMenus(page, 'OK');
    await strike(page, ENTER_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'Return on OK should apply the form');
    assert.equal(await page.poll(LINE_OF('Book the plumber'), line => line?.includes('repeat:')), '- [ ] Book the plumber when:2031-03-10 due:2031-03-14 repeat:after-9m');

    await page.evaluate(focusRow('Buy milk'));
    await strike(page, R_KEY);
    assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
    await pickByKeys(page, '#repeat-mode', DOWN_KEY, [END_KEY, UP_KEY], ENTER_KEY, 'Repeat: monthly');
    await tabPastClosedMenus(page, 'Add a day');
    await strike(page, ENTER_KEY);
    await pickByKeys(page, 'Day: day', DOWN_KEY, [DOWN_KEY], ENTER_KEY, 'Day: Monday');
    await pickByKeys(page, 'Which day: 1st', DOWN_KEY, [DOWN_KEY], SPACE_KEY, 'Which day: 2nd');
    await pickByKeys(page, '#repeat-ends', DOWN_KEY, [HOME_KEY], ENTER_KEY, 'Ends: never');
    await tabPastClosedMenus(page, 'OK');
    await strike(page, ENTER_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'Return on OK should apply the form');
    assert.equal(await page.poll(LINE_OF('Buy milk'), line => line?.includes('@2mon')), '- [ ] Buy milk repeat:2m@2mon', 'the count of the rule before stays');
    assert.deepEqual(await page.evaluate('window.__menusOpened'), [], 'no key should open a menu of iOS\'s own');
  });
});

test('with a hardware keyboard, Tab from the count of a daily or after-completion rule reaches the next menu without opening a menu of iOS\'s own', { timeout: 180000 }, async t => {
  for (const size of KEYS_ONLY_WINDOWS) await t.test(size.join(' x '), async t => {
    const page = await openRepeatByKeys(t, size, 'Buy milk');
    for (const [mode, next] of [['daily', '#repeat-ends'], ['after', '#repeat-unit']]) {
      await page.evaluate(chooseMode(mode));
      await page.evaluate('document.querySelector("#repeat-count").focus()');
      await strike(page, numberKey('4'));
      await strikeAndSettle(page, TAB_KEY);
      assert.equal(await page.evaluate(FOCUSED_CONTROL), next, mode + ': Tab from the count should reach ' + next);
      assert.equal(await page.evaluate(OPEN_LISTS), 0, mode + ': Tab should leave the menu closed');
    }
    assert.deepEqual(await page.evaluate('window.__menusOpened'), [], 'no key should open a menu of iOS\'s own');
  });
});

test('with a hardware keyboard, Escape closes an open menu of the Repeat form and keeps its value, and a second Escape closes the form and writes nothing', { timeout: 180000 }, async t => {
  for (const size of KEYS_ONLY_WINDOWS) await t.test(size.join(' x '), async t => {
    const page = await openRepeatByKeys(t, size, 'Buy milk');
    const before = await page.evaluate('window.__disk.inbox');
    await tabPastClosedMenus(page, '#repeat-mode');
    await strikeAndSettle(page, DOWN_KEY);
    await strikeAndSettle(page, DOWN_KEY);
    await strike(page, ESCAPE_KEY);
    assert.equal(await page.evaluate(OPEN_LISTS), 0, 'Escape should close the menu');
    assert.equal(await page.evaluate(REPEAT_OPEN), true, 'the first Escape should leave the form open');
    assert.equal(await page.evaluate(FOCUSED_CONTROL), '#repeat-mode', 'the keyboard should go back to the menu\'s button');
    assert.equal(await page.evaluate(NAME_OF('#repeat-mode')), 'Repeat: weekly', 'Escape should pick nothing');
    await strike(page, ESCAPE_KEY);
    assert.equal(await page.poll(REPEAT_OPEN, open => !open), false, 'the second Escape should close the form');
    assert.equal(await page.evaluate(FOCUSED_ROW), 'Buy milk', 'the keyboard should go back to the task\'s row');
    assert.equal(await page.evaluate('window.__disk.inbox'), before, 'Escape should write nothing');
  });
});

test('from 375 to 1366 wide and 320 to 1024 tall, the Inbox under a long toast has nothing cut off or scrolling sideways, and no text over other text of its own layer', { timeout: 300000 }, async t => {
  const page = await openApp(t, SIZES[0], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  assert.deepEqual(await page.evaluate(FAULTS), [], 'before the toast');
  await page.evaluate(focusRow(LONG_TITLE));
  await page.evaluate('document.activeElement.click()');
  assert.equal(await page.poll(TEXT('.pt-toast > span')), 'Completed: ' + LONG_TITLE);
  assert.deepEqual(await faultsAtEachSize(page), []);
});

test('at each window size, Trash and its question have nothing cut off or overlapping', { timeout: 300000 }, async t => {
  const page = await openApp(t, [1032, 1024], DISK);
  await page.evaluate(command('5'));
  await page.poll(TEXT('[data-head] .pt-btn'), label => label === 'Empty Trash');
  await tap(page, '[data-head] .pt-btn');
  assert.equal(await page.poll(TEXT('[data-confirm] > span')), 'Delete 3 tasks forever?');
  const wrapped = [];
  const faults = await faultsAtEachSize(page, async size => {
    const [cancel, forever] = await page.evaluate(QUESTION_BUTTON_HEIGHTS);
    if (forever !== cancel) wrapped.push(size.join(' x '));
  });
  assert.deepEqual(faults, []);
  assert.deepEqual(wrapped, [], 'sizes where Delete forever wraps its label');
});

test('at each window size, the new-task form fits', { timeout: 300000 }, async t => {
  const page = await openApp(t, SIZES[0], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  const openForm = async () => {
    await page.evaluate('document.activeElement.blur()');
    await page.evaluate(press('Escape'));
    await page.evaluate(press('n'));
    assert.equal(await page.poll('document.activeElement.name'), 'title', 'precondition: N did not open the form');
  };
  assert.deepEqual(await faultsAtEachSize(page, openForm), []);
});

test('at each window size, the keyboard shortcuts dialog fits', { timeout: 300000 }, async t => {
  const page = await openApp(t, SIZES[0], DISK);
  await page.evaluate(press('?'));
  assert.equal(await page.poll(KEYS_OPEN), true, 'precondition: ? did not open the dialog');
  assert.deepEqual(await faultsAtEachSize(page), []);
});

test('at each window size, the Repeat dialog fits in every mode', { timeout: 300000 }, async t => {
  const page = await openApp(t, SIZES[0], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(focusRow('Buy milk'));
  await page.evaluate(press('r'));
  assert.equal(await page.poll(REPEAT_OPEN), true, 'precondition: R did not open the dialog');
  const found = [];
  for (const size of SIZES) {
    await resize(page, size);
    for (const mode of REPEAT_MODES) {
      await page.evaluate(chooseMode(mode));
      await page.evaluate(ADD_A_DAY);
      await page.evaluate(ENDS_ON_A_DATE);
      for (const fault of await page.evaluate(FAULTS)) found.push(size.join(' x ') + ', ' + mode + ': ' + fault);
    }
  }
  assert.deepEqual(found, []);
});

test('in a narrow window the hardware keys act on the phone layout', { timeout: 180000 }, async t => {
  const page = await openApp(t, [375, 486], { inbox: '- [ ] Buy milk\n- [ ] Call Sam\n', tasks: '- [ ] Paint the fence\n', trash: TRASH });
  await page.poll(ROWS, rows => rows.length > 0);

  await page.evaluate(press('n'));
  assert.equal(await page.poll(SHEET_OPEN), true, 'N should open the sheet');
  await page.evaluate('(f => { f.value = "Pay rent"; f.dispatchEvent(new Event("input", { bubbles: true })); })(document.activeElement)');
  await page.evaluate('document.querySelector("[data-sheet] form").requestSubmit()');
  assert.equal(await page.poll('window.__disk.inbox', text => text.includes('Pay rent')), '- [ ] Buy milk\n- [ ] Call Sam\n- [ ] Pay rent\n');
  await page.evaluate(press('n'));
  assert.equal(await page.poll(SHEET_OPEN), true, 'precondition: N did not open the sheet again');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(SHEET_OPEN, open => !open), false, 'Escape should close the sheet');

  await page.evaluate('document.activeElement.blur()');
  await page.evaluate(press('j'));
  assert.equal(await page.poll(FOCUSED_ROW), 'Buy milk', 'J should move to the first row');
  await page.evaluate(press('ArrowDown'));
  assert.equal(await page.poll(FOCUSED_ROW, title => title === 'Call Sam'), 'Call Sam');
  await page.evaluate(press('k'));
  assert.equal(await page.poll(FOCUSED_ROW, title => title === 'Buy milk'), 'Buy milk');

  await page.evaluate(press('?'));
  assert.equal(await page.poll(KEYS_OPEN), true, '? should open the shortcuts');
  await page.evaluate(press('Escape'));
  assert.equal(await page.poll(KEYS_OPEN, open => !open), false, 'Escape should close the shortcuts');

  const shows = async () => ({ title: await page.evaluate(TEXT('.pt-view-h--large h2')), back: await page.evaluate(TEXT('.pt-view-h--large .pt-back')), tab: await page.evaluate('document.querySelector(".pt-tab[aria-current=true]").dataset.view') });
  await page.evaluate(command('4'));
  await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Anytime');
  assert.deepEqual(await shows(), { title: 'Anytime', back: 'Browse', tab: 'browse' });
  await page.evaluate(command('5'));
  await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Trash');
  assert.deepEqual(await shows(), { title: 'Trash', back: 'Browse', tab: 'browse' });
  for (const [key, title] of [['1', 'Inbox'], ['2', 'Today'], ['3', 'Upcoming']]) {
    await page.evaluate(command(key));
    await page.poll(TEXT('.pt-view-h--large h2'), shown => shown === title);
    assert.deepEqual(await shows(), { title, back: null, tab: title.toLowerCase() });
  }
});

const ROW_KEY_TITLES = ['Buy milk', 'Call Sam', 'Oil the gate', 'Pay rent', 'Sweep the path', 'Water plants'];
const LOCAL_DATE = `(d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date())`;
const SPACE_KEY = { key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32 };
const withoutIds = text => text.replace(/ \^[a-z0-9]{6}$/gm, '');

test('the row keys write the same bytes in the narrowest window and in a full-screen one', { timeout: 180000 }, async t => {
  for (const size of [[375, 486], [1032, 1376]]) {
    const at = size.join(' x ') + ': ';
    const page = await openApp(t, size, { inbox: ROW_KEY_TITLES.map(title => '- [ ] ' + title + '\n').join('') });
    await page.poll(ROWS, rows => rows.length === ROW_KEY_TITLES.length);
    const today = await page.evaluate(LOCAL_DATE);
    const disk = async (file, ok) => withoutIds(await page.poll('window.__disk.' + file, ok));

    await page.evaluate(focusRow('Buy milk'));
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...SPACE_KEY });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...SPACE_KEY });
    assert.match(await disk('inbox', text => text.includes('[x]')), new RegExp('^- \\[x\\] Buy milk done:' + today + '$', 'm'), at + 'Space should tick the task');

    await page.evaluate(focusRow('Call Sam'));
    await page.evaluate(press('t'));
    assert.equal(await disk('tasks', text => text.includes('Call Sam')), '- [ ] Call Sam when:' + today + '\n', at + 'T should plan the task for today');

    await page.evaluate(focusRow('Oil the gate'));
    await page.evaluate(press('Enter'));
    assert.equal(await page.poll('document.activeElement.closest("li[data-row]") && document.activeElement.localName'), 'input', at + 'Return should open the title for renaming');
    await page.evaluate('(f => { f.value = "Oil the hinge"; f.dispatchEvent(new Event("input", { bubbles: true })); })(document.activeElement)');
    await page.evaluate(press('Enter'));
    assert.match(await disk('inbox', text => text.includes('hinge')), /^- \[ \] Oil the hinge$/m, at + 'Return should save the new title');

    await page.evaluate(focusRow('Pay rent'));
    await page.evaluate(press('r'));
    assert.equal(await page.poll(REPEAT_OPEN), true, at + 'R should open the Repeat dialog');
    await page.evaluate('document.querySelector("[data-repeat-form]").requestSubmit()');
    assert.match(await disk('inbox', text => text.includes('repeat:')), /^- \[ \] Pay rent repeat:weekly$/m, at + 'OK should write the rule');

    await page.evaluate(focusRow('Sweep the path'));
    await page.evaluate(press('Delete'));
    assert.equal(await disk('trash', text => text.includes('Sweep')), '- [ ] Sweep the path from:Inbox.md deleted:' + today + '\n', at + 'Delete should move the task to Trash');
    await page.evaluate(focusRow('Water plants'));
    await page.evaluate(press('Backspace'));
    assert.equal(await disk('trash', text => text.includes('Water')), '- [ ] Sweep the path from:Inbox.md deleted:' + today + '\n- [ ] Water plants from:Inbox.md deleted:' + today + '\n', at + 'Backspace should move the task to Trash');
    assert.equal(await page.evaluate('window.__disk.inbox'), '- [x] Buy milk done:' + today + '\n- [ ] Oil the hinge\n- [ ] Pay rent repeat:weekly\n', at + 'Inbox.md after every key');
  }
});

test('in a narrow window N adds nothing from Browse, where the add button is hidden', { timeout: 180000 }, async t => {
  const page = await openApp(t, [375, 486], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '.pt-tab[data-view="browse"]');
  assert.equal(await page.poll(TEXT('.pt-view-h--large h2'), title => title === 'Browse'), 'Browse');
  await page.evaluate(press('n'));
  assert.equal(await page.evaluate(SHEET_OPEN), false, 'N should not open the form in Browse');
});

const LARGEST_TEXT_ROOT_PX = 49.882355;
const ROWS_CUT_SHORT = `[...document.querySelectorAll('[data-list] li.pt-collapse:not(.is-leaving)')].flatMap(li => {
  const shown = li.firstElementChild.getBoundingClientRect().height, task = li.querySelector('.pt-task').getBoundingClientRect().height;
  return Math.abs(shown - task) > 0.5 ? [li.querySelector('.pt-task__title').textContent + ': ' + Math.round(shown) + ' shown of ' + Math.round(task)] : [];
})`;
const WEBKIT_KEEPS_EACH_ROW_HEIGHT_UNTIL_ITS_DISPLAY_CHANGES = `{
  window.__keptRows ??= new MutationObserver(records => {
    for (const { target, oldValue } of records) if (oldValue?.includes('display')) target.style.removeProperty('grid-template-rows');
  });
  for (const li of document.querySelectorAll('[data-list] li.pt-collapse')) {
    li.style.gridTemplateRows = li.firstElementChild.getBoundingClientRect().height + 'px';
    window.__keptRows.observe(li, { attributes: true, attributeFilter: ['style'], attributeOldValue: true });
  }
}`;

test('at the largest text size, each row takes its new height when the window narrows to a phone width and widens again, also where WebKit keeps the old height until the row\'s display changes', { timeout: 180000 }, async t => {
  const page = await openApp(t, [1032, 1376], DISK);
  await page.poll(ROWS, rows => rows.length > 0);
  await page.evaluate(`document.documentElement.style.fontSize = '${LARGEST_TEXT_ROOT_PX}px'`);
  await page.evaluate(TWO_FRAMES);
  assert.deepEqual(await page.evaluate(ROWS_CUT_SHORT), [], 'precondition: rows cut short before the window changed');
  for (const size of [[375, 1376], [1032, 1376], [375, SMALLEST_IPAD_WINDOW]]) {
    await page.evaluate(WEBKIT_KEEPS_EACH_ROW_HEIGHT_UNTIL_ITS_DISPLAY_CHANGES);
    await resize(page, size);
    await page.evaluate(TWO_FRAMES);
    assert.deepEqual(await page.evaluate(ROWS_CUT_SHORT), [], size.join(' x '));
  }
});
