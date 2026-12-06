// pixels.test.mjs - the PNG round trip, the pixel diff, the layout diff and each audit check of pixels.mjs.
//   node --test pixels.test.mjs     (run from this directory)
import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { audit, compareLayouts, crop, decodePng, diffLayout, diffPixels, encodePng, explainRegions, readTokens, touchedGrid } from './pixels.mjs';

const image = (width, height, paint = () => [255, 255, 255, 255]) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
  return { width, height, data };
};
const STYLE = { paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8, rowGap: 0, columnGap: 0, fontSize: 14, fontWeight: '400', lineHeight: '19.6px',
  color: 'rgb(11, 12, 14)', backgroundColor: 'rgba(0, 0, 0, 0)', borderWidth: 0, borderColor: 'rgb(11, 12, 14)', borderRadius: '0px' };
const element = (key, rect, more = {}) => {
  const steps = key.split(' > ');
  return { key, base: steps.at(-1).replace(/:\d+$/, ''), parent: steps.slice(0, -1).join(' > '), depth: steps.length - 1, kind: 'box', paints: false, textRect: null,
    rect: { x: rect[0], y: rect[1], width: rect[2], height: rect[3] }, ...more, style: { ...STYLE, ...more.style } };
};
const TOKENS = readTokens(':root { --ink: #0b0c0e; --line: #0b0c0e17; --space-2: 8px; --space-3: 12px; --radius-md: 10px; }\n.body { font-size: 14px; }');
const checks = (elements, check) => audit({ elements }, TOKENS).filter(f => f.check === check).map(f => f.message);

test('a PNG survives encode and decode, and every filter type is read', () => {
  const picture = image(5, 4, (x, y) => [x * 50, y * 60, x + y, 255]);
  assert.deepEqual(decodePng(encodePng(picture)), picture);

  const bytes = encodePng(picture), raw = zlib.inflateSync(bytes.subarray(41, bytes.length - 16));
  const stride = 5 * 4, refiltered = Buffer.from(raw);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  for (let y = 0; y < 4; y++) {
    const filter = y + 1, at = y * (stride + 1);
    refiltered[at] = filter;
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? raw[at + 1 + i - 4] : 0, up = y ? raw[at - stride + i] : 0, corner = y && i >= 4 ? raw[at - stride + i - 4] : 0;
      refiltered[at + 1 + i] = raw[at + 1 + i] - [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter];
    }
  }
  const chunk = (type, body) => { const out = Buffer.alloc(body.length + 12); out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); body.copy(out, 8); return out; };
  const again = Buffer.concat([bytes.subarray(0, 33), chunk('IDAT', zlib.deflateSync(refiltered)), chunk('IEND', Buffer.alloc(0))]);
  assert.deepEqual(decodePng(again), picture);
});

test('decodePng refuses bytes that are not a PNG', () => {
  assert.throws(() => decodePng(Buffer.from('not a png file')), /not a PNG/);
});

test('crop draws each pixel as a square and refuses a crop outside the image', () => {
  const out = crop(image(4, 4, (x, y) => [x, y, 0, 255]), 1, 2, 2, 1, 3);
  assert.equal(out.width, 6); assert.equal(out.height, 3);
  assert.deepEqual([...out.data.subarray(0, 4)], [1, 2, 0, 255]);
  assert.deepEqual([...out.data.subarray(5 * 4, 6 * 4)], [2, 2, 0, 255]);
  assert.throws(() => crop(image(4, 4), 3, 3, 2, 2, 1), /outside/);
});

test('diffPixels counts the pixels that differ and groups them into regions', () => {
  const before = image(64, 64);
  const after = image(64, 64, (x, y) => (x === 3 && y === 3) || (x >= 40 && x < 50 && y === 50) ? [0, 0, 0, 255] : [255, 255, 255, 255]);
  const { changed, total, regions, picture } = diffPixels(before, after);
  assert.equal(changed, 11); assert.equal(total, 4096);
  assert.deepEqual(regions, [{ x: 0, y: 0, width: 8, height: 8, pixels: 1 }, { x: 40, y: 48, width: 16, height: 8, pixels: 10 }]);
  assert.deepEqual([...picture.data.subarray((3 * 64 + 3) * 4, (3 * 64 + 3) * 4 + 4)], [255, 0, 255, 255]);
  assert.equal(diffPixels(before, before).changed, 0);
  assert.throws(() => diffPixels(before, image(8, 8)), /differ in size/);
});

