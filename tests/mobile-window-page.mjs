import { mobileSyncCommand } from './mobile-sync-commands.mjs';
import { openSite } from './browser.mjs';
import assert from 'node:assert/strict';

const TOAST_NEVER_LEAVES = `{ const TOAST_LIFETIME = 5000, setTimer = window.setTimeout;
  window.setTimeout = (callback, ms, ...args) => ms === TOAST_LIFETIME ? 0 : setTimer(callback, ms, ...args); }`;
const BODY_TEXT_AT_THE_IOS_DEFAULT = `{ const computed = window.getComputedStyle;
  window.getComputedStyle = (el, ...rest) => el.localName === 'span' && el.parentElement === document.body && !el.childNodes.length ? { fontSize: '17px' } : computed.call(window, el, ...rest); }`;

async function openApp(t, [width, height], { inbox = '', tasks = '', trash = '', insets } = {}) {
  const standIn =
    `window.__disk = ${JSON.stringify({ inbox, tasks, trash })};
    window.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (command, args) => {
      const disk = window.__disk;
      const answer = (${mobileSyncCommand.toString()})(command, args, disk);
      if (answer !== undefined) return answer;
      if (command === 'folder') return '/private/var/mobile/Tasks';
      if (command === 'opened_view') return null;
      if (command === 'read_inbox') return disk.inbox;
      if (command === 'read_tasks') return disk.tasks;
      if (command === 'read_trash') return disk.trash;
      if (command === 'write_inbox') { disk.inbox = args.text; return null; }
      if (command === 'write_tasks') { disk.tasks = args.text; return null; }
      if (command === 'write_trash') { disk.trash = args.text; return null; }
      if (command === 'remove_inbox') { disk.inbox = ''; return null; }
      if (command === 'remove_tasks') { disk.tasks = ''; return null; }
      if (command === 'remove_trash') { disk.trash = ''; return null; }
      throw new Error('the page asked for a command the app does not have: ' + command);
    } };` +
    TOAST_NEVER_LEAVES +
    BODY_TEXT_AT_THE_IOS_DEFAULT;
  const page = await openSite(t, 'apps/mobile/dist', width, height, { before: standIn });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (insets) await page.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.poll(
    'document.querySelector("[data-head] h2") !== null && getComputedStyle(document.documentElement).fontSize === "16px" && matchMedia("(pointer: coarse)").matches',
  );
  return page;
}

async function patiently(page, expression, ok = Boolean) {
  let value;
  for (let polls = 0; polls < 6; polls++) {
    value = await page.poll(expression, ok);
    if (ok(value)) break;
  }
  return value;
}

const AT_REST = 'document.getAnimations().every(a => !Number.isFinite(a.effect?.getComputedTiming().endTime))';

async function resize(page, [width, height]) {
  const [wasWide, wasTall] = await page.evaluate('[innerWidth, innerHeight]');
  if (wasWide === width && wasTall === height) return;
  const heard = await page.evaluate('window.__resizes ??= (addEventListener("resize", () => window.__resizes++), 0)');
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const size = await patiently(
    page,
    '[innerWidth, innerHeight, document.querySelector(".app").offsetWidth, document.querySelector(".app").offsetHeight, window.__resizes]',
    ([w, h, drawnWide, drawnTall, resizes]) =>
      w === width && h === height && drawnWide === width && drawnTall === height && resizes > heard,
  );
  assert.deepEqual(
    size.slice(0, 4),
    [width, height, width, height],
    'precondition: the window did not take its new size',
  );
  assert.ok(size[4] > heard, 'precondition: the page did not hear of its new size');
}

const TEXT = (selector) => `document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`;
const ROWS = '[...document.querySelectorAll("[data-list] .pt-task__title")].map(e => e.textContent)';
const BOX = (selector) =>
  `(r => r && { left: r.left, top: r.top, right: r.right, bottom: r.bottom })(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`;
const SHEET_OPEN = 'document.querySelector("[data-sheet]").classList.contains("is-open")';
const KEYS_OPEN = 'document.querySelector("[data-keys]").open';
const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';
const FOCUSED_ROW =
  'document.activeElement.closest("li[data-row]")?.querySelector(".pt-task__title").textContent ?? null';
