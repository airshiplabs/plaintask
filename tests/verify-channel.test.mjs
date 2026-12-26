// verify-channel.test.mjs - the desktop app's verification channel (apps/desktop/src-tauri/src/verify.rs) stays out of
// every build a person installs: the cargo feature is off by default, nothing that builds a release sets it, and the
// code that starts it is compiled only with the feature.
//   node --test tests/verify-channel.test.mjs
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { VERIFY_CHANNEL_MARK } from '../.claude/skills/release/scripts/artifact.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = path => readFileSync(ROOT + path, 'utf8');
const SRC = 'apps/desktop/src-tauri/src/';

test('the cargo feature verify exists and is not a default feature', () => {
  const features = read('apps/desktop/src-tauri/Cargo.toml').match(/^\[features\]\n([\s\S]*?)^\[/m)?.[1] ?? '';
  assert.match(features, /^verify = \[/m, 'Cargo.toml has no verify feature');
  assert.doesNotMatch(features, /^default\s*=/m, 'Cargo.toml sets default features: verify must not be one, and this test reads no list');
  assert.doesNotMatch(read('apps/desktop/src-tauri/tauri.conf.json'), /"features"/, 'tauri.conf.json sets cargo features for every build');
});

test('nothing that builds a release names the feature', () => {
  const builders = ['apps/desktop/scripts/build-app.mjs', 'apps/desktop/src-tauri/tauri.conf.json', 'apps/desktop/src-tauri/build.rs',
    ...globSync('.github/workflows/*.{yml,yaml}', { cwd: ROOT }), ...globSync('.claude/skills/release/**/*.{mjs,md}', { cwd: ROOT }).filter(path => !path.endsWith('.test.mjs'))];
  assert.ok(builders.length > 6, 'this test found too few files that build a release');
  const naming = builders.filter(path => /features[ =]+["']?verify|--features/.test(read(path)));
  assert.deepEqual(naming, [], 'these files pass cargo features to a build');
  const scripts = JSON.parse(read('apps/desktop/package.json')).scripts;
  assert.deepEqual(Object.keys(scripts).filter(name => scripts[name].includes('verify')), ['check:rust'], 'only check:rust, which builds no app, may name the feature');
});

test('a verification build refuses the folder panel and the update window', () => {
  const main = read(SRC + 'main.rs');
  const update = read(SRC + 'update.rs');
  assert.match(main, /#\[cfg\(feature = "verify"\)\]\n#\[tauri::command\]\nfn choose_folder[\s\S]*?checking-desktop-app/);
  assert.match(main, /#\[cfg\(not\(feature = "verify"\)\)\]\n#\[tauri::command\]\nasync fn choose_folder[\s\S]*?blocking_pick_folder/);
  assert.match(update, /#\[cfg\(feature = "verify"\)\]\npub fn check_now[\s\S]*?checking-desktop-app/);
  assert.match(update, /#\[cfg\(not\(feature = "verify"\)\)\]\npub fn check_now[\s\S]*?check_for_updates\(\)/);
});

test('the channel is compiled only with the feature, and only verify.rs reads its variable', () => {
  const main = read(SRC + 'main.rs').split('\n');
  const mentions = main.map((line, i) => ({ line, before: main[i - 1] ?? '' })).filter(({ line }) => /\bverify\b/.test(line) && !/^\s*#\[cfg\(/.test(line));
  assert.equal(mentions.length, 3, 'main.rs should name verify three times: the module, its start and the headless windows');
  for (const { line, before } of mentions) assert.equal(before.trim(), '#[cfg(feature = "verify")]', `main.rs has \`${line.trim()}\` without the cfg on the line above`);
  const readers = globSync(SRC + '*.rs', { cwd: ROOT }).filter(path => read(path).includes(VERIFY_CHANNEL_MARK));
  assert.deepEqual(readers, [SRC + 'verify.rs']);
  assert.match(read(SRC + 'verify.rs'), /if app\.config\(\)\.identifier == RELEASED \{\n\s+eprintln!.*\n\s+return;/, 'verify.rs does not refuse the released identifier before it starts');
  assert.match(read(SRC + 'verify.rs'), /const RELEASED: &str = "com\.airshiplabs\.plaintask";/);
});
