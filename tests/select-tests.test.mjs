import assert from 'node:assert/strict';
import test from 'node:test';
import { onlyTestGlobsDiffer, repoContext, select } from '../scripts/select-tests.mjs';

const repo = repoContext();
const selected = (changed) => select(changed, repo);

test("a change to one skill runs only that skill's tests and those of a driver that imports it", () => {
  const changed = [
    '.claude/skills/checking-desktop-app/SKILL.md',
    '.claude/skills/checking-desktop-app/scripts/test-copy.mjs',
    '.claude/skills/checking-desktop-app/scripts/test-copy.test.mjs',
    'AGENTS.md',
  ];
  assert.deepEqual(selected(changed), {
    tests: [
      '.claude/skills/checking-desktop-app/scripts/test-copy.test.mjs',
      '.claude/skills/verify-desktop-app/scripts/control-app.test.mjs',
    ],
    typecheck: false,
    specs: false,
    changelog: false,
    tlc: false,
  });
});

test('the zizmor script selects both hook fixtures and workflows select the audit', () => {
  assert.deepEqual(selected(['scripts/check-zizmor.sh']).tests, [
    'tests/commit-msg-hook.test.mjs',
    'tests/pre-commit-hook.test.mjs',
  ]);
  assert.ok(selected(['.github/workflows/security.yml']).tests.includes('tests/pre-commit-hook.test.mjs'));
});

test('a docs-only change runs nothing', () => {
  assert.deepEqual(selected(['CONTRIBUTING.md', 'docs/file-format.md']), {
    tests: [],
    typecheck: false,
    specs: false,
    changelog: false,
    tlc: false,
  });
});

test('a desktop source change runs the tests that bundle or import it, and the typecheck', () => {
  const result = selected(['apps/desktop/src/app.ts']);
  assert.deepEqual(result.tests, [
    '.claude/skills/verify-sync/scripts/control-sync.test.mjs',
    'tests/desktop-app.test.mjs',
    'tests/mobile-app.test.mjs',
    'tests/mobile-companions.test.mjs',
    'tests/mobile-sync.test.mjs',
    'tests/mobile-windows.test.mjs',
    'tests/repo-rules.test.mjs',
  ]);
  assert.equal(result.typecheck, true);
});

test("a change to the mobile app's page, Rust commands or Xcode project runs the tests that read it", () => {
  assert.deepEqual(selected(['apps/mobile/src/main.ts']).tests, [
    'tests/mobile-app.test.mjs',
    'tests/mobile-companions.test.mjs',
    'tests/mobile-sync.test.mjs',
    'tests/mobile-windows.test.mjs',
    'tests/stand-in-commands.test.mjs',
  ]);
  assert.deepEqual(selected(['apps/mobile/src-tauri/src/lib.rs']).tests, [
    'tests/mobile-app.test.mjs',
    'tests/stand-in-commands.test.mjs',
  ]);
  assert.deepEqual(selected(['apps/mobile/package.json']).tests, ['tests/mobile-companions.test.mjs']);
  assert.deepEqual(selected(['apps/mobile/src-tauri/Cargo.toml']).tests, [
    'tests/mobile-app.test.mjs',
    'tests/mobile-companions.test.mjs',
  ]);
  assert.deepEqual(selected(['apps/mobile/src-tauri/gen/apple/project.yml']).tests, [
    'tests/mobile-app.test.mjs',
    'tests/mobile-companions.test.mjs',
  ]);
});

test('the CLI checks the signed-out message written by the shared store', () => {
  assert.deepEqual(selected(['packages/sync-rs/src/sync_store.rs']).tests, ['tests/cli.test.mjs']);
});

