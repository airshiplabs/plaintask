import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(ROOT + path, 'utf8');

const DESKTOP = 'apps/desktop/src-tauri/src/main.rs',
  MOBILE = 'apps/mobile/src-tauri/src/lib.rs';

function rustCommands(rust) {
  const list = read(rust).match(/generate_handler!\[([^\]]*)\]/);
  assert.ok(list, `${rust} has no generate_handler! list`);
  return list[1]
    .split(',')
    .map((name) => name.trim().split('::').pop())
    .filter(Boolean);
}

const quotes = (source, name) => source.includes(`'${name}'`) || source.includes(`"${name}"`);

const PAGES = {
  desktop: { rust: DESKTOP, entry: 'apps/desktop/src/main.ts' },
  about: { rust: DESKTOP, entry: 'apps/desktop/src/about-main.ts' },
  settings: { rust: DESKTOP, entry: 'apps/desktop/src/settings-main.ts' },
  mobile: { rust: MOBILE, entry: 'apps/mobile/src/main.ts' },
};

const STAND_IN = /__TAURI_INTERNALS__ = \{/g;
const ONLY_ON_DESKTOP = rustCommands(DESKTOP).filter((name) => !rustCommands(MOBILE).includes(name));

function standInsIn(path) {
  const source = read(path);
  return [...source.matchAll(STAND_IN)].map(({ index }) => {
    const file = `${path}:${source.slice(0, index).split('\n').length}`,
      opens = source.indexOf('openSite(', index);
    assert.ok(
      opens >= 0,
      `${file} sets a stand-in but no openSite call follows it, so this test cannot tell which page it stands in for`,
    );
    const standIn = source.slice(index, opens),
      html = source.slice(opens, source.indexOf(')', opens)).match(/\bpage: '([a-z]+)\.html'/)?.[1];
    const page = html ?? (ONLY_ON_DESKTOP.some((name) => quotes(standIn, name)) ? 'desktop' : 'mobile');
    assert.ok(PAGES[page], `${file} opens ${html}.html, a page this test does not know: add it to PAGES`);
    const shared =
      standIn.includes('${mobileSyncCommand.toString()}') &&
      source.includes("import { mobileSyncCommand } from './mobile-sync-commands.mjs';")
        ? read('tests/mobile-sync-commands.mjs')
        : '';
    return { file, page, source: () => standIn + shared };
  });
}

const TEST_STAND_INS = globSync('tests/**/*.{mjs,js,ts}', { cwd: ROOT })
  .filter((path) => !path.startsWith('tests/dist/'))
  .sort()
  .flatMap(standInsIn);

function mobileStandIn() {
  const list = read('.claude/skills/verify-desktop/scripts/control-desktop.mjs').match(
    /\nconst MOBILE_COMMANDS = \[[^\]]*\];/,
  );
  assert.ok(
    list,
    'control-desktop.mjs has no MOBILE_COMMANDS list: with --app mobile it answers only the commands that list names',
  );
  return list[0];
}

const STAND_INS = [
  ...TEST_STAND_INS,
  {
    file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs',
    page: 'desktop',
    source: () => read('.claude/skills/verify-desktop/scripts/control-desktop.mjs'),
  },
  {
    file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs (--window settings)',
    page: 'settings',
    source: () => read('.claude/skills/verify-desktop/scripts/control-desktop.mjs'),
  },
  {
    file: '.claude/skills/exploratory-qa/scripts/harness.mjs',
    page: 'desktop',
    source: () => read('.claude/skills/exploratory-qa/scripts/harness.mjs'),
  },
  {
    file: '.claude/skills/verify-desktop/scripts/control-desktop.mjs (--app mobile)',
    page: 'mobile',
    source: mobileStandIn,
  },
];

test('tests/ has a stand-in for every page', () => {
  const missing = Object.keys(PAGES).filter((page) => !TEST_STAND_INS.some((standIn) => standIn.page === page));
  assert.deepEqual(
    missing,
    [],
    `no file in tests/ matches /${STAND_IN.source}/ for these pages, so this test checks no stand-in of theirs: ${missing.join(', ')}`,
  );
});

