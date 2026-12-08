import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fit } from './fit.mjs';
import { buildPage, DEFAULT, IPAD, IPHONE, IPHONE_DUO_CLOSED, IPHONE_ON_ITS_SIDE, IPHONE_SE_ZOOMED, LARGEST, openMobile, press, ROOT_PX, ROWS, setTextSize, SMALLEST, tap, TEXT_SIZES } from './mobile-page.mjs';

let site;
before(() => { site = buildPage('mobile', 'mobile-text-size'); });

const ROOT_AT_DEFAULT_PX = 16;
const rootFor = name => ROOT_AT_DEFAULT_PX * TEXT_SIZES[name] / TEXT_SIZES[DEFAULT];
const near = (got, want) => Math.abs(got - want) < 0.01;
const RETURN_TO_APP = 'document.dispatchEvent(new Event("visibilitychange"))';

test('at the system\'s default text size the root font size is 16 px, and it stays 16 px each time the app comes back to the front', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  assert.equal(await page.evaluate(ROOT_PX), 16);
  for (let returns = 0; returns < 3; returns++) await page.evaluate(RETURN_TO_APP);
  assert.equal(await page.evaluate(ROOT_PX), 16, 'three returns to the app should not change the root size');
  assert.equal(await page.evaluate('parseFloat(getComputedStyle(document.querySelector(".pt-task__title")).fontSize)'), 14, 'a task title is body text, 14 px at the default size');
});

for (const name of [SMALLEST, LARGEST]) {
  test('at the system text size ' + name + ' the root font size is 16 px times ' + TEXT_SIZES[name] + '/17, and returns to the app keep it', { timeout: 60000 }, async t => {
    const page = await openMobile(t, site, IPHONE, { inbox: '- [ ] Buy milk\n', textSize: name });
    await page.poll(ROWS, rows => rows.length > 0);
    assert.ok(near(await page.evaluate(ROOT_PX), rootFor(name)), 'root is ' + await page.evaluate(ROOT_PX) + ' px, not ' + rootFor(name));
    for (let returns = 0; returns < 3; returns++) await page.evaluate(RETURN_TO_APP);
    assert.ok(near(await page.evaluate(ROOT_PX), rootFor(name)), 'after three returns to the app root is ' + await page.evaluate(ROOT_PX) + ' px, not ' + rootFor(name));
  });
}

test('a text size changed while the app is in front changes the page with no reload and no return to the app', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  assert.equal(await page.evaluate(ROOT_PX), 16, 'precondition: the page did not start at the default size');
  await page.evaluate(setTextSize(LARGEST));
  assert.ok(near(await page.poll(ROOT_PX, px => near(px, rootFor(LARGEST))), rootFor(LARGEST)), 'the root should follow the larger size');
  await page.evaluate(setTextSize(DEFAULT));
  assert.equal(await page.poll(ROOT_PX, px => px === 16), 16, 'and follow it back');
});

const TITLE_PX = 'parseFloat(getComputedStyle(document.querySelector(".pt-task__title")).fontSize)';
const TITLE_AT_DEFAULT_PX = 14;
const titleFor = name => TITLE_AT_DEFAULT_PX * TEXT_SIZES[name] / TEXT_SIZES[DEFAULT];
const RECORD_ANIMATED_FONT_SIZES = `window.__animatedFontSizes = [];
  document.addEventListener('transitionrun', e => { if (e.propertyName === 'font-size') window.__animatedFontSizes.push(e.target.className || e.target.localName); })`;
const TWO_FRAMES = 'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))';

test('with Reduce Motion on, a task title has its size as soon as the root has, at launch and after a change, and no font size is animated', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { inbox: '- [ ] Buy milk\n', textSize: LARGEST });
  await page.poll(ROWS, rows => rows.length > 0);
  assert.ok(await page.evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), 'precondition: the page is not told to reduce motion');
  assert.ok(near(await page.evaluate(TITLE_PX), titleFor(LARGEST)), 'at launch a title is ' + await page.evaluate(TITLE_PX) + ' px, not ' + titleFor(LARGEST));
  await page.evaluate(RECORD_ANIMATED_FONT_SIZES);
  await page.evaluate(setTextSize(SMALLEST));
  await page.poll(ROOT_PX, px => near(px, rootFor(SMALLEST)));
  assert.ok(near(await page.evaluate(TITLE_PX), titleFor(SMALLEST)), 'after the change a title is ' + await page.evaluate(TITLE_PX) + ' px, not ' + titleFor(SMALLEST));
  await page.evaluate(TWO_FRAMES);
  assert.deepEqual(await page.evaluate('window.__animatedFontSizes'), []);
});

