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

test(`${MOBILE} registers every command the mobile page calls`, () => {
  const entry = read('apps/mobile/src/main.ts');
  const called = [...entry.matchAll(/\bcall<[^>]*>\(([^)]*)\)/g)].flatMap(([, args]) => [...args.matchAll(/'([^']+)'/g)].map(([, name]) => name));
  assert.ok(called.length, 'apps/mobile/src/main.ts no longer calls its commands as call<type>(\'name\'), so this test reads none: change how it finds them');
  const registered = rustCommands(MOBILE);
  const unknown = called.filter(name => !registered.includes(name));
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
