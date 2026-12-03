#!/usr/bin/env node
// inspect-ui.mjs - measures the page of a verify-desktop run: every visible element's box and style, and a picture at 2 device pixels per px.
// It reads the page through the run's DevTools port and sends it no input.
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, compareLayouts, crop, decodePng, diffLayout, diffPixels, encodePng, explainRegions, readTokens, touchedGrid } from './pixels.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SCALE = 2;
const SETTLE = 5000;   // how long capture waits for animations that end, in ms
const USAGE = `inspect-ui.mjs <command>

  capture <name> --run <id>        measure the page of a launched verify-desktop run
                                   writes .verify/<id>/evidence/<name>.layout.json and <name>.png (${SCALE} device pixels per px)
  audit <capture>                  list the capture's findings: grid, column, row, sibling, token, motion. Exits 1 when there are any
  diff <before> <after>            what changed between two captures: boxes and styles, findings, pixels
                                   writes <after>.diff.png. Exits 1 on a new finding, an old grid finding on an element that changed,
                                   or a pixel change that no layout change explains
  compare <capture> <capture>...   captures of different lists in one run: each element they all hold at another top or height in one.
                                   Exits 1 when there is one
  crop <capture> <x> <y> <w> <h>   write that part of the picture (in px) with each device pixel 4 wide, and print its path

  <capture> is a capture's path without its ending: .verify/<id>/evidence/<name>`;

const die = (message, code = 1) => { console.error(message); process.exit(code); };
const px = n => +n.toFixed(2);
/** An element's key is its path from the body. Printed, it keeps its last four steps. */
const short = text => text.replace(/\S+(?: > \S+)+/g, path => { const steps = path.split(' > '); return steps.length > 4 ? '… > ' + steps.slice(-4).join(' > ') : path; });

/** Runs in the page. Returns every visible element with its box, the box of its own text, and the computed values a person can see. */
function measure(touch) {
  const CONTROLS = 'button, a[href], input, select, textarea, summary, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], [role="link"]';
  const round = n => Math.round(n * 1000) / 1000;
  const box = r => ({ x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height) });
  const clear = color => color === 'transparent' || /, 0\)$/.test(color);
  const elements = [];
  const walk = (el, parent, depth) => {
    const kids = [...el.children].filter(kid => !kid.inert && kid.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
    const bases = kids.map(kid => kid.localName + (kid.classList[0] ? '.' + kid.classList[0] : ''));
    kids.forEach((kid, n) => {
      const rect = kid.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) return;
      const same = bases.filter(base => base === bases[n]).length;
      const key = (parent ? parent + ' > ' : '') + bases[n] + (same > 1 ? ':' + (bases.slice(0, n).filter(base => base === bases[n]).length + 1) : '');
      const s = getComputedStyle(kid), icon = kid.localName === 'svg' || kid.localName === 'img';
      const texts = [...kid.childNodes].filter(node => node.nodeType === 3 && node.data.trim());
      let textRect = null;
      if (texts.length) { const range = document.createRange(); range.setStartBefore(texts[0]); range.setEndAfter(texts.at(-1)); textRect = box(range.getBoundingClientRect()); }
      const number = name => round(parseFloat(s[name]) || 0);
      elements.push({
        key, base: bases[n], parent, depth, kind: icon ? 'icon' : 'box', rect: box(rect), textRect,
        loops: kid.getAnimations().some(a => !Number.isFinite(a.effect?.getComputedTiming().endTime)),
        text: texts.map(node => node.data.trim()).join(' ').slice(0, 60),
        paints: !clear(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && !clear(s.borderTopColor)) || s.boxShadow !== 'none' || ['input', 'textarea', 'select'].includes(kid.localName),
        style: {
          paddingTop: number('paddingTop'), paddingRight: number('paddingRight'), paddingBottom: number('paddingBottom'), paddingLeft: number('paddingLeft'),
          marginTop: number('marginTop'), marginRight: number('marginRight'), marginBottom: number('marginBottom'), marginLeft: number('marginLeft'),
          rowGap: number('rowGap'), columnGap: number('columnGap'),
          fontSize: number('fontSize'), fontWeight: s.fontWeight, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing,
          color: s.color, backgroundColor: s.backgroundColor, borderWidth: number('borderTopWidth'), borderColor: s.borderTopColor,
          borderRadius: s.borderRadius, boxShadow: s.boxShadow, opacity: s.opacity, transform: s.transform, outline: s.outlineStyle === 'none' ? 'none' : s.outlineWidth + ' ' + s.outlineColor,
        },
        ...(touch && { control: kid.matches(CONTROLS) && !kid.parentElement.closest(CONTROLS) }),
        ...(touch && icon && { size: { width: number('width'), height: number('height') } }),
      });
      if (!icon) walk(kid, key, depth + 1);
    });
  };
  walk(document.body, '', 0);
  return { viewport: { width: innerWidth, height: innerHeight }, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', moving: document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).length,
    looping: document.getAnimations().filter(a => !Number.isFinite(a.effect?.getComputedTiming().endTime)).length, elements };
}