test('on an iPad the mark of the shown list stays on its sidebar item when the text size changes', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPAD, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  await tap(page, '[data-side] [data-view="upcoming"]');
  const MARK_OFF_ITEM = `(() => {
    const mark = document.querySelector('[data-side] .pt-nav__ind'), item = document.querySelector('[data-side] [aria-current="true"]');
    return [Math.abs(mark.offsetHeight - item.offsetHeight), Math.abs(new DOMMatrix(getComputedStyle(mark).transform).m42 - item.offsetTop)];
  })()`;
  const onItem = off => off[0] < 1 && off[1] < 1;
  assert.ok(onItem(await page.poll(MARK_OFF_ITEM, onItem)), 'precondition: the mark is not on Upcoming at the default size');
  await page.evaluate(setTextSize(LARGEST));
  await page.poll(ROOT_PX, px => near(px, rootFor(LARGEST)));
  const off = await page.poll(MARK_OFF_ITEM, onItem);
  assert.ok(onItem(off), 'the mark is ' + off[0] + ' px off the item\'s height and ' + off[1] + ' px off its top');
});

const HEADER_BUTTON = `(() => {
  const button = document.querySelector('[data-head] .pt-view-h > .pt-btn'), pinned = button.style.width;
  button.style.width = '';
  const natural = Math.ceil(button.getBoundingClientRect().width) + 'px';
  button.style.width = pinned;
  return { pinned, natural };
})()`;

test('on an iPad the header button stays as wide as its label, in whole pixels, when the text size changes while the app is in front', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPAD, { inbox: '- [ ] Buy milk\n' });
  await page.poll(ROWS, rows => rows.length > 0);
  const fits = button => button.pinned === button.natural;
  assert.ok(fits(await page.poll(HEADER_BUTTON, fits)), 'precondition: the header button does not fit its label at the default size');
  for (const name of [LARGEST, SMALLEST, DEFAULT]) {
    await page.evaluate(setTextSize(name));
    await page.poll(ROOT_PX, px => near(px, rootFor(name)));
    const button = await page.poll(HEADER_BUTTON, fits);
    assert.equal(button.pinned, button.natural, name);
  }
});

