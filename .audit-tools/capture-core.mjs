// Capture actual checked-out source; keep this runner and every artifact outside product source.
// CASE PHASE OUT: 278|281 before|after /absolute/artifact/directory
// Requires a built desktop page, CHROME, PLAYWRIGHT_MODULE, and Playwright's ffmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [number, phase, destination] = process.argv.slice(2);
assert.ok(['278', '281'].includes(number), 'CASE must be 278 or 281');
assert.ok(['before', 'after'].includes(phase), 'PHASE must be before or after');
assert.ok(destination && process.env.CHROME && process.env.PLAYWRIGHT_MODULE, 'OUT, CHROME and PLAYWRIGHT_MODULE are required');
const root = process.cwd(), out = resolve(destination);
const expected = phase === 'before' ? '4e24d3c8d2693adec5cc0c288c51be8454fde7de' : {
  '278': '57eafa416e0225f52783b0f30b80c47b5a383160',
  '281': '385d865d66544cc39e3ffbf1e40320724c53e23a',
}[number];
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
assert.equal(sha, expected, 'capture source must match the declared before/after revision');
mkdirSync(out, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), `plaintask-evidence-${number}-${phase}-`));
const folder = join(scratch, 'tasks');
const helper = join(root, '.claude/skills/exploratory-qa/scripts');
const moduleURL = path => pathToFileURL(path).href;
let harness = readFileSync(join(helper, 'harness.mjs'), 'utf8');
const distAnchor = "const DIST = fileURLToPath(new URL('../../../../apps/desktop/dist/', import.meta.url));";
const ipcAnchor = "      if (req.url === '/ipc') {";
assert.equal(harness.split(distAnchor).length, 2);
assert.equal(harness.split(ipcAnchor).length, 2);
harness = harness.replace(distAnchor, `const DIST = ${JSON.stringify(join(root, 'apps/desktop/dist'))};`)
  .replace(ipcAnchor, "      if (req.url === '/favicon.ico') { res.writeHead(204).end(); return; }\n" + ipcAnchor);
const harnessFile = join(scratch, 'harness.mjs');
writeFileSync(harnessFile, harness);

// Only adapt the evidence recorder: dependency lookup, the explicit installed Chrome,
// UTC dates, and a taller/wrapped evidence strip. The application build is untouched.
let session = readFileSync(join(helper, 'session.mjs'), 'utf8');
function replaceOnce(from, to) {
  assert.equal(session.split(from).length, 2, `recorder anchor must occur once: ${from}`);
  session = session.replace(from, to);
}
replaceOnce("from './harness.mjs'", `from ${JSON.stringify(moduleURL(harnessFile))}`);
replaceOnce('function playwright() {', 'function playwright() {\n  return createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);');
replaceOnce("await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))", 'await chromium.launch({ executablePath: process.env.CHROME })');
replaceOnce('const STRIP = 150;', 'const STRIP = 240;');
replaceOnce('browser.newContext({ viewport: size,', "browser.newContext({ timezoneId: 'UTC', locale: 'en-US', viewport: size,");
// Chromium asks for a favicon, but the page harness ships none. Serve only that
// browser decoration from the recorder; keep all app/network error assertions.
replaceOnce('await page.goto(harness.url);', `page.on('response', response => {
    if (response.status() >= 400) errors.push('HTTP ' + response.status() + ' ' + response.url());
  });
  await page.goto(harness.url);`);
const sessionFile = join(scratch, 'session.mjs');
writeFileSync(sessionFile, session);
if (process.env.FFMPEG) {
  const requirePlaywright = createRequire(process.env.PLAYWRIGHT_MODULE);
  const { registry } = requirePlaywright('playwright-core/lib/coreBundle');
  registry.registry.findExecutable('ffmpeg').executablePathOrDie = () => process.env.FFMPEG;
}
const { openApp } = await import(moduleURL(sessionFile));
const { parse, tasks } = await import(moduleURL(join(root, 'packages/core/src/inbox.ts')));
const now = Number(process.env.EVIDENCE_NOW || Date.now());
assert.ok(Number.isSafeInteger(now), 'EVIDENCE_NOW must be integer milliseconds');
const claim = `ada@${now}.0/${now + 900000}`;
const initial = number === '278'
  ? '- [ ] Keep claimed:ada@1.0/2oops ^abc123\n'
  : `- [ ] Water fern repeat:daily claimed:${claim} ^repeat1\n`;
