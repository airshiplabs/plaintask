#!/usr/bin/env node
// select-tests.mjs - the checks a change can affect, as GitHub step outputs for the test job (.github/workflows/test.yml).
//   node scripts/select-tests.mjs <base>   the checks the files changed between <base> and HEAD can affect
//   node scripts/select-tests.mjs --all    every check
// Prints five lines: tests=<test files, space-separated>, then typecheck=, specs=, changelog= and tlc= (each true or
// false). tlc is true when the model checks or a selected test run TLC, so the job needs Java and the TLC jar.
// A test is affected when a changed file is the test, a file it imports, or a file in RUNS or READS of either, followed
// to the end. A change to a file in RUN_ALL selects every check, except a package.json change that only adds or removes
// test files from the test script. Exit 2: usage error. 1: a dependency is missing.
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export const RUN_ALL = [
  '.node-version',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.github/workflows/test.yml',
  'scripts/select-tests.mjs',
];

/** Files and folders (ending in /) a module runs, spawns or bundles. Their imports count too. */
export const RUNS = {
  'tests/browser.mjs': ['scripts/serve.mjs'],
  'tests/browser-teardown.test.mjs': ['tests/fixtures/open-chrome.mjs'],
  'tests/serve.test.mjs': ['scripts/serve.mjs'],
  'tests/verify-desktop-teardown.test.mjs': ['.claude/skills/verify-desktop/scripts/control-desktop.mjs'],
  'tests/commit-msg-hook.test.mjs': ['.githooks/', 'scripts/check-zizmor.sh', '.claude/skills/conventional-commits/'],
  'tests/pre-commit-hook.test.mjs': [
    '.githooks/',
    'scripts/check-zizmor.sh',
    '.claude/skills/conventional-commits/',
    '.claude/skills/keep-a-changelog/',
  ],
  'tests/require-git-hooks.test.mjs': ['.claude/hooks/require-git-hooks.mjs'],
  'tests/require-proof.test.mjs': ['.claude/hooks/require-proof.mjs'],
  'tests/desktop-app.test.mjs': ['apps/desktop/build.mjs'],
  'tests/cli.test.mjs': ['apps/cli/build.mjs'],
  'tests/mcp-registry.test.mjs': ['apps/cli/build.mjs'],
  '.claude/skills/verify-cli/scripts/control-cli.mjs': ['apps/cli/build.mjs', 'tests/clock-preload.mjs'],
  '.claude/skills/verify-sync/scripts/control-sync.test.mjs': [
    '.claude/skills/verify-sync/scripts/control-sync.mjs',
    '.claude/skills/verify-desktop/scripts/control-desktop.mjs',
    'apps/desktop/build.mjs',
  ],
  '.claude/skills/verify-sync/scripts/control-sync.mjs': ['.claude/skills/verify-sync/scripts/sync-server.mjs'],
  '.claude/skills/verify-desktop-app/scripts/control-app.test.mjs': [
    '.claude/skills/verify-desktop-app/scripts/control-app.mjs',
  ],
  '.claude/skills/verify-desktop-app/scripts/control-app.mjs': [
    '.claude/skills/checking-desktop-app/scripts/test-copy.mjs',
  ],
  'tests/mobile-app.test.mjs': ['apps/mobile/build.mjs'],
  'tests/mobile-sync.test.mjs': ['apps/mobile/build.mjs'],
  'tests/mobile-windows.test.mjs': ['apps/mobile/build.mjs'],
  'tests/mobile-rust-target.test.mjs': ['apps/mobile/check-rust-target.mjs'],
  'tests/mobile-companions.test.mjs': ['apps/mobile/build.mjs'],
  'apps/mobile/build.mjs': ['apps/mobile/src/main.ts', 'apps/mobile/native/rules.ts'],
  'apps/cli/build.mjs': ['apps/cli/src/main.ts', 'apps/cli/src/plaintask-mcp.mjs'],
  'apps/desktop/build.mjs': [
    'apps/desktop/src/main.ts',
    'apps/desktop/src/about-main.ts',
    'apps/desktop/src/settings-main.ts',
  ],
  '.claude/skills/conventional-commits/conventional-commits.test.mjs': [
    '.claude/skills/conventional-commits/validate.mjs',
  ],
  '.claude/skills/keep-a-changelog/changelog.test.mjs': [
    '.claude/skills/keep-a-changelog/add.mjs',
    '.claude/skills/keep-a-changelog/release.mjs',
    '.claude/skills/keep-a-changelog/validate.mjs',
  ],
  '.claude/skills/pr-session-footer/session-footer.test.mjs': ['.claude/skills/pr-session-footer/session-footer.mjs'],
  '.claude/skills/release/scripts/homebrew-wiring.test.mjs': ['.claude/skills/release/scripts/release.mjs'],
  '.claude/skills/release/scripts/release.test.mjs': ['.claude/skills/release/scripts/release.mjs'],
};

