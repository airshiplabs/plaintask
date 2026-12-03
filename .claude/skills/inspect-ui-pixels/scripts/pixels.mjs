// pixels.mjs - the pure half of inspect-ui.mjs: PNG bytes, pixel diff, layout diff and the layout audit.
// A layout is what `inspect-ui.mjs capture` saves: { viewport, scale, theme, elements: [{ key, base, parent, depth, kind, paints, rect, textRect, style }] }.
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const near = (a, b) => Math.abs(a - b) < 0.01;
const px = n => +n.toFixed(2) + 'px';

/** PNG bytes to { width, height, data }, data as RGBA. Reads 8-bit RGB and RGBA without interlace, which is what Chrome writes. */
export function decodePng(bytes) {
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file');
  let width, height, channels;
  const parts = [];
  for (let at = 8; at < bytes.length;) {
    const size = bytes.readUInt32BE(at), type = bytes.toString('latin1', at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || (body[9] !== 2 && body[9] !== 6) || body[12] !== 0) throw new Error('only 8-bit RGB or RGBA PNG without interlace is read');
      channels = body[9] === 6 ? 4 : 3;
    }
    if (type === 'IDAT') parts.push(body);
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts)), stride = width * channels;
  const lines = new Uint8Array(height * stride), data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], from = y * (stride + 1) + 1, to = y * stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? lines[to + i - channels] : 0, up = y ? lines[to + i - stride] : 0, corner = y && i >= channels ? lines[to + i - stride - channels] : 0;
      const p = left + up - corner, pl = Math.abs(p - left), pu = Math.abs(p - up), pc = Math.abs(p - corner);
      const predicted = [0, left, up, (left + up) >> 1, pl <= pu && pl <= pc ? left : pu <= pc ? up : corner][filter];
      lines[to + i] = raw[from + i] + predicted;
    }
  }
  for (let i = 0, o = 0; i < lines.length; i += channels, o += 4) {
    data[o] = lines[i]; data[o + 1] = lines[i + 1]; data[o + 2] = lines[i + 2]; data[o + 3] = channels === 4 ? lines[i + 3] : 255;
  }
  return { width, height, data };
}

export function encodePng({ width, height, data }) {
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); body.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A part of an image, each pixel drawn as a square of `scale` pixels, so single pixels can be counted by eye. */
export function crop(image, x, y, width, height, scale) {
  if (x < 0 || y < 0 || width < 1 || height < 1 || x + width > image.width || y + height > image.height) throw new Error('the crop is outside the ' + image.width + ' x ' + image.height + ' image');
  const out = { width: width * scale, height: height * scale, data: new Uint8Array(width * scale * height * scale * 4) };
  for (let oy = 0; oy < out.height; oy++) for (let ox = 0; ox < out.width; ox++) {
    const from = ((y + Math.floor(oy / scale)) * image.width + x + Math.floor(ox / scale)) * 4;
    out.data.set(image.data.subarray(from, from + 4), (oy * out.width + ox) * 4);
  }
  return out;
}

const CELL = 8;
/** Compares two images of one size. Returns the count of pixels that differ, the regions they fall in (in image pixels), and a picture: `after` faded, the changed pixels magenta. */
export function diffPixels(before, after) {
  if (before.width !== after.width || before.height !== after.height) throw new Error('the pictures differ in size: ' + before.width + ' x ' + before.height + ' and ' + after.width + ' x ' + after.height);
  const { width, height } = after, cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL);
  const cells = new Uint32Array(cols * rows), picture = new Uint8Array(after.data.length);
  let changed = 0;
  for (let i = 0, n = 0; i < after.data.length; i += 4, n++) {
    const differs = before.data[i] !== after.data[i] || before.data[i + 1] !== after.data[i + 1] || before.data[i + 2] !== after.data[i + 2] || before.data[i + 3] !== after.data[i + 3];
    if (differs) { changed++; cells[Math.floor(n / width / CELL) * cols + Math.floor((n % width) / CELL)]++; picture.set([255, 0, 255, 255], i); }
    else picture.set([(after.data[i] + 510) / 3, (after.data[i + 1] + 510) / 3, (after.data[i + 2] + 510) / 3, 255], i);
  }
  const regions = [], seen = new Uint8Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || seen[start]) continue;
    const box = { left: cols, top: rows, right: 0, bottom: 0, pixels: 0 }, todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const cell = todo.pop(), cx = cell % cols, cy = Math.floor(cell / cols);
      box.left = Math.min(box.left, cx); box.right = Math.max(box.right, cx); box.top = Math.min(box.top, cy); box.bottom = Math.max(box.bottom, cy); box.pixels += cells[cell];
      for (let ny = cy - 1; ny <= cy + 1; ny++) for (let nx = cx - 1; nx <= cx + 1; nx++) {
        const next = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && cells[next] && !seen[next]) { seen[next] = 1; todo.push(next); }
      }
    }
    regions.push({ x: box.left * CELL, y: box.top * CELL, width: Math.min(width, (box.right + 1) * CELL) - box.left * CELL, height: Math.min(height, (box.bottom + 1) * CELL) - box.top * CELL, pixels: box.pixels });
  }
  return { changed, total: width * height, regions, picture: { width, height, data: picture } };
}

