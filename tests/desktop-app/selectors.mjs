import assert from 'node:assert/strict';
import { TODAY, js, openSettings } from './harness.mjs';

export const TEXT = (selector) => `document.querySelector(${js(selector)})?.innerText ?? null`;

export const DRAWN = 'window.__disk.calls.includes("ready")';

export const press = (key) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${js(key)}, bubbles: true, cancelable: true }))`;

export const pressCommand = (key, shiftKey = false) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${js(key)}, metaKey: true, shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`;

/** text typed into the new-task field */
export const type = (text) =>
  `(() => { const field = document.querySelector('[data-composer] input'); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

/** Return in the new-task field: the browser submits a form on Return, which a made-up key event does not */
export const RETURN = 'document.querySelector("[data-composer] form").requestSubmit()';

export const COMPOSER_OPEN =
  '(c => !c.inert && !c.classList.contains("is-leaving"))(document.querySelector("[data-composer]"))';

export const FOCUS =
  '(e => e.tagName + (e.name ? "[" + e.name + "]" : "") + (e.closest("[data-head]") ? " in header" : ""))(document.activeElement)';

export const WRITES = 'window.__disk.writes';

export const DOCK = 'window.__disk.dock';

export const TASK_WRITES = 'window.__disk.taskWrites';

export const TRASH_WRITES = 'window.__disk.trashWrites';

/** a task line as the app writes it once ticked */
export const ticked = (title) => '- [x] ' + title + ' done:' + TODAY;

/** the date and tag text a row shows beside its title */
export const SIDES =
  '[...document.querySelectorAll("[data-list] li[data-row]")].map(li => [li.querySelector(".pt-task__title").textContent, li.querySelector(".pt-task__meta")?.innerText ?? "", li.querySelector(".pt-task__side").innerText])';

export const BADGES = '["inbox", "today"].map(id => document.querySelector(`[data-badge="${id}"]`).textContent)';

export const tick = (n) => `document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-check")[${n}].click()`;

export const STAYING =
  '[...document.querySelectorAll("[data-list] li:not([data-leaving]) .pt-task__title")].map(e => e.textContent)';

export const TOAST =
  '[...document.querySelectorAll("[data-toasts] .pt-toast")].map(e => e.querySelector("span").textContent)';

export const STAYING_TOASTS =
  '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving)")].map(e => e.querySelector("span").textContent)';

export const FOCUSED_ROW =
  'document.activeElement.closest("[data-list] li")?.querySelector(".pt-task__title").textContent ?? null';

export const THREE =
  '# Inbox\r\n\r\n- [ ] Buy milk\r\n- [ ] Call mum\r\n  - [ ] a checklist item the app leaves alone\r\n- [ ] Water plants\r\n';

export const RENAME = '[data-list] input.app__rename';

export const renameTo = (text) =>
  `(() => { const field = document.querySelector(${js(RENAME)}); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); })()`;

export const doubleClick = (selector) =>
  `document.querySelector(${js(selector)}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`;

export const EDITING = `document.querySelector(${js(RENAME)}) !== null`;

export const CARD = '[data-list] .app__card';

export const CHIPS = `[...document.querySelectorAll(${js(CARD + ' .pt-chip__open')})].map(chip => chip.getAttribute('aria-label'))`;

export const TOOLS = `[...document.querySelectorAll(${js(CARD + ' .app__card-tool')})].map(tool => tool.getAttribute('aria-label'))`;

export const PICKER_OPEN = '!document.querySelector(".app__picker").hidden';

/** Clicks Confirm when a save is asking before it replaces a field. A save that does not ask leaves this as a no-op. */
export const ACCEPT_OVERWRITE =
  '(() => { const ask = document.querySelector("[data-overwrite]"); if (ask && ask.open) ask.querySelector(".pt-btn--primary").click(); })()';

/** Clicks a day in the open picker, a month on when the day is in the next one, and confirms when that day replaces one. */
export const pickDay = (
  date,
) => `(() => { const picker = document.querySelector(".app__picker"), day = () => picker.querySelector(".pt-daypicker__grid [data-pick='${date}']");
  if (!day()) picker.querySelector("[data-month-step='1']").click(); day().click(); ${ACCEPT_OVERWRITE}; })()`;

