// session.mjs - one scripted run of the desktop app's page: real keys and clicks, the file read back
// from disk, and evidence (screenshots, a subtitled video) for a bug report.
//
//   import { openApp } from './session.mjs';
//   const app = await openApp({ folder, inbox: '- [ ] Buy milk\n', evidence: { dir, video: 'tick' } });
//   await app.say('Tick "Buy milk".');              // subtitle, then ORIENT_PAUSE before the cursor moves
//   await app.check('Buy milk').click();            // cursor glides, rests, clicks; a ring marks the click
//   await app.page.keyboard.press('Meta+n');        // the strip shows ⌘N, as a screencast tool would
//   await app.hold();                                // after the result settles, stepWaitMs
//   await app.close();                               // FINAL_HOLD if the result hold was shorter, then a 1x mp4
//
// PACE below is the only copy of the demo timings. The pr-ui-evidence skill states the rules.
// A video recording (evidence.video) uses them. Screenshots and every other run stay fast.
// Pass pace: 1.25 when a 1x watch cannot be followed, or 0.8 when the viewer is waiting.
// The mp4 is 1x: ffmpeg copies the frames with no speed change and no trim.
//
// Needs Playwright (its own package, or the one inside a global @playwright/cli) and, for video, ffmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { serve } from './harness.mjs';

const WIDTH = 880, HEIGHT = 620;   // the app window's default size (src-tauri/tauri.conf.json)
const STRIP = 150;                 // the evidence strip under the app

// Demo pace. Swap a number here and every recording follows. Units are ms except the *_S fields.
// ORIENT_PAUSE is 1 s (NN/g's limit for staying in a flow). KLM's mental step is 1.35 s, so 1 s does not dawdle.
// SUBTITLE_LEAD fits inside that pause: the two are not added.
// CURSOR_GLIDE stays under KLM pointing (1.1 s). CLICK_RING sits in NN/g's 100–500 ms band.
// TYPE_MS_MIN is the floor (never type faster). A burst past TYPE_BUDGET means the text is too long.
// READ_S_PER_WORD is BBC's 160–180 wpm (0.33–0.375 s/word).
// result hold = clamp(RESULT_HOLD_BASE_S + READ_S_PER_WORD * newWords, MIN, MAX), after the result's own motion ends.
// subtitle time = clamp(SUBTITLE_BASE_S + READ_S_PER_WORD * words, MIN, MAX). step wait = max(result hold, subtitle time).
// TOAST_APPEAR is how long a recording polls for a toast the step may still be adding. It lands about 50 ms after Enter,
// and the poll is not scaled: that delay is the app, not the viewer's pace. TOAST_POLL is the gap between reads.
export const PACE = Object.freeze({
  ORIENT_PAUSE: 1000,
  CHAIN_GAP: 400,
  SUBTITLE_LEAD: 400,
  CURSOR_GLIDE: 600,
  CURSOR_REST: 250,
  CLICK_RING: 400,
  TYPE_BUDGET: 3500,
  TYPE_MS_MIN: 80,
  TYPE_MS_MAX: 180,
  TYPE_JITTER: 0.25,
  AFTER_TYPING_PAUSE: 600,
  READ_S_PER_WORD: 0.35,
  RESULT_HOLD_BASE_S: 1.0,
  RESULT_HOLD_MIN_S: 1.5,
  RESULT_HOLD_MAX_S: 6.0,
  SUBTITLE_BASE_S: 0.8,
  SUBTITLE_MIN_S: 1.5,
  SUBTITLE_MAX_S: 7.0,
  SUBTITLE_LINES: 2,
  SUBTITLE_LINE_CHARS: 42,
  FINAL_HOLD: 3000,
  MAX_DEAD_AIR: 4000,
  DEMO_AIM_MIN_S: 20,
  DEMO_AIM_MAX_S: 40,
  DEMO_CAP_S: 90,
  MULTIPLIER: 1.0,
  TOAST_APPEAR: 300,
  TOAST_POLL: 20,
  KEYS_SHOW: 1500,
  KEYS_MAX_CHARS: 16,
});

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/** Words a person reads. A dot between clauses is not a word. */
export function wordCount(text) {
  return String(text ?? '').split(/\s+/).filter(word => /[0-9A-Za-z]/.test(word)).length;
}

