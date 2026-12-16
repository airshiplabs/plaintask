import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [checkout, out, mode] = process.argv.slice(2);
const require = createRequire(join(process.env.PLAYWRIGHT_MODULE_DIR, 'package.json'));
const { chromium } = require('playwright');
const { registry } = createRequire(require.resolve('playwright'))('playwright-core/lib/coreBundle');
registry.registry.findExecutable('ffmpeg').executablePathOrDie = () => process.env.FFMPEG || '/usr/bin/ffmpeg';
const launch = chromium.launch.bind(chromium);
chromium.launch = options => launch({ ...options, executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
mkdirSync(out, { recursive: true });
const helpers = join(checkout, '.claude/skills/exploratory-qa/scripts');
const recorder = readFileSync(join(helpers, 'session.mjs'), 'utf8')
  .replace("from './harness.mjs'", 'from ' + JSON.stringify(pathToFileURL(join(helpers, 'harness.mjs')).href))
  .replace('await page.goto(harness.url);', "await page.route('**/favicon.ico', route => route.fulfill({ status: 204, body: '' }));\n  await page.goto(harness.url);");
writeFileSync(join(out, 'recorder.mjs'), recorder);
const { openApp } = await import(pathToFileURL(join(out, 'recorder.mjs')));
const folder = join(out, 'tasks');
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'Tasks.md'), '');
writeFileSync(join(folder, 'Trash.md'), '');
const app = await openApp({ folder, inbox: '', evidence: { dir: out, ...(mode === 'after' && { video: 'unknown-date-word' }) } });
try {
  await app.say('Create a task with an unknown day word.');
  await app.page.keyboard.press('n');
  await app.say('Type the word as part of the task.');
  await app.type(app.page.getByRole('combobox', { name: 'Task', exact: true }), 'Keep when:constructor');
  await app.page.keyboard.press('Enter');
  const expected = mode === 'before' ? 'Keep when:NaN-NaN-NaN' : 'Keep when:constructor';
  await app.page.locator('[data-list] .pt-task__title').filter({ hasText: expected }).waitFor();
  const text = readFileSync(join(folder, 'Inbox.md'), 'utf8');
  assert.equal(text.trim(), '- [ ] ' + expected);
  await app.hold();
  await app.say(mode === 'before' ? 'Before: an invalid date replaces the word.' : 'After: the unknown word stays unchanged.');
  await app.page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => {}))));
  await app.shot(mode);
  writeFileSync(join(out, 'state.json'), JSON.stringify(await app.state(), null, 2) + '\n');
  writeFileSync(join(out, 'source.json'), JSON.stringify({ checkout, mode, expected }, null, 2) + '\n');
} finally {
  await app.close();
}