test('the mobile style sheet has no container query, since a container query cannot read a token', () => {
  const css = readFileSync(new URL('../apps/mobile/src/mobile.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /@container/);
});

const SHORTCUT_ROWS = `[...document.querySelectorAll('.app__keys-found li')].map(li => {
  const [keys, label] = [...li.children].map(e => e.getBoundingClientRect());
  const px = name => parseFloat(getComputedStyle(li).getPropertyValue(name)) * parseFloat(getComputedStyle(document.documentElement).fontSize);
  return { row: li.getBoundingClientRect().left, width: li.getBoundingClientRect().width, column: px('--size-shortcut-column'), keysRight: keys.right, keysLeft: keys.left, keysBottom: keys.bottom, labelLeft: label.left, labelTop: label.top, slot: px('--size-shortcut-keys') };
})`;

for (const textSize of [DEFAULT, LARGEST]) {
  test('on an iPhone at the text size ' + textSize + ', a shortcut row as wide as the shortcut column puts its keys in the keys slot beside the label, and a narrower one puts the keys above the label', { timeout: 60000 }, async t => {
    const page = await openMobile(t, site, IPHONE, { inbox: '- [ ] Buy milk\n', textSize });
    await page.poll(ROWS, rows => rows.length > 0);
    await press(page, '?');
    await page.poll('document.querySelector("[data-keys]").open');
    const rows = await page.evaluate(SHORTCUT_ROWS);
    assert.ok(rows.length > 0, 'precondition: the dialog lists shortcuts');
    for (const r of rows) {
      if (r.width >= r.column) {
        assert.ok(near(r.keysRight - r.row, r.slot), 'the keys end at the slot edge: ' + JSON.stringify(r));
        assert.ok(r.labelLeft >= r.keysRight, 'the label sits right of the keys: ' + JSON.stringify(r));
      } else {
        assert.ok(near(r.keysLeft, r.row) && near(r.labelLeft, r.row), 'keys and label start at the row edge: ' + JSON.stringify(r));
        assert.ok(r.labelTop >= r.keysBottom, 'the label sits below the keys: ' + JSON.stringify(r));
      }
    }
    assert.ok(rows.some(r => r.width < r.column) === (textSize === LARGEST), 'precondition: only the largest size gives rows narrower than the column');
  });
}

const SEED = {
  inbox: '- [ ] Buy milk\n- [ ] Order floor tiles #home #home/bathroom repeat:weekly\n- [ ] Book the plumber when:2031-03-10 due:2031-03-14 #money #home/bathroom\n- [ ] Buy grout #home/bathroom/floor/tiles #errands/supermarket\n',
  tasks: '- [ ] Pay the deposit when:2026-12-01 #money\n- [ ] Paint the fence when:2031-03-10\n',
  trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n- [ ] Sweep the yard from:Inbox.md deleted:2026-11-30 ^k3x9ac\n',
};
const LIST = id => '[data-tabs] [data-view="' + id + '"], [data-side] [data-view="' + id + '"]';
const TOUCH_TARGET_PX = 48;

const YEARLY = 'the Repeat dialog, yearly, ending on a date';
const openCard = async (page, title) => {
  const row = `[...document.querySelectorAll('[data-list] .pt-task__title')].find(e => e.textContent === ${JSON.stringify(title)})`;
  await page.poll(`!!${row} || void document.querySelectorAll('.app__main, .app__scroll').forEach(e => { e.scrollTop += e.clientHeight / 2; })`);
  await page.evaluate(row + '.click()');
  await page.poll('!!document.querySelector("[data-list] .app__card")');
};
const WHEN = '[data-card-open="when"]', DUE_CHIP = '[data-chip="due"] .pt-chip__open';
const PICKER_SHOWN = 'document.querySelector(".app__picker")?.hidden === false';
const tapPickerOpener = async (page, opener) => {
  await page.evaluate(`document.querySelector('[data-list] .app__card ${opener}').scrollIntoView({ block: 'nearest' })`);
  await page.evaluate(TWO_FRAMES);
  await tap(page, '[data-list] .app__card ' + opener);
  await page.poll(PICKER_SHOWN);
};
const SCREENS = [
  { name: 'Inbox', reach: async () => {} },
  { name: 'Today', reach: page => tap(page, LIST('today')) },
  { name: 'Upcoming', reach: page => tap(page, LIST('upcoming')) },
  { name: 'Browse', phoneOnly: true, reach: page => tap(page, '[data-tabs] [data-view="browse"]') },
  { name: 'Trash with its question', reach: async page => {
    await tap(page, '[data-tabs] [data-view="browse"], [data-side] [data-view="trash"]');
    await tap(page, '[data-browse] [data-view="trash"], [data-side] [data-view="trash"][aria-current="true"]');
    await tap(page, '[data-head] .pt-btn');
    await page.poll('!!document.querySelector("[data-confirm]")');
  } },
  { name: 'the new-task form', reach: async page => {
    await tap(page, '[data-tabs] .pt-fab, [data-head] .pt-btn');
    await page.poll('document.activeElement?.name === "title"');
  } },
  { name: 'the Repeat dialog', reach: async page => {
    await page.evaluate('document.querySelector("[data-list] .pt-check").focus()');
    await press(page, 'r');
    await page.poll('document.querySelector("[data-repeat]").open');
  } },
  { name: 'the Repeat dialog of a task that repeats', reach: async page => {
    await page.evaluate('document.querySelectorAll("[data-list] .pt-check")[1].focus()');
    await press(page, 'r');
    await page.poll('!document.querySelector("[data-repeat-stop]").hidden');
  } },
  { name: 'the Repeat dialog, weekly', reach: async page => {
    await page.evaluate('document.querySelector("[data-list] .pt-check").focus()');
    await press(page, 'r');
    await page.evaluate('(mode => { mode.value = "weekly"; mode.dispatchEvent(new Event("change", { bubbles: true })); })(document.querySelector("#repeat-mode"))');
  } },
  { name: YEARLY, reach: async page => {
    await page.evaluate('document.querySelector("[data-list] .pt-check").focus()');
    await press(page, 'r');
    await page.evaluate('(mode => { mode.value = "yearly"; mode.dispatchEvent(new Event("change", { bubbles: true })); })(document.querySelector("#repeat-mode"))');
    await page.evaluate('document.querySelector("[data-day-add]").click()');
    await page.evaluate('(ends => { ends.value = "until"; ends.dispatchEvent(new Event("change", { bubbles: true })); })(document.querySelector("#repeat-ends"))');
  } },
  { name: YEARLY + ', with a date in it', reach: async page => {
    await SCREENS.find(screen => screen.name === YEARLY).reach(page);
    await page.evaluate('document.querySelector("#repeat-until").value = "2031-09-30"');
  } },
  { name: 'the keyboard shortcuts dialog', reach: async page => {
    await press(page, '?');
    await page.poll('document.querySelector("[data-keys]").open');
  } },
  { name: 'a task\'s card', touchTargets: false, reach: page => openCard(page, 'Buy milk') },
  { name: 'a task\'s card with its plan and due day', touchTargets: false, reach: page => openCard(page, 'Book the plumber') },
  { name: 'a task\'s card with its repeat', touchTargets: false, reach: page => openCard(page, 'Order floor tiles') },
  { name: 'the day picker', touchTargets: false, shown: PICKER_SHOWN, reach: async page => { await openCard(page, 'Buy milk'); await tapPickerOpener(page, WHEN); }, again: page => tapPickerOpener(page, WHEN) },
  { name: 'the day picker of a task\'s due day', touchTargets: false, shown: PICKER_SHOWN, reach: async page => { await openCard(page, 'Book the plumber'); await tapPickerOpener(page, DUE_CHIP); }, again: page => tapPickerOpener(page, DUE_CHIP) },
  { name: 'a toast with Undo', within: '.app__toasts', reach: async page => {
    await tap(page, '[data-list] .pt-check');
    await page.poll('!!document.querySelector(".pt-toast button")');
  } },
];

const COVERED_BY_A_TOAST = `(() => {
  const box = selector => document.querySelector(selector).getBoundingClientRect();
  const toast = box('.pt-toast');
  return ['.pt-tabbar', '.pt-fab'].filter(selector => { const other = box(selector); return toast.left < other.right && other.left < toast.right && toast.top < other.bottom && other.top < toast.bottom; });
})()`;

for (const textSize of [SMALLEST, DEFAULT, LARGEST]) {
  test('on an iPhone at the text size ' + textSize + ', a toast covers neither the tab bar nor the add button', { timeout: 60000 }, async t => {
    const page = await openMobile(t, site, IPHONE, { ...SEED, textSize });
    await page.poll(ROWS, rows => rows.length > 0);
    await tap(page, '[data-list] .pt-check');
    await page.poll('!!document.querySelector(".pt-toast button")');
    assert.deepEqual(await page.evaluate(COVERED_BY_A_TOAST), []);
  });
}

const RESTORE_BUTTONS = `[...document.querySelectorAll('[data-list] .pt-restore')].map(restore => {
  const label = document.createRange();
  label.selectNode(restore.lastChild);
  const title = restore.closest('.pt-task').querySelector('.pt-task__title').getBoundingClientRect();
  const box = restore.getBoundingClientRect();
  return { lines: new Set([...label.getClientRects()].filter(line => line.width > 0).map(line => Math.round(line.bottom))).size, besideTitle: box.top < title.bottom && box.left >= title.right, underTitle: box.top >= title.bottom };
})`;

test('in Trash on an iPhone, Restore is one whole line: beside the title at the default text size, under it at the largest', { timeout: 60000 }, async t => {
  for (const [textSize, place] of [[DEFAULT, { besideTitle: true, underTitle: false }], [LARGEST, { besideTitle: false, underTitle: true }]]) {
    const page = await openMobile(t, site, IPHONE, { ...SEED, textSize });
    await page.poll(ROWS, rows => rows.length > 0);
    await tap(page, '[data-tabs] [data-view="browse"]');
    await tap(page, '[data-browse] [data-view="trash"]');
    await page.poll('document.querySelectorAll("[data-list] .pt-restore").length', count => count === 2);
    assert.deepEqual(await page.evaluate(RESTORE_BUTTONS), [{ lines: 1, ...place }, { lines: 1, ...place }], textSize);
  }
});

const LIST_ROOM = `(() => {
  const root = getComputedStyle(document.documentElement), main = document.querySelector('.app__main'), list = document.querySelector('.app__scroll');
  return { list: list.clientHeight, holds: list.scrollHeight, least: parseFloat(root.getPropertyValue('--size-list-min')) * parseFloat(root.fontSize), titleScrollsAway: main.scrollHeight > main.clientHeight };
})()`;

test('on a closed iPhone Duo the list keeps size-list-min, or its own height when it is shorter: the title stays in place over it, and scrolls away with it under the Trash question at the largest text size', { timeout: 60000 }, async t => {
  const question = SCREENS.find(screen => screen.name === 'Trash with its question');
  for (const [textSize, reach, titleScrollsAway] of [[DEFAULT, question.reach, false], [LARGEST, async () => {}, false], [LARGEST, question.reach, true]]) {
    const page = await openMobile(t, site, IPHONE_DUO_CLOSED, { inbox: '- [ ] Buy milk\n', trash: SEED.trash, textSize });
    await page.poll(ROWS, rows => rows.length > 0);
    await reach(page);
    const room = await page.poll(LIST_ROOM, room => room.list >= Math.min(room.least, room.holds) - 1);
    assert.ok(room.list >= Math.min(room.least, room.holds) - 1, textSize + ': the list is ' + room.list + ' px tall, holds ' + room.holds + ' and keeps at least ' + room.least);
    assert.equal(room.titleScrollsAway, titleScrollsAway, textSize);
  }
});

const CARD_CHIPS = `[...document.querySelectorAll('[data-list] .app__card .pt-chip')].map(chip => {
  const pinned = chip.style.width;
  chip.style.width = '';
  const natural = Math.ceil(chip.getBoundingClientRect().width) + 'px';
  chip.style.width = pinned;
  return { pinned, natural };
})`;

test('on an iPhone with a task\'s card open, each chip stays as wide as its words, in whole pixels, when the text size changes while the app is in front', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { ...SEED, textSize: DEFAULT });
  await page.poll(ROWS, rows => rows.length > 0);
  await openCard(page, 'Book the plumber');
  const asWide = chips => chips.length === 2 && chips.every(chip => chip.pinned === chip.natural);
  assert.ok(asWide(await page.poll(CARD_CHIPS, asWide)), 'precondition: the card does not show two chips as wide as their words at the default size');
  for (const name of [LARGEST, SMALLEST, DEFAULT]) {
    await page.evaluate(setTextSize(name));
    await page.poll(ROOT_PX, px => near(px, rootFor(name)));
    const chips = await page.poll(CARD_CHIPS, asWide);
    assert.ok(asWide(chips), name + ': ' + JSON.stringify(chips));
  }
});

