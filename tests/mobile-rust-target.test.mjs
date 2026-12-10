import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const MOBILE = fileURLToPath(new URL('../apps/mobile/', import.meta.url));
const CHECK = join(MOBILE, 'check-rust-target.mjs');

function withRustc(t, { hasTarget }) {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-rustc-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const libdir = hasTarget ? dir : join(dir, 'missing');
  writeFileSync(join(dir, 'rustc'), `#!/bin/sh
case "$2" in
  target-libdir) echo '${libdir}' ;;
  sysroot) echo '/opt/homebrew/Cellar/rust/1.0.0' ;;
esac
`);
  chmodSync(join(dir, 'rustc'), 0o755);
  return dir;
}

function check(rustcDir, platform, target) {
  const env = { ...process.env, PATH: rustcDir + delimiter + process.env.PATH, TAURI_ENV_PLATFORM: platform, TAURI_ENV_TARGET_TRIPLE: target };
  return spawnSync(process.execPath, [CHECK], { cwd: MOBILE, env, encoding: 'utf8' });
}

test('an iOS build stops when the rustc first on PATH has no std for the target, and names the PATH fix', t => {
  for (const target of ['aarch64-apple-ios', 'aarch64-apple-ios-sim']) {
    const run = check(withRustc(t, { hasTarget: false }), 'ios', target);
    assert.equal(run.status, 1);
    assert.match(run.stderr, new RegExp(`has no ${target} target`));
    assert.match(run.stderr, /\/opt\/homebrew\/Cellar\/rust\/1\.0\.0/);
    assert.match(run.stderr, /export PATH=\/opt\/homebrew\/opt\/rustup\/bin:\$PATH/);
    assert.match(run.stderr, new RegExp(`rustup target add ${target}\\b`));
  }
});

test('an iOS build goes on when the rustc first on PATH has the target', t => {
  const run = check(withRustc(t, { hasTarget: true }), 'ios', 'aarch64-apple-ios');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
});

test('a build for another platform does not ask rustc for iOS targets', t => {
  const run = check(withRustc(t, { hasTarget: false }), 'macos', 'aarch64-apple-darwin');
  assert.equal(run.status, 0, run.stderr);
});

test('every Tauri build and dev run of the mobile app checks rustc before it bundles the page', () => {
  const { build } = JSON.parse(readFileSync(join(MOBILE, 'src-tauri/tauri.conf.json'), 'utf8'));
  assert.match(build.beforeBuildCommand, /^node check-rust-target\.mjs && /);
  assert.match(build.beforeDevCommand, /^node check-rust-target\.mjs && /);
});
