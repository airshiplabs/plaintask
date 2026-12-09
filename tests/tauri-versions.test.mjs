// The Tauri CLI refuses to build when @tauri-apps/api and the tauri crate are on different
// major.minor releases. Dependabot cannot put those in one pull request (.github/dependabot.yml),
// so a bump of only one side has to fail here, before `tauri ios build`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APPS = [
  ['apps/desktop', 'apps/desktop/src-tauri/Cargo.lock'],
  ['apps/mobile', 'apps/mobile/src-tauri/Cargo.lock'],
];
const NPM = ['@tauri-apps/api', '@tauri-apps/cli'];

const read = path => readFileSync(join(ROOT, path), 'utf8');

/** `2.13.0` -> `2.13`. The Tauri CLI compares those two numbers and ignores the patch. */
function majorMinor(version, where) {
  const [major, minor] = version.split('.');
  assert.match(major, /^\d+$/, `${where}: ${version} has no major number`);
  assert.match(minor, /^\d+$/, `${where}: ${version} has no minor number`);
  return `${major}.${minor}`;
}

/** The resolved version of `name` for one pnpm-lock.yaml importer. */
function importerVersion(lockText, importer, name) {
  const lines = lockText.split('\n');
  let inImporter = false;
  let inPackage = false;
  for (const line of lines) {
    if (line === 'packages:') break;
    if (line === `  ${importer}:`) {
      inImporter = true;
      inPackage = false;
      continue;
    }
    if (inImporter && /^  \S/.test(line)) inImporter = false;
    if (!inImporter) continue;
    if (line === `      '${name}':`) {
      inPackage = true;
      continue;
    }
    if (inPackage && line.startsWith('        version: ')) return line.slice('        version: '.length);
    if (inPackage && /^      \S/.test(line)) inPackage = false;
  }
  assert.fail(`pnpm-lock.yaml has no resolved version for ${name} in ${importer}`);
}

/** The version Cargo.lock records for an exact crate name. */
function crateVersion(lockText, cargoLock, name) {
  const match = new RegExp(`^name = "${name}"\\nversion = "([^"]+)"`, 'm').exec(lockText);
  assert.ok(match, `${cargoLock} has no ${name} crate`);
  return match[1];
}

test('@tauri-apps/api and @tauri-apps/cli match the tauri crate major.minor in each app', () => {
  const lock = read('pnpm-lock.yaml');
  const problems = [];
  const crates = [];
  for (const [importer, cargoLock] of APPS) {
    const crate = crateVersion(read(cargoLock), cargoLock, 'tauri');
    crates.push(crate);
    for (const name of NPM) {
      const npm = importerVersion(lock, importer, name);
      if (majorMinor(npm, `${importer} ${name}`) !== majorMinor(crate, cargoLock)) {
        problems.push(
          `${importer}: ${name} ${npm} and the tauri crate ${crate} (${cargoLock}) are not the same major.minor. tauri ios build stops with "Found version mismatched Tauri packages". Bump that crate with \`cargo update -p tauri\` in the app's src-tauri.`,
        );
      }
    }
  }
  if (crates[0] !== crates[1]) {
    problems.push(`the desktop tauri crate is ${crates[0]} and the mobile one is ${crates[1]}. Keep both Cargo.lock files on the same tauri release.`);
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});