const fitOn = screen => '(' + fit + ')(' + JSON.stringify({ target: screen.touchTargets === false ? 0 : TOUCH_TARGET_PX, ...(screen.within && { within: screen.within }) }) + ')';
const faultsOn = async (page, screen) => {
  const judged = await page.poll(`({ shown: ${screen.shown ?? true}, faults: ${fitOn(screen)} })`, got => got.shown && got.faults.length === 0);
  assert.ok(judged.shown, screen.name + ' was not on screen when its fit was judged');
  return judged.faults;
};

const MENU = label => `[...document.querySelectorAll('dialog[open] select')].find(menu => (menu.labels[0]?.innerText ?? menu.getAttribute('aria-label')) === ${JSON.stringify(label)})`;
const heightShowing = (label, choice) => `(menu => { menu.selectedIndex = [...menu.options].findIndex(option => option.label === ${JSON.stringify(choice)}); return menu.clientHeight; })(${MENU(label)})`;

test('at the largest text size on a 320 pt phone, a Repeat menu grows by a line for a choice wider than it, and breaks a word wider than it inside the word', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE_SE_ZOOMED, { ...SEED, textSize: LARGEST });
  await page.poll(ROWS, rows => rows.length > 0);
  await SCREENS.find(screen => screen.name === YEARLY).reach(page);
  for (const [label, short, long] of [['Repeat', 'daily', 'after completion'], ['Day', 'day', 'Wednesday'], ['Month', 'May', 'September']]) {
    const oneLine = await page.evaluate(heightShowing(label, short)), wrapped = await page.evaluate(heightShowing(label, long));
    assert.ok(wrapped > 1.5 * oneLine, label + ' is ' + oneLine + ' px tall showing "' + short + '" and ' + wrapped + ' px showing "' + long + '"');
  }
  assert.deepEqual(await page.evaluate(fitOn({})), []);
  await page.evaluate(MENU('Day') + '.style.whiteSpace = "nowrap"');
  const cut = (await page.evaluate(fitOn({}))).filter(fault => fault.startsWith('select.pt-select "Day" shows "Wednesday"'));
  assert.equal(cut.length, 1, 'precondition: the fit check reports a menu that keeps a choice wider than it on one line');
});