export const OVERWRITE_OPEN = 'document.querySelector("[data-overwrite]")?.open === true';

export const OVERWRITE_HEAD = 'document.querySelector("[data-overwrite] h2")?.textContent ?? ""';

export const OVERWRITE_ITEMS = '[...document.querySelectorAll("[data-overwrite] li")].map(li => li.textContent)';

export const question = (field, from, to) => 'Change ' + field + ' from ' + from + ' to ' + to + '?';

export const tab = (shift) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: ${shift}, bubbles: true, cancelable: true }))`;

export const UPDATE_TOAST = '[data-toasts] .pt-toast[data-update]:not(.is-leaving)';

export const UPDATE_TOASTS = `document.querySelectorAll(${js(UPDATE_TOAST)}).length`;

export const TODAY_TITLES = ['Call the tiler', 'Pay the invoice', 'Renew passport'];

export const UPCOMING_TITLES = ['Plan the trip', 'See the dentist'];

export const ANYTIME_TITLES = ['Learn to sail', 'Sort the shed'];

export const HEADER =
  '[document.querySelector(".pt-view-h h2").textContent, document.querySelector(".pt-view-h p")?.textContent ?? null]';

export const CURRENT = '[...document.querySelectorAll(".pt-nav [aria-current=true]")].map(e => e.dataset.view)';

export const LAST_TOAST_BUTTON =
  '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving) button")].at(-1).click()';

export const SETTING = (row, part) => TEXT(`[data-row="${row}"] [data-${part}]`);

export const ACCOUNT_KEY = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';

const MAC_NAMES = {
  'dev-a': 'AQcHBwcHBwcHBwcHByMFQiXoHlOr1cPt6Rk4HXafHALNbOn9pmALN2VnZU-ixg',
  'dev-b': 'AQcHBwcHBwcHBwcHBzEVVmbyUT6j--DhC0JLTH0Bt-nunxqkM9jXBg',
  'dev-c': 'AQcHBwcHBwcHBwcHBy0NRyLWX33q2-js7xjfQlw2O5MBATmn59_JjEY',
};

export const TOKEN = 'pt1.cus_test.secret';

export const DEVICE = JSON.stringify({
  token: TOKEN,
  device: 'dev-a',
  accountKey: ACCOUNT_KEY,
  folder: '/Users/test/Tasks',
});

export const MACS = {
  status: 200,
  body: {
    devices: [
      { id: 'dev-a', name: MAC_NAMES['dev-a'], signedIn: true, lastSeen: 0, current: true },
      { id: 'dev-b', name: MAC_NAMES['dev-b'], signedIn: true, lastSeen: 0, current: false },
      { id: 'dev-c', name: MAC_NAMES['dev-c'], signedIn: false, lastSeen: 0, current: false },
    ],
  },
};

export const SEALED = 'AQcHBwcHBwcHBwcHB2AMLqZCRZlQS-HQhgctAf5WW0s5zg1UMN2lr81Y-XBIs3TKI6rx-zXb9uYYALDGGQ';

export const RECOVERY_WORDS =
  'legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth title';

export const SIGN_IN = {
  'POST /v1/sign-in-code': { status: 202, body: {} },
  'POST /v1/sign-in': { status: 200, body: { token: TOKEN, device: 'dev-a' } },
  'GET /v1/devices': MACS,
  'PUT /v1/devices/dev-a/name': { status: 204 },
};

export const refusal = (status, error, extra = {}) => ({
  status,
  body: { error, message: 'The server refused with ' + error + '.', ...extra },
});

export const SYNC = '[data-row="sync"]';

export async function openSync(t, options) {
  const page = await openSettings(t, options);
  await page.poll('window.__settings.calls.includes("read_sync_record")');
  await page.evaluate('document.querySelector("#sync-tab").click()');
  return page;
}

export const SYNC_VALUE = SETTING('sync', 'value');

export const SYNC_SAID = SETTING('sync', 'status');

export const SYNC_ROUTES = 'window.__sync.requests.map(r => r.route)';

export const RECORD = (name) => `window.__sync.records[${js(name)}] ?? null`;

export const syncButton = (label) =>
  `[...document.querySelectorAll('${SYNC} .pt-btn')].find(b => b.textContent === ${js(label)}).click()`;

export const fill = (selector, text) =>
  `(() => { const field = document.querySelector('${SYNC} ' + ${js(selector)}); field.value = ${js(text)}; field.dispatchEvent(new Event('input', { bubbles: true })); field.form.requestSubmit(); })()`;

export async function signInTo(page) {
  assert.equal(
    await page.poll(SYNC_VALUE, (value) => value === 'Off'),
    'Off',
    'precondition: Settings did not show Pro sync as Off',
  );
  await page.evaluate(syncButton('Sign in…'));
  assert.ok(
    await page.poll(`document.querySelector('${SYNC} input[type="email"]') !== null`),
    'Sign in… did not ask for the email',
  );
  await page.evaluate(fill('input[type="email"]', 'ada@example.com'));
  assert.ok(
    await page.poll(`document.querySelector('${SYNC} input[autocomplete="one-time-code"]') !== null`),
    'Send code did not ask for the sign-in code',
  );
  await page.evaluate(fill('input[autocomplete="one-time-code"]', '123456'));
}

export const REPEAT_OPEN = 'document.querySelector("[data-repeat]").open';

export const REPEAT_PANEL =
  '[...document.querySelectorAll("[data-repeat] .app__repeat-panel > .app__repeat-line > :not([hidden])")].map(e => e.matches("input, select") ? "[" + e.value + "]" : e.textContent).join(" ")';

export const setRepeat = (mode, count, unit) =>
  `(() => { const f = document.querySelector("[data-repeat-form]"); f.mode.value = ${js(mode)}; f.mode.dispatchEvent(new Event("change", { bubbles: true })); f.count.value = ${js(count)}; ${unit ? `f.unit.value = ${js(unit)};` : ''} f.count.dispatchEvent(new Event("input", { bubbles: true })); })()`;

export const REPEAT_OK = `(() => { document.querySelector("[data-repeat-form]").requestSubmit(); ${ACCEPT_OVERWRITE}; })()`;

export const MENU_LABELS = 'window.__disk.menus.at(-1)?.map(choice => choice?.label ?? "-") ?? null';

export const chooseFromMenu = (id) => `window.__emit("task-menu", ${js(id)})`;

export const rightClickRow = (title) =>
  `[...document.querySelectorAll("[data-list] li[data-row]")].find(li => li.querySelector(".pt-task__title").textContent === ${js(title)}).querySelector(".pt-task").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`;

/** Right-click a row and pick `id` from its menu until the day picker is open. Undo draws the rows again, so a
    right-click can land on a row that is going away: try again, but never while a card is open, as a right-click
    there would act on the card the last one opened. */
export const openFromMenu = (title, id) =>
  `(() => { if (${PICKER_OPEN}) return true; if (!document.querySelector(${js(CARD)})) { ${rightClickRow(title)}; ${chooseFromMenu(id)}; } return ${PICKER_OPEN}; })()`;

export const TRASH_TITLES = ['Old receipt', 'Old rope', 'Old shoes'];

export const HEAD_BUTTONS =
  '[...document.querySelectorAll("[data-head] .pt-btn:not([data-find-open])")].map(b => b.textContent.trim())';

export const headButton = (label) =>
  `[...document.querySelectorAll("[data-head] .pt-btn")].find(b => b.textContent.trim() === ${js(label)}).click()`;

export const ASKS = 'document.querySelector("[data-confirm] span")?.textContent ?? null';

export const TOASTS =
  '[...document.querySelectorAll("[data-toasts] .pt-toast:not(.is-leaving)")].map(e => e.innerText.replace(/\\s+/g, " ").trim())';
