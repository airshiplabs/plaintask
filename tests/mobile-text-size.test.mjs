import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fit } from './fit.mjs';
import { buildPage, DEFAULT, IPAD, IPHONE, IPHONE_DUO_CLOSED, LARGEST, openMobile, press, ROOT_PX, ROWS, setTextSize, SMALLEST, tap, TEXT_SIZES } from './mobile-page.mjs';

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
  { name: 'the keyboard shortcuts dialog', reach: async page => {
    await press(page, '?');
    await page.poll('document.querySelector("[data-keys]").open');
  } },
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

const A_MENU_LABEL_TOO_WIDE = /^select\.pt-select "[^"]+" shows "/;
const A_HINT_TOO_WIDE = /^input\.pt-input "[^"]+" hints "/;
const fitOn = screen => '(' + fit + ')(' + JSON.stringify({ target: TOUCH_TARGET_PX, ...(screen.within && { within: screen.within }) }) + ')';
async function faultsOn(page, screen, { menusWrap = false, hintsEndInDots = false } = {}) {
  let faults = [];
  await page.poll(fitOn(screen), found => (faults = found.filter(fault => !(menusWrap && A_MENU_LABEL_TOO_WIDE.test(fault)) && !(hintsEndInDots && A_HINT_TOO_WIDE.test(fault)))).length === 0);
  return faults;
}

const LINE_WIDE_MENUS = `[...document.querySelectorAll('dialog[open] select')].filter(menu => menu.getBoundingClientRect().width >= menu.parentElement.clientWidth - 1).map(menu => menu.labels[0]?.innerText ?? menu.getAttribute('aria-label'))`;

test('at the largest text size on an iPhone, a Repeat menu whose longest choice is wider than the dialog is as wide as its line and may wrap', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { ...SEED, textSize: LARGEST });
  await page.poll(ROWS, rows => rows.length > 0);
  await SCREENS.find(screen => screen.name === YEARLY).reach(page);
  const tooWide = (await page.evaluate(fitOn({}))).filter(fault => A_MENU_LABEL_TOO_WIDE.test(fault)).map(fault => fault.split('"')[1]);
  assert.deepEqual(tooWide, ['Repeat', 'Day', 'Month'], 'precondition: the menus whose longest choice does not fit');
  assert.deepEqual(await page.evaluate(LINE_WIDE_MENUS), tooWide, 'each such menu takes its whole line');
  assert.deepEqual(await page.evaluate(`[...new Set([...document.querySelectorAll('dialog[open] select')].map(menu => getComputedStyle(menu).whiteSpace))]`), ['normal']);
});

test('at the largest text size on an iPhone, the new-task field\'s hint ends in an ellipsis when it is wider than the field', { timeout: 60000 }, async t => {
  const page = await openMobile(t, site, IPHONE, { ...SEED, textSize: LARGEST });
  await page.poll(ROWS, rows => rows.length > 0);
  await SCREENS.find(screen => screen.name === 'the new-task form').reach(page);
  await page.evaluate(`document.querySelector('[name="title"]').placeholder += ' and the plumber'`);
  const hint = (await page.evaluate(fitOn({}))).filter(fault => A_HINT_TOO_WIDE.test(fault));
  assert.equal(hint.length, 1, 'precondition: the hint is wider than the field');
  assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('[name="title"]')).textOverflow`), 'ellipsis');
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

for (const [device, viewport] of [['an iPhone', IPHONE], ['a closed iPhone Duo', IPHONE_DUO_CLOSED], ['an iPad', IPAD]]) {
  for (const textSize of [SMALLEST, DEFAULT, LARGEST]) {
    test('on ' + device + ' at the text size ' + textSize + ', no screen scrolls sideways, cuts text off, draws text over text or has a control smaller than a touch target', { timeout: 120000 }, async t => {
      const phone = viewport[0] < 600;
      for (const screen of SCREENS.filter(s => phone || !s.phoneOnly)) {
        await t.test(screen.name, async t => {
          const page = await openMobile(t, site, viewport, { ...SEED, textSize });
          await page.poll(ROWS, rows => rows.length > 0);
          await screen.reach(page);
          assert.deepEqual(await faultsOn(page, screen, { menusWrap: textSize === LARGEST, hintsEndInDots: textSize === LARGEST }), []);
        });
      }
    });
  }
}
