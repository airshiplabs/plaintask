// design-system.test.mjs - packages/design-system/components/bundle.css in a real browser: each component that sets its
// own color, background or radius resolves to the token it names, so no other rule in the file outranks it.
//   node --test tests/design-system.test.mjs     (CHROME=/path/to/chrome for a Chrome somewhere else)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openSite } from './browser.mjs';

// One element per case, rendered inside .pt-root. `want` maps a CSS property to the value the component's own rule gives it.
// `focus` focuses the element first, so the case covers the focus ring's rule too.
const CASES = [
  { name: 'Button', html: '<button class="pt-btn">Save</button>', want: { color: 'var(--ink)', 'background-color': 'var(--surface-2)', 'border-radius': 'var(--radius-md)' } },
  { name: 'Button, focused', focus: true, html: '<button class="pt-btn">Save</button>', want: { 'border-radius': 'var(--radius-md)' } },
  { name: 'Button primary', html: '<button class="pt-btn pt-btn--primary">Add task</button>', want: { color: 'var(--on-accent)', 'background-color': 'var(--accent)' } },
  { name: 'Button danger', html: '<button class="pt-btn pt-btn--danger">Empty Trash</button>', want: { color: 'var(--on-danger)', 'background-color': 'var(--danger)' } },
  { name: 'Button ghost', html: '<button class="pt-btn pt-btn--ghost">Cancel</button>', want: { color: 'var(--muted)', 'background-color': 'transparent' } },
  { name: 'Button icon', html: '<button class="pt-btn pt-btn--icon">x</button>', want: { 'border-radius': 'var(--radius-sm)' } },
  { name: 'Fab', html: '<button class="pt-fab">+</button>', want: { color: 'var(--on-accent)', 'background-color': 'var(--accent)', 'border-radius': 'var(--radius-pill)' } },
  { name: 'Fab, focused', focus: true, html: '<button class="pt-fab">+</button>', want: { 'border-radius': 'var(--radius-pill)' } },
  { name: 'Checkbox', html: '<button class="pt-check" role="checkbox" aria-checked="false"></button>', want: { 'background-color': 'transparent', 'border-radius': 'var(--radius-pill)' } },
  { name: 'Checkbox, focused', focus: true, html: '<button class="pt-check" role="checkbox" aria-checked="false"></button>', want: { 'border-radius': 'var(--radius-pill)' } },
  { name: 'Checkbox, checked', html: '<button class="pt-check" role="checkbox" aria-checked="true"></button>', want: { 'background-color': 'var(--accent)' } },
  { name: 'Sidebar item, current', html: '<button class="pt-nav-item" aria-current="true">Today</button>', want: { color: 'var(--accent)', 'border-radius': 'var(--radius-md)' } },
  { name: 'Sidebar item, current, focused', focus: true, html: '<button class="pt-nav-item" aria-current="true">Today</button>', want: { 'border-radius': 'var(--radius-md)' } },
  { name: 'Sidebar key hint', html: '<div class="pt-nav"><button class="pt-nav-item"><kbd class="pt-kbd pt-nav-kbd">\u23181</kbd></button></div>', target: 'kbd', want: { 'font-family': 'var(--font-sans)', 'background-color': 'var(--surface-2)' } },
  { name: 'Tab', html: '<button class="pt-tab">Today</button>', want: { color: 'var(--muted)' } },
  { name: 'Tab, current', html: '<button class="pt-tab" role="tab" aria-selected="true">Today</button>', want: { color: 'var(--accent)' } },
  { name: 'Back button', html: '<button class="pt-back">Browse</button>', want: { color: 'var(--accent)' } },
  { name: 'Input', html: '<input class="pt-input">', want: { color: 'var(--ink)', 'background-color': 'var(--surface)', 'border-radius': 'var(--radius-md)' } },
  { name: 'Select', html: '<select class="pt-select"><option>Inbox</option></select>', want: { color: 'var(--ink)', 'background-color': 'var(--surface)', 'border-radius': 'var(--radius-md)' } },
  { name: 'Toast button', html: '<div class="pt-toast"><button>Undo</button></div>', target: 'button', want: { color: 'var(--bg)', 'border-radius': 'var(--radius-sm)' } },
  { name: 'Tag', html: '<span class="pt-tag">#home</span>', want: { color: 'var(--accent)', 'background-color': 'var(--accent-soft)', 'border-radius': 'var(--radius-pill)' } },
  // Type and the phone sizes come from tokens too, so text can follow the reader's text size and a phone layout has names to use.
  { name: 'Root text', html: '<p>Order floor tiles</p>', want: { 'font-size': 'var(--text-body)' } },
  { name: 'Input text', html: '<input class="pt-input">', want: { 'font-size': 'var(--text-body)' } },
  { name: 'Task meta', html: '<div class="pt-task__meta">Due Fri</div>', want: { 'font-size': 'var(--text-callout)' } },
  { name: 'Toast text', html: '<div class="pt-toast">Completed: Buy milk</div>', want: { 'font-size': 'var(--text-callout)' } },
  { name: 'Badge text', html: '<span class="pt-badge">3</span>', want: { 'font-size': 'var(--text-caption)' } },
  { name: 'Tag text', html: '<span class="pt-tag">#home</span>', want: { 'font-size': 'var(--text-tag)' } },
  { name: 'Key hint text', html: '<kbd class="pt-kbd">N</kbd>', want: { 'font-size': 'var(--text-tag)' } },
  { name: 'Sheet title', html: '<div class="pt-sheet"><h3>New task</h3></div>', target: 'h3', want: { 'font-size': 'var(--text-headline)' } },
  { name: 'View title', html: '<header class="pt-view-h"><h2>Today</h2></header>', target: 'h2', want: { 'font-size': 'var(--text-view-title)' } },
  { name: 'Large view title', html: '<header class="pt-view-h pt-view-h--large"><h2>Today</h2></header>', target: 'h2', want: { 'font-size': 'var(--text-large-title)' } },
  { name: 'Large view header', html: '<header class="pt-view-h pt-view-h--large"><h2>Today</h2></header>', want: { 'min-height': 'var(--size-header-large)' } },
  { name: 'Tab label', html: '<button class="pt-tab">Today</button>', want: { 'font-size': 'var(--text-tab-label)' } },
  { name: 'Tab icon', html: '<button class="pt-tab"><svg class="pt-icon"></svg>Today</button>', target: 'svg', want: { width: 'var(--size-icon-lg)', height: 'var(--size-icon-lg)' } },
  { name: 'Tab bar', html: '<nav class="pt-tabbar"></nav>', want: { 'padding-bottom': 'max(8px, var(--inset-bottom))' } },
  { name: 'Fab icon', html: '<button class="pt-fab"><svg class="pt-icon"></svg></button>', target: 'svg', want: { width: 'var(--size-icon-fab)', height: 'var(--size-icon-fab)' } },
  { name: 'Back label', html: '<button class="pt-back">Browse</button>', want: { 'font-size': 'var(--text-headline)' } },
  { name: 'Back icon', html: '<button class="pt-back"><svg class="pt-icon"></svg>Browse</button>', target: 'svg', want: { width: 'var(--size-icon-back)', height: 'var(--size-icon-back)' } },
  { name: 'Button label line', html: '<button class="pt-btn">Save</button>', want: { 'line-height': 'var(--size-control-line)' } },
  { name: 'Sidebar item label line', html: '<button class="pt-nav-item">Today</button>', want: { 'line-height': 'var(--size-control-line)' } },
];

