import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

const DESKTOP = 'apps/desktop/src-tauri/src/main.rs', MOBILE = 'apps/mobile/src-tauri/src/lib.rs';

function rustCommands(rust) {
  const list = read(rust).match(/generate_handler!\[([^\]]*)\]/);
  assert.ok(list, `${rust} has no generate_handler! list`);
  return list[1].split(',').map(name => name.trim().split('::').pop()).filter(Boolean);
}

const quotes = (source, name) => source.includes(`'${name}'`) || source.includes(`"${name}"`);

function functionSource(path, name) {
  const source = read(path), start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${path} has no function ${name}`);
  return source.slice(start, source.indexOf('\n}\n', start));
}

const PAGES = [
  {
    rust: DESKTOP,
    entry: 'apps/desktop/src/main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openApp)', source: () => functionSource('tests/desktop-app.test.mjs', 'openApp') },
      { file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs', source: () => read('.claude/skills/verify-desktop/scripts/control-desktop.mjs') },
      { file: '.claude/skills/exploratory-qa/scripts/harness.mjs', source: () => read('.claude/skills/exploratory-qa/scripts/harness.mjs') },
    ],
  },
  {
    rust: DESKTOP,
    entry: 'apps/desktop/src/about-main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openAbout)', source: () => functionSource('tests/desktop-app.test.mjs', 'openAbout') },
    ],
  },
  {
    rust: DESKTOP,
    entry: 'apps/desktop/src/settings-main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openSettings)', source: () => functionSource('tests/desktop-app.test.mjs', 'openSettings') },
    ],
  },
  {
    rust: MOBILE,
    entry: 'apps/mobile/src/main.ts',
    standIns: [
      { file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs (--app mobile)', source: () => mobileStandIn() },
      { file: 'tests/mobile-app.test.mjs (openApp)', source: () => functionSource('tests/mobile-app.test.mjs', 'openApp') },
    ],
  },
];

function mobileStandIn() {
  const list = read('.claude/skills/verify-desktop/scripts/control-desktop.mjs').match(/\nconst MOBILE_COMMANDS = \[[^\]]*\];/);
  assert.ok(list, 'control-desktop.mjs has no MOBILE_COMMANDS list: with --app mobile it answers only the commands that list names');
  return list[0];
}

for (const rust of [DESKTOP, MOBILE]) {
  test(`some page calls each command ${rust} registers`, () => {
    const entries = PAGES.filter(page => page.rust === rust).map(page => read(page.entry));
    const uncalled = rustCommands(rust).filter(name => !entries.some(source => quotes(source, name)));
    assert.deepEqual(uncalled, [], `no page entry names these commands, so this test cannot tell which stand-ins need them: ${uncalled.join(', ')}. Write each command's name as one literal string where apps/desktop/src calls it: not built from parts, not matched by prefix`);
  });
}

const WRAPPER = 'invoke<T>(command, args)';
const DEFINITIONS = ['import { invoke }', 'const call ='];
const DEPTH = { '(': 1, '[': 1, '{': 1, ')': -1, ']': -1, '}': -1 };

function afterTypeArgument(source, at) {
  let depth = 0;
  if (source[at] === '<') do depth += source[at] === '<' ? 1 : source[at] === '>' && source[at - 1] !== '=' ? -1 : 0; while (++at < source.length && depth > 0);
  while (/\s/.test(source[at])) at++;
  return at;
}

function commandMentions(source) {
  return [...source.matchAll(/\b(?:call|invoke)\b\s*/g)].map(found => {
    const start = afterTypeArgument(source, found.index + found[0].length) + 1;
    if (source[start - 1] !== '(') return { mention: source.slice(source.lastIndexOf('\n', found.index) + 1, start).trim() };
    let end = start;
    for (let depth = 0; end < source.length && !(depth === 0 && (source[end] === ',' || source[end] === ')')); end++) depth += DEPTH[source[end]] ?? 0;
    return { text: source.slice(found.index, source.indexOf(')', end) + 1), names: [...source.slice(start, end).matchAll(/['"`]([^'"`]+)['"`]/g)].map(([, name]) => name) };
  });
}

test(`${MOBILE} registers every command the mobile page calls`, () => {
  const mentions = commandMentions(read('apps/mobile/src/main.ts'));
  const calls = mentions.filter(found => found.names);
  assert.deepEqual(mentions.filter(found => !found.names).map(found => found.mention), DEFINITIONS, 'apps/mobile/src/main.ts must use call and invoke only by calling them: this test does not read a call made under another name');
  const unread = calls.filter(call => !call.names.length).map(call => call.text);
  assert.deepEqual(unread, [WRAPPER], 'apps/mobile/src/main.ts must name each command as a literal string in the first argument of call() or invoke(); the one call that takes a variable is the wrapper');
  const registered = rustCommands(MOBILE);
  const unknown = calls.flatMap(call => call.names).filter(name => !registered.includes(name));
  assert.deepEqual(unknown, [], `the mobile page calls commands ${MOBILE} does not register, so no stand-in answers them: ${unknown.join(', ')}`);
});

for (const page of PAGES) {
  for (const standIn of page.standIns) {
    test(`${standIn.file} answers every command ${page.entry} calls`, () => {
      const entry = read(page.entry), source = standIn.source();
      const missing = rustCommands(page.rust).filter(name => quotes(entry, name) && !quotes(source, name));
      assert.deepEqual(missing, [], `${standIn.file} does not handle: ${missing.join(', ')}. Answer each one there, under its literal name, as the stand-in for the Rust command`);
    });
  }
}

test('the mobile page and its stand-ins name no command the mobile app lacks', () => {
  const commands = rustCommands(MOBILE);
  const named = source => [...source.matchAll(/['"]([a-z]+(?:_[a-z]+)+|folder)['"]/g)].map(m => m[1]);
  const sources = [['apps/mobile/src/main.ts', read('apps/mobile/src/main.ts')], ['tests/mobile-app.test.mjs (openApp)', functionSource('tests/mobile-app.test.mjs', 'openApp')],
    ['.claude/skills/verify-desktop/scripts/control-desktop.mjs (--app mobile)', mobileStandIn()]];
  for (const [file, source] of sources) {
    assert.deepEqual(named(source).filter(name => !commands.includes(name)), [], file);
  }
});
