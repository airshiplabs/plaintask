// verify.test.mjs - verify.mjs on throwaway git repos: which surfaces and gates a change selects, when a proof says
// proven, and that the proof follows the files and not the commit.
//   node --test .claude/skills/verify-change/scripts/verify.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { SURFACES, checkProof, gatesFor, isUp, latestAssertions, makeProof, recordAssertion, runGates, snapshot, sourcesId, surfacesFor, verdict } from './verify.mjs';

function repo(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'plaintask-verify-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(root, '.empty-gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { env, encoding: 'utf8' });
  const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  git('init', '-q');
  for (const [path, text] of Object.entries({ '.gitignore': '.verify/\n', ...files })) write(path, text);
  git('add', '-A');
  git('commit', '-q', '-m', 'chore: start');
  return { root, git, write };
}

const planOf = (root, { surfaces = [], gates = [] } = {}) => {
  const state = snapshot(root);
  return { baseRef: 'main', base: 'b'.repeat(40), head: 'a'.repeat(40), tree: state.tree, changed: [], gates,
    surfaces: surfaces.map(name => ({ name, skill: SURFACES[name].skill, because: ['x'] })),
    sources: Object.fromEntries(Object.keys(SURFACES).map(name => [name, sourcesId(name, state.files)])) };
};
const names = found => found.map(item => item.name);
const PASS = { name: 'tests', command: [process.execPath, '-e', 'console.log("1 test passed")'] };
const FAIL = { name: 'tests', command: [process.execPath, '-e', 'console.log("1 test failed"); process.exit(3)'] };
const driven = check => `test -n ${SURFACES.cli.driver} && ${check}`;

test('a change selects the surfaces it can break, and a change to docs selects none', () => {
  assert.deepEqual(names(surfacesFor(['docs/positioning.md', 'README.md', 'tests/cli.test.mjs'])), []);
  assert.deepEqual(names(surfacesFor(['packages/core/src/inbox.ts'])), ['desktop-page', 'cli']);
  assert.deepEqual(names(surfacesFor(['packages/core/src/sync-merge.ts'])), ['desktop-page', 'cli', 'sync']);
  assert.deepEqual(names(surfacesFor(['apps/desktop/src/app.css'])), ['desktop-page', 'mobile-page']);
  assert.deepEqual(names(surfacesFor(['apps/desktop/src/settings.ts'])), ['desktop-page', 'mobile-page', 'sync']);
  assert.deepEqual(names(surfacesFor(['apps/cli/src/mcp.ts'])), ['cli']);
  assert.deepEqual(names(surfacesFor(['apps/desktop/src-tauri/src/inbox_file.rs'])), ['desktop-app']);
  assert.deepEqual(names(surfacesFor(['apps/desktop/src-tauri/target/release/plaintask'])), []);
  assert.deepEqual(names(surfacesFor(['apps/mobile/native/rules.ts'])), ['mobile-simulator']);
});

test('a change to a driver selects the surface it drives', () => {
  for (const [name, surface] of Object.entries(SURFACES)) {
    const script = surface.up('r', [])[0][0];
    assert.equal(surface.driver, script, `${name} names a driver its \`up\` does not start`);
    assert.ok(names(surfacesFor([script])).includes(name), `${script} does not select ${name}`);
    assert.ok(surface.sources.some(prefix => script.startsWith(prefix)), `${name}'s sources leave out its driver ${script}`);
  }
});