test('diffLayout names each field that changed, and the elements that came and went', () => {
  const before = { elements: [element('a', [0, 0, 10, 10]), element('a > b', [0, 0, 5, 5]), element('gone', [0, 20, 5, 5])] };
  const after = { elements: [element('a', [0, 0, 10, 10]), element('a > b', [1, 0, 5, 5], { style: { fontSize: 15 } }), element('new', [0, 30, 5, 5])] };
  const diff = diffLayout(before, after);
  assert.deepEqual(diff.changed.map(c => [c.key, c.fields]), [['a > b', [{ name: 'x', before: 0, after: 1 }, { name: 'fontSize', before: 14, after: 15 }]]]);
  assert.deepEqual(diff.added.map(e => e.key), ['new']);
  assert.deepEqual(diff.removed.map(e => e.key), ['gone']);
});

test('a grid finding keeps its id when the element moves, so a diff does not call it new', () => {
  const ids = x => audit({ elements: [element('a', [x, 4, 20, 20], { kind: 'icon' })] }, TOKENS).map(f => f.id);
  assert.deepEqual(ids(10.3), ids(11.3));
  assert.notDeepEqual(ids(10.3), ids(10.5));
});

test('explainRegions marks a region no changed element touches', () => {
  const before = { elements: [element('a', [0, 0, 100, 100]), element('a > b', [10, 10, 20, 20]), element('a > c', [60, 60, 20, 20])] };
  const after = { elements: [element('a', [0, 0, 100, 100]), element('a > b', [12, 10, 20, 20]), element('a > c', [60, 60, 20, 20])] };
  const regions = explainRegions([{ x: 16, y: 16, width: 48, height: 48, pixels: 9 }, { x: 128, y: 128, width: 16, height: 16, pixels: 3 }], diffLayout(before, after), after, 2);
  assert.deepEqual(regions.map(r => [r.x, r.y, r.within, r.explained]), [[8, 8, 'a', true], [64, 64, 'a > c', false]]);
});

test('readTokens reads the sizes and colours of tokens.css', () => {
  assert.deepEqual([...TOKENS.space], [0, 8, 12]);
  assert.deepEqual([...TOKENS.radius], [0, 10]);
  assert.deepEqual([...TOKENS.fontSize], [14]);
  assert.deepEqual([...TOKENS.color], ['11 12 14 1.00', '11 12 14 0.09']);
  assert.deepEqual([...readTokens(':root { --text-body: 0.875rem; --text-callout: 0.78125rem; }\n.body { font-size: var(--text-body); }').fontSize], [14, 12.5], 'a type size in rem counts at 16px to the rem');
});

test('grid: a painted box or an icon off the half-pixel grid is found, text is not', () => {
  assert.deepEqual(checks([element('a', [10.5, 4, 20, 20], { paints: true })], 'grid'), []);
  assert.deepEqual(checks([element('a', [10.3, 4, 20, 20], { kind: 'icon' })], 'grid'), ['x 10.3px is off the half-pixel grid']);
  assert.deepEqual(checks([element('a', [0, 0, 50, 20], { textRect: { x: 3.37, y: 2, width: 31.4, height: 16 } })], 'grid'), []);
});

test('column: stacked marks whose left edges nearly meet are found', () => {
  const stack = x => [element('a', [20, 0, 16, 16], { kind: 'icon' }), element('b', [x, 40, 16, 16], { kind: 'icon' })];
  assert.deepEqual(checks(stack(20), 'column'), []);
  assert.deepEqual(checks(stack(21), 'column'), ['left edge is 1px left of b', 'right edge is 1px left of b']);
  assert.deepEqual(checks(stack(60), 'column'), []);
});