/** Per-character delay before jitter: clamp(TYPE_BUDGET / length, TYPE_MS_MIN, TYPE_MS_MAX). */
export function typeMsPerChar(text) {
  const length = Math.max(1, [...String(text ?? '')].length);
  return clamp(PACE.TYPE_BUDGET / length, PACE.TYPE_MS_MIN, PACE.TYPE_MS_MAX);
}

/** One key's delay, ±TYPE_JITTER, never under TYPE_MS_MIN and never over TYPE_MS_MAX. */
export function typeDelayMs(text, random = Math.random, multiplier = PACE.MULTIPLIER) {
  const swung = typeMsPerChar(text) * multiplier * (1 + (random() * 2 - 1) * PACE.TYPE_JITTER);
  return clamp(swung, PACE.TYPE_MS_MIN, PACE.TYPE_MS_MAX);
}

/** True when even the 80 ms floor runs past the typing budget. Shorten the text. Do not type faster. */
export function typingOverBudget(text) {
  return [...String(text ?? '')].length * PACE.TYPE_MS_MIN > PACE.TYPE_BUDGET;
}

/** Hold after a visible result, in ms, from when that result has finished moving. */
export function resultHoldMs(newWords, multiplier = PACE.MULTIPLIER) {
  const seconds = clamp(
    PACE.RESULT_HOLD_BASE_S + PACE.READ_S_PER_WORD * newWords,
    PACE.RESULT_HOLD_MIN_S,
    PACE.RESULT_HOLD_MAX_S,
  );
  return seconds * 1000 * multiplier;
}

/** How long the subtitle itself must stay readable, in ms. */
export function subtitleTimeMs(text, multiplier = PACE.MULTIPLIER) {
  const seconds = clamp(
    PACE.SUBTITLE_BASE_S + PACE.READ_S_PER_WORD * wordCount(text),
    PACE.SUBTITLE_MIN_S,
    PACE.SUBTITLE_MAX_S,
  );
  return seconds * 1000 * multiplier;
}

/** The wait after a step: whichever of the result hold and the subtitle time is longer. */
export function stepWaitMs(subtitle, newWords = wordCount(subtitle), multiplier = PACE.MULTIPLIER) {
  return Math.max(resultHoldMs(newWords, multiplier), subtitleTimeMs(subtitle, multiplier));
}

/** The toast message a step may still be painting. Polls until `read` returns text, or TOAST_APPEAR has passed.
    Returns as soon as the message is there, so a toast already up costs nothing and a step with none stops at the cap.
    `read` returns the message only: the button (Show, Undo) is not part of the hold. A run with no video never calls this. */
export async function waitForToastText(read, {
  limitMs = PACE.TOAST_APPEAR,
  pollMs = PACE.TOAST_POLL,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now,
} = {}) {
  const start = now();
  for (;;) {
    const text = String(await read() ?? '').replace(/\s+/g, ' ').trim();
    if (text) return text;
    const elapsed = now() - start;
    if (elapsed >= limitMs) return '';
    await sleep(Math.min(pollMs, limitMs - elapsed));
  }
}

/** A still gap. Never longer than MAX_DEAD_AIR (scaled). The subtitle lead is inside the orient pause, not added to it. */
export function idleMs(ms, multiplier = PACE.MULTIPLIER) {
  return Math.min(ms * multiplier, PACE.MAX_DEAD_AIR * multiplier);
}

/** Pause after the subtitle appears, before the cursor moves. */
export function leadInMs(multiplier = PACE.MULTIPLIER) {
  return idleMs(Math.max(PACE.ORIENT_PAUSE, PACE.SUBTITLE_LEAD), multiplier);
}