function widthQueries() {
  const found = [];
  const walk = (rules, sheet) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) for (const m of rule.conditionText.matchAll(/\(\s*(min|max)-width\s*:\s*([\d.]+)px\s*\)|\bwidth\s*(<=|>=|<|>)\s*([\d.]+)px/g)) {
        found.push({ sheet, query: rule.conditionText, px: Number(m[2] ?? m[4]), edge: m[1] === 'min' || m[3] === '>=' || m[3] === '<' ? 'at' : 'under' });
      }
      if (rule.cssRules) walk(rule.cssRules, sheet);
    }
  };
  for (const sheet of document.styleSheets) walk(sheet.cssRules, sheet.href?.split('/').pop() ?? 'inline style');
  return { rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize), widthQueries: found };
}

async function capture(name, run) {
  if (!/^[A-Za-z0-9._-]+$/.test(name ?? '')) die('capture needs a name of letters, digits, ".", "-" and "_"');
  const dir = join(ROOT, '.verify', run), runFile = join(dir, 'scratch/run.json');
  if (!fs.existsSync(runFile)) die('run "' + run + '" is not launched. Launch it with the verify-desktop skill first.');
  const base = join(dir, 'evidence', name);
  for (const ending of ['.layout.json', '.png']) if (fs.existsSync(base + ending)) die(base + ending + ' exists. Pick another name.');
  const { debugPort, page } = JSON.parse(fs.readFileSync(runFile, 'utf8'));
  const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
  const ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no DevTools connection to the run\'s Chrome')); });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data), call = pending.get(m.id); if (call) { pending.delete(m.id); m.error ? call.rej(new Error(m.error.message)) : call.res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });

  const moving = async () => (await send('Runtime.evaluate', { expression: 'document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).length', returnByValue: true })).result.value;
  for (let waited = 0; await moving() && waited < SETTLE; waited += 100) await new Promise(res => setTimeout(res, 100));
  const answer = await send('Runtime.evaluate', { expression: '(' + measure + ')(' + Boolean(page?.touch) + ')', returnByValue: true });
  if (answer.exceptionDetails) die('the page could not be measured: ' + (answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text), 2);
  const layout = { run, name, scale: SCALE, ...answer.result.value };
  if (page) {
    const sheets = await send('Runtime.evaluate', { expression: '(' + widthQueries + ')()', returnByValue: true });
    if (sheets.exceptionDetails) die('the page\'s style sheets could not be read: ' + (sheets.exceptionDetails.exception?.description ?? sheets.exceptionDetails.text), 2);
    layout.page = { app: page.app, touch: page.touch, insets: page.insets, textSize: page.textSize, ...sheets.result.value };
  }
  // A clip is in page coordinates and the boxes are in viewport coordinates, so the clip starts where the page is scrolled to.
  const scrolled = (await send('Runtime.evaluate', { expression: '({ x: scrollX, y: scrollY })', returnByValue: true })).result.value;
  // The first picture a Chrome takes at this scale differs by a few dozen pixels from every later one of the same page, so one is taken and dropped.
  const picture = () => send('Page.captureScreenshot', { format: 'png', clip: { ...scrolled, ...layout.viewport, scale: SCALE } });
  await picture();
  const shot = await picture();
  ws.close();
  fs.mkdirSync(dirname(base), { recursive: true });
  fs.writeFileSync(base + '.layout.json', JSON.stringify(layout, null, 1) + '\n');
  fs.writeFileSync(base + '.png', Buffer.from(shot.data, 'base64'));
  console.log('captured ' + layout.elements.length + ' elements, ' + layout.viewport.width + ' x ' + layout.viewport.height + ' px, ' + layout.theme + ' theme' +
    (layout.page ? ', ' + layout.page.app + ' page, touch, insets ' + ['top', 'right', 'bottom', 'left'].map(side => layout.page.insets[side]).join(',') + ', root ' + px(layout.page.rootFontSize) + 'px' : ''));
  if (layout.moving) console.log('WARNING: ' + layout.moving + ' animation(s) were still running after ' + SETTLE + ' ms. The boxes and pixels are from the middle of a movement.');
  if (layout.looping) console.log('NOTE: ' + layout.looping + ' animation(s) loop without end. Their boxes and pixels differ from one capture to the next, and audit lists each as a motion finding.');
  console.log('capture: ' + base);
}