const TOUCH_CASES = [
  { name: 'Input on touch', html: '<input class="pt-input">', want: { 'min-height': 'var(--size-target)' } },
  { name: 'Select on touch', html: '<select class="pt-select"><option>Inbox</option></select>', want: { 'min-height': 'var(--size-target)' } },
  { name: 'Toast on touch', html: '<div class="pt-toast">Completed: Buy milk</div>', want: { 'min-height': 'var(--size-target)' } },
  { name: 'Sidebar item on touch', html: '<button class="pt-nav-item">Today</button>', want: { 'min-height': 'var(--size-target)' } },
  { name: 'Checkbox touch box', pseudo: '::after', html: '<button class="pt-check" role="checkbox" aria-checked="false"></button>', want: { width: 'var(--size-target)', height: 'var(--size-target)' } },
  { name: 'Icon button touch box', pseudo: '::after', html: '<button class="pt-btn pt-btn--icon" style="width: 28px; height: 28px"></button>', want: { width: 'var(--size-target)', height: 'var(--size-target)' } },
  { name: 'Toast button touch box', pseudo: '::after', html: '<div class="pt-toast"><button style="width: 40px; height: 22px">Undo</button></div>', target: 'button', want: { width: 'var(--size-target)', height: 'var(--size-target)' } },
];