test('row: marks side by side in one painted box whose centres nearly meet are found', () => {
  const row = (y, key = 'r > b') => [element('r', [0, 0, 200, 40], { paints: true }), element('r > a', [10, 10, 16, 16], { kind: 'icon' }), element(key, [40, y, 16, 16], { kind: 'icon' })];
  assert.deepEqual(checks(row(10), 'row'), []);
  assert.deepEqual(checks(row(11), 'row'), ['centre is 1px above the centre of r > b']);
  assert.deepEqual(checks(row(10.2), 'row'), []);
  const inButton = [...row(10), element('r > btn', [80, 2, 60, 32], { paints: true }), element('r > btn > i', [90, 13, 16, 16], { kind: 'icon' })];
  assert.deepEqual(checks(inButton, 'row'), []);
});

test('sibling: siblings of one tag and class that differ in style or in their gaps are found', () => {
  const list = (third, style) => [element('ul > li:1', [0, 0, 100, 20]), element('ul > li:2', [0, 24, 100, 20], { style }), element('ul > li:3', [0, third, 100, 20])];
  assert.deepEqual(checks(list(48), 'sibling'), []);
  assert.deepEqual(checks(list(49), 'sibling'), ['gaps between siblings differ: 4px, 5px']);
  assert.deepEqual(checks(list(48, { paddingLeft: 12 }), 'sibling'), ['paddingLeft differs between siblings: 8, 12']);
});

test('token: a padding, gap, radius, font size or colour outside tokens.css is found', () => {
  const one = (style, more) => checks([element('a', [0, 0, 100, 40], { ...more, style })], 'token');
  assert.deepEqual(one({}), []);
  assert.deepEqual(one({ paddingTop: 9 }), ['padding 9px 8px 8px 8px has a value that is not a space token']);
  assert.deepEqual(one({ rowGap: 6, columnGap: 6 }), ['gap 6px has a value that is not a space token']);
  assert.deepEqual(one({ borderRadius: '4px' }, { paints: true }), ['border-radius 4px is not a radius token']);
  assert.deepEqual(one({ borderRadius: '999px' }, { paints: true }), []);
  assert.deepEqual(one({ fontSize: 13 }, { textRect: { x: 0, y: 0, width: 10, height: 10 } }), ['font-size 13px is not in the type scale']);
  assert.deepEqual(one({ backgroundColor: 'rgb(1, 2, 3)' }), ['backgroundColor rgb(1, 2, 3) is not a colour token']);
  assert.deepEqual(one({ backgroundColor: 'rgba(11, 12, 14, 0.09)' }), []);
});

test('readTokens reads the size and breakpoint tokens', () => {
  const tokens = readTokens(':root { --size-target: 48px; --size-icon: 16px; --size-icon-lg: 24px; --breakpoint-compact: 600px; --inset-top: env(safe-area-inset-top, 0px); }');
  assert.deepEqual([...tokens.size], [['target', 48], ['icon', 16], ['icon-lg', 24]]);
  assert.deepEqual([...tokens.breakpoint], [600]);
});