test('gates follow the changed files', () => {
  const none = { tests: [], typecheck: false, specs: false, changelog: false };
  const options = { testCommand: ['node', '--test'], uiPaths: [/^apps\/desktop\/src\//], base: 'origin/main' };
  assert.deepEqual(gatesFor(['README.md'], none, options), []);
  assert.deepEqual(names(gatesFor(['apps/desktop/src-tauri/src/main.rs'], { ...none, tests: ['tests/a.test.mjs'], typecheck: true }, options)), ['tests', 'typecheck', 'desktop-rust']);
  assert.deepEqual(gatesFor(['x'], { ...none, tests: ['tests/a.test.mjs', 'tests/b.test.ts'] }, options)[0].command, ['node', '--test', 'tests/a.test.mjs', 'tests/b.test.ts']);
  assert.deepEqual(names(gatesFor(['apps/desktop/src/app.css'], none, options)), ['brand']);
  assert.deepEqual(names(gatesFor(['apps/desktop/src/notes.md'], none, options)), []);
  assert.deepEqual(names(gatesFor(['apps/mobile/src-tauri/src/lib.rs'], none, options)), ['mobile-rust']);
});

test('a verdict is proven only with every gate passed and every surface asserted on its current sources', () => {
  const gates = [PASS], surfaces = [{ name: 'cli' }], sources = { cli: 'now' }, passed = { tests: { exit: 0, log: 'l' } };
  const claim = (exit, at = 'now') => ({ surface: 'cli', claim: 'capture adds a line', command: `node ${SURFACES.cli.driver} file | grep -qx x`, exit, sources: at });
  const judge = more => verdict({ gates, results: passed, surfaces, sources, assertions: [claim(0)], waivers: {}, ...more });
  assert.equal(judge().proven, true);
  assert.match(judge({ results: null }).missing[0], /gate tests has not run/);
  assert.match(judge({ results: { tests: { exit: 1, log: 'l' } } }).missing[0], /gate tests failed \(exit 1\)/);
  assert.match(judge({ assertions: [] }).missing[0], /cli has no assertion/);
  assert.match(judge({ assertions: [claim(0, 'before an edit')] }).missing[0], /cli has no assertion made on its current sources/);
  assert.match(judge({ assertions: [claim(0), { ...claim(1), claim: 'done ticks it' }] }).missing[0], /"done ticks it" failed/);
  assert.match(judge({ assertions: [{ ...claim(0), command: 'true' }] }).missing[0], /cli has no passing claim whose command runs its driver \S+control-cli\.mjs/);
  assert.match(judge({ assertions: [{ ...claim(0), command: 'true' }, { ...claim(1), claim: 'done ticks it' }] }).missing.join('\n'), /no passing claim whose command runs its driver/);
  assert.equal(judge({ assertions: [claim(0), { ...claim(0), claim: 'the build has no channel', command: 'true' }] }).proven, true);
  assert.equal(judge({ assertions: [], waivers: { cli: 'the command is not built on this host' } }).proven, true);
  assert.equal(verdict({ gates: [], results: null, surfaces: [], sources: {}, assertions: [], waivers: {} }).proven, true);
});

test('a claim asserted again replaces its earlier result', () => {
  const first = { surface: 'cli', claim: 'c', exit: 1 }, again = { surface: 'cli', claim: 'c', exit: 0 }, other = { surface: 'sync', claim: 'c', exit: 1 };
  assert.deepEqual(latestAssertions([first, other, again]), [again, other]);
});

test('the tree follows the files: a commit keeps it, an edit and a new file change it, an ignored file does not', t => {
  const { root, git, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  const start = snapshot(root).tree;
  write('apps/cli/src/cli.ts', 'two\n');
  const edited = snapshot(root).tree;
  assert.notEqual(edited, start);
  assert.equal(git('status', '--porcelain').trim(), 'M apps/cli/src/cli.ts', 'the snapshot staged a file in the real index');
  git('commit', '-q', '-am', 'fix: two');
  assert.equal(snapshot(root).tree, edited);
  write('.verify/x/evidence/shot.png', 'png');
  assert.equal(snapshot(root).tree, edited);
  write('apps/cli/src/new.ts', 'new\n');
  assert.notEqual(snapshot(root).tree, edited);
});

test('an edit that keeps a file\'s size and modified time still changes the tree', t => {
  const { root, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  const file = join(root, 'apps/cli/src/cli.ts'), { atime, mtime } = statSync(file), start = snapshot(root).tree;
  write('apps/cli/src/cli.ts', 'two\n');
  utimesSync(file, atime, mtime);
  assert.notEqual(snapshot(root).tree, start);
});

test('a surface\'s sources change with its own files only', t => {
  const { root, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n', 'apps/desktop/src/app.ts': 'one\n', 'README.md': 'one\n' });
  const before = snapshot(root).files;
  write('README.md', 'two\n');
  write('apps/desktop/src/app.ts', 'two\n');
  const after = snapshot(root).files;
  assert.equal(sourcesId('cli', after), sourcesId('cli', before));
  assert.notEqual(sourcesId('desktop-page', after), sourcesId('desktop-page', before));
});

test('a proof is proven after a passing gate and a passing assertion, and stays proven through the commit', t => {
  const { root, git, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  write('apps/cli/src/cli.ts', 'two\n');
  const plan = planOf(root, { surfaces: ['cli'], gates: [PASS] });
  assert.equal(checkProof(root).ok, false);
  assert.equal(makeProof(root, plan, {}).proven, false);
  assert.match(checkProof(root).why, /not proven: gate tests has not run/);

  assert.equal(runGates(root, plan, false), true);
  assert.match(readFileSync(join(root, '.verify/gates', plan.tree, 'tests.log'), 'utf8'), /1 test passed/);
  assert.equal(recordAssertion(root, plan, 'cli', 'the file reads two', 'grep -q two apps/cli/src/cli.ts'), 0);
  assert.match(makeProof(root, plan, {}).missing[0], /cli has no passing claim whose command runs its driver/);
  assert.equal(checkProof(root).ok, false);
  assert.equal(recordAssertion(root, plan, 'cli', 'the file reads two', driven('grep -q two apps/cli/src/cli.ts')), 0);
  const proof = makeProof(root, plan, {});
  assert.equal(proof.proven, true);
  assert.equal(proof.assertions[0].command, driven('grep -q two apps/cli/src/cli.ts'));
  assert.match(readFileSync(join(root, '.verify/proofs', `${plan.tree}.md`), 'utf8'), /\| cli \| the file reads two \| `test -n \S+control-cli\.mjs && grep -q two apps\/cli\/src\/cli.ts` \| pass \|/);
  assert.equal(checkProof(root).ok, true);

  git('commit', '-q', '-am', 'fix: two');
  assert.equal(checkProof(root).ok, true, 'the commit of the proven files lost the proof');
  write('apps/cli/src/cli.ts', 'three\n');
  assert.match(checkProof(root).why, /no proof for tree/);
});

test('a failing gate or a failing assertion keeps the proof unproven, and says which', t => {
  const { root, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  write('apps/cli/src/cli.ts', 'two\n');
  const failing = planOf(root, { surfaces: ['cli'], gates: [FAIL] });
  assert.equal(runGates(root, failing, false), false);
  assert.equal(recordAssertion(root, failing, 'cli', 'the file reads three', 'grep -q three apps/cli/src/cli.ts'), 1);
  const proof = makeProof(root, failing, {});
  assert.equal(proof.proven, false);
  assert.match(proof.missing.join('\n'), /gate tests failed \(exit 3\)/);
  assert.match(proof.missing.join('\n'), /cli: "the file reads three" failed \(exit 1\)/);

  const fixed = planOf(root, { surfaces: ['cli'], gates: [PASS] });
  assert.equal(runGates(root, fixed, false), true, 'a gate that failed was not run again');
  assert.equal(recordAssertion(root, fixed, 'cli', 'the file reads three', driven('grep -q two apps/cli/src/cli.ts')), 0);
  assert.equal(makeProof(root, fixed, {}).proven, true);
});

test('an assertion made before a surface\'s sources changed does not count', t => {
  const { root, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  recordAssertion(root, planOf(root, { surfaces: ['cli'] }), 'cli', 'the file reads one', 'true');
  write('apps/cli/src/cli.ts', 'two\n');
  const proof = makeProof(root, planOf(root, { surfaces: ['cli'] }), {});
  assert.equal(proof.proven, false);
  assert.match(proof.missing[0], /cli has no assertion made on its current sources/);
});

test('a surface is up from `up` until `down`, under its own run id only', t => {
  const { root, write } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  assert.equal(isUp(root, 'change', 'cli'), false);
  write('.verify/change.up.json', JSON.stringify({ surfaces: ['desktop-page', 'cli'] }));
  assert.equal(isUp(root, 'change', 'cli'), true);
  assert.equal(isUp(root, 'change', 'sync'), false);
  assert.equal(isUp(root, 'other', 'cli'), false);
  rmSync(join(root, '.verify/change.up.json'));
  assert.equal(isUp(root, 'change', 'cli'), false);
});

test('a waiver needs a surface the change touches and a reason, and shows in the proof', t => {
  const { root } = repo(t, { 'apps/cli/src/cli.ts': 'one\n' });
  const plan = planOf(root, { surfaces: ['mobile-simulator'] });
  assert.throws(() => makeProof(root, plan, { waive: ['mobile-simulator=later'] }), /needs a reason/);
  assert.throws(() => makeProof(root, plan, { waive: ['cli=the command is not part of this change'] }), /does not touch cli/);
  const proof = makeProof(root, plan, { waive: ['mobile-simulator=no Xcode on this host; the iOS job runs it'] });
  assert.equal(proof.proven, true);
  assert.match(readFileSync(join(root, '.verify/proofs', `${plan.tree}.md`), 'utf8'), /Not proven on mobile-simulator: no Xcode on this host/);
});
