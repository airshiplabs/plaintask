#!/usr/bin/env node
// verify.mjs - what a change must prove before a pull request, and the record that it did.
//   node .claude/skills/verify-change/scripts/verify.mjs <command> [--base <ref>] [--run <id>]
//
//   doctor                    checks this machine for what the gates and the drivers need; prints the fix for each failure
//   plan                      the surfaces the change touches, the skill that drives each, and the gates it must pass
//   gates [--again]           runs each gate, keeps its output under .verify/gates/<tree>/, and exits 1 when one fails
//   up   [--surface <name>]   starts the driver of each planned surface (or the ones named) under the run id
//   down                      stops what `up` started
//   assert --surface <name> "<claim>" -- '<shell command>'
//                             runs the command, records the claim with its exit code and output, and exits as it did;
//                             refused unless `up` has that surface running under the run id
//   proof [--waive '<surface>=<reason>']
//                             writes .verify/proofs/<tree>.json and .md; exits 1 and says what is missing unless every gate
//                             passed and each planned surface has a waiver, or no failed claim and a passing one whose
//                             command runs the surface's driver
//   check                     exit 0 only when a proof for the current tree says proven
//   pr-body                   the `## Proof` section for the pull request description
//
// <tree> is the git tree of the working folder as it is, committed or not, so a proof made before `git commit` holds after it.
// --base defaults to origin/main, --run to "change". Exit 0: done. 1: failed or not proven. 2: usage error.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const ROOT = resolve(dirname(SELF), '../../../..');
const NODE_MAJOR = 22;
const WAIVER_REASON = /^\S.{19,}$/;
const RUN_ID = /^[A-Za-z0-9_-]{1,24}$/;
const KEPT_OUTPUT = 2000;

const skillScript = (skill, file) => `.claude/skills/${skill}/scripts/${file}`;
const DESKTOP = skillScript('verify-desktop', 'control-desktop.mjs');
const CLI = skillScript('verify-cli', 'control-cli.mjs');
const SYNC = skillScript('verify-sync', 'control-sync.mjs');
const APP = skillScript('verify-desktop-app', 'control-app.mjs');
const MOBILE = skillScript('verify-mobile', 'control-mobile.mjs');
const PAGE_SOURCES = ['apps/desktop/src/', 'apps/desktop/build.mjs', 'packages/core/src/', 'packages/design-system/'];