const press = (key, modifiers = {}) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(modifiers)} }))`;
const command = (key) => press(key, { metaKey: true });
const focusRow = (title) =>
  `[...document.querySelectorAll("[data-list] li[data-row]")].find(li => li.querySelector(".pt-task__title").textContent === ${JSON.stringify(title)}).querySelector(".pt-check").focus()`;
const QUESTION_BUTTON_HEIGHTS =
  '[...document.querySelectorAll("[data-confirm] .pt-btn")].map(button => Math.round(button.getBoundingClientRect().height))';
const overlap = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

async function toastAtRest(page) {
  assert.ok(await patiently(page, BOX('.pt-toast')), 'precondition: no toast showed');
  assert.equal(await patiently(page, AT_REST), true, 'precondition: an animation did not end');
  return page.evaluate(BOX('.pt-toast'));
}

async function tap(page, selector) {
  const at = await page.evaluate(
    `(r => r && [r.x + r.width / 2, r.y + r.height / 2])(document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect())`,
  );
  assert.ok(at, 'precondition: the page has no ' + selector);
  await page.mouse.click(at[0], at[1]);
}

function layoutFaults() {
  const vw = innerWidth,
    vh = innerHeight,
    round = (n) => Math.round(n * 10) / 10;
  const name = (el) => {
    const steps = [];
    for (let n = el; n && n !== document.body && steps.length < 3; n = n.parentElement)
      steps.unshift(n.localName + (n.classList[0] ? '.' + n.classList[0] : ''));
    return steps.join(' > ');
  };
  const layer = (el) =>
    el.closest(
      '.pt-sheet-dialog__head, .pt-sheet-dialog__actions, dialog[open], .pt-toast, .pt-sheet, .pt-fab, .pt-tabbar, .app__picker',
    ) ?? document.body;
  const modal = document.querySelector('dialog[open]');
  const sheetOpen = document.querySelector('[data-sheet]')?.classList.contains('is-open');
  const reachable = (el) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !el.closest('[inert]') &&
    (!modal || modal.contains(el));
  const ownText = (el) => {
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim());
    if (!nodes.length) return null;
    const range = document.createRange();
    range.setStartBefore(nodes[0]);
    range.setEndAfter(nodes.at(-1));
    return range.getBoundingClientRect();
  };
  const shown = (el, box) => {
    let { left, top, right, bottom } = box;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const style = getComputedStyle(n),
        r = n.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        left = Math.max(left, r.left);
        right = Math.min(right, r.right);
      }
      if (style.overflowY !== 'visible') {
        top = Math.max(top, r.top);
        bottom = Math.min(bottom, r.bottom);
      }
    }
    return right > left && bottom > top ? { left, top, right, bottom } : null;
  };
  const faults = [],
    texts = [];
  if (document.documentElement.scrollWidth > vw)
    faults.push('the page scrolls sideways: ' + document.documentElement.scrollWidth + ' in ' + vw);
  for (const el of document.body.querySelectorAll('*')) {
    if (!reachable(el) || el.matches('.pt-scrim, .pt-sheet-host, .pt-burst, .pt-burst *')) continue;
    if (el.closest('.pt-sheet') && !sheetOpen) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.left < -0.5 || r.right > vw + 0.5)
      faults.push(name(el) + ' runs off the side: ' + round(r.left) + ' to ' + round(r.right) + ' in ' + vw);
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1)
      faults.push(name(el) + ' scrolls sideways: ' + el.scrollWidth + ' in ' + el.clientWidth);
    if (
      el.matches('dialog[open], .pt-toast, .pt-sheet, .pt-fab, .pt-tabbar, .app__picker') &&
      (r.top < -0.5 || r.bottom > vh + 0.5)
    )
      faults.push(name(el) + ' runs off the top or bottom: ' + round(r.top) + ' to ' + round(r.bottom) + ' in ' + vh);
    const control = el.matches('button, input, select') ? shown(el.parentElement, r) : null;
    if (control && (control.left > r.left + 0.5 || control.right < r.right - 0.5))
      faults.push(
        name(el) +
          ' is cut off at the side: ' +
          round(control.left) +
          ' to ' +
          round(control.right) +
          ' of ' +
          round(r.left) +
          ' to ' +
          round(r.right),
      );
    const text = ownText(el);
    if (!text || text.width <= 0) continue;
    const seen = shown(el, text);
    if (seen) texts.push({ el, text: seen });
    if ((text.left < r.left - 1 || text.right > r.right + 1) && style.overflowX === 'visible')
      faults.push(
        name(el) +
          ' text runs out of its box: ' +
          round(text.left) +
          ' to ' +
          round(text.right) +
          ' in ' +
          round(r.left) +
          ' to ' +
          round(r.right),
      );
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i],
        b = texts[j];
      if (a.el.contains(b.el) || b.el.contains(a.el) || layer(a.el) !== layer(b.el)) continue;
      const wide = Math.min(a.text.right, b.text.right) - Math.max(a.text.left, b.text.left),
        tall = Math.min(a.text.bottom, b.text.bottom) - Math.max(a.text.top, b.text.top);
      if (wide > 1 && tall > 1)
        faults.push(name(a.el) + ' text overlaps ' + name(b.el) + ' text by ' + round(wide) + ' x ' + round(tall));
    }
  const fab = document.querySelector('.pt-fab'),
    fabBox = fab?.checkVisibility() ? fab.getBoundingClientRect() : null;
  for (const toast of document.querySelectorAll('.pt-toast')) {
    const r = toast.getBoundingClientRect();
    if (
      fabBox &&
      Math.min(r.right, fabBox.right) - Math.max(r.left, fabBox.left) > 0.5 &&
      Math.min(r.bottom, fabBox.bottom) - Math.max(r.top, fabBox.top) > 0.5
    )
      faults.push('a toast covers the add button');
  }
  return faults;
}
const FAULTS = '(' + layoutFaults + ')()';

export {
  openApp,
  patiently,
  AT_REST,
  resize,
  TEXT,
  ROWS,
  BOX,
  SHEET_OPEN,
  KEYS_OPEN,
  REPEAT_OPEN,
  FOCUSED_ROW,
  press,
  command,
  focusRow,
  QUESTION_BUTTON_HEIGHTS,
  overlap,
  toastAtRest,
  tap,
  FAULTS,
};