/** Files and folders (ending in /) a module reads as data. */
export const READS = {
  'tests/cli-sync.mjs': ['packages/sync-rs/src/sync_store.rs'],
  'tests/mcp-registry.test.mjs': ['apps/cli/package.json', 'apps/cli/server.json', '.github/workflows/publish-cli.yml'],
  'tests/pre-commit-hook.test.mjs': ['apps/desktop/CHANGELOG.md', 'apps/desktop/moved-tags.json', '.github/workflows/'],
  'tests/design-system.test.mjs': ['packages/design-system/'],
  'tests/desktop-app/settings-and-agents.mjs': ['apps/desktop/src-tauri/src/settings.rs'],
  'tests/feature-map-commands.test.mjs': ['docs/feature-map/', 'apps/cli/src/cli.ts'],
  'tests/repo-rules.test.mjs': [
    'docs/cli-principles/parity.md',
    'apps/cli/src/',
    'packages/core/src/',
    'packages/design-system/components/',
    'apps/desktop/src/',
    'specs/',
  ],
  'tests/stand-in-commands.test.mjs': [
    'apps/desktop/src-tauri/src/main.rs',
    'apps/desktop/src/main.ts',
    'apps/desktop/src/about-main.ts',
    'apps/desktop/src/settings-main.ts',
    'tests/',
    '.claude/skills/verify-desktop/scripts/control-desktop.mjs',
    '.claude/skills/exploratory-qa/scripts/harness.mjs',
    'apps/mobile/src-tauri/src/lib.rs',
    'apps/mobile/src/main.ts',
  ],
  'tests/mobile-app.test.mjs': ['apps/mobile/src-tauri/tauri.conf.json'],
  'tests/mobile-windows.test.mjs': ['.claude/skills/inspect-ui-pixels/seeds/Inbox.md'],
  'tests/mobile-storage.mjs': [
    'apps/mobile/src-tauri/tauri.conf.json',
    'apps/mobile/src-tauri/Cargo.toml',
    'apps/mobile/src-tauri/capabilities/default.json',
    'apps/mobile/src-tauri/src/lib.rs',
    'apps/mobile/src-tauri/gen/apple/project.yml',
    'apps/mobile/src-tauri/gen/apple/plaintask-mobile.xcodeproj/project.pbxproj',
    'apps/mobile/src-tauri/gen/apple/plaintask-mobile_iOS/plaintask-mobile_iOS.entitlements',
    'apps/mobile/src/index.html',
    'apps/mobile/src/sync-settings.ts',
    'apps/mobile/src/mobile.css',
  ],
  'tests/mobile-rust-target.test.mjs': ['apps/mobile/src-tauri/tauri.conf.json'],
  'tests/mobile-companions.test.mjs': [
    'apps/mobile/package.json',
    'apps/mobile/src-tauri/Cargo.toml',
    'apps/mobile/src-tauri/Cargo.lock',
    'apps/mobile/src-tauri/tauri.conf.json',
    'apps/mobile/src-tauri/gen/apple/',
    'apps/mobile/native/',
  ],
  'tests/verify-channel.test.mjs': [
    'apps/desktop/src-tauri/Cargo.toml',
    'apps/desktop/src-tauri/tauri.conf.json',
    'apps/desktop/src-tauri/build.rs',
    'apps/desktop/src-tauri/src/',
    'apps/desktop/scripts/build-app.mjs',
    'apps/desktop/package.json',
    '.github/workflows/',
    '.claude/skills/release/',
  ],
  'tests/tauri-versions.test.mjs': [
    'pnpm-lock.yaml',
    'apps/desktop/src-tauri/Cargo.lock',
    'apps/mobile/src-tauri/Cargo.lock',
  ],
  'apps/mobile/build.mjs': [
    'apps/mobile/src/index.html',
    'apps/mobile/src/mobile.css',
    'apps/desktop/src/app.css',
    'packages/design-system/tokens.css',
    'packages/design-system/components/bundle.css',
    'packages/design-system/components/bundle.js',
  ],
  'apps/desktop/build.mjs': [
    'apps/desktop/src/index.html',
    'apps/desktop/src/app.css',
    'apps/desktop/src/about.html',
    'apps/desktop/src/about.css',
    'apps/desktop/src/settings.html',
    'apps/desktop/src/settings.css',
    'apps/desktop/src-tauri/icons/icon.png',
    'packages/design-system/tokens.css',
    'packages/design-system/components/bundle.css',
    'packages/design-system/components/bundle.js',
  ],
  'specs/tlc.mjs': ['specs/'],
  '.claude/skills/release/scripts/qa-checklist.test.mjs': [
    '.claude/skills/release/assets/qa-checklist.md',
    'docs/feature-map/',
  ],
};