const load = base => {
  if (!fs.existsSync(base + '.layout.json')) die('no capture at ' + base + ' (looked for ' + base + '.layout.json)');
  return { layout: JSON.parse(fs.readFileSync(base + '.layout.json', 'utf8')), image: () => decodePng(fs.readFileSync(base + '.png')) };
};
const tokens = () => readTokens(fs.readFileSync(join(ROOT, 'packages/design-system/tokens.css'), 'utf8'));
/** Findings with one message on many elements are printed once, with the count. */
function printFindings(findings) {
  const groups = new Map();
  for (const f of findings) { const id = f.check + '\n' + f.message.replace(/:\d+/g, ''); groups.set(id, [...(groups.get(id) ?? []), f]); }
  for (const group of groups.values()) console.log('  ' + group[0].check.padEnd(8) + short(group[0].key + ': ' + group[0].message) + (group.length > 1 ? '  (and ' + (group.length - 1) + ' more like it)' : ''));
}

function runAudit(base) {
  const findings = audit(load(base).layout, tokens());
  console.log(findings.length + ' finding(s) in ' + base);
  printFindings(findings);
  process.exit(findings.length ? 1 : 0);
}

function runDiff(beforeBase, afterBase) {
  const before = load(beforeBase), after = load(afterBase);
  if (before.layout.theme !== after.layout.theme) die('the captures differ in theme: ' + before.layout.theme + ' and ' + after.layout.theme);
  const layout = diffLayout(before.layout, after.layout);
  console.log('LAYOUT: ' + layout.changed.length + ' changed, ' + layout.added.length + ' added, ' + layout.removed.length + ' removed');
  for (const c of layout.changed) console.log('  changed ' + short(c.key) + ': ' + c.fields.map(f => f.name + ' ' + f.before + ' -> ' + f.after).join(', '));
  for (const [word, list] of [['added  ', layout.added], ['removed', layout.removed]]) for (const e of list) console.log('  ' + word + ' ' + short(e.key) + ' at ' + px(e.rect.x) + ',' + px(e.rect.y) + ' ' + px(e.rect.width) + ' x ' + px(e.rect.height));

  const allowed = tokens(), old = new Set(audit(before.layout, allowed).map(f => f.id)), now = audit(after.layout, allowed);
  const fresh = now.filter(f => !old.has(f.id)), touched = touchedGrid(now.filter(f => old.has(f.id)), layout);
  const oldGrid = now.filter(f => old.has(f.id) && f.check === 'grid' && !touched.includes(f));
  console.log('FINDINGS: ' + fresh.length + ' new, ' + (now.length - fresh.length) + ' that the before capture has too');
  printFindings(fresh);
  console.log('TOUCHED: ' + touched.length + ' old grid finding(s) on elements this change moved or restyled. Fix them in this change');
  printFindings(touched);
  console.log('OLD GRID: ' + oldGrid.length + ' old grid finding(s) elsewhere. Name them to the person');
  printFindings(oldGrid);

  const pixels = diffPixels(before.image(), after.image()), regions = explainRegions(pixels.regions, layout, after.layout, after.layout.scale);
  const loose = regions.filter(region => !region.explained);
  console.log('PIXELS: ' + pixels.changed + ' of ' + pixels.total + ' device pixels differ, in ' + regions.length + ' region(s), ' + loose.length + ' with no layout change to explain it');
  for (const r of regions) console.log('  ' + (r.explained ? 'explained  ' : 'UNEXPLAINED') + ' ' + r.x + ',' + r.y + ' ' + r.width + ' x ' + r.height + ' px, ' + r.pixels + ' device pixels, in ' + short(r.within));
  if (pixels.changed) { fs.writeFileSync(afterBase + '.diff.png', encodePng(pixels.picture)); console.log('diff picture: ' + afterBase + '.diff.png'); }
  process.exit(fresh.length || touched.length || loose.length ? 1 : 0);
}