/** Extra still time at the end so the final state lasts FINAL_HOLD, without stacking it on a longer result hold. */
export function finalPadMs(heldMs, multiplier = PACE.MULTIPLIER) {
  return Math.min(Math.max(0, PACE.FINAL_HOLD * multiplier - heldMs), PACE.MAX_DEAD_AIR * multiplier);
}

const KEY_GLYPHS = Object.freeze({
  Meta: '⌘', ControlOrMeta: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧',
  Enter: '↩', Escape: '⎋', Backspace: '⌫', Delete: '⌦', Tab: '⇥', Space: '␣', ' ': '␣',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Home: '↖', End: '↘', PageUp: '⇞', PageDown: '⇟',
});

/** How the strip shows a Playwright key press: 'Meta+Shift+z' is ⌘⇧Z, 'Enter' is ↩, a lone 'a' stays a. */
export function keyLabel(key) {
  const parts = String(key ?? '').split(/\+(?=.)/);
  const glyph = part => KEY_GLYPHS[part] ?? part;
  const last = parts.at(-1);
  const shown = parts.length > 1 && [...last].length === 1 ? last.toUpperCase() : glyph(last);
  return parts.slice(0, -1).map(glyph).join('') + shown;
}

/** More than two lines, or a line over 42 characters (Netflix / BBC). */
export function subtitleOverflow(text) {
  const lines = String(text ?? '').split('\n');
  return lines.length > PACE.SUBTITLE_LINES || lines.some(line => [...line].length > PACE.SUBTITLE_LINE_CHARS);
}

/** ffmpeg arguments that keep the recording at 1x. No speed filter, no start cut, no duration cut. */
export function videoEncodeArgs(input, output) {
  return ['-y', '-loglevel', 'error', '-i', input, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output];
}

/** How long the app leaves a toast up (toast() in packages/design-system/components/bundle.js). A recording pauses this timer. */
export const TOAST_LIFE_MS = 5000;

/** A setTimeout that drops the toast's own timer while `hold` is true. Every other timer runs, including the
    shorter one that closes the toast when its button is clicked. The result hold is not shortened. */
export function holdToastTimer(setTimeout, hold) {
  return (fn, ms, ...args) => (ms === TOAST_LIFE_MS && hold() ? 0 : setTimeout(fn, ms, ...args));
}

function playwright() {
  const roots = [import.meta.url];
  try { roots.push(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), '@playwright/cli/node_modules/')); } catch { /* no npm: the local package is the only place to look */ }
  for (const root of roots) { try { return createRequire(root)('playwright'); } catch { /* try the next place */ } }
  throw new Error('Playwright not found. Install it: npm install -g @playwright/cli && playwright-cli install');
}

const warn = message => console.warn('session.mjs: ' + message);

// The strip holds the subtitle and Inbox.md as it is on disk, so one frame shows the screen and the file together.
// The cursor and ring are drawn only for a recording. Playwright's own pointer is invisible on video.
const STRIP_CSS = `.app{height:${HEIGHT}px!important}.app__toasts{bottom:${STRIP + 20}px!important}
#qa{position:fixed;inset:auto 0 0 0;height:${STRIP}px;display:grid;grid-template-columns:1fr auto 300px;z-index:99;background:#111;color:#fff;border-top:2px solid #f5c400}
#qa-say{padding:12px 16px;align-self:center;font:600 17px/1.35 -apple-system,sans-serif;max-width:42ch}
#qa-keys{align-self:center;margin-right:12px;padding:6px 12px;border:1px solid #555;border-radius:8px;background:#222;white-space:pre;font:600 22px/1.2 -apple-system,sans-serif}
#qa-keys:empty{display:none}
#qa-file{grid-column:3;padding:8px 12px;overflow:hidden;white-space:pre;background:#000;color:#9f9;font:12px/1.4 ui-monospace,Menlo,monospace}
#qa-file b{color:#f5c400;font-weight:400}
#qa-cursor{position:fixed;z-index:100;width:20px;height:20px;pointer-events:none;background:#111;filter:drop-shadow(0 0 1px #fff);
clip-path:polygon(0 0, 0 16px, 4px 12px, 8px 20px, 11px 18px, 7px 11px, 14px 11px);left:28px;top:28px}
#qa-click{position:fixed;z-index:100;width:36px;height:36px;margin:-18px 0 0 -18px;border:3px solid #f5c400;border-radius:50%;pointer-events:none;opacity:0;left:28px;top:28px}`;

