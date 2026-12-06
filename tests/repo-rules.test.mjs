// repo-rules.test.mjs - rules that used to be prose in AGENTS.md and the docs, checked against the source instead.
// Each failure message says what to change, so the rule needs no other text.
//   node --experimental-strip-types --test tests/repo-rules.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ACTIONS } from '../packages/core/src/commands.ts';
import { USAGE } from '../apps/cli/src/cli.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(join(ROOT, rel), 'utf8');

/** The commands `plaintask --help` lists, in order: `folder`, `link`, `list`, ... */
const commands = () => [...USAGE.matchAll(/^ {2}plaintask ([a-z][\w-]*)/gm)].map(m => m[1]);

/** The rows of the Parity table in docs/cli-principles.md, as [feature, app, cli, mcp]. */
function parityRows() {
  const section = read('docs/cli-principles.md').split(/^## /m).find(s => s.startsWith('Parity\n'));
  assert.ok(section, 'docs/cli-principles.md has a "## Parity" section');
  return section.split('\n').filter(line => /^\|/.test(line)).slice(2)
    .map(line => line.slice(1, -1).split(' | ').map(cell => cell.trim()));
}

test('the parity table has a filled row for each feature: app, CLI and MCP (AGENTS.md, Parity)', () => {
  for (const row of parityRows()) {
    assert.equal(row.length, 4, `a parity row has four cells: ${row.join(' | ')}`);
    for (const cell of row) assert.ok(cell.length > 0, `fill every cell of the parity row "${row[0]}"; write "None: <why>" for a gap`);
  }
});

test('each CLI command has a parity row (docs/cli-principles.md, Parity)', () => {
  const cli = parityRows().map(row => row[2]).join('\n');
  for (const name of commands().filter(name => name !== 'mcp')) {
    assert.match(cli, new RegExp('`plaintask ' + name + '\\b'), `add a row to the Parity table of docs/cli-principles.md for \`plaintask ${name}\`, with its app and MCP counterparts`);
  }
});

test('each MCP tool and each change_task action has a parity row (docs/cli-principles.md, Parity)', () => {
  const mcp = parityRows().map(row => row[3]).join('\n');
  const tools = [...read('apps/cli/src/mcp.ts').matchAll(/^ {4}name: '([a-z_]+)',$/gm)].map(m => m[1]);
  assert.ok(tools.length >= 4, 'found the tool names in apps/cli/src/mcp.ts');
  for (const tool of tools) assert.match(mcp, new RegExp('`' + tool + '`'), `add the MCP tool \`${tool}\` to the Parity table of docs/cli-principles.md`);
  for (const action of ACTIONS) {
    assert.match(mcp, new RegExp('`change_task`, action `' + action + '`'), `add change_task action \`${action}\` to the Parity table of docs/cli-principles.md`);
  }
});

test('each CLI command is in --help once, and the CLI takes only its five flags (docs/cli-principles.md 3, 4)', () => {
  const names = commands();
  assert.deepEqual(names, [...new Set(names)], 'one usage line per command: a command is one way to do one job');
  const flags = new Set(USAGE.match(/--[a-z][\w-]*/g));
  assert.deepEqual([...flags].sort(), ['--folder', '--help', '--json', '--to', '--version'],
    'a new flag is a new way to do a job: make it a command, or change docs/cli-principles.md 4 first');
});

test('packages/core touches no file system, process or network: only apps/* do (docs/cli-principles.md 6)', () => {
  const dir = join(ROOT, 'packages/core/src');
  for (const name of readdirSync(dir).filter(n => n.endsWith('.ts'))) {
    assert.doesNotMatch(readFileSync(join(dir, name), 'utf8'), /from ['"]node:/,
      `packages/core/src/${name} imports node:. Put the task rule in core and the I/O behind the Storage interface in the app`);
  }
});

test('the CLI reads and writes files only through storage.ts and config.ts (docs/cli-principles.md 6)', () => {
  const dir = join(ROOT, 'apps/cli/src');
  for (const name of readdirSync(dir).filter(n => n.endsWith('.ts') && !['storage.ts', 'config.ts'].includes(n))) {
    assert.doesNotMatch(readFileSync(join(dir, name), 'utf8'), /from ['"]node:fs/,
      `apps/cli/src/${name} imports node:fs. Task files go through Storage (storage.ts); the saved folder through config.ts`);
  }
});

test('the CLI and MCP read a date or repeat word only through core valueOf, so they accept the same words (docs/cli-principles.md 6)', () => {
  const dir = join(ROOT, 'apps/cli/src');
  for (const name of readdirSync(dir).filter(n => n.endsWith('.ts'))) {
    assert.doesNotMatch(readFileSync(join(dir, name), 'utf8'), /\bis(Date|RepeatRule|PlanDay)\b|is not a (date|repeat rule)|(?<!kind) === '(none|never|someday)'/,
      `apps/cli/src/${name} reads a when, due or repeat word itself. Add the word to valueOf and VALUE_WORDS in packages/core/src/commands.ts, which both the CLI and MCP use`);
  }
});

/** Controls the app drew with its own styles before this check: do not add to this list. */
const OWN_CONTROLS = new Set(['app__repeat-weekday', 'app__toast-close', 'app__rename']);

test('each control the desktop app draws is a design-system one, with its pt- class (AGENTS.md, design system)', () => {
  const dir = join(ROOT, 'apps/desktop/src');
  for (const name of readdirSync(dir).filter(n => /\.(ts|html)$/.test(n))) {
    const text = readFileSync(join(dir, name), 'utf8');
    const tags = [...text.matchAll(/<(button|input|select|textarea)\b[^>]*>/g)].map(m => [m[0], /class="([^"]*)"/.exec(m[0])?.[1] ?? '']);
    const made = [...text.matchAll(/createElement\('(button|input|select|textarea)'\)[\s\S]{0,200}?className = '([^']*)'/g)].map(m => [m[0].split('\n')[0], m[2]]);
    const bare = [...text.matchAll(/createElement\('(button|input|select|textarea)'\)/g)].length - made.length;
    assert.equal(bare, 0, `apps/desktop/src/${name} makes a control with createElement and no className: use a design-system component`);
    for (const [markup, classes] of [...tags, ...made]) {
      const list = classes.split(/\s+/);
      assert.ok(list.some(c => c.startsWith('pt-')) || list.some(c => OWN_CONTROLS.has(c)),
        `apps/desktop/src/${name}: ${markup.slice(0, 80)} has no pt- class. Use the design-system component, or add the control to packages/design-system in this PR and use it`);
    }
  }
});

test('each design-system component has its README, preview, type and markup (AGENTS.md, design system)', () => {
  const dir = join(ROOT, 'packages/design-system/components');
  const types = read('packages/design-system/components/index.d.ts'), bundle = read('packages/design-system/components/bundle.js');
  const SHOWCASE_ONLY = new Set(['Cover']); // a preview card for the README, not a control the app draws
  for (const name of readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)) {
    assert.ok(existsSync(join(dir, name, 'preview.html')), `add packages/design-system/components/${name}/preview.html`);
    if (SHOWCASE_ONLY.has(name)) continue;
    assert.ok(existsSync(join(dir, name, 'README.md')), `add packages/design-system/components/${name}/README.md: when to use it and its copy`);
    assert.match(types, new RegExp('declare function ' + name + '\\('), `declare ${name} in packages/design-system/components/index.d.ts`);
    assert.match(bundle, new RegExp('\\b' + name + '\\b'), `put ${name}'s markup in packages/design-system/components/bundle.js`);
  }
});

test('each TLA+ spec is model-checked by specs/check.mjs (specs/README.md)', () => {
  const checks = read('specs/check.mjs');
  for (const name of readdirSync(join(ROOT, 'specs')).filter(n => n.endsWith('.tla'))) {
    const spec = name.slice(0, -4);
    assert.match(checks, new RegExp(`spec: '${spec}'`), `add { spec: '${spec}', ... } to CHECKS in specs/check.mjs`);
    assert.ok(existsSync(join(ROOT, 'specs', spec + '.cfg')), `add specs/${spec}.cfg`);
  }
});
