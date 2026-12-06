import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function rustCommands() {
  const list = read('apps/desktop/src-tauri/src/main.rs').match(/generate_handler!\[([^\]]*)\]/);
  assert.ok(list, 'apps/desktop/src-tauri/src/main.rs has no generate_handler! list');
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
    entry: 'apps/desktop/src/main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openApp)', source: () => functionSource('tests/desktop-app.test.mjs', 'openApp') },
      { file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs', source: () => read('.claude/skills/verify-desktop/scripts/control-desktop.mjs') },
      { file: '.claude/skills/exploratory-qa/scripts/harness.mjs', source: () => read('.claude/skills/exploratory-qa/scripts/harness.mjs') },
    ],
  },
  {
    entry: 'apps/desktop/src/about-main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openAbout)', source: () => functionSource('tests/desktop-app.test.mjs', 'openAbout') },
    ],
  },
  {
    entry: 'apps/desktop/src/settings-main.ts',
    standIns: [
      { file: 'tests/desktop-app.test.mjs (openSettings)', source: () => functionSource('tests/desktop-app.test.mjs', 'openSettings') },
    ],
  },
];

test('some page calls each command main.rs registers', () => {
  const entries = PAGES.map(page => read(page.entry));
  const uncalled = rustCommands().filter(name => !entries.some(source => quotes(source, name)));
  assert.deepEqual(uncalled, [], `no page entry names these commands, so this test cannot tell which stand-ins need them: ${uncalled.join(', ')}. Write each command's name as one literal string where apps/desktop/src calls it: not built from parts, not matched by prefix`);
});

for (const page of PAGES) {
  for (const standIn of page.standIns) {
    test(`${standIn.file} answers every command ${page.entry} calls`, () => {
      const entry = read(page.entry), source = standIn.source();
      const missing = rustCommands().filter(name => quotes(entry, name) && !quotes(source, name));
      assert.deepEqual(missing, [], `${standIn.file} does not handle: ${missing.join(', ')}. Answer each one there, under its literal name, as the stand-in for the Rust command`);
    });
  }
}
