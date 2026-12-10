// browser.mjs - one page in headless Chrome for a node:test test, driven over the DevTools protocol with
// Node's own WebSocket and fetch (no dependencies).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freezeNow, pageClockSource } from './clock.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WAIT = 15000;   // the bound on every wait below, in ms
// Chrome's first start on a fresh CI runner took 8 to 17 s (Dec 2026); later starts take under 1 s. Below the 60 s test timeout.
const CHROME_START_WAIT = 40000;
// Chrome on macOS copies its app bundle into a code_sign_clone folder at each start and a headless Chrome leaves the copy behind
const NO_APP_BUNDLE_COPY = '--disable-features=MacAppCodeSignClone';

const freePort = () => new Promise((res, rej) => {
  const s = createServer().once('error', rej).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
});

// the first output of a child that matches, or an error naming what never came
const output = (child, stream, re, what, wait = WAIT) => new Promise((res, rej) => {
  let seen = '';
  const timer = setTimeout(() => rej(new Error(what + ' did not start within ' + wait + ' ms: ' + seen.trim())), wait);
  child.once('exit', code => { clearTimeout(timer); rej(new Error(what + ' exited with ' + code + ': ' + seen.trim())); });
  child.once('error', e => { clearTimeout(timer); rej(e); });
  stream.on('data', d => { seen += d; const m = seen.match(re); if (m) { clearTimeout(timer); res(m); } });
});

// Runs in the page, which can decode a PNG (Node cannot): how many pixels of two same-size PNGs have a channel more than
// 64 of 255 apart. Two captures of an unchanged screen differ by a few levels where an image is resampled; a shape that moved differs by far more.
async function changedPixels(a, b) {
  const pixels = async png => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    return c.getImageData(0, 0, img.width, img.height).data;
  };
  const A = await pixels(a), B = await pixels(b);
  let n = 0;
  for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) > 64 || Math.abs(A[i + 1] - B[i + 1]) > 64 || Math.abs(A[i + 2] - B[i + 2]) > 64) n++;
  return n;
}

