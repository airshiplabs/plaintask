// fit.mjs - what a page shows that does not fit: a sideways scroll, text cut off or drawn over other text, a field whose
// label or hint is wider than the field, and a control that takes a touch on less than a touch target. `fit` runs in the page, in
// Chrome or in a WKWebView: evaluate '(' + fit + ')(' + JSON.stringify(options) + ')'.

/** Runs in the page. `within` limits the check to one part of the page, such as the toasts; `target` is the least width
    and height in px of the area where a touch reaches a control, 0 to skip that check. Resolves with one line per fault. */
export function fit({ within = 'body', target = 0 } = {}) {
  const SLACK = 1;
  const round = n => Math.round(n * 10) / 10;
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const scope = within === 'body' ? [top, ...top.querySelectorAll('*')] : [...top.querySelectorAll(within + ', ' + within + ' *')];
  const shown = e => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[inert], .is-leaving, [aria-hidden="true"]') && e.getClientRects().length > 0;
  const named = e => {
    const label = e.getAttribute('aria-label') ?? (e.labels?.[0]?.innerText || e.innerText || e.placeholder || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return e.localName + (e.classList[0] ? '.' + e.classList[0] : '') + ' "' + label + '"';
  };
  const clips = (e, axis) => ['hidden', 'clip', 'auto', 'scroll'].includes(getComputedStyle(e)['overflow' + axis]);
  const scrolls = (e, axis) => ['auto', 'scroll'].includes(getComputedStyle(e)['overflow' + axis]);
  const lines = e => [...e.childNodes].filter(n => n.nodeType === Node.TEXT_NODE && n.data.trim()).flatMap(n => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
  });
  const faults = [];

  if (document.documentElement.scrollWidth > innerWidth) faults.push('the page scrolls sideways: ' + document.documentElement.scrollWidth + ' px of content in ' + innerWidth + ' px');
  if (document.documentElement.scrollHeight > innerHeight) faults.push('the page scrolls down, past its lists and dialogs: ' + document.documentElement.scrollHeight + ' px of content in ' + innerHeight + ' px');
  const seen = (e, r) => {
    let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
    for (let a = e.parentElement; a; a = a.parentElement) {
      const edge = a.getBoundingClientRect();
      if (clips(a, 'X')) [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      if (clips(a, 'Y')) [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
    }
    return { left, top, right, bottom };
  };

  const drawn = [];
  for (const e of scope) {
    if (!shown(e)) continue;
    if (clips(e, 'X') && e.scrollWidth > e.clientWidth + SLACK && !e.matches('input, select')) faults.push(named(e) + ' holds ' + e.scrollWidth + ' px across in ' + e.clientWidth + ' px');
    const control = e.closest('button, [role="checkbox"], a[href]');
    const box = control?.getBoundingClientRect();
    for (const r of lines(e)) {
      drawn.push({ e, r: seen(e, r) });
      if (r.left < -SLACK || r.right > innerWidth + SLACK) { faults.push(named(e) + ' text runs off the screen: ' + round(r.left) + ' to ' + round(r.right) + ' of ' + innerWidth); continue; }
      if (box && (r.left < box.left - SLACK || r.right > box.right + SLACK || r.top < box.top - SLACK || r.bottom > box.bottom + SLACK)) { faults.push(named(e) + ' text is larger than its control: ' + round(r.width) + ' x ' + round(r.height) + ' in ' + round(box.width) + ' x ' + round(box.height)); continue; }
      let scrollsDown = false;
      for (let a = e.parentElement; a; a = a.parentElement) {
        const edge = a.getBoundingClientRect();
        if (clips(a, 'X') && (r.left < edge.left - SLACK || r.right > edge.right + SLACK)) { faults.push(named(e) + ' text is cut by ' + named(a).split(' "')[0] + ' at its side'); break; }
        if (scrolls(a, 'Y')) scrollsDown = true;
        else if (!scrollsDown && clips(a, 'Y') && a !== document.body && (r.top < edge.top - SLACK || r.bottom > edge.bottom + SLACK)) { faults.push(named(e) + ' text is cut by ' + named(a).split(' "')[0] + ' at its top or bottom'); break; }
      }
      if (!scrollsDown && (r.top < -SLACK || r.bottom > innerHeight + SLACK)) faults.push(named(e) + ' text runs off the top or bottom of the screen');
    }
  }

  const layers = new Map();
  const layer = e => {
    if (!layers.has(e)) layers.set(e, ['fixed', 'sticky'].includes(getComputedStyle(e).position) ? e : e.parentElement ? layer(e.parentElement) : null);
    return layers.get(e);
  };
  for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++) {
    const a = drawn[i], b = drawn[j];
    if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e) || layer(a.e) !== layer(b.e)) continue;
    const across = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), down = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (across > SLACK && down > SLACK) faults.push(named(a.e) + ' text is drawn over ' + named(b.e) + ' text by ' + round(across) + ' x ' + round(down) + ' px');
  }

  const ruler = document.createElement('canvas').getContext('2d');
  for (const e of scope) {
    if (!shown(e) || !e.matches('input, select')) continue;
    const style = getComputedStyle(e);
    ruler.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const room = e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const across = text => ruler.measureText(text).width;
    const label = e.localName === 'select' ? [...e.options].map(o => o.label).reduce((widest, text) => (across(text) > across(widest) ? text : widest), '') : e.value || e.placeholder;
    const wide = across(label);
    if (e.type !== 'date' && wide > room + SLACK) faults.push(named(e) + (e.localName === 'input' && !e.value ? ' hints "' : ' shows "') + label + '", ' + round(wide) + ' px wide, in ' + round(room) + ' px');
    if (parseFloat(style.fontSize) * 1.15 > e.clientHeight + SLACK) faults.push(named(e) + ' is ' + e.clientHeight + ' px tall for ' + style.fontSize + ' text');
  }

  if (target) {
    const scrolled = [document.documentElement, ...scope].filter(e => e.scrollHeight > e.clientHeight).map(e => [e, e.scrollTop]);
    for (const e of scope) {
      if (!shown(e) || !e.matches('button, [role="checkbox"], a[href], input, select') || e.disabled) continue;
      e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hits = (px, py) => { const hit = document.elementFromPoint(px, py); return !!hit && (e.contains(hit) || hit.closest('label')?.control === e); };
      const reach = (dx, dy) => { let px = 0; while (px < target && hits(x + (px + 1) * dx, y + (px + 1) * dy)) px++; return px; };
      const across = hits(x, y) ? 1 + reach(-1, 0) + reach(1, 0) : 0, down = hits(x, y) ? 1 + reach(0, -1) + reach(0, 1) : 0;
      if (across < target - SLACK || down < target - SLACK) faults.push(named(e) + ' takes a touch on ' + across + ' x ' + down + ' px, under ' + target + ' x ' + target + ': it is drawn ' + round(r.width) + ' x ' + round(r.height));
    }
    for (const [e, at] of scrolled) e.scrollTop = at;
  }
  return [...new Set(faults)];
}