const record = { pr: Number(number), phase, sha, now, initial, browser: process.env.CHROME,
  scope: number === '278'
    ? 'Actual mergeFile output written to a disposable file; real desktop page rereads it. This is not a two-device sync recording.'
    : 'Real checkbox completion writes the next copy. Claim ownership is not rendered by the app; the evidence strip shows the actual file.',
  recorderOnlyAdaptations: ['Playwright module lookup', 'explicit Chrome path', 'UTC locale', 'wrapped evidence strip', 'empty harness favicon response', 'failed-resource URL logging', ...(process.env.FFMPEG ? ['explicit recorder ffmpeg path'] : [])],
};
let app;
async function waitForFile(predicate) {
  const start = Date.now();
  for (;;) {
    const text = readFileSync(app.file, 'utf8');
    if (predicate(text)) return text;
    assert.ok(Date.now() - start < 10000, 'the expected file write did not arrive');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}
async function rowsEqual(expectedRows) {
  await app.page.waitForFunction(expectedRows => {
    const rows = [...document.querySelectorAll('[data-list] li[data-row]:not([data-leaving]) .pt-task__title')].map(el => el.textContent);
    return JSON.stringify(rows) === JSON.stringify(expectedRows);
  }, expectedRows);
}
try {
  app = await openApp({ folder, inbox: initial, evidence: { dir: out, video: `${number}-${phase}-demo` } });
  await app.page.addStyleTag({ content: '#qa{grid-template-columns:1fr auto;grid-template-rows:70px 1fr}#qa-file{grid-column:1 / -1;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.45}#qa-say{max-width:none;padding:8px 16px}' });
  const title = tasks(parse(initial))[0].title;
  await rowsEqual([title]);
  await app.say(number === '278' ? 'The claim-like word is part of the title.' : 'Start with a task held by an agent.');
  await app.refocus();
  await app.hold();
  await app.shot(`${number}-${phase}-initial`);

  if (number === '278') {
    const { mergeFile } = await import(moduleURL(join(root, 'packages/core/src/merge.ts')));
    await app.say('Merge a second copy of this task file.');
    const merged = mergeFile(initial, initial, now, initial, false);
    assert.deepEqual(merged.lost, { local: false, remote: false });
    const expectedTitle = phase === 'before' ? 'Keepoops' : title;
    assert.equal(tasks(parse(merged.text))[0].title, expectedTitle);
    writeFileSync(app.file, merged.text);
    await app.refocus();
    await rowsEqual([expectedTitle]);
    await app.hold();
    record.merged = merged;
    await app.say(phase === 'before' ? 'Before: merging removes part of the title.' : 'After: merging preserves the whole title.');
    await app.page.locator('[data-list] li[data-row] .pt-task__title').click();
    await app.hold();
    await app.say('The file below is read directly from disk.');
    await app.refocus();
    await app.hold();
    await app.say(phase === 'before' ? 'The saved title is now Keepoops.' : 'The literal claim-like word is unchanged.');
    await app.refocus();
    await app.hold();
  } else {
    await app.say('Complete Water fern.');
    await app.check(title).click();
    const written = await waitForFile(text => tasks(parse(text)).length === 2);
    const parsed = tasks(parse(written));
    const done = parsed.find(task => task.done), next = parsed.find(task => !task.done);
    assert.ok(done && next);
    assert.equal(done.claimed, claim);
    assert.equal(next.title, title);
    assert.notEqual(next.ref, done.ref);
    assert.equal(next.claimed, phase === 'before' ? claim : undefined);
    await rowsEqual([title]);
    await app.hold();
    record.completed = { text: written, done, next };
    await app.say('The next occurrence keeps the same title.');
    await app.page.locator('[data-list] li[data-row]:not([data-leaving]) .pt-task__title').click();
    await app.hold();
    await app.say('Claim ownership is only in the file.');
    await app.refocus();
    await app.hold();
    await app.say(phase === 'before' ? 'Before: the new copy inherits the claim.' : 'After: the new copy has no claimed field.');
    await app.refocus();
    await app.hold();
  }
  record.final = await app.state();
  assert.deepEqual(record.final.errors, [], 'browser page errors must be absent');
  await app.shot(`${number}-${phase}`);
  record.video = await app.close();
  app = null;
  writeFileSync(join(out, `${number}-${phase}-evidence.json`), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify({ pr: number, phase, sha, out, status: 'captured-and-asserted' }));
} finally {
  if (app) await app.close();
  rmSync(scratch, { recursive: true, force: true });
}