const PINNED_BUTTONS = `(() => {
  const dialog = document.querySelector('[data-repeat]'), buttons = document.querySelector('.app__repeat-actions');
  const root = getComputedStyle(document.documentElement);
  dialog.scrollTop = 0;
  return { scrolls: dialog.scrollHeight > dialog.clientHeight + 1, pinned: buttons.getBoundingClientRect().bottom <= dialog.getBoundingClientRect().bottom + 1, windowRem: innerHeight / parseFloat(root.fontSize), leastRem: parseFloat(root.getPropertyValue('--size-pinned-min')) };
})()`;

test('the Repeat dialog\'s buttons stay at its bottom edge while its lines scroll in a window at least size-pinned-min tall, and scroll with the lines in a shorter one', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE_SE_ZOOMED, SEED);
  await page.poll(ROWS, rows => rows.length > 0);
  await SCREENS.find(screen => screen.name === 'the Repeat dialog of a task that repeats').reach(page);
  for (const [textSize, pinned] of [['accessibility-large', true], ['accessibility-extra-large', false], [LARGEST, false]]) {
    await page.evaluate(setTextSize(textSize));
    await page.poll(ROOT_PX, px => near(px, rootFor(textSize)));
    const buttons = await page.evaluate(PINNED_BUTTONS);
    assert.ok(buttons.scrolls, 'precondition: at ' + textSize + ' the dialog holds no more than it shows');
    assert.equal(buttons.windowRem >= buttons.leastRem, pinned, 'precondition: at ' + textSize + ' the window is ' + buttons.windowRem + ' rem tall and size-pinned-min is ' + buttons.leastRem);
    assert.equal(buttons.pinned, pinned, textSize);
  }
});