// Runs in the page: renders each case in .pt-root and reads each property from the component and from a bare probe
// whose inline style is the wanted value, so both go through the same token and the same serialization.
async function measure(cases) {
  await Promise.all(['/tokens.css', '/components/bundle.css'].map(href => new Promise((done, fail) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href, onload: done, onerror: () => fail(new Error(href + ' did not load')) });
    document.head.append(link);
  })));
  const root = Object.assign(document.createElement('div'), { className: 'pt-root' });
  document.body.replaceChildren(root);
  const out = [];
  for (const c of cases) {
    const host = document.createElement('div');
    host.innerHTML = c.html;
    root.replaceChildren(host);
    const el = c.target ? host.querySelector(c.target) : host.firstElementChild;
    if (c.focus) el.focus();
    const probe = document.createElement('div');
    root.append(probe);
    for (const [prop, value] of Object.entries(c.want)) {
      probe.style.setProperty(prop, value);
      out.push({ name: c.name, prop, value, focusVisible: !c.focus || el.matches(':focus-visible'),
        got: getComputedStyle(el, c.pseudo).getPropertyValue(prop), want: getComputedStyle(probe).getPropertyValue(prop) });
    }
  }
  return out;
}

test('the type scale is in rem, at the pixel sizes of the default text size, and the phone tokens hold their values', { timeout: 60000 }, async t => {
  const page = await openSite(t, 'packages/design-system', 800, 600);
  const read = await page.evaluate(`(async () => {
    await new Promise((done, fail) => document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/tokens.css', onload: done, onerror: fail })));
    const raw = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const probe = document.body.appendChild(document.createElement('div'));
    const px = name => { probe.style.width = 'var(' + name + ')'; return getComputedStyle(probe).width; };
    const names = ['large-title', 'view-title', 'title', 'headline', 'body', 'callout', 'caption', 'tab-label', 'tag'];
    return { rem: names.map(n => raw('--text-' + n)), px: names.map(n => px('--text-' + n)),
      sizes: ['icon-lg', 'icon-fab', 'icon-back', 'header-large', 'grabber'].map(n => raw('--size-' + n)),
      textSizes: ['control-line', 'tab-min', 'shortcut-keys', 'shortcut-column', 'text-min', 'list-min', 'pinned-min'].map(n => [raw('--size-' + n), px('--size-' + n)]),
      sidebarMax: raw('--size-sidebar-max'), titleShare: raw('--size-title-share'), countDigits: raw('--size-count-digits'), root: [raw('--root-text-size'), raw('--root-system-text-size')],
      breakpoint: raw('--breakpoint-compact'), insets: ['top', 'right', 'bottom', 'left'].map(side => px('--inset-' + side)) };
  })()`);
  assert.ok(read.rem.every(value => /^[\d.]+rem$/.test(value)), 'every type size is in rem: ' + read.rem.join(', '));
  assert.deepEqual(read.px, ['32px', '30px', '22px', '17px', '14px', '12.5px', '11px', '10.5px', '11px'], 'at the default text size the scale is what it was in px');
  assert.deepEqual(read.sizes, ['24px', '26px', '20px', '92px', '36px']);
  assert.deepEqual(read.textSizes, [['1.1875rem', '19px'], ['3.75rem', '60px'], ['4.5rem', '72px'], ['16rem', '256px'], ['8rem', '128px'], ['6rem', '96px'], ['16rem', '256px']], 'the sizes that grow with the text are in rem, at these px at the default text size');
  assert.equal(read.sidebarMax, '40%');
  assert.equal(read.titleShare, '50%');
  assert.equal(read.countDigits, '3ch');
  assert.deepEqual(read.root, ['16px', '17px']);
  assert.equal(read.breakpoint, '600px');
  assert.deepEqual(read.insets, ['0px', '0px', '0px', '0px'], 'a screen with no notch or home indicator has no inset');
});

