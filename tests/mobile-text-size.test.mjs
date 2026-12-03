// The mobile app's page (apps/mobile) at the system text sizes of iOS (Dynamic Type): the root font size follows the
// system's, and every screen fits at the smallest, the default and the largest size on an iPhone, a closed iPhone Duo and an iPad.
import assert from 'node:assert/strict';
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

const SEED = {
  inbox: '- [ ] Buy milk\n- [ ] Order floor tiles #home #home/bathroom repeat:weekly\n- [ ] Book the plumber when:2031-03-10 due:2031-03-14\n',
  tasks: '- [ ] Pay the deposit when:2026-12-01 #money\n- [ ] Paint the fence when:2031-03-10\n',
  trash: '- [ ] Rake the leaves from:Inbox.md deleted:2026-11-30 ^k3x9ab\n- [ ] Sweep the yard from:Inbox.md deleted:2026-11-30 ^k3x9ac\n',
};
const LIST = id => '[data-tabs] [data-view="' + id + '"], [data-side] [data-view="' + id + '"]';
const TOUCH_TARGET_PX = 48;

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
  { name: 'the Repeat dialog, yearly, ending on a date', reach: async page => {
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

for (const [device, viewport] of [['an iPhone', IPHONE], ['a closed iPhone Duo', IPHONE_DUO_CLOSED], ['an iPad', IPAD]]) {
  for (const textSize of [SMALLEST, DEFAULT, LARGEST]) {
    test('on ' + device + ' at the text size ' + textSize + ', no screen scrolls sideways, cuts text off, draws text over text or has a control smaller than a touch target', { timeout: 120000 }, async t => {
      const phone = viewport[0] < 600;
      for (const screen of SCREENS.filter(s => phone || !s.phoneOnly)) {
        await t.test(screen.name, async t => {
          const page = await openMobile(t, site, viewport, { ...SEED, textSize });
          await page.poll(ROWS, rows => rows.length > 0);
          await screen.reach(page);
          const options = { target: TOUCH_TARGET_PX, ...(screen.within && { within: screen.within }) };
          let faults = [];
          await page.poll('(' + fit + ')(' + JSON.stringify(options) + ')', found => (faults = found).length === 0);
          assert.deepEqual(faults, []);
        });
      }
    });
  }
}