const flat = element => ({ x: element.rect.x, y: element.rect.y, width: element.rect.width, height: element.rect.height, ...element.style });
/** What differs between two layouts, element by element. Elements are matched by key. Elements whose style changed come first: they are the likely cause of the moves after them. */
export function diffLayout(before, after) {
  const old = new Map(before.elements.map(e => [e.key, e])), now = new Map(after.elements.map(e => [e.key, e]));
  const changed = [];
  for (const [key, element] of now) {
    if (!old.has(key)) continue;
    const was = flat(old.get(key)), is = flat(element);
    const fields = Object.keys(is).filter(name => typeof is[name] === 'number' ? !near(is[name], was[name]) : is[name] !== was[name]).map(name => ({ name, before: was[name], after: is[name] }));
    if (fields.length) changed.push({ key, fields, rect: element.rect, was: old.get(key).rect });
  }
  const restyled = c => c.fields.some(f => !['x', 'y', 'width', 'height'].includes(f.name));
  changed.sort((a, b) => restyled(b) - restyled(a));
  return { added: after.elements.filter(e => !old.has(e.key)), removed: before.elements.filter(e => !now.has(e.key)), changed };
}

const overlap = (a, b, pad = 0) => a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height + pad && b.y < a.y + a.height + pad;
/** Each changed-pixel region with the smallest element it lies in, and whether an element that changed, came or went touches it. A region that none touches is one the layout diff does not explain. */
export function explainRegions(regions, layoutDiff, after, scale) {
  const touched = [...layoutDiff.changed.flatMap(c => [c.rect, c.was]), ...layoutDiff.added.map(e => e.rect), ...layoutDiff.removed.map(e => e.rect)];
  return regions.map(region => {
    const box = { x: region.x / scale, y: region.y / scale, width: region.width / scale, height: region.height / scale };
    const inside = after.elements.filter(e => e.rect.x <= box.x + 0.01 && e.rect.y <= box.y + 0.01 && e.rect.x + e.rect.width >= box.x + box.width - 0.01 && e.rect.y + e.rect.height >= box.y + box.height - 0.01);
    const smallest = inside.sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
    return { ...box, pixels: region.pixels, within: smallest?.key ?? 'the window', explained: touched.some(rect => overlap(rect, box, 1)) };
  });
}

const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
const ROOT_PX = 16;
const rgba = color => { const m = color.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/); return m ? [m[1], m[2], m[3], (+(m[4] ?? 1)).toFixed(2)].join(' ') : color; };
const hex = color => { const n = color.slice(1).match(/../g).map(pair => parseInt(pair, 16)); return [n[0], n[1], n[2], ((n[3] ?? 255) / 255).toFixed(2)].join(' '); };

