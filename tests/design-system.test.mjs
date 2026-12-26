// design-system.test.mjs - packages/design-system/components/bundle.css in a real browser: each component that sets its
// own color, background or radius resolves to the token it names, so no other rule in the file outranks it.
//   node --test tests/design-system.test.mjs     (CHROME=/path/to/chrome for a Chrome somewhere else)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { GENERATED, renderKotlin, renderSwift } from '../packages/design-system/build-tokens.mjs';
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
  { name: 'Tab count', html: '<button class="pt-tab"><span>Inbox</span><span class="pt-badge">3</span></button>', target: '.pt-badge', want: { color: 'var(--muted)', 'font-size': 'var(--text-tab-label)' } },
  { name: 'Tab with a count', html: '<button class="pt-tab"><span>Inbox</span><span class="pt-badge">3</span></button>', want: { 'column-gap': 'var(--space-1)' } },
  { name: 'Tab bar', html: '<nav class="pt-tabbar"></nav>', want: { 'padding-bottom': 'max(8px, var(--inset-bottom))' } },
  { name: 'Fab icon', html: '<button class="pt-fab"><svg class="pt-icon"></svg></button>', target: 'svg', want: { width: 'var(--size-icon-fab)', height: 'var(--size-icon-fab)' } },
  { name: 'Back label', html: '<button class="pt-back">Browse</button>', want: { 'font-size': 'var(--text-headline)' } },
  { name: 'Back icon', html: '<button class="pt-back"><svg class="pt-icon"></svg>Browse</button>', target: 'svg', want: { width: 'var(--size-icon-back)', height: 'var(--size-icon-back)' } },
  { name: 'Chip', html: '<span class="pt-chip"><button class="pt-chip__open">Tomorrow</button></span>', target: 'button', want: { color: 'var(--ink)', height: 'var(--size-chip)', 'border-radius': 'var(--radius-sm)' } },
  { name: 'Chip, focused', focus: true, html: '<span class="pt-chip"><button class="pt-chip__open">Tomorrow</button></span>', target: 'button', want: { 'border-radius': 'var(--radius-sm)' } },
  { name: 'Chip, due soon', html: '<span class="pt-chip"><button class="pt-chip__open pt-due-soon">Due soon · Mon</button></span>', target: 'button', want: { color: 'var(--warn)' } },
  { name: 'Chip ×', html: '<span class="pt-chip"><button class="pt-chip__clear"></button></span>', target: 'button', want: { color: 'var(--muted)', 'border-radius': 'var(--radius-sm)' } },
  { name: 'Day picker', html: '<div class="pt-daypicker"></div>', want: { 'background-color': 'var(--surface)', 'border-radius': 'var(--radius-lg)', width: 'var(--size-day-picker)', 'box-shadow': 'var(--shadow-2)' } },
  { name: 'Day picker weekday', html: '<div class="pt-daypicker"><div class="pt-daypicker__grid"><span aria-hidden="true">Mo</span></div></div>', target: 'span', want: { height: 'var(--size-weekday)' } },
  { name: 'Day picker month on a phone or tablet', html: '<div class="pt-root" data-platform="ios"><div class="pt-daypicker"><div class="pt-daypicker__month"><span>March 2031</span></div></div></div>', target: '.pt-daypicker__month', want: { 'line-height': 'var(--size-day-picker-head-line)' } },
  { name: 'Day picker day', html: '<div class="pt-daypicker"><button class="pt-daypicker__day">5</button></div>', target: 'button', want: { color: 'var(--ink)', width: 'var(--size-day)', 'border-radius': 'var(--radius-pill)' } },
  { name: 'Day picker day, focused', focus: true, html: '<div class="pt-daypicker"><button class="pt-daypicker__day">5</button></div>', target: 'button', want: { 'border-radius': 'var(--radius-pill)' } },
  { name: 'Day picker today', html: '<div class="pt-daypicker"><button class="pt-daypicker__day is-today">5</button></div>', target: 'button', want: { color: 'var(--accent)' } },
  { name: 'Day picker day, chosen', html: '<div class="pt-daypicker"><button class="pt-daypicker__day" aria-pressed="true">5</button></div>', target: 'button', want: { color: 'var(--on-accent)', 'background-color': 'var(--accent)' } },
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
      sizes: ['icon-lg', 'icon-fab', 'icon-back', 'header-large', 'grabber', 'fab-gap', 'toast-gap'].map(n => raw('--size-' + n)),
      textSizes: ['control-line', 'tab-min', 'shortcut-keys', 'shortcut-column', 'text-min', 'list-min', 'pinned-min'].map(n => [raw('--size-' + n), px('--size-' + n)]),
      sidebarMax: raw('--size-sidebar-max'), titleShare: raw('--size-title-share'), countDigits: raw('--size-count-digits'), dayMin: raw('--size-day-min'), dayPickerHeadLine: [raw('--size-day-picker-head-line'), px('--size-day-picker-head-line')], root: [raw('--root-text-size'), raw('--root-system-text-size')],
      breakpoint: raw('--breakpoint-compact'), short: raw('--breakpoint-short'), insets: ['top', 'right', 'bottom', 'left'].map(side => px('--inset-' + side)) };
  })()`);
  assert.ok(read.rem.every(value => /^[\d.]+rem$/.test(value)), 'every type size is in rem: ' + read.rem.join(', '));
  assert.deepEqual(read.px, ['32px', '30px', '22px', '17px', '14px', '12.5px', '11px', '10.5px', '11px'], 'at the default text size the scale is what it was in px');
  assert.deepEqual(read.sizes, ['24px', '26px', '20px', '92px', '36px', '20px', '20px']);
  assert.deepEqual(read.textSizes, [['1.1875rem', '19px'], ['3.75rem', '60px'], ['4.5rem', '72px'], ['16rem', '256px'], ['8rem', '128px'], ['6rem', '96px'], ['16rem', '256px']], 'the sizes that grow with the text are in rem, at these px at the default text size');
  assert.equal(read.sidebarMax, '40%');
  assert.equal(read.titleShare, '50%');
  assert.equal(read.countDigits, '3ch');
  assert.equal(read.dayMin, '2.5em');
  assert.deepEqual(read.dayPickerHeadLine, ['1.25rem', '20px']);
  assert.deepEqual(read.root, ['16px', '17px']);
  assert.equal(read.breakpoint, '600px');
  assert.equal(read.short, '500px');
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

const readDesignSystem = file => readFileSync(new URL('../packages/design-system/' + file, import.meta.url), 'utf8');
const tokens = JSON.parse(readDesignSystem('tokens.json'));
const camelCase = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
const declared = (source, pattern) => Object.fromEntries([...source.matchAll(pattern)].map(([, name, ...values]) => [name, values]));

test('each generated token file is what build-tokens.mjs writes for tokens.json', () => {
  for (const [file, render] of Object.entries(GENERATED)) {
    assert.ok(readDesignSystem(file) === render(tokens), file + ' differs from the generator\'s output: run node packages/design-system/build-tokens.mjs');
  }
});

test('the generator run by a path through a symlinked directory writes its three files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-tokens-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const real = join(dir, 'real'), linked = join(dir, 'linked');
  mkdirSync(real);
  for (const file of ['build-tokens.mjs', 'tokens.json']) copyFileSync(new URL('../packages/design-system/' + file, import.meta.url), join(real, file));
  symlinkSync(real, linked, 'dir');
  execFileSync(process.execPath, [join(linked, 'build-tokens.mjs')]);
  for (const [file, render] of Object.entries(GENERATED)) {
    assert.ok(existsSync(join(real, file)), file + ' was not written');
    assert.ok(readFileSync(join(real, file), 'utf8') === render(tokens), file + ' differs from the generator\'s output');
  }
});

test('the generator imported by a program with no script path writes nothing and does not stop', () => {
  const generator = new URL('../packages/design-system/build-tokens.mjs', import.meta.url).href;
  const printed = execFileSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(generator) + ')'], { encoding: 'utf8' });
  assert.equal(printed, '');
});

test('the Swift and Kotlin files hold every colour in light and dark and every spacing, radius, size and type size, and name the rest as CSS only', () => {
  const swift = readDesignSystem('PlaintaskTokens.swift'), kotlin = readDesignSystem('PlaintaskTokens.kt');
  const swiftColours = declared(swift, /^  public static let (\w+) = PlaintaskColor\(light: 0x(\w{8}), dark: 0x(\w{8})\)$/gm);
  const kotlinColours = declared(kotlin, /^    val (\w+) = PlaintaskColor\(light = 0x(\w{8}), dark = 0x(\w{8})\)$/gm);
  const swiftNumbers = declared(swift, /^  public static let (\w+): Double = ([\d.]+)$/gm);
  const swiftTextSizes = declared(swift, /^  public static let (\w+) = PlaintaskTextSize\(points: ([\d.]+), scalesWith: \.\w+\)$/gm);
  const kotlinNumbers = declared(kotlin, /^    const val (\w+): Double = ([\d.]+)$/gm);
  const cssOnly = source => /^\/\/ CSS only, not in this file: (.*)\.$/m.exec(source)[1].split(', ');

  const rgba = hex => (hex.length === 7 ? hex + 'ff' : hex).slice(1).toLowerCase();
  const argb = hex => (rgba(hex).slice(6) + rgba(hex).slice(0, 6)).toUpperCase();
  for (const { name, value } of tokens.color.tokens) {
    const light = value.light ?? value, dark = value.dark ?? light;
    assert.deepEqual(swiftColours[camelCase(name)], [rgba(light), rgba(dark)], name + ' in PlaintaskTokens.swift');
    assert.deepEqual(kotlinColours[camelCase(name)], [argb(light), argb(dark)], name + ' in PlaintaskTokens.kt');
  }

  const numberFamilies = ['spacing', 'radius', 'size'];
  for (const { name, value } of numberFamilies.flatMap(family => tokens[family].tokens)) {
    assert.equal(Number(swiftNumbers[camelCase(name)]?.[0]), parseFloat(value), name + ' in PlaintaskTokens.swift');
    assert.equal(Number(kotlinNumbers[camelCase(name)]?.[0]), parseFloat(value), name + ' in PlaintaskTokens.kt');
  }
  for (const { name, fontSize } of tokens.type.groups.flatMap(group => group.styles)) {
    const id = camelCase('text-' + name);
    assert.equal(Number(swiftTextSizes[id]?.[0]), parseFloat(fontSize), name + ' in PlaintaskTokens.swift');
    assert.equal(Number(kotlinNumbers[id]?.[0]), parseFloat(fontSize), name + ' in PlaintaskTokens.kt');
  }

  const otherFamilies = Object.keys(tokens).filter(key => Array.isArray(tokens[key].tokens) && key !== 'color' && !numberFamilies.includes(key));
  const left = [...otherFamilies.flatMap(family => tokens[family].tokens.map(token => token.name)), ...Object.keys(tokens.type.families).map(key => 'font-' + key)];
  assert.deepEqual(cssOnly(swift), left, 'the header of PlaintaskTokens.swift names every token it leaves out');
  assert.deepEqual(cssOnly(kotlin), left, 'the header of PlaintaskTokens.kt names every token it leaves out');
});

test('each type size in Swift scales with the Apple text style nearest to it, and a tie goes to the larger style', () => {
  const scalesWith = declared(readDesignSystem('PlaintaskTokens.swift'), /^  public static let (\w+) = PlaintaskTextSize\(points: [\d.]+, scalesWith: \.(\w+)\)$/gm);
  assert.deepEqual(scalesWith, {
    textLargeTitle: ['largeTitle'], textViewTitle: ['title'], textTitle: ['title2'], textHeadline: ['body'], textBody: ['subheadline'],
    textCallout: ['footnote'], textCaption: ['caption2'], textTabLabel: ['caption2'], textTag: ['caption2'],
  });
});

test('Swift writes a colour\'s alpha last, Kotlin first, and a colour with no alpha is opaque in both', () => {
  const probe = { ...tokens, color: { ...tokens.color, tokens: [{ name: 'probe', value: { light: '#11223344', dark: '#556677' } }] } };
  assert.match(renderSwift(probe), /^  public static let probe = PlaintaskColor\(light: 0x11223344, dark: 0x556677ff\)$/m);
  assert.match(renderKotlin(probe), /^    val probe = PlaintaskColor\(light = 0x44112233, dark = 0xFF556677\)$/m);
});

test('a colour with no dark value has its light value as its dark value, and capital hex letters change nothing', () => {
  const probe = { ...tokens, color: { ...tokens.color, tokens: [{ name: 'one-value', value: '#ABCDEF' }, { name: 'light-only', value: { light: '#102030' } }] } };
  const swift = renderSwift(probe), kotlin = renderKotlin(probe);
  assert.match(swift, /^  public static let oneValue = PlaintaskColor\(light: 0xabcdefff, dark: 0xabcdefff\)$/m);
  assert.match(swift, /^  public static let lightOnly = PlaintaskColor\(light: 0x102030ff, dark: 0x102030ff\)$/m);
  assert.match(kotlin, /^    val oneValue = PlaintaskColor\(light = 0xFFABCDEF, dark = 0xFFABCDEF\)$/m);
  assert.match(kotlin, /^    val lightOnly = PlaintaskColor\(light = 0xFF102030, dark = 0xFF102030\)$/m);
});

test('a token the Swift and Kotlin files cannot hold stops the generator and names the token', () => {
  const unheld = {
    'elevation': { ...tokens, elevation: { tokens: [{ name: 'elevation-1', value: '2px' }] } },
    'space-7': { ...tokens, spacing: { tokens: [...tokens.spacing.tokens, { name: 'space-7', value: '3rem' }] } },
    'glow': { ...tokens, color: { ...tokens.color, tokens: [...tokens.color.tokens, { name: 'glow', value: { light: 'rgb(0 0 0)', dark: '#000000' } }] } },
    'space1': { ...tokens, spacing: { tokens: [...tokens.spacing.tokens, { name: 'space1', value: '4px' }] } },
    'sepia': { ...tokens, color: { ...tokens.color, themes: [...tokens.color.themes, { id: 'sepia' }] } },
  };
  for (const [name, changed] of Object.entries(unheld)) {
    for (const render of [renderSwift, renderKotlin]) assert.throws(() => render(changed), new RegExp(name));
  }
});

test('DayPicker draws a month Monday first, marks today and the chosen day, and gives one day the Tab key', () => {
  const window = {};
  runInNewContext(readDesignSystem('components/bundle.js'), { window, navigator: { userAgent: '', platform: '' } });
  const html = window.Plaintask.DayPicker({ label: 'Due', month: '2026-12', today: '2026-12-05', chosen: '2026-12-11' });
  const days = [...html.matchAll(/data-pick="([\d-]+)"/g)].map(match => match[1]);
  assert.equal(days[0], '2026-12-05', 'Today comes first');
  assert.deepEqual(days.slice(1), Array.from({ length: 31 }, (_, i) => '2026-12-' + String(i + 1).padStart(2, '0')));
  const blanks = html.split('pt-daypicker__grid">')[1].split('<button')[0].match(/<span><\/span>/g)?.length ?? 0;
  assert.equal(blanks, 1, 'December 2026 starts on a Tuesday, after one blank');
  assert.match(html, /data-pick="2026-12-11" aria-label="Friday 11 December 2026" aria-pressed="true" tabindex="0"/);
  assert.match(html, /is-today" data-pick="2026-12-05" aria-label="Saturday 5 December 2026" aria-pressed="false" aria-current="date" tabindex="-1"/);
  assert.equal([...html.matchAll(/tabindex="0"/g)].length, 1, 'one day takes Tab');
  assert.match(html, /<span aria-live="polite">December 2026<\/span>/);
  const leap = window.Plaintask.DayPicker({ label: 'When', month: '2028-02', today: '2026-12-05' });
  assert.equal([...leap.matchAll(/pt-daypicker__day/g)].length, 29, 'a leap year');
  assert.match(leap, /data-pick="2028-02-01"[^>]*tabindex="0"/, 'with no chosen day or today in the month, the 1st takes Tab');
});

test('DayPicker uses the weekdays of years before 0100', () => {
  const window = {};
  runInNewContext(readDesignSystem('components/bundle.js'), { window, navigator: { userAgent: '', platform: '' } });
  const html = window.Plaintask.DayPicker({ label: 'Due', month: '0001-01', today: '2026-12-05', chosen: '0001-01-01' });
  const blanks = html.split('pt-daypicker__grid">')[1].split('<button')[0].match(/<span><\/span>/g)?.length ?? 0;
  assert.equal(blanks, 0, 'January 0001 starts on a Monday');
  assert.match(html, /data-pick="0001-01-01" aria-label="Monday 1 January 0001" aria-pressed="true" tabindex="0"/);
  assert.match(html, /<span aria-live="polite">January 0001<\/span>/);
});

test('Chip names its words and its ×, and marks a due day that is soon', () => {
  const window = {};
  runInNewContext(readDesignSystem('components/bundle.js'), { window, navigator: { userAgent: '', platform: '' } });
  const html = window.Plaintask.Chip({ key: 'due', label: 'Due soon · Mon', name: 'Due soon · Mon', icon: 'upcoming', clear: 'Remove due day', soon: true });
  assert.match(html, /^<span class="pt-chip" data-chip="due"><button type="button" class="pt-chip__open pt-due-soon" aria-label="Due soon · Mon">/);
  assert.match(html, /<button type="button" class="pt-chip__clear" aria-label="Remove due day">/);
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

test('SheetDialog puts its title in a heading and its actions after the body, inside one form', () => {
  const window = {};
  runInNewContext(readDesignSystem('components/bundle.js'), { window, navigator: { userAgent: '', platform: '' } });
  const html = window.Plaintask.SheetDialog({ title: 'Call <the> tiler', body: '<p>Every week</p>', actions: '<button>OK</button>' });
  assert.equal(html, '<dialog class="pt-sheet-dialog" aria-label="Call &lt;the&gt; tiler"><form class="pt-sheet-dialog__body" method="dialog"><h2 class="pt-sheet-dialog__head">Call &lt;the&gt; tiler</h2><p>Every week</p><div class="pt-sheet-dialog__actions"><button>OK</button></div></form></dialog>');
});

const SHEET_DIALOG_STYLE = `(async () => {
  await Promise.all(['/tokens.css', '/components/bundle.css'].map(href => new Promise((done, fail) => document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href, onload: done, onerror: fail })))));
  await new Promise((done, fail) => document.head.append(Object.assign(document.createElement('script'), { src: '/components/bundle.js', onload: done, onerror: fail })));
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'pt-root' }));
  root.innerHTML = window.Plaintask.SheetDialog({ title: 'Call the tiler', body: '<p style="height: 2000px">Every week</p>', actions: '<button class="pt-btn">OK</button>' });
  const dialog = root.querySelector('dialog'), body = dialog.querySelector('form');
  dialog.showModal();
  const token = name => { const probe = root.appendChild(document.createElement('div')); probe.style.cssText = 'width: var(' + name + ')'; const px = getComputedStyle(probe).width; probe.remove(); return px; };
  const style = getComputedStyle(dialog), grabber = getComputedStyle(dialog, '::before'), r = dialog.getBoundingClientRect();
  return {
    sheet: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, space2: parseFloat(token('--space-2')),
    radius: style.borderTopLeftRadius === token('--radius-sheet') && style.borderTopRightRadius === token('--radius-sheet') && style.borderBottomLeftRadius === '0px',
    grabber: grabber.content !== 'none' && grabber.width === token('--size-grabber'),
    bodyScrolls: body.scrollHeight > body.clientHeight && getComputedStyle(body).overflowY === 'auto',
    pinned: ['.pt-sheet-dialog__head', '.pt-sheet-dialog__actions'].map(sel => getComputedStyle(dialog.querySelector(sel)).position),
  };
})()`;

test('SheetDialog is a full-height sheet with a grabber in a window under 600 wide or 500 tall, and not in a larger one', { timeout: 60000 }, async t => {
  for (const [width, height, sheet] of [[375, 667, true], [852, 393, true], [800, 600, false]]) {
    await t.test(width + ' x ' + height, async t => {
      const page = await openSite(t, 'packages/design-system', width, height);
      const read = await page.evaluate(SHEET_DIALOG_STYLE);
      if (!sheet) return assert.deepEqual([read.radius, read.grabber], [false, false]);
      assert.deepEqual(read.sheet, { left: 0, top: read.space2, right: width, bottom: height }, 'from space-2 under the top to the bottom, side to side');
      assert.deepEqual([read.radius, read.grabber, read.bodyScrolls, read.pinned], [true, true, true, ['sticky', 'sticky']]);
    });
  }
});