test('design-system components resolve to the tokens their own rules name', { timeout: 60000 }, async t => {
  // serve.mjs answers / with a 404 page; the test builds its own document on that origin
  const page = await openSite(t, 'packages/design-system', 800, 600);
  const results = await page.evaluate('(' + measure + ')(' + JSON.stringify(CASES) + ')');
  for (const r of results) {
    assert.ok(r.focusVisible, 'precondition: ' + r.name + ' did not match :focus-visible after focus()');
    assert.equal(r.got, r.want, r.name + ': ' + r.prop + ' should be ' + r.value + ' (' + r.want + '); another rule in bundle.css outranks the component\'s own');
  }
});

test('on a touch screen, controls are size-target tall, and a smaller one takes touches on a size-target box', { timeout: 60000 }, async t => {
  const page = await openSite(t, 'packages/design-system', 800, 600, { touch: true });
  const results = await page.evaluate('(' + measure + ')(' + JSON.stringify(TOUCH_CASES) + ')');
  for (const r of results) assert.equal(r.got, r.want, r.name + ': ' + r.prop + ' should be ' + r.value + ' (' + r.want + ')');
});

test('the tab bar keeps its four tabs in one row while each gets size-tab-min, then two rows of two, then one column, at any root font size', { timeout: 60000 }, async t => {
  const page = await openSite(t, 'packages/design-system', 800, 600);
  const rows = await page.evaluate(`(async () => {
    await Promise.all(['/tokens.css', '/components/bundle.css'].map(href => new Promise((done, fail) => document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href, onload: done, onerror: fail })))));
    await new Promise((done, fail) => document.head.append(Object.assign(document.createElement('script'), { src: '/components/bundle.js', onload: done, onerror: fail })));
    const host = Object.assign(document.createElement('div'), { className: 'pt-root' });
    document.body.replaceChildren(host);
    host.innerHTML = Plaintask.TabBar({ tabs: ['Inbox', 'Today', 'Upcoming', 'Browse'].map(label => ({ id: label.toLowerCase(), label, icon: 'inbox' })) });
    const tabMinRem = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--size-tab-min'));
    const rowsAt = (rootPx, tabs) => {
      document.documentElement.style.fontSize = rootPx + 'px';
      host.style.width = tabs * tabMinRem * rootPx + 'px';
      return new Set([...host.querySelectorAll('.pt-tab')].map(tab => tab.getBoundingClientRect().top)).size;
    };
    return [rowsAt(16, 4), rowsAt(16, 3.99), rowsAt(16, 2), rowsAt(16, 1.99), rowsAt(48, 4), rowsAt(48, 3.99)];
  })()`);
  assert.deepEqual(rows, [1, 2, 2, 4, 1, 2], 'rows of tabs at 4, just under 4, 2 and just under 2 tabs of size-tab-min at a 16px root, then at 4 and just under 4 at a 48px root');
});