export const SPECS_CHECK = 'specs/check.mjs';
const TLC = 'specs/tlc.mjs';
export const CHANGELOG_CHECK = '.claude/skills/keep-a-changelog/validate.mjs';
/** What CHANGELOG_CHECK reads when run with no arguments, as the test job runs it. */
const CHANGELOG_CHECK_READS = [
  'apps/cli/CHANGELOG.md',
  'apps/desktop/CHANGELOG.md',
  'apps/mobile/CHANGELOG.md',
  'apps/desktop/moved-tags.json',
];
const TYPECHECKED = /^(apps|packages)\/.*(\.ts|\/tsconfig\.json)$/;
const IMPORT =
  /^\s*(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gm;
const SOURCE = /\.(mjs|js|ts)$/;
const UNSAFE_IN_TESTS = /[\s*?[\]{}]/;

const fail = (message) => {
  console.error(`select-tests: ${message}`);
  process.exit(1);
};
const gitText = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' });
const git = (...args) =>
  gitText(...args)
    .split('\n')
    .filter(Boolean);

/** A `node --test` command split into its test file globs and everything else. */
export function testCommand(script) {
  const args = script.split(/\s+/),
    start = args.indexOf('--test') + 1;
  const isGlob = (arg, i) => i >= start && !arg.startsWith('--');
  return {
    command: args.filter((arg, i) => !isGlob(arg, i)).join(' '),
    globs: args.filter(isGlob).map((arg) => arg.replace(/^"|"$/g, '')),
  };
}

/** True when two package.json texts differ only in the test files the `test` script names. A test file added or
    removed there is itself a changed file, so that change needs no run of every check. */
export function onlyTestGlobsDiffer(before, after) {
  const parse = (text) => {
    const json = JSON.parse(text),
      { command } = testCommand(json.scripts?.test ?? '');
    return JSON.stringify({ ...json, scripts: { ...json.scripts, test: command } });
  };
  return parse(before) === parse(after);
}

/** Every test file the `test` script in package.json names. */
export function testFiles() {
  const { globs } = testCommand(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.test);
  return globs
    .flatMap((glob) => {
      const files = globSync(glob, { cwd: ROOT });
      if (files.length === 0) fail(`"${glob}" in package.json's test script matches no file`);
      const unsafe = files.find((file) => UNSAFE_IN_TESTS.test(file));
      if (unsafe)
        fail(`"${unsafe}" has a space or glob character, which the test job's unquoted $TESTS would split or expand`);
      return files;
    })
    .sort();
}

function workspacePackages() {
  return Object.fromEntries(
    globSync(['apps/*/package.json', 'packages/*/package.json'], { cwd: ROOT }).flatMap((path) => {
      const { name, exports } = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
      return typeof exports === 'string' ? [[name, normalize(join(dirname(path), exports))]] : [];
    }),
  );
}

/** Repo-relative paths a module imports from the repo: relative specifiers and workspace packages. */
export function importsOf(file, packages) {
  const source = readFileSync(join(ROOT, file), 'utf8');
  return [...source.matchAll(IMPORT)]
    .map((m) => m[1] ?? m[2] ?? m[3])
    .flatMap((spec) => {
      if (spec in packages) return [packages[spec]];
      if (!spec.startsWith('.')) return [];
      const path = normalize(join(dirname(file), spec));
      if (!existsSync(join(ROOT, path))) fail(`${file} imports ${spec}, which is not at ${path}`);
      return [path];
    });
}

/** Every path a check depends on: files, and folders as prefixes ending in /. */
export function dependencies(start, { tracked, packages }) {
  const deps = new Set(),
    visited = new Set(),
    queue = [start];
  const filesIn = (entry) => (entry.endsWith('/') ? tracked.filter((path) => path.startsWith(entry)) : [entry]);
  while (queue.length > 0) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    deps.add(file);
    for (const entry of READS[file] ?? []) deps.add(entry);
    for (const entry of RUNS[file] ?? []) {
      deps.add(entry);
      queue.push(...filesIn(entry));
    }
    if (SOURCE.test(file)) queue.push(...importsOf(file, packages));
  }
  return deps;
}