test('token: a layout with a page is checked against the inset, size and breakpoint tokens', () => {
  const tokens = readTokens(':root { --ink: #0b0c0e; --space-2: 8px; --space-3: 12px; --size-target: 48px; --size-icon: 16px; --size-icon-lg: 24px; --breakpoint-compact: 600px; --text-body: 0.875rem; }');
  const page = { app: 'mobile', touch: true, insets: { top: 62, right: 0, bottom: 34, left: 0 }, rootFontSize: 16, widthQueries: [] };
  const found = (elements, more) => audit({ elements, page: { ...page, ...more } }, tokens).filter(f => f.check === 'token').map(f => f.message);
  const one = (style, more, pageMore) => found([element('a', [0, 0, 100, 48], { ...more, style })], pageMore);
  const text = { textRect: { x: 0, y: 0, width: 10, height: 10 } };

  assert.deepEqual(one({ paddingTop: 62, paddingBottom: 46 }), [], 'an inset alone, and an inset added to a space token');
  assert.deepEqual(one({ paddingLeft: 62 }), ['padding 8px 8px 8px 62px has a value that is not a space token, its side\'s safe-area inset, or the two added'], 'the top inset is not a left padding');
  assert.deepEqual(one({ paddingBottom: 40 }), ['padding 8px 8px 40px 8px has a value that is not a space token, its side\'s safe-area inset, or the two added']);

  assert.deepEqual(one({ fontSize: 14 }, text), []);
  assert.deepEqual(one({ fontSize: 43.645 }, text, { rootFontSize: 49.88 }), [], 'the type scale grows with the root size');
  assert.deepEqual(one({ fontSize: 14 }, text, { rootFontSize: 49.88 }), ['font-size 14px is not in the type scale at the root size 49.88px']);

  assert.deepEqual(found([element('a', [0, 0, 48, 48], { control: true })]), []);
  assert.deepEqual(found([element('a', [0, 0, 44, 48], { control: true })]), ['touch target 44px x 48px is under size-target (48px)']);
  assert.deepEqual(found([element('a', [0, 0, 44, 30], { control: false })]), [], 'only a control is a touch target');
  assert.deepEqual(found([element('a', [0, 0, 44, 30], { control: true })], { touch: false }), [], 'a page without touch has no touch targets');

  assert.deepEqual(found([element('a', [0, 0, 24, 24], { kind: 'icon' })]), []);
  assert.deepEqual(found([element('a', [0, 0, 20, 20], { kind: 'icon' })]), ['icon 20px x 20px is not a size-icon token']);
  assert.deepEqual(found([element('a', [0, 0, 23.04, 23.04], { kind: 'icon', size: { width: 24, height: 24 } })]), [], 'an icon is judged by its size before a transform scales it');

  const query = (text, px, edge) => found([], { widthQueries: [{ sheet: 'app.css', query: text, px, edge }] });
  assert.deepEqual(query('(min-width: 600px)', 600, 'at'), []);
  assert.deepEqual(query('(max-width: 599px)', 599, 'under'), []);
  assert.deepEqual(query('(max-width: 640px)', 640, 'under'), ['media query (max-width: 640px) changes the layout at 641px, which is not a breakpoint token']);
  assert.deepEqual(query('(min-width: 768px)', 768, 'at'), ['media query (min-width: 768px) changes the layout at 768px, which is not a breakpoint token']);
});

test('token: a layout without a page is judged as before, whatever tokens.css holds', () => {
  const tokens = readTokens(':root { --ink: #0b0c0e; --space-2: 8px; --size-target: 48px; --size-icon: 16px; --breakpoint-compact: 600px; }\n.body { font-size: 14px; }');
  const elements = [element('a', [0, 0, 20, 20], { kind: 'icon', control: true, style: { paddingTop: 62 } })];
  assert.deepEqual(audit({ elements }, tokens).filter(f => f.check === 'token').map(f => f.message), ['padding 62px 8px 8px 8px has a value that is not a space token']);
});

test('motion: an element whose animation loops without end is found', () => {
  assert.deepEqual(checks([element('a', [0, 0, 20, 20], { loops: true }), element('b', [0, 30, 20, 20])], 'motion'), ['an animation loops without end, so it never holds still']);
});

test('compareLayouts names each element at another height in one list, and skips what a transform places or one list lacks', () => {
  const list = (name, top, more = []) => ({ name, elements: [element('head', [0, 0, 400, top]), element('body', [0, top, 400, 100]), element('ind', [0, top, 10, 10], { style: { transform: 'matrix(1, 0, 0, 1, 0, ' + top + ')' } }), ...more] });
  const differences = compareLayouts([list('inbox', 66.5), list('upcoming', 66.5), list('today', 86, [element('head > p', [0, 60, 80, 16])])]);
  assert.deepEqual(differences.map(d => [d.key, d.field, d.values]), [['head', 'height', { inbox: 66.5, upcoming: 66.5, today: 86 }], ['body', 'y', { inbox: 66.5, upcoming: 66.5, today: 86 }]]);
});

test('touchedGrid returns the old grid findings on elements the change moved or restyled', () => {
  const before = { elements: [element('btn', [726.3, 24, 129.7, 33.6], { paints: true }), element('icon', [10.3, 4, 16, 16], { kind: 'icon' })] };
  const after = { elements: [element('btn', [726.3, 24, 129.7, 33.6], { paints: true, style: { marginLeft: 318 } }), element('icon', [10.3, 4, 16, 16], { kind: 'icon' })] };
  const findings = audit(after, TOKENS).filter(f => f.check === 'grid');
  assert.deepEqual(touchedGrid(findings, diffLayout(before, after)).map(f => f.key), ['btn']);
});