export const SURFACES = {
  'desktop-page': {
    skill: 'verify-desktop',
    driver: DESKTOP,
    proves: 'the desktop page in headless Chrome, with real mouse and key events',
    changed: [/^apps\/desktop\/(src\/|build\.mjs$)/, /^packages\/(core\/src|design-system)\//, /^\.claude\/skills\/verify-desktop\//],
    sources: [...PAGE_SOURCES, '.claude/skills/verify-desktop/'],
    needs: ['chrome'],
    up: run => [[DESKTOP, 'launch', '--run', `${run}-desktop`]],
    down: run => [[DESKTOP, 'cleanup', '--run', `${run}-desktop`]],
  },
  'mobile-page': {
    skill: 'verify-mobile',
    driver: DESKTOP,
    proves: 'the mobile page in headless Chrome on a touch screen',
    changed: [/^apps\/mobile\/(src\/|build\.mjs$)/, /^apps\/desktop\/src\//, /^packages\/design-system\//, /^\.claude\/skills\/verify-desktop\//],
    sources: [...PAGE_SOURCES, 'apps/mobile/src/', 'apps/mobile/build.mjs', '.claude/skills/verify-desktop/'],
    needs: ['chrome'],
    up: run => [[DESKTOP, 'launch', '--app', 'mobile', '--run', `${run}-mobile`]],
    down: run => [[DESKTOP, 'cleanup', '--run', `${run}-mobile`]],
  },
  cli: {
    skill: 'verify-cli',
    driver: CLI,
    proves: 'the plaintask command and its MCP server, as an agent runs them',
    changed: [/^apps\/cli\/(src\/|build\.mjs$|package\.json$)/, /^packages\/core\/src\//, /^\.claude\/skills\/verify-cli\//],
    sources: ['apps/cli/src/', 'apps/cli/build.mjs', 'apps/cli/package.json', 'packages/core/src/', '.claude/skills/verify-cli/'],
    needs: [],
    up: (run, together) => [[CLI, 'launch', '--run', `${run}-cli`, ...(together.includes('desktop-page') ? ['--folder-of', `${run}-desktop`] : [])]],
    down: run => [[CLI, 'cleanup', '--run', `${run}-cli`]],
  },
  sync: {
    skill: 'verify-sync',
    driver: SYNC,
    proves: 'Pro sync between two Macs through the local sync server',
    changed: [/^packages\/core\/src\/(sync|merge|recovery-words)/, /^apps\/desktop\/src\/(settings|sync-net)/, /^apps\/desktop\/src-tauri\/src\/sync_/, /^docs\/sync-protocol\.md$/, /^\.claude\/skills\/verify-(sync|desktop)\//],
    sources: [...PAGE_SOURCES, 'docs/sync-protocol.md', '.claude/skills/verify-sync/', '.claude/skills/verify-desktop/'],
    needs: ['chrome'],
    up: run => [[SYNC, 'up', '--run', `${run}-sync`]],
    down: run => [[SYNC, 'down', '--run', `${run}-sync`]],
  },
  'desktop-app': {
    skill: 'verify-desktop-app',
    driver: APP,
    proves: 'the built Mac app: WKWebView, the Rust file layer and the App Sandbox',
    changed: [/^apps\/desktop\/src-tauri\/(?!target\/|gen\/)/, /^apps\/desktop\/scripts\//, /^\.claude\/skills\/verify-desktop-app\//],
    sources: [...PAGE_SOURCES, 'apps/desktop/src-tauri/', 'apps/desktop/scripts/', '.claude/skills/verify-desktop-app/', '.claude/skills/checking-desktop-app/scripts/'],
    needs: ['cargo'],
    up: run => [[APP, 'build', '--run', `${run}-app`], [APP, 'launch', '--run', `${run}-app`]],
    down: run => [[APP, 'cleanup', '--run', `${run}-app`]],
  },
  'mobile-simulator': {
    skill: 'verify-mobile',
    driver: MOBILE,
    proves: 'the iPhone app in the iOS Simulator, with real touches',
    changed: [/^apps\/mobile\/(src-tauri|native)\//, /^\.claude\/skills\/verify-mobile\//],
    sources: [...PAGE_SOURCES, 'apps/mobile/', '.claude/skills/verify-mobile/'],
    needs: ['cargo', 'xcode', 'xcodegen'],
    up: run => [[MOBILE, 'launch', '--device', 'iphone', '--run', `${run}-sim`]],
    down: run => [[MOBILE, 'cleanup', '--run', `${run}-sim`]],
  },
};

class Usage extends Error {}
class Failed extends Error {}

const sha256 = data => createHash('sha256').update(data).digest('hex');
const short = hash => hash.slice(0, 12);
const paths = root => ({
  verify: join(root, '.verify'),
  assertions: join(root, '.verify/assertions.jsonl'),
  gates: tree => join(root, '.verify/gates', tree),
  gateResults: tree => join(root, '.verify/gates', tree, 'results.json'),
  proof: tree => join(root, '.verify/proofs', `${tree}.json`),
  proofText: tree => join(root, '.verify/proofs', `${tree}.md`),
  up: run => join(root, '.verify', `${run}.up.json`),
});
const readJson = file => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
const writeJson = (file, value) => { fs.mkdirSync(dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n'); };

/** The working folder as one git tree: its id, and each file with the id of its contents. Ignored files are left out. */
export function snapshot(root) {
  const work = fs.mkdtempSync(join(tmpdir(), 'plaintask-verify-'));
  const index = join(work, 'index');
  const git = (args, env = {}) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const staged = { GIT_INDEX_FILE: index };
    git(['add', '-A'], staged);
    const files = git(['ls-files', '-s', '-z'], staged).split('\0').filter(Boolean).map(entry => {
      const [meta, path] = entry.split('\t');
      return { path, blob: meta.split(' ')[1] };
    });
    return { tree: git(['write-tree'], staged).trim(), files };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** One id for everything a surface is built from and driven with. It changes when any of those files does. */
export function sourcesId(surface, files) {
  const prefixes = SURFACES[surface].sources;
  const own = files.filter(file => prefixes.some(prefix => (prefix.endsWith('/') ? file.path.startsWith(prefix) : file.path === prefix)));
  return short(sha256(own.map(file => `${file.blob} ${file.path}`).join('\n')));
}

/** The surfaces a change to these files must be proven on, with the changed files that select each. */
export function surfacesFor(changed) {
  return Object.entries(SURFACES).flatMap(([name, surface]) => {
    const because = changed.filter(path => surface.changed.some(pattern => pattern.test(path)));
    return because.length > 0 ? [{ name, skill: surface.skill, because }] : [];
  });
}

/** The gates a change must pass: each a name and a command run from the repo root. */
export function gatesFor(changed, selection, { testCommand, uiPaths, base }) {
  const touched = pattern => changed.some(path => pattern.test(path));
  return [
    selection.tests.length > 0 && { name: 'tests', command: [...testCommand, ...selection.tests] },
    selection.typecheck && { name: 'typecheck', command: ['pnpm', '-r', 'typecheck'] },
    selection.specs && { name: 'specs', command: ['node', 'specs/check.mjs'] },
    selection.changelog && { name: 'changelog', command: ['node', '.claude/skills/keep-a-changelog/validate.mjs'] },
    touched(/^apps\/desktop\/src-tauri\/(?!target\/|gen\/)/) && { name: 'desktop-rust', command: ['pnpm', '--filter', '@plaintask/desktop', 'check:rust'] },
    touched(/^apps\/mobile\/src-tauri\/(?!target\/|gen\/)/) && { name: 'mobile-rust', command: ['pnpm', '--filter', '@plaintask/mobile', 'check:rust'] },
    changed.some(path => !path.endsWith('.md') && uiPaths.some(pattern => pattern.test(path))) && { name: 'brand', command: ['pnpm', 'exec', 'ghost', 'review', '--base', base] },
  ].filter(Boolean);
}

/** The newest assertion of each claim on each surface. */
export function latestAssertions(lines) {
  const latest = new Map();
  for (const line of lines) latest.set(`${line.surface}\n${line.claim}`, line);
  return [...latest.values()];
}

/** Whether the change is proven, and each thing that is missing when it is not. */
export function verdict({ gates, results, surfaces, sources, assertions, waivers }) {
  const missing = [];
  for (const gate of gates) {
    const result = results?.[gate.name];
    if (!result) missing.push(`gate ${gate.name} has not run on this tree: run \`verify.mjs gates\``);
    else if (result.exit !== 0) missing.push(`gate ${gate.name} failed (exit ${result.exit}): read ${result.log}`);
  }
  const proven = [];
  for (const { name } of surfaces) {
    if (waivers[name]) continue;
    const current = assertions.filter(a => a.surface === name && a.sources === sources[name]);
    const failed = current.filter(a => a.exit !== 0);
    for (const a of failed) missing.push(`${name}: "${a.claim}" failed (exit ${a.exit}): fix it and run the assertion again`);
    if (current.length === 0) missing.push(`${name} has no assertion made on its current sources: load the ${SURFACES[name].skill} skill, drive it, and record each claim with \`verify.mjs assert --surface ${name}\``);
    else if (!current.some(a => a.exit === 0 && a.command.includes(SURFACES[name].driver))) missing.push(`${name} has no passing claim whose command runs its driver ${SURFACES[name].driver}: a command that does not drive the surface proves nothing about it`);
    proven.push(...current);
  }
  return { proven: missing.length === 0, missing, assertions: proven };
}

function parse(argv) {
  const [command, ...rest] = argv;
  const flags = {}, args = [];
  const split = rest.indexOf('--');
  const shell = split === -1 ? null : rest.slice(split + 1).join(' ');
  const own = split === -1 ? rest : rest.slice(0, split);
  for (let i = 0; i < own.length; i++) {
    const word = own[i];
    if (!word.startsWith('--')) { args.push(word); continue; }
    const name = word.slice(2);
    if (name === 'again') { flags.again = true; continue; }
    if (!['base', 'run', 'surface', 'waive'].includes(name)) throw new Usage(`unknown flag ${word}`);
    const value = own[++i];
    if (value === undefined) throw new Usage(`${word} needs a value`);
    if (name === 'surface' || name === 'waive') (flags[name] ??= []).push(value);
    else flags[name] = value;
  }
  return { command, flags, args, shell };
}

function surfaceNamed(name) {
  if (!SURFACES[name]) throw new Usage(`"${name}" is not a surface: ${Object.keys(SURFACES).join(', ')}`);
  return name;
}

async function describe(root, baseRef) {
  const { select, repoContext, testCommand, onlyTestGlobsDiffer } = await import(join(root, 'scripts/select-tests.mjs'));
  const { UI_PATHS } = await import(join(root, 'scripts/check-pr.mjs'));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  let base;
  try { base = git('merge-base', baseRef, 'HEAD'); } catch { throw new Failed(`no merge base with ${baseRef}: fetch it, or pass --base <ref>`); }
  const state = snapshot(root);
  let changed = git('diff', '--name-only', '--no-renames', base, state.tree).split('\n').filter(Boolean);
  const packageJson = fs.readFileSync(join(root, 'package.json'), 'utf8');
  const selected = changed.includes('package.json') && onlyTestGlobsDiffer(git('show', `${base}:package.json`), packageJson) ? changed.filter(path => path !== 'package.json') : changed;
  const selection = select(selected, repoContext());
  const surfaces = surfacesFor(changed);
  return {
    baseRef, base, tree: state.tree, head: git('rev-parse', 'HEAD'), changed, surfaces,
    sources: Object.fromEntries(Object.keys(SURFACES).map(name => [name, sourcesId(name, state.files)])),
    gates: gatesFor(changed, selection, { testCommand: testCommand(JSON.parse(packageJson).scripts.test).command.split(' '), uiPaths: UI_PATHS, base: baseRef }),
  };
}

/** Whether `up` has started this surface under the run id and `down` has not stopped it. */
export function isUp(root, run, surface) {
  return readJson(paths(root).up(run))?.surfaces.includes(surface) === true;
}

const assertionsOf = root => (fs.existsSync(paths(root).assertions) ? fs.readFileSync(paths(root).assertions, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);

function showPlan(plan) {
  const lines = [`base: ${plan.baseRef} (${short(plan.base)})   tree: ${short(plan.tree)}   changed: ${plan.changed.length} file(s)`, '', 'surfaces:'];
  if (plan.surfaces.length === 0) lines.push('  none: this change touches no app, command or server, so the gates are its proof');
  for (const { name, skill, because } of plan.surfaces) lines.push(`  ${name.padEnd(17)} skill ${skill.padEnd(19)} ${because[0]}${because.length > 1 ? ` (+${because.length - 1})` : ''}`);
  lines.push('', 'gates:');
  if (plan.gates.length === 0) lines.push('  none');
  for (const gate of plan.gates) {
    const text = gate.command.join(' ');
    lines.push(`  ${gate.name.padEnd(17)} ${text.length > 110 ? text.slice(0, 107) + '...' : text}`);
  }
  return lines.join('\n');
}

export function runGates(root, plan, again) {
  const p = paths(root), results = (!again && readJson(p.gateResults(plan.tree))) || {};
  fs.mkdirSync(p.gates(plan.tree), { recursive: true });
  for (const gate of plan.gates) {
    if (results[gate.name]?.exit === 0) { console.log(`pass  ${gate.name.padEnd(13)} (kept from ${results[gate.name].at})`); continue; }
    const log = join(p.gates(plan.tree), `${gate.name}.log`), out = fs.openSync(log, 'w'), started = Date.now();
    process.stdout.write(`run   ${gate.name.padEnd(13)} ${gate.command.slice(0, 6).join(' ')}${gate.command.length > 6 ? ' ...' : ''}\n`);
    const ran = spawnSync(gate.command[0], gate.command.slice(1), { cwd: root, stdio: ['ignore', out, out] });
    fs.closeSync(out);
    const exit = ran.error ? 127 : ran.status ?? 1;
    if (ran.error) fs.appendFileSync(log, `\n${gate.command[0]} did not start: ${ran.error.message}\n`);
    results[gate.name] = { command: gate.command.join(' '), exit, ms: Date.now() - started, at: new Date().toISOString(), log: log.slice(root.length + 1), sha256: sha256(fs.readFileSync(log)) };
    writeJson(p.gateResults(plan.tree), results);
    console.log(`${exit === 0 ? 'pass ' : 'FAIL '} ${gate.name.padEnd(13)} exit ${exit} in ${Math.round((Date.now() - started) / 1000)} s   ${results[gate.name].log}`);
  }
  return plan.gates.every(gate => results[gate.name].exit === 0);
}

export function recordAssertion(root, plan, surface, claim, shell) {
  const started = Date.now();
  const ran = spawnSync('/bin/sh', ['-c', shell], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  const output = (ran.stdout ?? '') + (ran.stderr ?? ''), exit = ran.error ? 127 : ran.status ?? 1;
  fs.mkdirSync(paths(root).verify, { recursive: true });
  fs.appendFileSync(paths(root).assertions, JSON.stringify({ at: new Date().toISOString(), surface, claim, command: shell, exit, ms: Date.now() - started,
    output: output.slice(0, KEPT_OUTPUT), sha256: sha256(output), sources: plan.sources[surface], tree: plan.tree }) + '\n');
  process.stdout.write(output);
  console.log(`${exit === 0 ? 'pass' : 'FAIL'}  ${surface}: ${claim}`);
  return exit;
}

function evidenceOf(root, run) {
  if (!fs.existsSync(paths(root).verify)) return [];
  return fs.readdirSync(paths(root).verify).filter(name => name === run || name.startsWith(`${run}-`)).flatMap(name => {
    const folder = join(paths(root).verify, name, 'evidence');
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).filter(file => fs.statSync(join(folder, file)).isFile()).map(file => ({ file: `.verify/${name}/evidence/${file}`, bytes: fs.statSync(join(folder, file)).size, sha256: sha256(fs.readFileSync(join(folder, file))) }));
  });
}

function waiversOf(flags, plan) {
  return Object.fromEntries((flags.waive ?? []).map(text => {
    const at = text.indexOf('='), name = surfaceNamed(text.slice(0, at === -1 ? text.length : at)), reason = at === -1 ? '' : text.slice(at + 1).trim();
    if (!WAIVER_REASON.test(reason)) throw new Usage(`--waive ${name} needs a reason of a few words after "=", such as --waive '${name}=no Xcode on this machine, CI runs it'`);
    if (!plan.surfaces.some(surface => surface.name === name)) throw new Usage(`this change does not touch ${name}, so there is nothing to waive`);
    return [name, reason];
  }));
}

function proofText(proof) {
  const cell = text => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
  const lines = ['## Proof', '', `${proof.proven ? 'Proven' : 'Not proven'} for tree \`${short(proof.tree)}\` at commit \`${short(proof.head)}\`, against \`${proof.baseRef}\`, by \`verify.mjs proof\` on ${proof.at.slice(0, 10)}.`, ''];
  if (proof.gates.length > 0) {
    lines.push('| Gate | Command | Result |', '| --- | --- | --- |');
    for (const gate of proof.gates) lines.push(`| ${gate.name} | \`${cell(gate.command.length > 90 ? gate.command.slice(0, 87) + '...' : gate.command)}\` | ${gate.exit === 0 ? 'pass' : `exit ${gate.exit}`} in ${Math.round(gate.ms / 1000)} s |`);
    lines.push('');
  }
  if (proof.assertions.length > 0) {
    lines.push('| Surface | Claim | Command | Result |', '| --- | --- | --- | --- |');
    for (const a of proof.assertions) lines.push(`| ${a.surface} | ${cell(a.claim)} | \`${cell(a.command)}\` | ${a.exit === 0 ? 'pass' : `exit ${a.exit}`} |`);
    lines.push('');
  }
  if (proof.surfaces.length === 0) lines.push('This change touches no app, command or server: the gates are its proof.', '');
  for (const [name, reason] of Object.entries(proof.waivers)) lines.push(`Not proven on ${name}: ${reason}`, '');
  for (const line of proof.missing) lines.push(`Missing: ${line}`, '');
  return lines.join('\n');
}

export function makeProof(root, plan, flags) {
  const p = paths(root), waivers = waiversOf(flags, plan), results = readJson(p.gateResults(plan.tree));
  const judged = verdict({ gates: plan.gates, results, surfaces: plan.surfaces, sources: plan.sources, assertions: latestAssertions(assertionsOf(root)), waivers });
  const proof = {
    proven: judged.proven, tree: plan.tree, head: plan.head, baseRef: plan.baseRef, base: plan.base, at: new Date().toISOString(),
    surfaces: plan.surfaces.map(surface => ({ ...surface, sources: plan.sources[surface.name] })),
    gates: plan.gates.map(gate => ({ name: gate.name, ...(results?.[gate.name] ?? { command: gate.command.join(' '), exit: null, ms: 0 }) })),
    assertions: judged.assertions, waivers, missing: judged.missing, evidence: evidenceOf(root, flags.run ?? 'change'),
  };
  writeJson(p.proof(plan.tree), proof);
  fs.writeFileSync(p.proofText(plan.tree), proofText(proof));
  return proof;
}

/** Whether the working folder at `root` has a proof that says proven. */
export function checkProof(root) {
  const { tree } = snapshot(root), proof = readJson(paths(root).proof(tree));
  if (!proof) return { ok: false, tree, why: `no proof for tree ${short(tree)}` };
  if (!proof.proven) return { ok: false, tree, why: `the proof for tree ${short(tree)} says not proven: ${proof.missing[0]}` };
  return { ok: true, tree, proof };
}

const found = (command, args = ['--version']) => {
  const ran = spawnSync(command, args, { encoding: 'utf8' });
  return ran.error || ran.status !== 0 ? null : (ran.stdout || ran.stderr).trim().split('\n')[0];
};

function doctor(root, needed) {
  const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const gitConfig = key => spawnSync('git', ['-C', root, 'config', '--get', key], { encoding: 'utf8' }).stdout.trim();
  const hooks = resolve(root, spawnSync('git', ['-C', root, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' }).stdout.trim(), 'hooks');
  const executable = file => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } };
  const checks = [
    { name: 'node', need: true, ok: Number(process.versions.node.split('.')[0]) >= NODE_MAJOR, has: process.versions.node, fix: `install Node ${NODE_MAJOR} or later` },
    { name: 'pnpm', need: true, ok: found('pnpm') !== null, has: found('pnpm'), fix: 'corepack enable pnpm' },
    { name: 'dependencies', need: true, ok: fs.existsSync(join(root, 'node_modules/.modules.yaml')), has: 'node_modules', fix: 'pnpm install' },
    { name: 'git hooks', need: true, ok: ['commit-msg', 'pre-commit'].every(hook => executable(join(hooks, hook))), has: hooks, fix: 'pnpm run prepare' },
    { name: 'commit signing', need: true, ok: gitConfig('commit.gpgsign') === 'true' && gitConfig('user.signingkey') !== '', has: gitConfig('gpg.format') || 'openpgp', fix: 'set commit.gpgsign and user.signingkey; this repo takes signed commits only' },
    { name: 'gh', need: true, ok: found('gh', ['auth', 'status']) !== null, has: 'signed in', fix: 'gh auth login' },
    { name: 'chrome', need: needed.has('chrome'), ok: fs.existsSync(chrome), has: chrome, fix: 'install Google Chrome, or set CHROME to a Chrome or Chromium binary' },
    { name: 'cargo', need: needed.has('cargo'), ok: found('cargo') !== null && found('cargo', ['clippy', '--version']) !== null, has: found('cargo'), fix: 'install Rust with rustup, then `rustup component add clippy`' },
    { name: 'xcode', need: needed.has('xcode'), ok: found('xcodebuild', ['-version']) !== null && found('xcrun', ['simctl', 'help']) !== null, has: found('xcodebuild', ['-version']), fix: 'install Xcode and open it once' },
    { name: 'xcodegen', need: needed.has('xcodegen'), ok: found('xcodegen') !== null, has: found('xcodegen'), fix: 'brew install xcodegen' },
    { name: 'java', need: needed.has('java'), ok: found('java', ['-version']) !== null, has: found('java', ['-version']), fix: 'install a Java 21 runtime; the TLA+ model checks need it' },
    { name: 'ffmpeg', need: false, ok: found('ffmpeg', ['-version']) !== null, has: found('ffmpeg', ['-version']), fix: 'brew install ffmpeg, for a demo screencast' },
  ];
  for (const check of checks) console.log(`${check.ok ? 'ok   ' : check.need ? 'FAIL ' : 'skip '} ${check.name.padEnd(15)} ${check.ok ? check.has : `${check.need ? '' : 'not needed by this change; '}fix: ${check.fix}`}`);
  return checks.every(check => check.ok || !check.need);
}

function runDrivers(root, steps) {
  for (const [script, ...args] of steps) {
    console.log(`$ node ${script} ${args.join(' ')}`);
    const ran = spawnSync(process.execPath, [join(root, script), ...args], { cwd: root, stdio: 'inherit' });
    if (ran.status !== 0) return false;
  }
  return true;
}

async function main(argv) {
  const { command, flags, args, shell } = parse(argv);
  const run = flags.run ?? 'change', baseRef = flags.base ?? 'origin/main';
  if (!RUN_ID.test(run)) throw new Usage(`run id "${run}" must be 1 to 24 letters, digits, - or _`);
  if (!command || command === 'help') { console.log(fs.readFileSync(SELF, 'utf8').split('\n').slice(1).filter((line, i, all) => all.slice(0, i + 1).every(l => l.startsWith('//'))).map(line => line.replace(/^\/\/ ?/, '')).join('\n')); return 0; }
  if (command === 'check') {
    const checked = checkProof(ROOT);
    console.log(checked.ok ? `proven: tree ${short(checked.tree)}` : `not proven: ${checked.why}`);
    return checked.ok ? 0 : 1;
  }
  if (command === 'down') {
    const started = readJson(paths(ROOT).up(run));
    if (!started) { console.log(`run "${run}" has nothing up`); return 0; }
    const stopped = started.surfaces.map(name => runDrivers(ROOT, SURFACES[name].down(run))).every(Boolean);
    fs.rmSync(paths(ROOT).up(run), { force: true });
    return stopped ? 0 : 1;
  }
  const plan = await describe(ROOT, baseRef);
  if (command === 'plan') {
    console.log(showPlan(plan));
    console.log(`\nnext: verify.mjs gates${plan.surfaces.length > 0 ? ', then verify.mjs up, then drive each surface with its skill' : ''}, then verify.mjs proof`);
    return 0;
  }
  if (command === 'doctor') {
    const names = (flags.surface ?? plan.surfaces.map(surface => surface.name)).map(surfaceNamed);
    const needed = new Set(names.flatMap(name => SURFACES[name].needs));
    if (plan.gates.some(gate => gate.name === 'specs')) needed.add('java');
    if (plan.gates.some(gate => gate.name.endsWith('-rust'))) needed.add('cargo');
    if (plan.gates.some(gate => gate.name === 'tests')) needed.add('chrome');
    return doctor(ROOT, needed) ? 0 : 1;
  }
  if (command === 'gates') return runGates(ROOT, plan, flags.again === true) ? 0 : 1;
  if (command === 'up') {
    const names = (flags.surface ?? plan.surfaces.map(surface => surface.name)).map(surfaceNamed);
    if (names.length === 0) { console.log('this change touches no surface: nothing to start'); return 0; }
    if (fs.existsSync(paths(ROOT).up(run))) throw new Failed(`run "${run}" is already up: \`verify.mjs down --run ${run}\` first, or pick another --run`);
    const started = [];
    for (const name of names) {
      writeJson(paths(ROOT).up(run), { surfaces: [...started, name] });
      if (!runDrivers(ROOT, SURFACES[name].up(run, names))) throw new Failed(`${name} did not start: fix what its driver said, then \`verify.mjs down --run ${run}\` and \`up\` again`);
      started.push(name);
    }
    for (const name of names) console.log(`up: ${name.padEnd(17)} load the ${SURFACES[name].skill} skill to drive it`);
    return 0;
  }
  if (command === 'assert') {
    const [claim] = args, surface = surfaceNamed(flags.surface?.[0] ?? '');
    if (!claim || args.length > 1) throw new Usage('assert takes one quoted claim');
    if (!shell) throw new Usage("assert needs the command that proves the claim after --, such as -- 'node control-cli.mjs file | cmp - expected.md'");
    if (!isUp(ROOT, run, surface)) throw new Failed(`${surface} is not up under run "${run}", and a claim is recorded only while its surface runs: \`verify.mjs up --run ${run} --surface ${surface}\`, drive it, then assert`);
    return recordAssertion(ROOT, plan, surface, claim, shell);
  }
  if (command === 'proof' || command === 'pr-body') {
    const proof = command === 'proof' ? makeProof(ROOT, plan, flags) : readJson(paths(ROOT).proof(plan.tree));
    if (!proof) throw new Failed(`no proof for tree ${short(plan.tree)}: run \`verify.mjs proof\``);
    console.log(proofText(proof));
    if (command === 'proof') console.log(`wrote ${paths(ROOT).proof(plan.tree).slice(ROOT.length + 1)}`);
    return proof.proven ? 0 : 1;
  }
  throw new Usage(`unknown command "${command}"`);
}

if (process.argv[1] === SELF) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    if (!(error instanceof Usage) && !(error instanceof Failed)) throw error;
    console.error(`verify: ${error.message}`);
    process.exit(error instanceof Usage ? 2 : 1);
  }
}