/** Opens the page on `folder`. `inbox` is written to Inbox.md first: a string, null for no file, undefined to leave the folder as it is.
    `evidence.dir` turns on the strip and `shot()`; `evidence.video` also records <dir>/<video>.mp4 and applies PACE.
    `pace` scales a recording (default PACE.MULTIPLIER). `chosen: false` starts with no folder picked. */
export async function openApp({ folder, inbox, evidence, chosen = true, width = WIDTH, height = HEIGHT, pace = PACE.MULTIPLIER }) {
  const file = join(folder, 'Inbox.md');
  mkdirSync(folder, { recursive: true });
  if (inbox === null) rmSync(file, { force: true });
  else if (inbox !== undefined) writeFileSync(file, inbox);
  if (evidence) mkdirSync(evidence.dir, { recursive: true });

  const recording = Boolean(evidence?.video);
  if (recording && !(pace > 0)) throw new Error('pace must be a positive multiplier');
  const speed = recording ? pace : PACE.MULTIPLIER;

  const harness = await serve(folder, { chosen });
  const { chromium } = playwright();
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const size = { width, height: height + (evidence ? STRIP : 0) };
  const raw = evidence?.video && join(evidence.dir, 'raw-' + evidence.video);
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: raw ? 1 : 2, ...(raw && { recordVideo: { dir: raw, size } }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(harness.url);
  await page.waitForSelector('[data-list] > *');
  // The 5 s life starts when the toast appears, which is before the hold. Pausing it for the whole recording
  // leaves Show clickable through that hold and the paced click that follows. A run with no video does not pause it.
  if (recording) {
    await page.evaluate(life => {
      const real = window.setTimeout.bind(window);
      window.setTimeout = (fn, ms, ...args) => (ms === life ? 0 : real(fn, ms, ...args));
    }, TOAST_LIFE_MS);
  }
  const onDisk = () => existsSync(file) ? readFileSync(file, 'utf8') : null;

  let subtitle = '';
  let oriented = false;
  let acted = false;
  let actionsSinceSay = 0;
  let justTyped = false;
  let forcedWords = null;
  let lastHoldMs = 0;
  const recordedAt = Date.now();

  const paint = async (text) => {
    if (!evidence) return;
    const disk = onDisk();
    await page.evaluate(([said, shown]) => {
      const say = document.getElementById('qa-say');
      const panel = document.getElementById('qa-file');
      if (say) say.textContent = said;
      if (panel) panel.innerHTML = '<b>Inbox.md on disk</b>\n' + String(shown).replace(/[&<]/g, c => '&#' + c.charCodeAt(0) + ';');
    }, [text ?? '', disk ?? '(no Inbox.md)']);
  };

  // Finite motions only. A looping effect must not hold the recording open. Capped so a stuck effect cannot sit past MAX_DEAD_AIR.
  const settle = async () => {
    await page.evaluate(cap => {
      const pending = document.getAnimations().filter(item => {
        const times = item.effect && item.effect.getComputedTiming ? item.effect.getComputedTiming().iterations : 1;
        return item.playState === 'running' && times !== Infinity;
      });
      const done = Promise.all(pending.map(item => item.finished.catch(() => {})));
      const limit = new Promise(resolve => setTimeout(resolve, cap));
      return Promise.race([done, limit]);
    }, idleMs(PACE.MAX_DEAD_AIR, speed));
  };

  // The message span only. innerText of the whole toast includes the button (Show, Undo), which is not a word of the result.
  const readToastMessage = () => page.$$eval('[data-toasts] .pt-toast > span', els => els.map(el => el.innerText).join(' '));

  const finishStep = async () => {
    if (!recording || !acted) { forcedWords = null; return; }
    acted = false;
    await settle();
    await paint(subtitle);
    let toast = '';
    // Any recorded action can raise a toast, and the element arrives after the key returns. Poll before choosing the hold.
    // A caller who passed the result text already named the words, so that step does not poll.
    if (forcedWords == null) {
      try {
        toast = await waitForToastText(readToastMessage, { sleep: ms => page.waitForTimeout(ms) });
      } catch { /* the page has no toast list */ }
      if (toast) await settle(); // the entrance starts when the toast is added, after the action's own motion
    }
    const words = forcedWords ?? wordCount(toast || subtitle);
    forcedWords = null;
    const wait = stepWaitMs(subtitle, words, speed);
    await page.waitForTimeout(wait);
    lastHoldMs = wait;
  };

  const beforeGesture = async () => {
    if (justTyped) {
      justTyped = false;
      await page.waitForTimeout(idleMs(PACE.AFTER_TYPING_PAUSE, speed));
      return;
    }
    if (actionsSinceSay === 0) {
      if (!oriented) await page.waitForTimeout(idleMs(PACE.ORIENT_PAUSE, speed));
      oriented = false;
      return;
    }
    await page.waitForTimeout(idleMs(PACE.CHAIN_GAP, speed));
  };

  const glide = async (x, y) => {
    const ms = PACE.CURSOR_GLIDE * speed;
    await page.evaluate(([x, y, ms]) => new Promise(resolve => {
      const cursor = document.getElementById('qa-cursor');
      if (!cursor) { resolve(); return; }
      const x0 = parseFloat(cursor.style.left) || 28;
      const y0 = parseFloat(cursor.style.top) || 28;
      const done = () => { cursor.style.left = x + 'px'; cursor.style.top = y + 'px'; resolve(); };
      if (ms <= 0) { done(); return; }
      const t0 = performance.now();
      const stop = setTimeout(done, ms + 50);
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        cursor.style.left = (x0 + (x - x0) * t) + 'px';
        cursor.style.top = (y0 + (y - y0) * t) + 'px';
        if (t < 1) requestAnimationFrame(frame);
        else { clearTimeout(stop); done(); }
      };
      requestAnimationFrame(frame);
    }), [x, y, ms]);
    await page.mouse.move(x, y);
  };

  const flash = async (x, y) => {
    await page.evaluate(([x, y, ms]) => {
      const ring = document.getElementById('qa-click');
      if (!ring) return;
      ring.style.left = x + 'px';
      ring.style.top = y + 'px';
      ring.animate(
        [{ opacity: 0.95, transform: 'scale(0.3)' }, { opacity: 0, transform: 'scale(1.5)' }],
        { duration: ms, easing: 'ease-out' },
      );
    }, [x, y, PACE.CLICK_RING * speed]);
  };

  const pointOf = async (loc) => {
    const box = await loc.boundingBox();
    if (!box || box.width === 0 || box.height === 0) return null;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  const showKeys = (label, typed) => page.evaluate(
    ([label, typed, ms]) => window.qaShowKeys?.(label, typed, ms),
    [label, typed, PACE.KEYS_SHOW * speed],
  );

  const markActed = () => { acted = true; actionsSinceSay += 1; };

  const gesture = async (loc, act) => {
    await beforeGesture();
    const point = await pointOf(loc);
    if (point) {
      await glide(point.x, point.y);
      await page.waitForTimeout(idleMs(PACE.CURSOR_REST, speed));
    }
    await act();
    if (point) await flash(point.x, point.y);
    markActed();
  };

  const rawType = page.keyboard.type.bind(page.keyboard);
  const humanType = async (text) => {
    const value = String(text ?? '');
    const chars = [...value];
    if (typingOverBudget(value)) warn(`typing ${chars.length} characters at ${PACE.TYPE_MS_MIN} ms each passes ${PACE.TYPE_BUDGET} ms; shorten the text`);
    for (let i = 0; i < chars.length; i++) {
      await rawType(chars[i]);
      await showKeys(chars[i], true);
      if (i < chars.length - 1) await page.waitForTimeout(typeDelayMs(value, Math.random, speed));
    }
    justTyped = chars.length > 0;
  };

  if (evidence) {
    await page.addStyleTag({ content: STRIP_CSS });
    await page.evaluate(([drawCursor, maxChars]) => {
      const strip = document.createElement('div');
      strip.id = 'qa';
      strip.innerHTML = '<div id="qa-say"></div><div id="qa-keys"></div><div id="qa-file"></div>';
      document.body.append(strip);
      if (!drawCursor) return;
      const keys = document.getElementById('qa-keys');
      let hide = 0;
      window.qaShowKeys = (label, typed, ms) => {
        const before = typed && keys.dataset.typed ? keys.textContent : '';
        const secret = typed && document.activeElement?.type === 'password';
        keys.textContent = [...(before + (secret ? '•' : label))].slice(-maxChars).join('');
        keys.dataset.typed = typed ? '1' : '';
        clearTimeout(hide);
        hide = setTimeout(() => { keys.textContent = ''; }, ms);
      };
      const cursor = document.createElement('div');
      cursor.id = 'qa-cursor';
      const ring = document.createElement('div');
      ring.id = 'qa-click';
      document.body.append(cursor, ring);
    }, [recording, PACE.KEYS_MAX_CHARS]);
  }

  if (recording) {
    const paced = new WeakSet();
    const paceLocator = (loc) => {
      if (paced.has(loc)) return loc;
      paced.add(loc);
      for (const name of ['locator', 'first', 'last', 'nth', 'filter', 'and', 'or']) {
        const raw = loc[name].bind(loc);
        loc[name] = (...args) => paceLocator(raw(...args));
      }
      const rawClick = loc.click.bind(loc);
      const rawDbl = loc.dblclick.bind(loc);
      const rawPress = loc.press.bind(loc);
      loc.click = (options) => gesture(loc, () => rawClick(options));
      loc.dblclick = (options) => gesture(loc, () => rawDbl(options));
      loc.press = (key, options) => gesture(loc, async () => { await showKeys(keyLabel(key), false); return rawPress(key, options); });
      loc.fill = async (text) => { await gesture(loc, () => rawClick({ clickCount: 3 })); await humanType(text); };
      loc.pressSequentially = async (text) => { await gesture(loc, () => rawClick()); await humanType(text); };
      return loc;
    };
    for (const name of ['locator', 'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByAltText', 'getByTitle', 'getByTestId']) {
      if (typeof page[name] !== 'function') continue;
      const raw = page[name].bind(page);
      page[name] = (...args) => paceLocator(raw(...args));
    }
    const rawPress = page.keyboard.press.bind(page.keyboard);
    page.keyboard.type = async (text) => {
      await beforeGesture();
      await humanType(text);
      markActed();
    };
    page.keyboard.press = async (key, options) => {
      await beforeGesture();
      await showKeys(keyLabel(key), false);
      markActed();
      return rawPress(key, options);
    };
    const rawMouseClick = page.mouse.click.bind(page.mouse);
    page.mouse.click = async (x, y, options) => {
      await beforeGesture();
      await glide(x, y);
      await page.waitForTimeout(idleMs(PACE.CURSOR_REST, speed));
      const result = await rawMouseClick(x, y, options);
      await flash(x, y);
      markActed();
      return result;
    };
    page.click = (selector, options) => page.locator(selector).click(options);
  }

  return {
    page, file,
    /** A task row's checkbox, by a piece of its title. */
    check: title => page.locator('li[data-row]', { hasText: title }).locator('.pt-check').first(),
    /** What the app does when its window regains focus: reread the file. */
    refocus: async () => {
      if (recording) await beforeGesture();
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.waitForTimeout(300);
      if (recording) markActed();
    },
    /** Shows the subtitle for the next action, then waits so it is on screen before the cursor moves.
        On a recording, the previous step's result hold finishes first. Without a video, `ms` is an optional pause and the default is none. */
    async say(text, ms) {
      if (!evidence) return;
      if (!recording) {
        await paint(text);
        if (ms) await page.waitForTimeout(ms);
        return;
      }
      await finishStep();
      if (subtitleOverflow(text)) warn(`subtitle is over ${PACE.SUBTITLE_LINES} lines or ${PACE.SUBTITLE_LINE_CHARS} characters; shorten it`);
      subtitle = String(text ?? '');
      await paint(subtitle);
      actionsSinceSay = 0;
      justTyped = false;
      oriented = true;
      const lead = leadInMs(speed);
      const asked = ms == null ? lead : Math.max(ms, lead);
      await page.waitForTimeout(Math.min(asked, idleMs(PACE.MAX_DEAD_AIR, speed)));
    },
    /** After the result has settled, hold for its new words (the toast message, or `resultText` when given).
        On a recording, a toast that is not up yet is polled for up to TOAST_APPEAR before the words are chosen. */
    async hold(resultText) {
      if (!recording) return;
      if (arguments.length > 0) forcedWords = wordCount(resultText);
      await finishStep();
    },
    /** Clicks `target` and types `text` one character at a time while recording. Otherwise fills at once. */
    async type(target, text) {
      const loc = typeof target === 'string' ? page.locator(target) : target;
      await loc.fill(text);
    },
    /** What is on screen and what is on disk. Compare the two after every step: a row on screen does not show what was written. */
    state: async () => ({
      rows: await page.$$eval('[data-list] li[data-row] .pt-task__title', els => els.map(e => e.textContent)),
      count: await page.$eval('[data-badge="inbox"]', e => e.textContent),
      dock: harness.dock(),
      toasts: await page.$$eval('[data-toasts] .pt-toast', els => els.map(e => e.innerText.replace(/\n/g, ' | '))),
      notice: await page.$eval('[data-list]', e => e.querySelector('.pt-empty')?.innerText.replace(/\n/g, ' | ') ?? null),
      file: onDisk(),
      errors,
    }),
    async shot(name) {
      if (!evidence) throw new Error('shot() needs evidence.dir');
      const path = join(evidence.dir, name + '.png');
      await page.screenshot({ path });
      return path;
    },
    /** Stops everything. A video is held on its final state, then written as a 1x mp4. */
    async close() {
      if (recording) {
        await finishStep();
        const extra = finalPadMs(lastHoldMs, speed);
        if (extra > 0) await page.waitForTimeout(extra);
        const seconds = (Date.now() - recordedAt) / 1000;
        if (seconds > PACE.DEMO_CAP_S) warn(`demo is ${seconds.toFixed(0)} s, past the ${PACE.DEMO_CAP_S} s cap; split it`);
        else if (seconds > PACE.DEMO_AIM_MAX_S) warn(`demo is ${seconds.toFixed(0)} s; aim for ${PACE.DEMO_AIM_MIN_S}–${PACE.DEMO_AIM_MAX_S} s per demo`);
      }
      await context.close();
      await browser.close();
      await harness.close();
      if (!raw) return null;
      const out = join(evidence.dir, evidence.video + '.mp4');
      const input = join(raw, readdirSync(raw)[0]);
      execFileSync('ffmpeg', videoEncodeArgs(input, out));
      rmSync(raw, { recursive: true });
      return out;
    },
  };
}