const NEW_TASK_HINT = `(() => {
  const field = document.querySelector('[name="title"]'), under = field.closest('.pt-field').querySelector('.pt-field__hint');
  const text = document.createRange();
  text.selectNodeContents(under);
  const lines = [...text.getClientRects()], sheet = field.closest('.pt-sheet').getBoundingClientRect();
  return { inField: getComputedStyle(field, '::placeholder').opacity !== '0', underField: lines.length > 0 && lines.every(line => line.top >= field.getBoundingClientRect().bottom && line.left >= sheet.left && line.right <= sheet.right), says: under.textContent };
})()`;
const IN_FIELD = { inField: true, underField: false, says: 'e.g. Call the tiler' }, UNDER_FIELD = { inField: false, underField: true, says: 'e.g. Call the tiler' };
const sameAs = want => got => JSON.stringify(got) === JSON.stringify(want);

test('on a 320 pt phone the new-task field\'s hint is drawn in the field while it fits there, and stands whole under the field once it is wider than the field', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE_SE_ZOOMED, SEED);
  await page.poll(ROWS, rows => rows.length > 0);
  await SCREENS.find(screen => screen.name === 'the new-task form').reach(page);
  assert.deepEqual(await page.poll(NEW_TASK_HINT, sameAs(IN_FIELD)), IN_FIELD, DEFAULT);
  await page.evaluate(setTextSize(LARGEST));
  assert.deepEqual(await page.poll(NEW_TASK_HINT, sameAs(UNDER_FIELD)), UNDER_FIELD, LARGEST);
  assert.deepEqual(await page.evaluate(fitOn({})), []);
  const field = (await page.axTree()).filter(node => !node.ignored && node.role?.value === 'textbox').map(node => node.name?.value);
  assert.deepEqual(field, ['Task'], 'the hint under the field is not part of the field\'s name');
  await page.evaluate(setTextSize(DEFAULT));
  assert.deepEqual(await page.poll(NEW_TASK_HINT, sameAs(IN_FIELD)), IN_FIELD, 'back at ' + DEFAULT);
});