function runCompare(bases) {
  const layouts = bases.map(base => ({ name: base.split('/').at(-1), ...load(base).layout }));
  if (new Set(layouts.map(l => l.theme + ' ' + l.viewport.width + 'x' + l.viewport.height)).size > 1) die('the captures differ in theme or window size');
  const differences = compareLayouts(layouts);
  console.log('COMPARE: ' + differences.length + ' element(s) at another top or height in one of ' + layouts.length + ' captures');
  for (const d of differences) console.log('  ' + short(d.key) + ' ' + d.field + ': ' + Object.entries(d.values).map(([name, value]) => name + ' ' + px(value)).join(', '));
  process.exit(differences.length ? 1 : 0);
}

function runCrop(base, numbers) {
  const [x, y, width, height] = numbers.map(Number);
  if (numbers.length !== 4 || numbers.some(n => !Number.isFinite(+n))) die('crop takes <capture> <x> <y> <w> <h>, in px');
  const { layout, image } = load(base), s = layout.scale;
  const out = base + '.crop-' + numbers.join('-') + '.png';
  fs.writeFileSync(out, encodePng(crop(image(), Math.round(x * s), Math.round(y * s), Math.round(width * s), Math.round(height * s), 4)));
  console.log(out + '  (1 px of the page is ' + s * 4 + ' pixels wide here)');
}

const [command, ...rest] = process.argv.slice(2);
const at = rest.indexOf('--run'), run = at < 0 ? process.env.VERIFY_RUN ?? 'default' : rest.splice(at, 2)[1];
try {
  if (command === 'capture' && rest.length === 1) await capture(rest[0], run);
  else if (command === 'audit' && rest.length === 1) runAudit(resolve(rest[0]));
  else if (command === 'diff' && rest.length === 2) runDiff(resolve(rest[0]), resolve(rest[1]));
  else if (command === 'crop' && rest.length === 5) runCrop(resolve(rest[0]), rest.slice(1));
  else if (command === 'compare' && rest.length >= 2) runCompare(rest.map(base => resolve(base)));
  else { console.log(USAGE); process.exit(command && command !== 'help' ? 1 : 0); }
} catch (error) { die(error.message, 2); }