/** The sizes and colours tokens.css allows, read from its text. */
export function readTokens(css) {
  const all = (pattern, pick = m => +m[1]) => [...css.matchAll(pattern)].map(pick);
  return {
    space: new Set([0, ...all(/--space-\d+: ([\d.]+)px/g)]),
    radius: new Set([0, ...all(/--radius-[a-z]+: ([\d.]+)px/g)]),
    fontSize: new Set([...all(/font-size: ([\d.]+)px/g), ...all(/--text-[a-z-]+: ([\d.]+)rem/g, m => m[1] * ROOT_PX)]),
    color: new Set(all(/: (#[0-9a-f]{6}(?:[0-9a-f]{2})?);/g, m => hex(m[1]))),
    size: new Map(all(/--size-([a-z-]+): ([\d.]+)px/g, m => [m[1], +m[2]])),
    breakpoint: new Set(all(/--breakpoint-[a-z-]+: ([\d.]+)px/g)),
  };
}

/** The marks a person sees: a run of text, an icon, a box with a fill, a border or a shadow. Alignment is judged between marks, not between the boxes that only hold them.
 *  A mark's holder is the nearest painted box around it: a button's icon is held by the button. */
function marks(layout) {
  const painted = new Set(layout.elements.filter(e => e.paints).map(e => e.key));
  const holder = key => { do key = key.slice(0, Math.max(0, key.lastIndexOf(' > '))); while (key && !painted.has(key)); return key; };
  return layout.elements.flatMap(e => [
    ...(e.textRect ? [{ key: e.key, label: e.key + ' (text)', text: true, depth: e.depth, holder: painted.has(e.key) ? e.key : holder(e.key), fontSize: e.style.fontSize, ...e.textRect }] : []),
    ...(e.kind === 'icon' || e.paints ? [{ key: e.key, label: e.key, text: false, depth: e.depth, holder: holder(e.key), ...e.rect }] : []),
  ]);
}
const related = (a, b) => a.key === b.key || a.key.startsWith(b.key + ' > ') || b.key.startsWith(a.key + ' > ');
const shared = (a, b) => { const x = a.key.split(' > '), y = b.key.split(' > '); let n = 0; while (n < x.length && x[n] === y[n]) n++; return n; };

/**
 * The layout's findings, each { check, key, message, id }. Two captures share a finding when its id is in both; a grid finding keeps its id when the element moves.
 *   grid     an icon or a painted box whose edge is off the half-pixel grid, so it draws blurred
 *   column   two marks, one above the other, whose left or right edges are 2px or less apart but not equal
 *   row      two marks side by side in one painted box whose centres are 0.5px to 3px apart
 *   sibling  children of one parent with the same tag and class that differ in padding, type or radius, or whose gaps differ
 *   token    a padding, gap, radius, font size or colour that tokens.css does not hold. Margins are not checked: an `auto` margin computes to any length.
 *            A layout with a `page` (the mobile app's page) is also checked against the inset, size and breakpoint tokens: a padding may be its side's
 *            safe-area inset, alone or added to a space token; font sizes are scaled by the page's root size; a control on a touch screen is at
 *            least size-target on each side; an icon is a size-icon token; a width in a media query is a breakpoint token
 *   motion   an element whose animation loops without end, so it never holds still
 */
export function audit(layout, tokens) {
  const findings = [], add = (check, key, message, id = message) => findings.push({ check, key, message, id: check + '\n' + key + '\n' + id });
  const seen = marks(layout);

  for (const e of layout.elements) if (e.loops) add('motion', e.key, 'an animation loops without end, so it never holds still');

  for (const mark of seen) {
    if (mark.text) continue;
    const off = ['x', 'y', 'width', 'height'].filter(name => !near(mark[name] * 2, Math.round(mark[name] * 2)));
    if (off.length) add('grid', mark.label, off.map(name => name + ' ' + +mark[name].toFixed(3) + 'px').join(', ') + ' is off the half-pixel grid', off.join());
  }

  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
    const a = seen[i], b = seen[j];
    if (related(a, b)) continue;
    const stacked = a.y + a.height <= b.y + 0.01 || b.y + b.height <= a.y + 0.01, beside = a.x + a.width <= b.x + 0.01 || b.x + b.width <= a.x + 0.01;
    if (stacked && !beside) {
      const edges = [['left', a.x - b.x], ...(a.text || b.text ? [] : [['right', a.x + a.width - b.x - b.width]])];
      for (const [edge, gap] of edges) if (Math.abs(gap) >= 0.01 && Math.abs(gap) <= 2) add('column', a.label, edge + ' edge is ' + px(Math.abs(gap)) + ' ' + (gap < 0 ? 'left' : 'right') + ' of ' + b.label);
    }
    if (beside && !stacked && a.holder === b.holder && shared(a, b) >= Math.min(a.depth, b.depth) - 2 && !(a.text && b.text && a.fontSize !== b.fontSize)) {
      const gap = a.y + a.height / 2 - b.y - b.height / 2;
      if (Math.abs(gap) >= 0.5 && Math.abs(gap) <= 3) add('row', a.label, 'centre is ' + px(Math.abs(gap)) + ' ' + (gap < 0 ? 'above' : 'below') + ' the centre of ' + b.label);
    }
  }

  const families = new Map();
  for (const e of layout.elements) { const id = e.parent + ' > ' + e.base; families.set(id, [...(families.get(id) ?? []), e]); }
  for (const [id, family] of families) {
    if (family.length < 2) continue;
    for (const name of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontSize', 'fontWeight', 'lineHeight', 'borderRadius']) {
      const values = [...new Set(family.map(e => e.style[name]))];
      if (values.length > 1) add('sibling', id, name + ' differs between siblings: ' + values.join(', '));
    }
    const down = [...family].sort((a, b) => a.rect.y - b.rect.y), across = [...family].sort((a, b) => a.rect.x - b.rect.x);
    const gaps = [down.slice(1).map((e, n) => e.rect.y - down[n].rect.y - down[n].rect.height), across.slice(1).map((e, n) => e.rect.x - across[n].rect.x - across[n].rect.width)]
      .find(list => list.every(gap => gap > -0.01));
    if (gaps && gaps.length > 1 && Math.max(...gaps) - Math.min(...gaps) >= 0.01) add('sibling', id, 'gaps between siblings differ: ' + gaps.map(px).join(', '));
  }

  const page = layout.page, rem = page ? page.rootFontSize / ROOT_PX : 1;
  const spaceOrInset = (value, side) => tokens.space.has(value) || (page && [...tokens.space].some(space => near(space + page.insets[side.toLowerCase()], value)));
  const inScale = size => page ? [...tokens.fontSize].some(step => near(step * rem, size)) : tokens.fontSize.has(size);
  const target = tokens.size.get('target'), iconSizes = [...tokens.size].filter(([name]) => name === 'icon' || name.startsWith('icon-')).map(([, size]) => size);
  for (const query of page?.widthQueries ?? []) {
    const edge = query.edge === 'at' ? query.px : query.px + 1;
    if (!tokens.breakpoint.has(edge)) add('token', query.sheet, 'media query ' + query.query + ' changes the layout at ' + px(edge) + ', which is not a breakpoint token');
  }
  for (const e of layout.elements) {
    const s = e.style;
    const padding = SIDES.map(side => s['padding' + side]), gaps = [...new Set([s.rowGap, s.columnGap])];
    if (page) {
      if (padding.some((value, n) => !spaceOrInset(value, SIDES[n]))) add('token', e.key, 'padding ' + padding.map(px).join(' ') + ' has a value that is not a space token, its side\'s safe-area inset, or the two added');
      if (page.touch && e.control && target !== undefined && (e.rect.width < target - 0.01 || e.rect.height < target - 0.01))
        add('token', e.key, 'touch target ' + px(e.rect.width) + ' x ' + px(e.rect.height) + ' is under size-target (' + px(target) + ')', 'touch target');
      const drawn = e.size ?? e.rect;
      if (e.kind === 'icon' && ![drawn.width, drawn.height].every(side => iconSizes.some(size => near(size, side))))
        add('token', e.key, 'icon ' + px(drawn.width) + ' x ' + px(drawn.height) + ' is not a size-icon token', 'icon size');
    } else if (padding.some(value => !tokens.space.has(value))) add('token', e.key, 'padding ' + padding.map(px).join(' ') + ' has a value that is not a space token');
    if (gaps.some(value => !tokens.space.has(value))) add('token', e.key, 'gap ' + gaps.map(px).join(' ') + ' has a value that is not a space token');
    if (e.paints && !/%/.test(s.borderRadius)) for (const radius of new Set(s.borderRadius.split(' ').map(parseFloat))) {
      if (!tokens.radius.has(radius) && radius < Math.min(e.rect.width, e.rect.height) / 2) add('token', e.key, 'border-radius ' + px(radius) + ' is not a radius token');
    }
    if (e.textRect && !inScale(s.fontSize)) add('token', e.key, 'font-size ' + px(s.fontSize) + ' is not in the type scale' + (rem === 1 ? '' : ' at the root size ' + px(page.rootFontSize)));
    for (const [name, show] of [['color', e.textRect], ['backgroundColor', true], ['borderColor', s.borderWidth > 0]]) {
      const color = rgba(s[name]);
      if (show && !color.endsWith(' 0.00') && !tokens.color.has(color)) add('token', e.key, name + ' ' + s[name] + ' is not a colour token');
    }
  }
  return findings;
}

export function touchedGrid(findings, layoutDiff) {
  const changed = new Set(layoutDiff.changed.map(c => c.key));
  return findings.filter(f => f.check === 'grid' && changed.has(f.key));
}

export function compareLayouts(layouts) {
  const maps = layouts.map(layout => new Map(layout.elements.map(e => [e.key, e])));
  const differences = [];
  for (const [key, first] of maps[0]) {
    if (!maps.every(map => map.has(key))) continue;
    const all = maps.map(map => map.get(key));
    if (all.some(e => e.style.transform && e.style.transform !== 'none')) continue;
    for (const field of ['y', 'height']) {
      if (all.every(e => near(e.rect[field], first.rect[field]))) continue;
      differences.push({ key, field, values: Object.fromEntries(layouts.map((layout, n) => [layout.name, all[n].rect[field]])) });
    }
  }
  return differences;
}