test('on an iPhone the Inbox fits at each of the system text sizes', { timeout: 120000 }, async t => {
  for (const textSize of Object.keys(TEXT_SIZES)) {
    await t.test(textSize, async t => {
      const page = await openMobile(t, site, IPHONE, { ...SEED, textSize });
      await page.poll(ROWS, rows => rows.length > 0);
      assert.deepEqual(await faultsOn(page, SCREENS[0]), []);
    });
  }
});

const LIST_NAMES_CUT = `(() => {
  const faults = [], main = document.querySelector('.app__main').getBoundingClientRect();
  if (document.documentElement.scrollWidth > innerWidth) faults.push('the page is ' + document.documentElement.scrollWidth + ' px wide in ' + innerWidth);
  if (main.right > innerWidth + 1) faults.push('main ends at ' + Math.round(main.right) + ' px in ' + innerWidth);
  const at = r => Math.round(r.left) + ',' + Math.round(r.top) + ' to ' + Math.round(r.right) + ',' + Math.round(r.bottom);
  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  for (const item of document.querySelectorAll('[data-tabs] .pt-tab, [data-side] .pt-nav-item')) {
    if (!item.getClientRects().length) continue;
    const box = item.getBoundingClientRect(), holder = item.closest('.pt-tabbar, .pt-sidebar'), edge = holder.getBoundingClientRect();
    const fixed = holder.matches('.pt-tabbar');
    const room = { left: Math.max(0, box.left, edge.left), right: Math.min(innerWidth, box.right, edge.right), top: fixed ? Math.max(0, box.top, edge.top) : box.top, bottom: fixed ? Math.min(innerHeight, box.bottom, edge.bottom) : box.bottom };
    const drawn = [...item.children].filter(child => child.getClientRects().length && getComputedStyle(child).visibility !== 'hidden' && (child.matches('svg') || child.textContent.trim())).map(child => {
      const text = document.createRange();
      text.selectNodeContents(child);
      const name = child.matches('svg') ? 'the icon' : '"' + child.textContent.trim() + '"';
      return { name, parts: [child.getBoundingClientRect(), ...(child.matches('svg') ? [] : text.getClientRects())].filter(r => r.width > 0 && r.height > 0) };
    });
    for (const { name, parts } of drawn) {
      for (const r of parts) {
        if (r.left < room.left - 1 || r.right > room.right + 1 || r.top < room.top - 1 || r.bottom > room.bottom + 1) faults.push(name + ' is drawn ' + at(r) + ' in its item at ' + at(box) + ' and a window ' + innerWidth + ' x ' + innerHeight);
      }
    }
    drawn.forEach((a, i) => drawn.slice(i + 1).forEach(b => {
      if (a.parts.some(r => b.parts.some(s => overlap(r, s)))) faults.push(a.name + ' and ' + b.name + ' cover each other in ' + item.textContent.trim());
    }));
    if (holder.scrollWidth > holder.clientWidth + 1) faults.push(holder.className + ' holds ' + holder.scrollWidth + ' px in ' + holder.clientWidth);
  }
  return [...new Set(faults)];
})()`;