export const touches = (deps, changed) =>
  changed.some((path) => deps.has(path) || [...deps].some((dep) => dep.endsWith('/') && path.startsWith(dep)));

/** The checks `changed` can affect; `changed` null means every check. */
export function select(changed, { tests, depsOf }) {
  const all = changed === null || changed.some((path) => RUN_ALL.includes(path));
  const chosen = all ? tests : tests.filter((test) => touches(depsOf(test), changed));
  const specs = all || touches(depsOf(SPECS_CHECK), changed);
  return {
    tests: chosen,
    typecheck: all || changed.some((path) => TYPECHECKED.test(path)),
    specs,
    changelog: all || touches(new Set([...depsOf(CHANGELOG_CHECK), ...CHANGELOG_CHECK_READS]), changed),
    tlc: specs || chosen.some((test) => depsOf(test).has(TLC)),
  };
}

function checkEntriesExist(tracked) {
  for (const [key, entries] of [
    ...Object.entries(RUNS),
    ...Object.entries(READS),
    [CHANGELOG_CHECK, CHANGELOG_CHECK_READS],
  ]) {
    for (const path of [key, ...entries]) {
      const exists = path.endsWith('/') ? tracked.some((file) => file.startsWith(path)) : tracked.includes(path);
      if (!exists) fail(`${path}, named in scripts/select-tests.mjs, is not a file or folder of the repo`);
    }
  }
}

export function repoContext() {
  const tracked = git('ls-files', '--cached', '--others', '--exclude-standard');
  checkEntriesExist(tracked);
  const context = { tracked, packages: workspacePackages() };
  return { tests: testFiles(), depsOf: (file) => dependencies(file, context) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [arg] = process.argv.slice(2);
  if (!arg || process.argv.length > 3) {
    console.error('usage: node scripts/select-tests.mjs <base> | --all');
    process.exit(2);
  }
  let changed = arg === '--all' ? null : git('diff', '--name-only', '--no-renames', arg, 'HEAD');
  if (
    changed?.includes('package.json') &&
    onlyTestGlobsDiffer(gitText('show', `${arg}:package.json`), readFileSync(join(ROOT, 'package.json'), 'utf8'))
  ) {
    changed = changed.filter((path) => path !== 'package.json');
  }
  const { tests, typecheck, specs, changelog, tlc } = select(changed, repoContext());
  console.log(`tests=${tests.join(' ')}\ntypecheck=${typecheck}\nspecs=${specs}\nchangelog=${changelog}\ntlc=${tlc}`);
}