for (const rust of [DESKTOP, MOBILE]) {
  test(`some page calls each command ${rust} registers`, () => {
    const entries = Object.values(PAGES)
      .filter((page) => page.rust === rust)
      .map((page) => read(page.entry));
    const uncalled = rustCommands(rust).filter((name) => !entries.some((source) => quotes(source, name)));
    assert.deepEqual(
      uncalled,
      [],
      `no page entry names these commands, so this test cannot tell which stand-ins need them: ${uncalled.join(', ')}. Write each command's name as one literal string where apps/desktop/src calls it: not built from parts, not matched by prefix`,
    );
  });
}

const WRAPPER = 'invoke<T>(command, args)';
const DEFINITIONS = ['import { invoke }', 'const call ='];
const DEPTH = { '(': 1, '[': 1, '{': 1, ')': -1, ']': -1, '}': -1 };

function afterTypeArgument(source, at) {
  let depth = 0;
  if (source[at] === '<')
    do depth += source[at] === '<' ? 1 : source[at] === '>' && source[at - 1] !== '=' ? -1 : 0;
    while (++at < source.length && depth > 0);
  while (/\s/.test(source[at])) at++;
  return at;
}

function commandMentions(source) {
  return [...source.matchAll(/\b(?:call|invoke)\b\s*/g)].map((found) => {
    const start = afterTypeArgument(source, found.index + found[0].length) + 1;
    if (source[start - 1] !== '(')
      return { mention: source.slice(source.lastIndexOf('\n', found.index) + 1, start).trim() };
    let end = start;
    for (let depth = 0; end < source.length && !(depth === 0 && (source[end] === ',' || source[end] === ')')); end++)
      depth += DEPTH[source[end]] ?? 0;
    return {
      text: source.slice(found.index, source.indexOf(')', end) + 1),
      names: [...source.slice(start, end).matchAll(/['"`]([^'"`]+)['"`]/g)].map(([, name]) => name),
    };
  });
}

test(`${MOBILE} registers every command the mobile page calls`, () => {
  const mentions = commandMentions(read('apps/mobile/src/main.ts'));
  const calls = mentions.filter((found) => found.names);
  assert.deepEqual(
    mentions.filter((found) => !found.names).map((found) => found.mention),
    DEFINITIONS,
    'apps/mobile/src/main.ts must use call and invoke only by calling them: this test does not read a call made under another name',
  );
  const unread = calls.filter((call) => !call.names.length).map((call) => call.text);
  assert.deepEqual(
    unread,
    [WRAPPER],
    'apps/mobile/src/main.ts must name each command as a literal string in the first argument of call() or invoke(); the one call that takes a variable is the wrapper',
  );
  const registered = rustCommands(MOBILE);
  const unknown = calls.flatMap((call) => call.names).filter((name) => !registered.includes(name));
  assert.deepEqual(
    unknown,
    [],
    `the mobile page calls commands ${MOBILE} does not register, so no stand-in answers them: ${unknown.join(', ')}`,
  );
});

for (const standIn of STAND_INS) {
  const { rust, entry } = PAGES[standIn.page];
  test(`${standIn.file} answers every command ${entry} calls`, () => {
    const page = read(entry),
      source = standIn.source();
    const missing = rustCommands(rust).filter((name) => quotes(page, name) && !quotes(source, name));
    assert.deepEqual(
      missing,
      [],
      `${standIn.file} does not handle: ${missing.join(', ')}. Answer each one there, under its literal name, as the stand-in for the Rust command`,
    );
  });
}

test('the mobile page and its stand-ins name no command the mobile app lacks', () => {
  const commands = rustCommands(MOBILE);
  const named = (source) => [...source.matchAll(/['"]([a-z]+(?:_[a-z]+)+|folder)['"]/g)].map((m) => m[1]);
  const sources = [
    ['apps/mobile/src/main.ts', read('apps/mobile/src/main.ts')],
    ...STAND_INS.filter((standIn) => standIn.page === 'mobile').map((standIn) => [standIn.file, standIn.source()]),
  ];
  for (const [file, source] of sources) {
    assert.deepEqual(
      named(source).filter((name) => !commands.includes(name)),
      [],
      file,
    );
  }
});