const COUNTED = {
  inbox: Array.from({ length: 128 }, (_, n) => '- [ ] Inbox task ' + (n + 1) + '\n').join(''),
  tasks: Array.from({ length: 37 }, (_, n) => '- [ ] Today task ' + (n + 1) + ' when:2026-01-01\n').join(''),
};
const COUNTS = '[...document.querySelectorAll("[data-badge]")].map(badge => badge.textContent)';

for (const [device, viewport, list] of [['an iPhone', IPHONE, 'today'], ['a closed iPhone Duo', IPHONE_DUO_CLOSED, 'today'], ['an iPhone on its side', IPHONE_ON_ITS_SIDE, 'upcoming']]) {
  test('on ' + device + ', at each of the 12 system text sizes, every tab and list name and count is whole inside its item and the screen and covers no other, and the page is no wider than the screen', { timeout: 60000 }, async t => {
    const page = await openMobile(t, site, viewport, { ...COUNTED, textSize: SMALLEST });
    await page.poll(ROWS, rows => rows.length > 0);
    const counts = await page.poll(COUNTS, drawn => drawn.includes('128') && drawn.includes('37'));
    assert.ok(counts.includes('128') && counts.includes('37'), 'precondition: the Inbox counts 128 and Today 37, not ' + counts);
    await tap(page, LIST(list));
    for (const textSize of Object.keys(TEXT_SIZES)) {
      await page.evaluate(setTextSize(textSize));
      await page.poll(ROOT_PX, px => near(px, rootFor(textSize)));
      await page.evaluate(TWO_FRAMES);
      assert.deepEqual(await page.evaluate(LIST_NAMES_CUT), [], textSize);
    }
  });
}

test('at the largest text size in a window 290 pt wide, a row whose date has a word wider than its column breaks the word and stays as wide as the list', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, [290, 568], { ...SEED, textSize: LARGEST });
  await page.poll(ROWS, rows => rows.length > 0);
  assert.deepEqual(await faultsOn(page, SCREENS[0]), []);
});

for (const [device, viewport] of [['an iPhone', IPHONE], ['a closed iPhone Duo', IPHONE_DUO_CLOSED], ['an iPad', IPAD]]) {
  for (const textSize of [SMALLEST, DEFAULT, LARGEST]) {
    test('on ' + device + ' at the text size ' + textSize + ', no screen scrolls sideways, cuts text off, draws text over text or has a control smaller than a touch target', { timeout: 120000 }, async t => {
      const phone = viewport[0] < 600;
      for (const screen of SCREENS.filter(s => phone || !s.phoneOnly)) {
        await t.test(screen.name, async t => {
          const page = await openMobile(t, site, viewport, { ...SEED, textSize });
          await page.poll(ROWS, rows => rows.length > 0);
          await screen.reach(page);
          assert.deepEqual(await faultsOn(page, screen), []);
        });
      }
    });
  }
}

for (const [device, viewport] of [['an iPhone SE with Display Zoom', IPHONE_SE_ZOOMED], ['an iPhone', IPHONE], ['an iPhone on its side', IPHONE_ON_ITS_SIDE], ['a closed iPhone Duo', IPHONE_DUO_CLOSED], ['an iPad', IPAD]]) {
  test('on ' + device + ', as the text size goes through each of the 12 system sizes, no screen scrolls sideways, cuts text off, draws text over text or has a control smaller than a touch target', { timeout: 600000 }, async t => {
    const phone = viewport[0] < 600;
    for (const screen of SCREENS.filter(s => phone || !s.phoneOnly)) {
      await t.test(screen.name, async t => {
        const page = await openMobile(t, site, viewport, { ...SEED, textSize: SMALLEST });
        await page.poll(ROWS, rows => rows.length > 0);
        await screen.reach(page);
        for (const textSize of Object.keys(TEXT_SIZES)) {
          await page.evaluate(setTextSize(textSize));
          await page.poll(ROOT_PX, px => near(px, rootFor(textSize)));
          if (screen.again && textSize !== SMALLEST) {
            assert.equal(await page.poll('!(' + PICKER_SHOWN + ')'), true, textSize + ': a text size change should close the day picker, as a window resize does');
            await screen.again(page);
          }
          assert.deepEqual(await faultsOn(page, screen), [], textSize);
        }
      });
    }
  });
}