test('a core change reaches the desktop app and the CLI through @plaintask/core', () => {
  assert.deepEqual(selected(['packages/core/src/inbox.ts']).tests, [
    '.claude/skills/verify-cli/scripts/control-cli.test.mjs',
    '.claude/skills/verify-sync/scripts/control-sync.test.mjs',
    '.claude/skills/verify-sync/scripts/sync-server.test.mjs',
    'tests/catalog.test.ts',
    'tests/claims.test.ts',
    'tests/cli.test.mjs',
    'tests/desktop-app.test.mjs',
    'tests/folder.test.ts',
    'tests/inbox.test.ts',
    'tests/lock.test.mjs',
    'tests/mcp-registry.test.mjs',
    'tests/mobile-app.test.mjs',
    'tests/mobile-companions.test.mjs',
    'tests/mobile-sync.test.mjs',
    'tests/mobile-windows.test.mjs',
    'tests/repo-rules.test.mjs',
    'tests/security.test.mjs',
    'tests/storage.test.ts',
    'tests/suggest.test.ts',
    'tests/sync-conflicts.test.ts',
    'tests/sync-lifecycle.test.ts',
    'tests/sync-merge.test.ts',
    'tests/sync.test.ts',
  ]);
});

test('a TLA+ spec change runs the model checks and the tests that compare code with the specs', () => {
  const result = selected(['specs/DesktopSession.tla']);
  assert.deepEqual(result.tests, [
    'tests/repo-rules.test.mjs',
    'tests/spec-desktop-session.test.mjs',
    'tests/spec-release-phases.test.mjs',
    'tests/spec-skip-without-java.test.mjs',
    'tests/spec-tlc.test.mjs',
  ]);
  assert.equal(result.specs, true);
  assert.equal(result.tlc, true);
});

test('a plan.mjs change needs TLC for the test that compares it with ReleasePhases.tla, but not the model checks', () => {
  const result = selected(['.claude/skills/release/scripts/plan.mjs']);
  assert.deepEqual(result.tests, [
    '.claude/skills/release/scripts/components.test.mjs',
    '.claude/skills/release/scripts/homebrew-wiring.test.mjs',
    '.claude/skills/release/scripts/homebrew.test.mjs',
    '.claude/skills/release/scripts/plan.test.mjs',
    '.claude/skills/release/scripts/release.test.mjs',
    'tests/spec-release-phases.test.mjs',
    'tests/verify-channel.test.mjs',
  ]);
  assert.deepEqual([result.specs, result.tlc], [false, true]);
});

test('a changelog change runs the changelog check and the test that commits it through the hook', () => {
  const result = selected(['apps/desktop/CHANGELOG.md']);
  assert.deepEqual(result.tests, ['tests/pre-commit-hook.test.mjs']);
  assert.equal(result.changelog, true);
});

test('a Tauri Cargo.lock change runs the version check', () => {
  assert.deepEqual(selected(['apps/mobile/src-tauri/Cargo.lock']).tests, [
    'tests/mobile-companions.test.mjs',
    'tests/tauri-versions.test.mjs',
  ]);
  assert.deepEqual(selected(['apps/desktop/src-tauri/Cargo.lock']).tests, ['tests/tauri-versions.test.mjs']);
});

test('a lockfile change, or no base to compare with, runs everything', () => {
  const all = { tests: repo.tests, typecheck: true, specs: true, changelog: true, tlc: true };
  assert.deepEqual(selected(['pnpm-lock.yaml']), all);
  assert.deepEqual(selected(null), all);
});

test("package.json counts as changed unless only the test script's file globs differ", () => {
  const pkg = (test, prepare = 'cp hooks') => JSON.stringify({ scripts: { prepare, test } }, null, 2);
  const before = pkg('node --experimental-strip-types --test a/*.test.mjs "tests/*.test.mjs"');
  assert.equal(
    onlyTestGlobsDiffer(
      before,
      pkg('node --experimental-strip-types --test a/*.test.mjs b/*.test.mjs "tests/*.test.mjs"'),
    ),
    true,
  );
  assert.equal(onlyTestGlobsDiffer(before, pkg('node --test a/*.test.mjs "tests/*.test.mjs"')), false);
  assert.equal(
    onlyTestGlobsDiffer(
      before,
      pkg('node --experimental-strip-types --test --test-concurrency=1 a/*.test.mjs "tests/*.test.mjs"'),
    ),
    false,
  );
  assert.equal(
    onlyTestGlobsDiffer(
      before,
      pkg('node --experimental-strip-types --test a/*.test.mjs "tests/*.test.mjs"', 'cp other'),
    ),
    false,
  );
});

test('a Node version change runs every check', () => {
  assert.deepEqual(selected(['.node-version']), {
    tests: repo.tests,
    typecheck: true,
    specs: true,
    changelog: true,
    tlc: true,
  });
});