const killWithParent = (child, profile) => {
  if (!child.pid) return;
  const guard = spawn('/bin/sh', ['-c', 'read _; ps -ww -p "$1" -o command= | grep -qF -- "$2" && kill "$1"', 'guard', String(child.pid), '--user-data-dir=' + profile],
    { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
  guard.unref(); guard.stdin.unref();
  child.once('exit', () => guard.kill());
};

const stop = async child => {
  // Chrome's crash handler is detached, can outlive Chrome by a minute or two and keeps the far end of this pipe open: let go of it, or Node waits that long to exit
  child.stdout?.destroy(); child.stderr?.destroy();
  if (!child.pid || child.exitCode !== null || child.signalCode) return;   // never started, or already gone: no exit to wait for
  child.kill();
  await once(child, 'exit');
};

// One Chrome serves every test in a file: node:test runs each file in its own process, so this is one Chrome per file.
// A start takes about 1 s, but macOS checks Chrome's code signature as it loads, and starts that overlap wait their turn:
// with 6 to 8 starting at once, 1 in 15 waited 10 to 31 s (Dec 2026), and a whole pnpm test, which started one Chrome
// per test, saw a start pass 40 s. Each test still gets its own browser context, with storage no other test sees.
// Hover and pointer are bit fields (ui/base/pointer/pointer_device.h): hover is 1 for none and 2 for hover, pointer is
// 1 for none, 2 for coarse and 4 for fine. Emulation.setEmulatedMedia ignores both, and a later preference push puts
// the machine's pointer back over setTouchEmulationEnabled: a Mac's trackpad, so (hover: hover). The flag is part of
// that push, so a touch page stays a phone. The first page in a file chooses, and a file does not open both.
const PHONE_POINTER = 'primaryHoverType=1,availableHoverTypes=1,primaryPointerType=2,availablePointerTypes=2';
let chrome = null;   // a promise of { child, debugPort, quit }; null until a test asks, and again once Chrome has gone
async function launch(touch) {
  const prof = await mkdtemp(join(tmpdir(), 'pt-test-'));
  const child = spawn(CHROME, ['--headless=new', '--user-data-dir=' + prof, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--force-device-scale-factor=1', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', NO_APP_BUNDLE_COPY,
    ...(touch ? ['--blink-settings=' + PHONE_POINTER] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  killWithParent(child, prof);
  // the profile goes only after Chrome has exited
  const quit = async () => { await stop(child); await rm(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); };
  child.once('exit', () => { chrome = null; });   // a Chrome that crashed is started again for the next test
  try {
    const [, debugPort] = await output(child, child.stderr, /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//, 'Chrome', CHROME_START_WAIT);
    return { child, debugPort, quit };
  } catch (e) { await quit(); throw e; }
}
const sharedChrome = touch => (chrome ??= launch(touch).catch(e => { chrome = null; throw e; }));
after(async () => { if (chrome) await (await chrome.catch(() => null))?.quit(); });

/** A DevTools connection. send() answers with the call's result; every event goes to onEvent. */
async function connect(url, onEvent = () => {}) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no DevTools connection to Chrome')); });
  let id = 0;
  const calls = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method) onEvent(m);
    const call = calls.get(m.id);
    if (!call) return;   // an event, or the late answer to a call that already timed out
    calls.delete(m.id); clearTimeout(call.timer);
    if (m.error) call.rej(new Error(call.method + ': ' + m.error.message)); else call.res(m.result);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error(method + ' had no answer within ' + WAIT + ' ms')), WAIT);
    calls.set(++id, { res, rej, method, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { send, close: () => ws.close() };
}

/** Serves one folder of the repo (such as apps/desktop/dist) on a spare port and opens it
    in a width x height viewport. `before` is JavaScript that runs in the page ahead of the page's own scripts; `page` is the
    path and query to open, '' for the folder's index; `touch` makes the page a touch screen, with no hover,
    whatever pointer the machine reports.
    Everything started here is stopped and removed when the test ends, whatever its outcome; Chrome itself, when the file's tests end. */
export async function openSite(t, site, width, height, { before, page = '', touch = false, motion = 'no-preference' } = {}) {
  await access(CHROME).catch(() => { throw new Error('Chrome not found at "' + CHROME + '": set the CHROME environment variable to a Chrome or Chromium binary'); });
  const undo = [];   // newest first
  t.after(async () => { for (const step of undo) await step(); });

  const port = await freePort();
  const server = spawn(process.execPath, [join(root, 'scripts/serve.mjs'), site, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  undo.unshift(() => stop(server));
  await output(server, server.stdout, /http:\/\/127\.0\.0\.1:\d+\//, 'scripts/serve.mjs');

  const { child, debugPort } = await sharedChrome(touch);
  const { webSocketDebuggerUrl } = await (await fetch('http://127.0.0.1:' + debugPort + '/json/version')).json();
  const browser = await connect(webSocketDebuggerUrl);
  undo.unshift(() => browser.close());
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  // a Chrome that has gone took its contexts with it
  undo.unshift(() => child.exitCode === null && !child.signalCode ? browser.send('Target.disposeBrowserContext', { browserContextId }) : undefined);
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });

  let loaded;
  const ws = await connect('ws://127.0.0.1:' + debugPort + '/devtools/page/' + targetId, m => { if (m.method === 'Page.loadEventFired') loaded(); });
  undo.unshift(() => ws.close());
  const send = ws.send;

  /** the value of a JavaScript expression in the page (a promise is awaited) */
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('in the page: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };

  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  // the scenes rest under reduced motion: the machine's own setting must not decide the test
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
  // a headless page does not hold the keyboard, and a page without it gets no focus or blur events: tests of leaving a field need them
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.enable');
  // The page's Date is the test's frozen instant, installed before the app reads "today". Without this, a job that
  // crosses midnight builds a fixture for one day and opens the app on the next.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: pageClockSource(freezeNow()) });
  if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: before });
  const load = new Promise(res => { loaded = res; });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' + page });
  await load;
  // Loading pushes the machine's pointer again. A touch page says once more that it cannot hover.
  if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  return {
    evaluate,
    send,
    /** Polls an expression until ok(value) or the bound, and returns the last value either way,
        so a miss is reported by the test's own assertion and not by a timeout in here. */
    async poll(expression, ok = Boolean) {
      const end = performance.now() + WAIT;
      for (;;) {
        const v = await evaluate(expression);
        if (ok(v) || performance.now() > end) return v;
        await new Promise(r => setTimeout(r, 50));
      }
    },
    /** Resolves once the browser has reported the element outside the viewport. Intersection observers are all
        told in the same frame, so a page's own observers have heard about the scroll by then too. */
    leftView: selector => evaluate('new Promise(done => new IntersectionObserver((es, io) => { if (!es[0].isIntersecting) { io.disconnect(); done(true); } }).observe(document.querySelector(' + JSON.stringify(selector) + ')))'),
    /** Changes the viewport's size on the open page, as a rotation, a fold or a dragged window edge does. */
    resize: (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
    /** Sets the space the screen keeps free at each edge, in px: what a notch, a home indicator or the closed iPhone Duo's status strip takes. */
    insets: ({ top = 0, right = 0, bottom = 0, left = 0 }) => send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } }),
    /** the accessibility tree a screen reader reads, as Chrome builds it */
    axTree: () => send('Accessibility.getFullAXTree').then(r => r.nodes),
    /** a PNG (base64) of what the screen shows inside the element's box */
    async screenshot(selector) {
      const clip = await evaluate('(r => ({ x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 1 }))(document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect())');
      return (await send('Page.captureScreenshot', { format: 'png', clip })).data;
    },
    /** Real mouse input from the browser, as a person's mouse or trackpad sends it: hit-testing and pointer-events apply. */
    mouse: {
      wheel: (x, y, deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY }),
      async click(x, y) {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      },
    },
    touch: {
      start: (x, y) => send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
      move: (x, y) => send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
      end: () => send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
      async tap(x, y) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      },
    },
    /** the number of pixels that differ visibly between two screenshots of the same box */
    changedPixels: (a, b) => evaluate('(' + changedPixels + ')(' + JSON.stringify(a) + ', ' + JSON.stringify(b) + ')'),
  };
}
