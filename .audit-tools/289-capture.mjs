import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [checkoutArg, outArg, mode] = process.argv.slice(2);
assert.ok(checkoutArg && outArg && ['before', 'after'].includes(mode), 'usage: node 289-capture.mjs REPO OUT before|after');
const checkout = resolve(checkoutArg), out = resolve(outArg);
const roots = [join(checkout, 'package.json'), join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), '@playwright/cli/node_modules/')];
let playwright, require;
for (const root of roots) {
  try { require = createRequire(root); playwright = require('playwright'); break; } catch { /* use the next installed runtime */ }
}
assert.ok(playwright, 'Install Playwright locally or through @playwright/cli before running the capture');
if (process.env.FFMPEG) createRequire(require.resolve('playwright'))('playwright-core/lib/coreBundle').registry.registry.findExecutable('ffmpeg').executablePathOrDie = () => process.env.FFMPEG;
if (process.env.CHROME) {
  const launch = playwright.chromium.launch.bind(playwright.chromium);
  playwright.chromium.launch = options => launch({ ...options, executablePath: process.env.CHROME });
}
const sessionPath = join(checkout, '.claude/skills/exploratory-qa/scripts/session.mjs');
const sessionSource = readFileSync(sessionPath, 'utf8');
const importLine = "import { serve } from './harness.mjs';";
const navigateLine = '  await page.goto(harness.url);';
assert.equal(sessionSource.split(importLine).length, 2);
assert.equal(sessionSource.split(navigateLine).length, 2);
mkdirSync(out, { recursive: true });
const captureSession = join(out, 'capture-session.mjs');
writeFileSync(captureSession, sessionSource.replace(importLine,
  `import { serve } from ${JSON.stringify(pathToFileURL(join(checkout, '.claude/skills/exploratory-qa/scripts/harness.mjs')).href)};`)
  .replace(navigateLine, "  await page.route('**/favicon.ico', route => route.fulfill({ status: 204, body: '' }));\n" + navigateLine));
const { openApp } = await import(pathToFileURL(captureSession));
rmSync(captureSession);
const date = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = date(0), next = date(7), due = date(14);
const folder = join(out, mode + '-tasks'), dir = join(out, mode);
mkdirSync(folder, { recursive: true });
const task = `- [ ] Pay rent when:${today} due:${due}\n`;
const neighbor = `- [ ] Pay rent when:${today} due:${due}\n  Neighbor note\n`;
writeFileSync(join(folder, 'Tasks.md'), task + neighbor);
writeFileSync(join(folder, 'Trash.md'), '');
const app = await openApp({ folder, inbox: '', evidence: { dir, ...(mode === 'after' && { video: 'confirmed-metadata' }) } });
try {
  await app.page.addStyleTag({ content: '#qa-file{display:none}#qa{grid-template-columns:1fr auto}' });
  await app.page.locator('.app__side [data-view="today"]').click();
  await app.say('Open the first Pay rent task.');
  await app.page.locator('[data-list] .pt-task__title').first().dblclick();
  await app.say('Move it to next week.');
  await app.type('.app__rename', `Pay rent when:${next}`);
  await app.say('Remove its due day in the same edit.');
  await app.page.getByRole('button', { name: 'Remove due day', exact: true }).click();
  await app.say('Confirm both changes.');
  await app.page.locator('[data-overwrite]').getByRole('button', { name: 'Confirm', exact: true }).click();
  await app.page.locator('.app__rename').waitFor({ state: 'detached' });
  await app.page.waitForFunction(() => document.querySelectorAll('[data-list] .pt-task__title').length === 1);
  if (mode === 'after') {
    await app.page.getByRole('button', { name: 'Undo', exact: true }).waitFor();
    assert.equal(readFileSync(join(folder, 'Tasks.md'), 'utf8'), `- [ ] Pay rent when:${next}\n` + neighbor);
  } else {
    assert.equal(readFileSync(join(folder, 'Tasks.md'), 'utf8'), `- [ ] Pay rent when:${next} due:${due}\n` + neighbor);
  }
  assert.equal(readFileSync(join(folder, 'Inbox.md'), 'utf8'), '');
  assert.equal(readFileSync(join(folder, 'Trash.md'), 'utf8'), '');
  await app.say('Open the moved task in Upcoming.');
  await app.page.locator('.app__side [data-view="upcoming"]').click();
  await app.page.locator('[data-list] .pt-task__title').dblclick();
  await app.page.locator('.app__card').waitFor();
  assert.equal(await app.page.locator('[data-chip="due"]').count(), mode === 'before' ? 1 : 0);
  await app.say(mode === 'before' ? 'Before: the confirmed due removal is lost.' : 'After: the due day is removed.');
  await app.hold();
  await app.page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
  console.log(await app.shot(mode));
  const state = await app.state();
  assert.deepEqual(state.errors, []);
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...state, tasks: readFileSync(join(folder, 'Tasks.md'), 'utf8') }, null, 2) + '\n');
} finally {
  console.log(await app.close());
}
