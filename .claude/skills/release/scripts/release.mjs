#!/usr/bin/env node
// release.mjs - every deterministic step of a Plaintask release: the macOS desktop app, or the CLI. Run from anywhere inside the repo.
// Every subcommand but survey takes --component desktop|cli and acts on that one; with no --component it is desktop.
//   node release.mjs survey                                      which components need a release, from origin/main; read-only
//   node release.mjs status    [--version V]                     where a release stands; read-only
//   node release.mjs preflight                                   one-time setup and repo checks, then the quality gates; a check with "warn" passes
//   node release.mjs plan      [--version V] [--entries FILE]    commits and changelog entries since the last release tag, and the next version
//   node release.mjs cut       --version V --entries FILE [--date YYYY-MM-DD] [--dry-run]
//                                                                adds the entries, cuts apps/desktop/CHANGELOG.md, writes the four version manifests
//   node release.mjs check     --version V                       the changelog must pass its format and hold V; the manifests must equal V
//   node release.mjs pr        --version V --entries FILE [--date YYYY-MM-DD] [--dry-run]
//                                                                release branch, signed commit, pull request, CI, squash merge
//   node release.mjs build     --version V --sha SHA [--identity NAME|HASH]
//                                                                builds at SHA; signs, packages, notarizes, staples the DMG
//   node release.mjs build     --version V --adhoc               rehearsal: ad-hoc build of the current checkout, no notarization
//   node release.mjs verify    --version V [--adhoc]             checks the built DMG; writes verify.json
//   node release.mjs qa        --version V --verdict ready|blocked --report FILE [--blockers N,N] [--issues N,N]
//                                                                records the QA run of the verified build; writes qa.json
//   node release.mjs stage     --version V [--dry-run]           signed tag, tag push, Sparkle signature and appcast, draft GitHub release with the assets
//   node release.mjs publish   --version V [--dry-run]           publishes the draft as the latest release, downloads the assets, compares them, then checks the Sparkle feed
// With --component cli: build bundles apps/cli at SHA and packs the npm tarball (no --adhoc, no --identity); verify installs the tarball and runs it;
// there is no qa; stage makes a draft GitHub release with --latest=false (make_latest false); publish runs publish-cli.yml (npm, the MCP Registry, then the Sparkle feed check), publishes the draft still not latest, and checks the feed again.
// Output: one JSON object on stdout (survey: a list), or nothing. Diagnostics and the output of wrapped tools go to stderr.
// --dry-run prints "would run: <command>" for each command that changes something, and runs the read-only ones.
// The changelog format, its scripts, and the desktop-v<V> tag name belong to .claude/skills/keep-a-changelog/.
// Desktop files: dist/release/entries.json holds the changelog entries a release adds. dist/release/<V>/ holds the DMG, SHA256SUMS.txt, appcast.xml, build.json, verify.json, qa.json, qa-report.md,
// app-notary-log.json, notary-log.json, release-notes.md and release-report.md.
// The app updates itself through Sparkle from appcast.xml on this repo's latest release, which offers the release's DMG. An --adhoc rehearsal uses dist/release/<V>-adhoc/ and can never be staged.
// CLI files: dist/release/cli-v<V>/ holds plaintask.mjs, plaintask-<V>.tgz, SHA256SUMS.txt, build.json, verify.json, release-notes.md and release-report.md.
// Exit 0: done. Exit 1: a check failed; do not go on. Exit 2: usage error or a missing prerequisite.
// Exit 3: outside work (CI, notarization) is still running; run the same command again.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  APPCAST_NAME, appcastXml, assessArtifact, CHECKSUMS_NAME, edSignatureProblems, parseSignUpdate, plistString, SPARKLE_INSTALLER, checksumLine, DMG_IDENTIFIER, dmgName, launchVerdict, NOTARY_STATE, notarizationProblems, notaryOutcome,
  parseCodesignDisplay, pickIdentity, PRODUCT_NAME, SIGNATURE, tauriEnv, VERIFY_CHANNEL_MARK,
} from './artifact.mjs';
import { appendFooter, sessionFooter } from '../../pr-session-footer/session-footer.mjs';
import { componentFor, MOVED_TAGS_FILE, tagName, validate as validateChangelog } from '../../keep-a-changelog/changelog.mjs';
import { cutRelease, entriesOf, releaseBody, render, validateAdditions } from './changelog.mjs';
import { CLI_DIR, CLI_FILE, CLI_PACKAGE, CLI_TARBALL_FILES, cliTarball, COMPONENTS } from './components.mjs';
import {
  classifyCommit, compareVersions, derivePhase, INITIAL_VERSION, latestVersionTag, nextTask, nextVersion, parseVersion,
  readManifestVersion, releaseNeed, setManifestVersion,
} from './plan.mjs';

const REPO = 'airshiplabs/plaintask';
const BASE = 'origin/main';
const REQUIRED_CHECK = 'test';
const NOTARY_PROFILE = 'plaintask-notary';
/**
 * The component this run releases (components.mjs), and what follows from it. main() sets them once, before the command
 * runs; survey sets them once per component.
 * - RELEASE_PATHS: a commit that touches none of these paths is not part of the component's release.
 * - TAG_PREFIX: from the keep-a-changelog skill; desktop version 0.1.0 is the tag desktop-v0.1.0.
 * - MOVED_TAGS_PATH: the releases tagged other than <prefix><version>, from MOVED_TAGS_FILE next to the changelog: { "<version>": "<tag>" }.
 * - BRANCH_PREFIX: the release branch: no "/" and no "." (0.1.0 is 0-1-0).
 */
let component;
let CHANGELOG;
let MANIFESTS;
let RELEASE_PATHS;
let TAG_PREFIX;
let MOVED_TAGS_PATH;
let BRANCH_PREFIX;
function useComponent(id) {
  component = COMPONENTS[id];
  CHANGELOG = component.changelog;
  MANIFESTS = component.manifests;
  RELEASE_PATHS = component.paths;
  TAG_PREFIX = componentFor(CHANGELOG).tagPrefix;
  MOVED_TAGS_PATH = `${componentFor(CHANGELOG).dir}/${MOVED_TAGS_FILE}`;
  BRANCH_PREFIX = `chore--release-${TAG_PREFIX}`;
}
useComponent(COMPONENTS.desktop.id);
const isCli = () => component.id === COMPONENTS.cli.id;
const parseMoved = (text) => (text === null ? {} : JSON.parse(text));
const movedTags = () => parseMoved(readWorktree(MOVED_TAGS_PATH));
const tagFor = (version) => tagName(TAG_PREFIX, version, movedTags());
const branchFor = (version) => `${BRANCH_PREFIX}${version.replaceAll('.', '-')}`;
/** The version a release branch name holds, or null for any other branch name. */
const branchVersion = (name) => (name.startsWith(BRANCH_PREFIX) && parseVersion(name.slice(BRANCH_PREFIX.length).replaceAll('-', '.')) ? name.slice(BRANCH_PREFIX.length).replaceAll('-', '.') : null);
const titleFor = (version) => component.title(version);
const HOOKS = Object.freeze(['commit-msg', 'pre-commit']);
const CHANGELOG_VALIDATOR = '.claude/skills/keep-a-changelog/validate.mjs';
const CARGO_MANIFEST = 'apps/desktop/src-tauri/Cargo.toml';
const ENTITLEMENTS = 'apps/desktop/src-tauri/Entitlements.plist';
const INFO_PLIST = 'apps/desktop/src-tauri/Info.plist';
/** Sparkle's tools, which apps/desktop/scripts/sparkle.mjs downloads. The EdDSA key they use is in the login Keychain. */
const SPARKLE_BIN = 'apps/desktop/src-tauri/sparkle-bin';
const FEED_URL = `https://github.com/${REPO}/releases/latest/download/appcast.xml`;
/** Last step of publish: the latest release must be a desktop-v* release that carries appcast.xml. */
const FEED_CHECK = 'scripts/check-latest-release.mjs';
const APP_BUNDLE = `apps/desktop/src-tauri/target/release/bundle/macos/${PRODUCT_NAME}.app`;
const APP_BINARY = 'Contents/MacOS/plaintask';
const HOST_TRIPLE = 'aarch64-apple-darwin';
const NODE_MAJOR = 22;
const NOTARY_IN_PROGRESS = 'In Progress';
const NOTARY_ACCEPTED = 'Accepted';
const LAUNCH_LIMIT_MS = 15000;
const CI_LIMIT_MS = 20 * 60 * 1000;
const MERGE_LIMIT_MS = 2 * 60 * 1000;
const PUBLISH_WORKFLOW = 'publish-cli.yml';
const PUBLISH_LIMIT_MS = 30 * 60 * 1000;
// How often to ask GitHub again while waiting. Tests set RELEASE_POLL_MS to keep the wait short.
const POLL_MS = Number(process.env.RELEASE_POLL_MS ?? 10000);

const SEE = Object.freeze({
  setup: '.claude/skills/release/references/setup.md',
  recovery: '.claude/skills/release/references/recovery.md',
  rules: '.claude/skills/release/references/changelog.md',
  skill: '.claude/skills/release/SKILL.md',
});
const EXIT = Object.freeze({ failed: 1, usage: 2, pending: 3 });
const USAGE = 'usage: release.mjs <survey|status|preflight|plan|cut|check|pr|build|verify|qa|stage|publish> [--component desktop|cli] [--version V] [--entries FILE] [--sha SHA] [--date YYYY-MM-DD] [--identity NAME|HASH] [--verdict ready|blocked] [--report FILE] [--blockers N,N] [--issues N,N] [--adhoc] [--dry-run]';

/** A stop with an exit code. `see` names the skill file that explains what to do next. */
class Stop extends Error {
  constructor(code, message, see) {
    super(see ? `${message}\nsee ${see}` : message);
    this.code = code;
  }
}
const fail = (message, see = SEE.recovery) => { throw new Stop(EXIT.failed, message, see); };
const missing = (message, see = SEE.setup) => { throw new Stop(EXIT.usage, message, see); };
const pending = (message) => { throw new Stop(EXIT.pending, `${message}; run the same command again`, SEE.recovery); };

let dryRun = false;
let root = process.cwd();

// ---- running commands ----

/** Runs a command in the repo root. Never throws: a command that cannot start has status 127 and `notFound`. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
  if (result.error) return { status: 127, stdout: '', stderr: `cannot run ${command}: ${result.error.code}`, notFound: true };
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Runs a command that must succeed and returns its stdout. The wrapped tool's own error text is passed on. */
function must(command, args, options) {
  const result = run(command, args, options);
  if (result.notFound) missing(result.stderr);
  if (result.status !== 0) fail(`${command} ${args.join(' ')}: exit ${result.status}\n${(result.stderr || result.stdout).trim()}`);
  return result.stdout;
}

/** Runs a command that changes something; with --dry-run, prints it instead. */
function change(command, args, options) {
  if (dryRun) {
    console.error(`would run: ${[command, ...args].join(' ')}`);
    return '';
  }
  return must(command, args, options);
}

/** Runs a long command with its output sent to stderr as it comes. Returns the exit status. */
function stream(command, args, options = {}) {
  console.error(`$ ${[command, ...args].join(' ')}`);
  const result = spawnSync(command, args, { cwd: root, stdio: ['ignore', 2, 2], ...options });
  if (result.error) missing(`cannot run ${command}: ${result.error.code}`);
  return result.status ?? 1;
}

function mustStream(command, args, options) {
  const status = stream(command, args, options);
  if (status !== 0) fail(`${command} ${args.join(' ')}: exit ${status}`);
}

const print = (value) => console.log(JSON.stringify(value, null, 2));
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Calls `probe` every POLL_MS until it returns something other than undefined. Exit 3 after `limitMs`. */
function waitFor(what, limitMs, probe) {
  const deadline = Date.now() + limitMs;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() >= deadline) pending(`${what} did not finish within ${Math.round(limitMs / 60000)} min`);
    sleep(POLL_MS);
  }
}

// ---- files ----

const inRoot = (path) => join(root, path);
const outDir = (version, adhoc = false) => inRoot(`dist/release/${component.outPrefix}${version}${adhoc ? '-adhoc' : ''}`);
const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const sha256Of = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const asset = (name) => readFileSync(new URL(`../assets/${name}`, import.meta.url), 'utf8');

/** Today's date in UTC, as the keep-a-changelog skill dates a release. */
const today = () => new Date().toISOString().slice(0, 10);

// ---- git ----

const git = (...args) => must('git', args).trim();
const fetchMain = () => must('git', ['fetch', '--quiet', '--tags', 'origin', 'main']);
const mainSha = () => git('rev-parse', BASE);
const headSha = () => git('rev-parse', 'HEAD');
const treeIsClean = () => git('status', '--porcelain') === '';

/** A file's text at a ref, or null when the ref has no such file. */
function showAt(ref, path) {
  const result = run('git', ['show', `${ref}:${path}`]);
  return result.status === 0 ? result.stdout : null;
}

function requireCleanTree() {
  if (treeIsClean()) return;
  if (dryRun) console.error('note: the working tree is not clean; a run without --dry-run stops here');
  else fail('the working tree is not clean: commit or remove the changes, then run again', SEE.skill);
}

function lastReleaseVersion() {
  const versionOf = Object.fromEntries(Object.entries(movedTags()).map(([version, tag]) => [tag, `${TAG_PREFIX}${version}`]));
  const tags = git('tag', '--list', `${TAG_PREFIX}*`, '--merged', BASE).split('\n').filter(Boolean);
  return latestVersionTag(tags.map((tag) => versionOf[tag] ?? tag), TAG_PREFIX);
}

/** The commit a tag on origin points at (annotated tags peeled), or null when origin has no such tag. */
function remoteTagSha(tag) {
  const lines = git('ls-remote', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`).split('\n').filter(Boolean);
  const peeled = lines.find((line) => line.endsWith('^{}')) ?? lines[0];
  return peeled ? peeled.split('\t')[0] : null;
}

/** The app version each manifest records at a ref (null for a manifest the ref does not have). */
function manifestVersionsAt(read) {
  return MANIFESTS.map(({ kind, path }) => {
    const text = read(path);
    return { path, version: text === null ? null : readManifestVersion(kind, text) };
  });
}

// ---- GitHub ----

function ghJson(args) {
  const result = run('gh', args);
  if (result.notFound) missing(result.stderr);
  if (result.status !== 0) fail(`gh ${args.join(' ')}: exit ${result.status}\n${result.stderr.trim()}`);
  return JSON.parse(result.stdout);
}

/** The line scripts/check-latest-release.mjs prints when the Sparkle feed is intact. */
function requireSparkleFeed() {
  const line = must(process.execPath, [inRoot(FEED_CHECK)]).trim();
  console.error(line);
  return line;
}

/** The newest pull request from the release branch, or null. */
function findPr(version) {
  const [pr] = ghJson(['pr', 'list', '--head', branchFor(version), '--state', 'all', '--limit', '1', '--json', 'number,state,url,mergeCommit,headRefOid']);
  return pr ?? null;
}

const BUG_TYPE = 'Bug';

/** The open issues of type Bug. A release ships with none. */
const openBugs = () => ghJson(['issue', 'list', '--repo', REPO, '--state', 'open', '--type', BUG_TYPE, '--limit', '100', '--json', 'number,title']);
const listBugs = (bugs) => bugs.map(({ number, title }) => `#${number} ${title}`).join(', ');
const BUG_FIX = 'fix and close each one, then run again';
const bugsBlock = (bugs) => `open issues of type ${BUG_TYPE} block a release: ${listBugs(bugs)}: ${BUG_FIX}`;

function requireNoOpenBugs() {
  const bugs = openBugs();
  if (bugs.length > 0) fail(bugsBlock(bugs));
}

/** The GitHub release for a version's tag (drafts included), or null when there is none. */
function viewRelease(version) {
  const args = ['release', 'view', tagFor(version), '--json', 'isDraft,url,tagName,assets,publishedAt'];
  const result = run('gh', args);
  if (result.notFound) missing(result.stderr);
  if (result.status === 0) return JSON.parse(result.stdout);
  if (/release not found/i.test(result.stderr)) return null;
  return fail(`gh ${args.join(' ')}: exit ${result.status}\n${result.stderr.trim()}`);
}

/** The required check's state on a commit: 'none' (no run yet), 'pending', 'pass', or 'fail'. */
function ciState(sha) {
  const runs = ghJson(['api', `repos/${REPO}/commits/${sha}/check-runs`]).check_runs.filter((check) => check.name === REQUIRED_CHECK);
  if (runs.length === 0) return 'none';
  if (runs.some((check) => check.status !== 'completed')) return 'pending';
  return runs.every((check) => ['success', 'skipped', 'neutral'].includes(check.conclusion)) ? 'pass' : 'fail';
}

function requireGreen(sha, what) {
  const state = ciState(sha);
  if (state === 'pending' || state === 'none') pending(`the "${REQUIRED_CHECK}" check on ${what} ${sha} is ${state === 'none' ? 'not reported yet' : 'still running'}`);
  if (state === 'fail') fail(`the "${REQUIRED_CHECK}" check failed on ${what} ${sha}`);
}

// ---- plan ----

/**
 * What a release would hold: the commits on the release paths since the last release tag, classified; the
 * [Unreleased] entries on origin/main; and the next version those entries plus `additions` call for.
 * `next` is null while there is no entry. Throws RangeError on an `explicit` version that does not rise.
 */
function gatherPlan(explicit, additions = []) {
  const last = lastReleaseVersion();
  const range = last === null ? BASE : `${tagFor(last)}..${BASE}`;
  const log = must('git', ['log', '--format=%H%x1f%B%x1e', range, '--', ...RELEASE_PATHS]);
  const commits = log.split('\x1e').map((record) => record.trim()).filter(Boolean).map((record) => {
    const [sha, message] = record.split('\x1f');
    return classifyCommit({ sha, message });
  });
  const unreleased = entriesOf(showAt(BASE, CHANGELOG) ?? '');
  const entries = [...unreleased, ...additions];
  const version = entries.length > 0
    ? nextVersion({ lastVersion: last, entries, explicit })
    : { next: null, bump: null, reason: `${CHANGELOG} has no [Unreleased] entry and the entries file adds none` };
  return { last, ...version, range, paths: RELEASE_PATHS, changelog: CHANGELOG, unreleased, additions, commits };
}

function plan({ version, entries }) {
  fetchMain();
  let planned;
  try {
    planned = gatherPlan(version, entries ? readEntries(resolve(entries)) : []);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    fail(error.message, SEE.skill);
  }
  if (planned.commits.length === 0 && planned.next === null) fail(`nothing to release: no commit on ${RELEASE_PATHS.join(' or ')} since ${planned.last ?? 'the first commit'}, and no changelog entry`, SEE.skill);
  print(planned);
}

// ---- cut and check ----

function readEntries(path) {
  if (!existsSync(path)) missing(`no entries file at ${path}`, SEE.rules);
  let entries;
  try {
    entries = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`${path} is not JSON: ${error.message}`, SEE.rules);
  }
  const problems = validateAdditions(entries);
  if (problems.length > 0) fail(`${path} is not an entries file:\n${problems.map((problem) => `  ${problem}`).join('\n')}`, SEE.rules);
  return entries;
}

/** The changelog text with the entries added and the release cut. A changelog already cut this way comes back unchanged. */
function cutText(version, additions, date) {
  const current = readText(inRoot(CHANGELOG));
  if (current === null) fail(`${CHANGELOG} does not exist`, SEE.rules);
  try {
    return cutRelease(current, { version, date: date ?? today(), additions, moved: movedTags(), path: CHANGELOG });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return fail(`cannot cut ${version}: ${error.message}`, SEE.rules);
  }
}

function cut({ version, entries: entriesPath, date }) {
  const text = cutText(version, readEntries(resolve(entriesPath)), date);
  if (dryRun) {
    const heading = text.split('\n').find((line) => line.startsWith(`## [${version}] - `));
    print({ version, section: `${heading}\n\n${releaseBody(text, version)}` });
    return;
  }
  writeFileSync(inRoot(CHANGELOG), text);
  for (const { kind, path } of MANIFESTS) writeFileSync(inRoot(path), setManifestVersion(kind, readFileSync(inRoot(path), 'utf8'), version));
  if (isCli()) return;
  // Exits non-zero when Cargo.lock no longer matches Cargo.toml. Reads the cached index only: no network, no downloads.
  must('cargo', ['update', '--workspace', '--locked', '--offline', '--manifest-path', CARGO_MANIFEST]);
}

/** Why the files `read` returns are not a release of `version`: one line each, [] when they are. */
function releaseProblems(version, read) {
  const problems = manifestVersionsAt(read).filter((manifest) => manifest.version !== version)
    .map((manifest) => `${manifest.path} records ${manifest.version}, expected ${version}`);
  const changelog = read(CHANGELOG);
  if (changelog === null) return [...problems, `${CHANGELOG} does not exist`];
  for (const { rule, line, text, message } of validateChangelog(changelog, { path: CHANGELOG, moved: parseMoved(read(MOVED_TAGS_PATH)) })) problems.push(`${CHANGELOG} line ${line}: ${text}\n  ${rule}: ${message}`);
  if (releaseBody(changelog, version) === null) problems.push(`${CHANGELOG} has no "## [${version}]" release`);
  return problems;
}

const readWorktree = (path) => readText(inRoot(path));

function requireRelease(version, read, where) {
  const problems = releaseProblems(version, read);
  if (problems.length > 0) fail(`${where} is not a release of ${version}:\n${problems.map((problem) => `  ${problem}`).join('\n')}`, SEE.rules);
}

function check({ version }) {
  requireRelease(version, readWorktree, 'the working tree');
}

// ---- status ----

/**
 * The version a bare `status` reports on, or null when no version is settled yet.
 * In order: a release whose version bump is on origin/main and not yet tagged; an open release pull request;
 * the version the [Unreleased] entries on origin/main call for.
 */
function versionInFlight() {
  return startedVersion() ?? gatherPlan().next;
}

/** The version of a release that has started and is not tagged: its bump is on origin/main, or its pull request is open. Else null. */
function startedVersion() {
  const manifest = manifestVersionsAt((path) => showAt(BASE, path))[0].version;
  if (manifest !== null && compareVersions(manifest, lastReleaseVersion() ?? INITIAL_VERSION) > 0) return manifest;
  const open = ghJson(['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'headRefName'])
    .map((found) => branchVersion(found.headRefName ?? '')).filter(Boolean);
  return open.sort(compareVersions).at(-1) ?? null;
}

// ---- survey ----

/** One row per component: whether origin/main holds anything to release for it, and why. The skill starts from this. */
function survey() {
  fetchMain();
  print(Object.keys(COMPONENTS).map((id) => {
    useComponent(id);
    const started = startedVersion();
    const { last, next, unreleased, commits } = gatherPlan();
    return {
      component: id,
      ...releaseNeed({ inFlight: started !== null, unreleased: unreleased.length, commits: commits.length }),
      version: started ?? next,
      lastVersion: last,
      unreleased: unreleased.length,
      commits: commits.length,
      paths: RELEASE_PATHS,
    };
  }));
}

function status({ version: explicit }) {
  fetchMain();
  const version = explicit ?? versionInFlight();
  if (version === null) {
    const { last, commits } = gatherPlan();
    print({
      version: null,
      phase: 'plan',
      next: commits.length > 0 ? component.tasks.plan : 'none',
      releaseSha: null,
      facts: { main: mainSha(), lastVersion: last, commits: commits.length, unreleased: 0 },
      problems: commits.length > 0 ? [] : [`nothing to release: no commit on ${RELEASE_PATHS.join(' or ')} since ${last ?? 'the first commit'}, and no changelog entry`],
    });
    return;
  }

  const tag = tagFor(version);
  const dir = outDir(version);
  const build = readJson(join(dir, 'build.json'));
  const verify = readJson(join(dir, 'verify.json'));
  const qa = readJson(join(dir, 'qa.json'));
  const pr = findPr(version);
  const release = viewRelease(version);
  const tagSha = remoteTagSha(tag);
  const main = mainSha();
  const mainProblems = releaseProblems(version, (path) => showAt(BASE, path));
  const phase = derivePhase({ release, build, verify, qa, mainHasRelease: mainProblems.length === 0, pr });

  const problems = [];
  if (build && !build.sha256) problems.push(`notarization ${build.notary?.id ?? build.appNotary?.id} was submitted and has not finished: run build again with --sha ${build.sha}`);
  if (tagSha && build?.sha && tagSha !== build.sha) problems.push(`tag ${tag} on origin points at ${tagSha}, but the build is of ${build.sha}`);
  if (tagSha && !release) problems.push(`tag ${tag} is on origin and no GitHub release exists: run stage again`);
  if (existsSync(join(outDir(version, true), 'build.json'))) problems.push(`an --adhoc rehearsal build is in dist/release/${version}-adhoc; it is not part of this release`);
  // Until a tag exists the build can be replaced: a failed verify, or a commit on main after the built one, needs a new build.
  const replaceable = !tagSha && !release;
  const verifyFailed = verify !== null && !verify.ok;
  const mainAhead = replaceable && Boolean(build?.sha) && build.sha !== main && run('git', ['merge-base', '--is-ancestor', build.sha, BASE]).status === 0;
  if (verifyFailed && phase !== 'published') {
    const failed = (verify.checks ?? []).filter((item) => !item.ok).map((item) => item.id).join(', ');
    problems.push(replaceable
      ? `verify.json records a failed verify (${failed}): fix the cause and build again`
      : `verify.json records a failed verify (${failed}) of the build ${tag} holds: fix the cause and verify again`);
  }
  const qaBlocked = qa !== null && !qa.ok && qa.sha256 === build?.sha256;
  if (qaBlocked && phase === 'verified') {
    problems.push(`qa.json records release blockers (${qa.blockers.map((n) => `#${n}`).join(', ')}): fix forward with a pull request, then build again`);
  }
  if (mainAhead) problems.push(`${BASE} is at ${main}, ahead of the build of ${build.sha}: build again with --sha ${main}`);
  const bugs = phase === 'published' ? [] : openBugs();
  if (bugs.length > 0) problems.push(bugsBlock(bugs));

  print({
    version,
    phase,
    next: nextTask(phase, { verifyFailed, qaBlocked, replaceable, mainAhead }, component.tasks),
    releaseSha: (mainAhead ? null : build?.sha) ?? (mainProblems.length === 0 ? main : null),
    facts: {
      main,
      lastVersion: lastReleaseVersion(),
      mainHasRelease: mainProblems.length === 0,
      pr: pr && { number: pr.number, state: pr.state, url: pr.url, mergeSha: pr.mergeCommit?.oid ?? null },
      build: build && { sha: build.sha, signature: build.signature, sha256: build.sha256 ?? null, notary: build.notary ?? null },
      verify: verify && { ok: verify.ok, sha256: verify.sha256 },
      qa: qa && { verdict: qa.verdict, sha256: qa.sha256, blockers: qa.blockers, issues: qa.issues },
      remoteTagSha: tagSha,
      release: release && { isDraft: release.isDraft, url: release.url, assets: release.assets.map(({ name }) => name) },
    },
    problems,
  });
}

// ---- preflight ----

function findIdentity(override) {
  const listed = run('security', ['find-identity', '-v', '-p', 'codesigning']);
  if (listed.notFound) return { ok: false, reason: listed.stderr };
  return pickIdentity(listed.stdout, override);
}

function requireIdentity(override) {
  const identity = findIdentity(override);
  if (!identity.ok) missing(identity.reason);
  return identity;
}

/** Signs a copy of /usr/bin/true: proves the key signs without a prompt and the timestamp server answers. */
function signingProbe(identity) {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-sign-'));
  try {
    const target = join(dir, 'probe');
    copyFileSync('/usr/bin/true', target);
    const signed = run('codesign', ['--force', '--sign', identity, '--timestamp', '--options', 'runtime', target]);
    if (signed.status !== 0) return signed.stderr.trim();
    const verified = run('codesign', ['--verify', '--strict', target]);
    return verified.status === 0 ? null : verified.stderr.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function gitConfig(name) {
  const result = run('git', ['config', '--get', name]);
  return result.status === 0 ? result.stdout.trim() : null;
}

function isExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** True when `notarytool history --output-format json` printed a history with no submission in it. */
const notaryHistoryIsEmpty = (stdout) => JSON.parse(stdout).history?.length === 0;

/** The setup and repo checks, in order. Each returns null on pass, a one-line reason on failure, or { warn, fix } for a pass with a warning. */
function setupChecks() {
  const identity = isCli() ? { ok: false, reason: 'not used' } : findIdentity();
  const commonDir = resolve(root, git('rev-parse', '--git-common-dir'));
  return [
    ['tools', 'install the missing tools; Xcode supplies the Apple ones, Node supplies npm', () => {
      const absent = component.tools.filter((tool) => run('/bin/sh', ['-c', `command -v ${tool}`]).status !== 0);
      for (const tool of isCli() ? [] : ['notarytool', 'stapler']) if (run('xcrun', ['--find', tool]).status !== 0) absent.push(`xcrun ${tool}`);
      if (Number(process.versions.node.split('.')[0]) < NODE_MAJOR) absent.push(`node >= ${NODE_MAJOR}`);
      return absent.length === 0 ? null : `missing: ${absent.join(', ')}`;
    }],
    ['host', `build on an Apple Silicon Mac with a Rust toolchain for ${HOST_TRIPLE}`, () => {
      const host = /^host: (.+)$/m.exec(run('rustc', ['-vV']).stdout)?.[1];
      return host === HOST_TRIPLE ? null : `rustc host is ${host ?? 'unknown'}, expected ${HOST_TRIPLE}`;
    }],
    ['signing-identity', `install a Developer ID Application certificate: ${SEE.setup}`, () => (identity.ok ? null : identity.reason)],
    ['signing-probe', `allow codesign to use the key without a prompt: ${SEE.setup}`, () => (identity.ok ? signingProbe(identity.identity) : 'not run: no signing identity')],
    ['notary-profile', `store the notary credentials as keychain profile "${NOTARY_PROFILE}": ${SEE.setup}`, () => {
      const history = run('xcrun', ['notarytool', 'history', '--keychain-profile', NOTARY_PROFILE, '--output-format', 'json']);
      if (history.status !== 0) return `notarytool cannot use keychain profile "${NOTARY_PROFILE}"`;
      if (!notaryHistoryIsEmpty(history.stdout)) return null;
      return {
        warn: `keychain profile "${NOTARY_PROFILE}" has no notary submission; a team's first submission can take hours and outrun the build's wait`,
        fix: `make the one-time test submission before the release: ${SEE.setup}`,
      };
    }],
    ['git-signing', 'set commit.gpgsign=true, user.signingkey, and for ssh signing gpg.ssh.allowedSignersFile', () => {
      if (gitConfig('commit.gpgsign') !== 'true') return 'commit.gpgsign is not true';
      if (!gitConfig('user.signingkey')) return 'user.signingkey is not set';
      if (gitConfig('gpg.format') !== 'ssh') return null;
      const signers = gitConfig('gpg.ssh.allowedSignersFile');
      return signers && existsSync(signers.replace(/^~/, process.env.HOME ?? '~')) ? null : 'gpg.ssh.allowedSignersFile is not set or names no file, so git cannot verify a tag';
    }],
    ['git-hooks', 'run "pnpm run prepare" to install the commit-msg and pre-commit hooks; unset core.hooksPath', () => {
      if (gitConfig('core.hooksPath')) return 'core.hooksPath is set, which bypasses the installed hooks';
      const absent = HOOKS.filter((hook) => !isExecutable(join(commonDir, 'hooks', hook)));
      return absent.length === 0 ? null : `not installed: ${absent.join(', ')}`;
    }],
    ['github', `sign in with "gh auth login" as a user who can write to ${REPO}`, () => {
      if (run('gh', ['auth', 'status']).status !== 0) return 'gh is not signed in';
      const repo = run('gh', ['repo', 'view', '--json', 'nameWithOwner']);
      const name = repo.status === 0 ? JSON.parse(repo.stdout).nameWithOwner : null;
      return name === REPO ? null : `gh resolves this checkout to ${name}, expected ${REPO}`;
    }],
    ['sparkle-key', `create the updates' EdDSA key with generate_keys: ${SEE.setup}`, () => {
      const key = sparklePublicKey();
      return key ? null : `generate_keys -p finds no key in the login Keychain (no ${SPARKLE_BIN}? run node apps/desktop/scripts/sparkle.mjs)`;
    }],
    ['sparkle-pubkey', `put the key's public half in ${INFO_PLIST} at SUPublicEDKey: ${SEE.setup}`, () => {
      const plist = showAt(BASE, INFO_PLIST) ?? '';
      const feed = plistString(plist, 'SUFeedURL');
      if (feed !== FEED_URL) return `${INFO_PLIST} on ${BASE} has SUFeedURL ${feed}, expected ${FEED_URL}`;
      const key = sparklePublicKey();
      const trusted = plistString(plist, 'SUPublicEDKey');
      return key && trusted === key ? null : `SUPublicEDKey in ${INFO_PLIST} on ${BASE} is ${trusted}; the Keychain's key is ${key ?? 'missing'}`;
    }],
    ['public-repo', `make ${REPO} public: the app reads its releases with no credentials`, () => {
      const repo = run('gh', ['repo', 'view', REPO, '--json', 'visibility']);
      if (repo.status !== 0) return `gh cannot see ${REPO}`;
      const { visibility } = JSON.parse(repo.stdout);
      return visibility === 'PUBLIC' ? null : `${REPO} is ${visibility}`;
    }],
    ['clean-tree', 'commit or remove the changes', () => (treeIsClean() ? null : 'the working tree has changes or untracked files')],
    ['head-at-main', `run "git switch --detach ${BASE}" so the gates test the code being released`, () => (headSha() === mainSha() ? null : `HEAD is ${headSha()}, ${BASE} is ${mainSha()}`)],
    ['manifests', 'make the version manifests agree', () => {
      const versions = manifestVersionsAt((path) => showAt(BASE, path));
      return new Set(versions.map(({ version }) => version)).size === 1 ? null : versions.map(({ path, version }) => `${path}=${version}`).join(', ');
    }],
    ['ci-main', `wait for, or fix, the "${REQUIRED_CHECK}" check on ${BASE}`, () => {
      const state = ciState(mainSha());
      return state === 'pass' ? null : `the "${REQUIRED_CHECK}" check on ${BASE} is ${state}`;
    }],
    ['open-bugs', BUG_FIX, () => {
      const bugs = openBugs();
      return bugs.length === 0 ? null : `open issues of type ${BUG_TYPE}: ${listBugs(bugs)}`;
    }],
    ['publish-workflow', `merge .github/workflows/${PUBLISH_WORKFLOW} to main and add it as ${CLI_PACKAGE}'s trusted publisher on npm: ${SEE.setup}`, () => {
      const listed = run('gh', ['api', `repos/${REPO}/actions/workflows/${PUBLISH_WORKFLOW}`, '--jq', '.state']);
      return listed.status === 0 && listed.stdout.trim() === 'active' ? null : `${PUBLISH_WORKFLOW} is not an active workflow on ${REPO}`;
    }],
  ].filter(([id]) => !component.skipChecks.includes(id));
}

/** The quality gates, in order: the two every component shares, then the component's own. */
const gates = () => [
  ['gate-changelogs', process.execPath, [CHANGELOG_VALIDATOR]],
  ['gate-test', 'pnpm', ['test']],
  ...component.gates,
];

function preflight() {
  fetchMain();
  const checks = setupChecks().map(([id, fix, probe]) => {
    const reason = probe();
    if (reason === null) return { id, ok: true, detail: 'ok' };
    if (reason.warn) return { id, ok: true, warn: true, detail: reason.warn, fix: reason.fix };
    return { id, ok: false, detail: reason, fix };
  });
  const setupOk = checks.every((item) => item.ok);
  for (const [id, command, args] of gates()) {
    if (!setupOk) {
      checks.push({ id, ok: false, detail: 'not run: a setup check failed' });
      continue;
    }
    const exit = stream(command, args);
    checks.push(exit === 0 ? { id, ok: true, detail: 'ok' } : { id, ok: false, detail: `exit ${exit}`, fix: `make "${[command, ...args].join(' ')}" pass on ${BASE}` });
  }
  const ok = checks.every((item) => item.ok);
  print({ ok, checks });
  if (!setupOk) missing(`preflight: ${checks.filter((item) => !item.ok && item.fix).map((item) => item.id).join(', ')} failed`);
  if (!ok) fail('preflight: a quality gate failed', SEE.skill);
}

// ---- pr ----

/** The release pull request body. An agent-written body ends with the session footer (scripts/check-pr.mjs). */
function releasePrBody(version) {
  const shared = { version, tag: tagFor(version), changelog: CHANGELOG, changelogSection: releaseBody(readWorktree(CHANGELOG), version) };
  const body = isCli()
    ? render(asset('release-pr-body-cli.md'), { ...shared, tarball: cliTarball(version), fileName: CLI_FILE, package: CLI_PACKAGE })
    : render(asset('release-pr-body.md'), { ...shared, dmgName: dmgName(version) });
  const footer = sessionFooter(process.env);
  if (footer) return appendFooter(body, footer);
  console.error('note: no agent session id is in the environment, so the pull request body has no session footer');
  return body;
}

function openReleasePr(version, entriesPath, date) {
  readEntries(resolve(entriesPath));
  const branch = branchFor(version);
  const title = `chore(${component.id}): release ${version}`;
  requireCleanTree();
  change('git', ['switch', '--force-create', branch, BASE]);
  if (dryRun) console.error(`would write: ${CHANGELOG} and ${MANIFESTS.map(({ path }) => path).join(', ')}`);
  else cut({ version, entries: entriesPath, date });
  const bodyFile = join(outDir(version), 'release-pr-body.md');
  if (!dryRun) {
    requireRelease(version, readWorktree, 'the release branch');
    writeFileSync(bodyFile, releasePrBody(version));
  }
  change('git', ['add', '--', CHANGELOG, ...MANIFESTS.map(({ path }) => path)]);
  change('git', ['commit', '--message', title]);
  if (!dryRun && run('git', ['verify-commit', 'HEAD']).status !== 0) fail('the release commit has no valid signature', SEE.setup);
  change('git', ['push', '--set-upstream', 'origin', branch]);
  change('gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', title, '--body-file', bodyFile]);
}

function pr({ version, entries, date }) {
  fetchMain();
  if (!dryRun) mkdirSync(outDir(version), { recursive: true });
  let found = findPr(version);
  if (found?.state !== 'MERGED') requireNoOpenBugs();
  if (found?.state !== 'MERGED' && found?.state !== 'OPEN') {
    openReleasePr(version, entries, date);
    if (dryRun) {
      console.error(`would run: gh pr merge <number> --squash --match-head-commit <head> (after the "${REQUIRED_CHECK}" check passes)`);
      return;
    }
    found = waitFor('the new pull request', MERGE_LIMIT_MS, () => {
      const now = findPr(version);
      return now?.state === 'OPEN' ? now : undefined;
    });
  }

  if (found.state === 'OPEN') {
    const head = found.headRefOid;
    const state = waitFor(`the "${REQUIRED_CHECK}" check on pull request #${found.number}`, CI_LIMIT_MS, () => {
      const now = ciState(head);
      return now === 'pass' || now === 'fail' ? now : undefined;
    });
    if (state === 'fail') fail(`the "${REQUIRED_CHECK}" check failed on pull request #${found.number} (${found.url})`);
    change('gh', ['pr', 'merge', String(found.number), '--squash', '--match-head-commit', head]);
    if (dryRun) return;
    found = waitFor(`the merge of pull request #${found.number}`, MERGE_LIMIT_MS, () => {
      const now = findPr(version);
      return now.state === 'MERGED' && now.mergeCommit ? now : undefined;
    });
  }

  const mergeSha = found.mergeCommit.oid;
  fetchMain();
  if (!dryRun && treeIsClean()) {
    git('switch', '--detach', mergeSha);
    run('git', ['branch', '--delete', '--force', branchFor(version)]);
  }
  print({ pr: found.number, url: found.url, mergeSha });
}

// ---- build ----

const NOTARY_AUTH = Object.freeze(['--keychain-profile', NOTARY_PROFILE]);

function codesignDisplay(path) {
  return parseCodesignDisplay(run('codesign', ['-dvv', path]).stderr);
}

/** The code directory hash of a signed bundle, or null. A rebuilt app has another one. */
const cdhashOf = (path) => /^CDHash=(\w+)$/m.exec(run('codesign', ['-dvvv', path]).stderr)?.[1] ?? null;

/** Submits the .app to the notary service without waiting. Returns what build.json keeps as `appNotary`. */
function submitApp(app, dir) {
  const zip = join(dir, `${PRODUCT_NAME}-app.zip`);
  must('ditto', ['-c', '-k', '--keepParent', app, zip]);
  const submitted = run('xcrun', ['notarytool', 'submit', zip, ...NOTARY_AUTH, '--no-wait', '--output-format', 'json']);
  rmSync(zip, { force: true });
  const result = JSON.parse(submitted.stdout || '{}');
  if (!result.id) fail(`notarytool submit ${zip}: exit ${submitted.status}\n${submitted.stderr.trim()}`);
  return { id: result.id, status: NOTARY_IN_PROGRESS, cdhash: cdhashOf(app) };
}

/**
 * Waits for the .app's own notarization, saves its log, and staples its ticket, before the app goes into the DMG.
 * The DMG's ticket stays with the DMG: an app copied out of it carries no ticket of its own and fails
 * `syspolicy_check distribution`, and Gatekeeper must reach Apple to accept it.
 */
function notarizeApp(record, dir, app, buildFile) {
  const { id } = record.appNotary;
  stream('xcrun', ['notarytool', 'wait', id, ...NOTARY_AUTH, '--timeout', '60m']);
  const outcome = notaryOutcome(JSON.parse(must('xcrun', ['notarytool', 'info', id, ...NOTARY_AUTH, '--output-format', 'json'])));
  if (outcome.state === NOTARY_STATE.pending) pending(`app notarization ${id} is still in progress`);
  must('xcrun', ['notarytool', 'log', id, ...NOTARY_AUTH, join(dir, 'app-notary-log.json')]);
  record.appNotary.status = outcome.status;
  writeJson(buildFile, record);
  if (outcome.state === NOTARY_STATE.rejected) fail(`app notarization ${id} ended as ${outcome.status}; dist/release/${record.version}/app-notary-log.json names each problem`);
  must('xcrun', ['stapler', 'staple', app]);
  must('xcrun', ['stapler', 'validate', app]);
}

/** Steps 1 to 5: build the app at the release commit, check its signature, submit it to the notary service. Returns the build record. */
function buildApp({ version, sha, adhoc, identity: override }, dir) {
  const identity = adhoc ? null : requireIdentity(override);
  if (adhoc) {
    const wrong = manifestVersionsAt(readWorktree).filter((manifest) => manifest.version !== version);
    if (wrong.length > 0) fail(`the checkout is not at ${version}: ${wrong.map(({ path, version: found }) => `${path}=${found}`).join(', ')}`, SEE.skill);
  } else {
    requireCleanTree();
    fetchMain();
    git('switch', '--detach', sha);
    if (headSha() !== sha) fail(`HEAD is ${headSha()} after switching to ${sha}; pass the full commit id`);
    requireRelease(version, readWorktree, `commit ${sha}`);
  }
  const record = {
    version, sha: headSha(), dirty: !treeIsClean(), signature: adhoc ? SIGNATURE.adhoc : SIGNATURE.developerId, identity: identity?.identity ?? '-', teamName: identity?.teamName ?? null, teamId: identity?.teamId ?? null, dmg: dmgName(version),
  };

  mustStream('pnpm', ['install', '--frozen-lockfile']);
  mustStream('pnpm', ['--filter', '@plaintask/desktop', 'app'], { env: tauriEnv(process.env, identity?.identity ?? null) });

  const app = inRoot(APP_BUNDLE);
  must('codesign', ['--verify', '--deep', '--strict', app]);
  const display = codesignDisplay(app);
  if (!display.flags.includes('runtime')) fail(`${APP_BUNDLE} is signed without the hardened runtime`);
  if (!adhoc) {
    const entitlements = plistToJson(must('codesign', ['-d', '--entitlements', '-', '--xml', app]));
    const problems = notarizationProblems(display, entitlements, identity.teamId);
    if (problems.length > 0) fail(`${APP_BUNDLE} would fail notarization: ${problems.join('; ')}`);
    return { ...record, appNotary: submitApp(app, dir) };
  }
  return record;
}

/** Steps 6 to 9: wait for the app's notarization and staple its ticket, package the DMG, sign it, submit it. Returns the build record. */
function packageAndSubmit(record, dir, dmg, buildFile, adhoc) {
  const app = inRoot(APP_BUNDLE);
  if (!adhoc) notarizeApp(record, dir, app, buildFile);

  const stage = join(dir, 'dmg-stage');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  must('ditto', [app, join(stage, `${PRODUCT_NAME}.app`)]);
  symlinkSync('/Applications', join(stage, 'Applications'));
  must('hdiutil', ['create', '-volname', PRODUCT_NAME, '-srcfolder', stage, '-fs', 'HFS+', '-format', 'UDZO', '-ov', dmg]);
  rmSync(stage, { recursive: true, force: true });
  if (adhoc) return record;

  must('codesign', ['--sign', record.identity, '--timestamp', '--identifier', DMG_IDENTIFIER, dmg]);
  const submitted = JSON.parse(must('xcrun', ['notarytool', 'submit', dmg, ...NOTARY_AUTH, '--no-wait', '--output-format', 'json']));
  return { ...record, notary: { id: submitted.id, status: NOTARY_IN_PROGRESS } };
}

/** Steps 10 to 12: wait for the notary service, save its log, staple the ticket to the DMG. */
function notarize(record, dir, dmg, buildFile) {
  const { id } = record.notary;
  stream('xcrun', ['notarytool', 'wait', id, ...NOTARY_AUTH, '--timeout', '30m']);
  const info = JSON.parse(must('xcrun', ['notarytool', 'info', id, ...NOTARY_AUTH, '--output-format', 'json']));
  if (info.status === NOTARY_IN_PROGRESS) pending(`notarization ${id} is still in progress`);
  must('xcrun', ['notarytool', 'log', id, ...NOTARY_AUTH, join(dir, 'notary-log.json')]);
  record.notary.status = info.status;
  writeJson(buildFile, record);
  if (info.status !== NOTARY_ACCEPTED) fail(`notarization ${id} ended as ${info.status}; dist/release/${record.version}/notary-log.json names each problem`);
  must('xcrun', ['stapler', 'staple', dmg]);
  must('xcrun', ['stapler', 'validate', dmg]);
}

function build(options) {
  const { version, sha, adhoc } = options;
  const dir = outDir(version, adhoc);
  const dmg = join(dir, dmgName(version));
  const buildFile = join(dir, 'build.json');
  mkdirSync(dir, { recursive: true });

  let record = adhoc ? null : readJson(buildFile);
  const sameBuild = record !== null && record.sha === sha && record.signature === SIGNATURE.developerId && existsSync(dmg);
  // A failed verify asks for a new build of the same commit: status names build-artifact until verify.json is replaced.
  const verifyFailed = readJson(join(dir, 'verify.json'))?.ok === false;
  if (sameBuild && !verifyFailed && record.sha256 === sha256Of(dmg)) {
    print(record);
    return;
  }
  if (!adhoc && viewRelease(version)) fail(`a GitHub release for ${tagFor(version)} exists; a new build would not match its assets`);

  const resume = sameBuild && record.notary?.id && !record.sha256;
  if (!resume) {
    // An earlier run submitted the app of this commit, and it is still the app on disk: go on from the wait.
    const resumeApp = record !== null && record.sha === sha && record.signature === SIGNATURE.developerId && !record.notary
      && [NOTARY_IN_PROGRESS, NOTARY_ACCEPTED].includes(record.appNotary?.status) && Boolean(record.appNotary.cdhash) && record.appNotary.cdhash === cdhashOf(inRoot(APP_BUNDLE));
    if (!resumeApp) {
      record = buildApp(options, dir);
      rmSync(join(dir, 'verify.json'), { force: true });
      rmSync(join(dir, 'qa.json'), { force: true });
      writeJson(buildFile, record);
    }
    record = packageAndSubmit(record, dir, dmg, buildFile, adhoc);
    writeJson(buildFile, record);
  }
  if (!adhoc) notarize(record, dir, dmg, buildFile);

  record = { ...record, bytes: statSync(dmg).size, sha256: sha256Of(dmg), builtAt: new Date().toISOString() };
  writeFileSync(join(dir, CHECKSUMS_NAME), checksumLine(record.sha256, record.dmg));
  writeJson(buildFile, record);
  print(record);
}

// ---- verify ----

const succeeds = (command, args) => run(command, args).status === 0;

/** Where a symbolic link points, or null when the path is not one. */
function linkTarget(path) {
  try {
    return readlinkSync(path);
  } catch {
    return null;
  }
}

const plistValue = (plist, key) => run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).stdout.trim();

function plistToJson(xml) {
  if (xml.trim() === '') return {};
  return JSON.parse(must('plutil', ['-convert', 'json', '-o', '-', '-'], { input: xml }));
}

/**
 * Opens the app through Launch Services with PLAINTASK_MEASURE_LAUNCH=1 and waits for it to report "ready".
 * Launch Services, not a direct exec of the binary: a Developer ID signed, sandboxed build started by exec
 * runs but never draws its page, while the same build opened with `open` does.
 */
function launchProbe(app) {
  return new Promise((done) => {
    const started = Date.now();
    const logs = mkdtempSync(join(tmpdir(), 'plaintask-launch-'));
    const outFile = join(logs, 'stdout.txt');
    const errFile = join(logs, 'stderr.txt');
    writeFileSync(outFile, '');
    writeFileSync(errFile, '');
    const read = (file) => readFileSync(file, 'utf8').trim();
    const child = spawn('open', ['-g', '-W', '-n', '--env', 'PLAINTASK_MEASURE_LAUNCH=1', '--stdout', outFile, '--stderr', errFile, app], { stdio: 'ignore' });
    let settled = false;
    const on = (event) => {
      // launchVerdict reads no log once settled: the lines below delete them, and `open` exits after that.
      const verdict = launchVerdict(settled, event, { stdout: () => read(outFile), stderr: () => read(errFile) });
      if (verdict === null) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      // The app quits itself after its first frame. One still running (no frame, for example while the display sleeps) is stopped here.
      run('pkill', ['-f', join(app, APP_BINARY)]);
      child.kill();
      rmSync(logs, { recursive: true, force: true });
      done(verdict);
    };
    const poll = setInterval(() => on({ type: 'poll', elapsedMs: Date.now() - started }), 50);
    const timer = setTimeout(() => on({ type: 'timeout', limitMs: LAUNCH_LIMIT_MS }), LAUNCH_LIMIT_MS);
    child.once('error', (error) => on({ type: 'error', code: error.code }));
    child.once('exit', (code) => on({ type: 'exit', code, elapsedMs: Date.now() - started }));
  });
}

async function gatherFacts(dir, dmg, adhoc) {
  const mount = mkdtempSync(join(tmpdir(), 'plaintask-dmg-'));
  must('hdiutil', ['attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, dmg]);
  try {
    const app = join(mount, `${PRODUCT_NAME}.app`);
    const hasApp = existsSync(join(app, APP_BINARY));
    const appNotaryLog = readJson(join(dir, 'app-notary-log.json'));
    const notaryLog = readJson(join(dir, 'notary-log.json'));
    return {
      dmgSha256: sha256Of(dmg),
      dmgImageValid: succeeds('hdiutil', ['verify', dmg]),
      dmgSignature: { verified: succeeds('codesign', ['--verify', '--strict', dmg]), display: codesignDisplay(dmg) },
      dmgStapled: !adhoc && succeeds('xcrun', ['stapler', 'validate', dmg]),
      dmgGatekeeper: !adhoc && succeeds('spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', dmg]),
      volume: { hasApp, applicationsLink: linkTarget(join(mount, 'Applications')) },
      appSignature: { verified: hasApp && succeeds('codesign', ['--verify', '--deep', '--strict', app]), display: codesignDisplay(app) },
      appNotarized: !adhoc && succeeds('codesign', ['-vvvv', '-R=notarized', '--check-notarization', app]),
      appDistribution: !adhoc && succeeds('syspolicy_check', ['distribution', app]),
      entitlements: hasApp ? plistToJson(run('codesign', ['-d', '--entitlements', '-', '--xml', app]).stdout) : {},
      bundleVersion: hasApp ? plistValue(join(app, 'Contents/Info.plist'), 'CFBundleShortVersionString') : null,
      bundleBuild: hasApp ? plistValue(join(app, 'Contents/Info.plist'), 'CFBundleVersion') : null,
      archs: hasApp ? run('lipo', ['-archs', join(app, APP_BINARY)]).stdout.trim() : null,
      installerEntitlements: hasApp && existsSync(join(app, SPARKLE_INSTALLER)) ? plistToJson(run('codesign', ['-d', '--entitlements', '-', '--xml', join(app, SPARKLE_INSTALLER)]).stdout) : null,
      verifyChannel: hasApp && readFileSync(join(app, APP_BINARY)).includes(VERIFY_CHANNEL_MARK),
      launch: hasApp ? await launchProbe(app) : { ready: false, detail: 'no app to launch' },
      appNotaryLog: appNotaryLog && { status: appNotaryLog.status, issues: appNotaryLog.issues ?? null },
      notaryLog: notaryLog && { status: notaryLog.status, issues: notaryLog.issues ?? null },
    };
  } finally {
    if (run('hdiutil', ['detach', mount]).status !== 0) run('hdiutil', ['detach', mount, '-force']);
    rmSync(mount, { recursive: true, force: true });
  }
}

async function verify({ version, adhoc }) {
  const dir = outDir(version, adhoc);
  const dmg = join(dir, dmgName(version));
  const record = readJson(join(dir, 'build.json'));
  if (!record?.sha256 || !existsSync(dmg)) missing(`no finished build in ${dir}: run build first`, SEE.skill);

  // A rehearsal of an uncommitted checkout compares against the file on disk; a release build against its commit.
  const expectedPlist = record.dirty ? readWorktree(ENTITLEMENTS) : showAt(record.sha, ENTITLEMENTS);
  const facts = await gatherFacts(dir, dmg, adhoc);
  const verdict = assessArtifact(facts, { sha256: record.sha256, version, teamId: record.teamId, entitlements: plistToJson(expectedPlist ?? ''), adhoc });
  const result = { version, adhoc, sha256: facts.dmgSha256, ...verdict, verifiedAt: new Date().toISOString() };
  writeJson(join(dir, 'verify.json'), result);
  print(result);
  if (!verdict.ok) fail(`${verdict.checks.filter((item) => !item.ok).map((item) => item.id).join(', ')} failed for ${record.dmg}`);
}

// ---- stage and publish ----

/** The finished, verified Developer ID build of a version, or a stop that says what is missing. */
function requireVerifiedBuild(version) {
  const dir = outDir(version);
  const record = readJson(join(dir, 'build.json'));
  const verdict = readJson(join(dir, 'verify.json'));
  const dmg = join(dir, dmgName(version));
  if (!record?.sha256 || !existsSync(dmg)) missing(`no finished build in ${dir}: run build first`, SEE.skill);
  if (record.signature !== SIGNATURE.developerId) fail(`the build in ${dir} is signed ${record.signature}; only a Developer ID build can be released`);
  if (record.dirty) fail(`the build in ${dir} was made from a checkout with uncommitted changes`);
  if (!verdict?.ok || verdict.sha256 !== record.sha256) fail(`the build in ${dir} has no passing verify.json for sha256 ${record.sha256}: run verify`);
  if (sha256Of(dmg) !== record.sha256) fail(`${dmg} changed after it was built and verified`);
  return { dir, record, verdict, dmg, checksums: join(dir, CHECKSUMS_NAME) };
}

/** The passing QA record of the verified build, or a stop that says what is missing. */
function requireQaPassed(dir, record) {
  const qa = readJson(join(dir, 'qa.json'));
  if (!qa || qa.sha256 !== record.sha256) fail(`the build in ${dir} has no qa.json for sha256 ${record.sha256}: run the qa-release task`);
  if (!qa.ok) fail(`qa.json records release blockers (${qa.blockers.map((n) => `#${n}`).join(', ')}): fix forward, then build again`);
  return qa;
}

const BLOCKER_LABEL = 'release-blocker';
const ISSUE_LIST = /^[1-9]\d*(,[1-9]\d*)*$/;
const issueNumbers = (text) => (text === undefined ? [] : text.split(',').map(Number));

function qa({ version, verdict, report, blockers, issues }) {
  if (!['ready', 'blocked'].includes(verdict)) missing(`--verdict must be ready or blocked, not ${verdict}`, SEE.skill);
  for (const [flag, text] of [['--blockers', blockers], ['--issues', issues]]) {
    if (text !== undefined && !ISSUE_LIST.test(text)) missing(`${flag} must list issue numbers as N,N, not ${text}`, SEE.skill);
  }
  const blockerList = issueNumbers(blockers);
  if (verdict === 'blocked' && blockerList.length === 0) missing('a blocked verdict needs --blockers with the blocker issue numbers', SEE.skill);
  if (verdict === 'ready' && blockerList.length > 0) missing('a ready verdict cannot list --blockers', SEE.skill);
  if (!existsSync(report)) missing(`no QA report at ${report}`, SEE.skill);
  const { dir, record } = requireVerifiedBuild(version);
  if (viewRelease(version)) fail(`a GitHub release for ${tagFor(version)} exists; QA runs before stage`);
  for (const number of [...blockerList, ...issueNumbers(issues)]) {
    const issue = ghJson(['issue', 'view', String(number), '--repo', REPO, '--json', 'number,state,labels']);
    const blocker = blockerList.includes(number);
    if (blocker && issue.state !== 'OPEN') fail(`blocker #${number} is ${issue.state}, not OPEN`);
    if (blocker && !issue.labels.some(({ name }) => name === BLOCKER_LABEL)) fail(`blocker #${number} has no ${BLOCKER_LABEL} label`);
  }
  copyFileSync(report, join(dir, 'qa-report.md'));
  const result = {
    version, ok: verdict === 'ready', verdict, sha: record.sha, sha256: record.sha256,
    blockers: blockerList, issues: issueNumbers(issues), report: 'qa-report.md', recordedAt: new Date().toISOString(),
  };
  writeJson(join(dir, 'qa.json'), result);
  print(result);
}

/** The public half of the updates' EdDSA key in the login Keychain, or null when there is none. */
function sparklePublicKey() {
  const printed = run('generate_keys', ['-p'], sparkleEnv());
  return printed.status === 0 ? printed.stdout.trim() || null : null;
}

/** Runs Sparkle's tools from SPARKLE_BIN, ahead of anything else on PATH. */
const sparkleEnv = () => ({ env: { ...process.env, PATH: `${inRoot(SPARKLE_BIN)}:${process.env.PATH}` } });

/** The appcast that offers the release's DMG, signed with the Keychain's EdDSA key and checked against the key the app trusts. */
function writeAppcast(version, sha, dmg, record, notes, file) {
  const signed = parseSignUpdate(must('sign_update', [dmg], sparkleEnv()));
  if (!signed) fail(`sign_update printed no signature for ${dmg}`, SEE.setup);
  const publicKey = plistString(showAt(sha, INFO_PLIST) ?? '', 'SUPublicEDKey');
  const problems = edSignatureProblems(publicKey, signed.signature, readFileSync(dmg));
  if (problems.length > 0) fail(`${record.dmg} would not install as an update: ${problems.join('; ')}`, SEE.setup);
  const url = `https://github.com/${REPO}/releases/download/${tagFor(version)}/${record.dmg}`;
  if (!dryRun) writeFileSync(file, appcastXml({ version, notes, date: new Date().toUTCString(), url, ...signed }));
}

function requireAssets(release, record) {
  const names = release.assets.map(({ name }) => name).sort();
  const expected = [record.dmg, CHECKSUMS_NAME, APPCAST_NAME].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected)) fail(`release ${release.tagName} has assets [${names.join(', ')}], expected [${expected.join(', ')}]`);
  const size = release.assets.find(({ name }) => name === record.dmg).size;
  if (size !== record.bytes) fail(`release asset ${record.dmg} is ${size} bytes; the verified build is ${record.bytes} bytes`);
}

/** Makes the signed tag at `sha` and pushes it. A tag already there, local or on origin, must point at `sha`. */
function pushSignedTag(tag, sha, version) {
  const local = run('git', ['rev-parse', '--quiet', '--verify', `refs/tags/${tag}^{commit}`]);
  if (local.status === 0 && local.stdout.trim() !== sha) fail(`local tag ${tag} points at ${local.stdout.trim()}, not ${sha}`);
  if (local.status !== 0) change('git', ['tag', '--sign', tag, sha, '--message', titleFor(version)]);
  if (!dryRun && run('git', ['tag', '--verify', tag]).status !== 0) fail(`tag ${tag} has no valid signature`, SEE.setup);

  const remote = remoteTagSha(tag);
  if (remote && remote !== sha) fail(`tag ${tag} on origin points at ${remote}, not ${sha}`);
  if (!remote) {
    change('git', ['push', 'origin', `refs/tags/${tag}`]);
    if (!dryRun && remoteTagSha(tag) !== sha) fail(`tag ${tag} on origin does not point at ${sha} after the push`);
  }
}

function stage({ version }) {
  const { dir, record, dmg, checksums } = requireVerifiedBuild(version);
  requireQaPassed(dir, record);
  requireNoOpenBugs();
  const tag = tagFor(version);
  const { sha } = record;
  fetchMain();
  if (run('git', ['merge-base', '--is-ancestor', sha, BASE]).status !== 0) fail(`commit ${sha} is not on ${BASE}`);
  requireGreen(sha, 'release commit');
  let release = viewRelease(version);
  if (release && !release.isDraft) fail(`${tag} is already published at ${release.url}`);

  pushSignedTag(tag, sha, version);

  const changelog = showAt(sha, CHANGELOG) ?? '';
  const section = releaseBody(changelog, version);
  if (section === null) fail(`${CHANGELOG} at ${sha} has no "## [${version}]" release`, SEE.rules);
  const appNotes = releaseBody(changelog, version, { refs: false });   // the update window shows "(#13)" as plain text
  const notes = join(dir, 'release-notes.md');
  const notesText = render(asset('release-notes.md'), {
    changelogSection: section, dmgName: record.dmg, checksumsName: CHECKSUMS_NAME, sha256: record.sha256, teamName: record.teamName, teamId: record.teamId,
  });
  if (!dryRun) writeFileSync(notes, notesText);
  if (!release) {
    const appcast = join(dir, APPCAST_NAME);
    writeAppcast(version, sha, dmg, record, appNotes, appcast);
    change('gh', ['release', 'create', tag, dmg, checksums, appcast, '--draft', '--verify-tag', '--title', titleFor(version), '--notes-file', notes]);
  }
  if (dryRun) return;

  release = viewRelease(version);
  if (!release?.isDraft) fail(`no draft release for ${tag} after "gh release create"`);
  requireAssets(release, record);
  print({ tag, sha, url: release.url, isDraft: true, assets: release.assets.map(({ name, size }) => ({ name, size })) });
}

function publish({ version }) {
  const { dir, record, verdict } = requireVerifiedBuild(version);
  const qaRecord = requireQaPassed(dir, record);
  requireNoOpenBugs();
  const tag = tagFor(version);
  let release = viewRelease(version);
  if (!release) fail(`no GitHub release for ${tag}: run stage first`, SEE.skill);
  if (remoteTagSha(tag) !== record.sha) fail(`tag ${tag} on origin does not point at the built commit ${record.sha}`);
  requireAssets(release, record);
  // The app reads releases/latest, so this release must be the one GitHub marks latest.
  if (release.isDraft) change('gh', ['release', 'edit', tag, '--draft=false', '--latest']);
  if (dryRun) return;

  release = viewRelease(version);
  if (release.isDraft) fail(`release ${tag} is still a draft after "gh release edit"`);
  const downloads = mkdtempSync(join(tmpdir(), 'plaintask-release-'));
  try {
    const latest = ghJson(['release', 'view', '--json', 'tagName']).tagName;
    if (latest !== tag) fail(`GitHub marks ${latest} as the latest release, not ${tag}, so the app would not offer ${version}`);
    must('gh', ['release', 'download', tag, '--dir', downloads, '--pattern', record.dmg, '--pattern', CHECKSUMS_NAME, '--pattern', APPCAST_NAME]);
    if (readFileSync(join(downloads, APPCAST_NAME), 'utf8') !== readFileSync(join(dir, APPCAST_NAME), 'utf8')) fail(`the published ${APPCAST_NAME} differs from ${join(dir, APPCAST_NAME)}`);
    const downloaded = sha256Of(join(downloads, record.dmg));
    if (downloaded !== record.sha256) fail(`the published ${record.dmg} has sha256 ${downloaded}; the verified build has ${record.sha256}`);
    if (readFileSync(join(downloads, CHECKSUMS_NAME), 'utf8') !== checksumLine(record.sha256, record.dmg)) fail(`the published ${CHECKSUMS_NAME} does not list the verified build`);
    must('xcrun', ['stapler', 'validate', join(downloads, record.dmg)]);
  } finally {
    rmSync(downloads, { recursive: true, force: true });
  }

  const feedCheck = requireSparkleFeed();
  const report = join(dir, 'release-report.md');
  const appNotaryLog = readJson(join(dir, 'app-notary-log.json'));
  writeFileSync(report, render(asset('release-report.md'), {
    version, tag, sha: record.sha, releaseUrl: release.url, prUrl: findPr(version)?.url ?? 'none', publishedAt: release.publishedAt,
    dmgName: record.dmg, bytes: String(record.bytes), sha256: record.sha256, identity: record.identity, teamId: record.teamId,
    appNotaryId: appNotaryLog?.jobId ?? 'none', appNotaryStatus: appNotaryLog?.status ?? 'app-notary-log.json is missing',
    notaryId: record.notary.id, notaryStatus: record.notary.status,
    checks: verdict.checks.map((item) => `| ${item.id} | ${item.ok ? 'pass' : 'FAIL'} | ${item.detail} |`).join('\n'),
    qaVerdict: qaRecord.verdict, qaRecordedAt: qaRecord.recordedAt,
    qaIssues: qaRecord.issues.length > 0 ? qaRecord.issues.map((n) => `#${n}`).join(', ') : 'none',
    feedCheck,
  }));
  print({ url: release.url, publishedAt: release.publishedAt, sha256: record.sha256, report });
}

// ---- the CLI: build, verify, stage and publish ----

const sha512Of = (path) => `sha512-${createHash('sha512').update(readFileSync(path)).digest('base64')}`;
const cliChecksums = (record) => checksumLine(record.fileSha256, record.file) + checksumLine(record.sha256, record.tarball);

/** Bundles the CLI at the release commit and packs the npm tarball. `sha256` and `integrity` are the tarball's. */
function buildCli({ version, sha }) {
  const dir = outDir(version);
  const buildFile = join(dir, 'build.json');
  const tarball = join(dir, cliTarball(version));
  const file = join(dir, CLI_FILE);
  mkdirSync(dir, { recursive: true });

  const earlier = readJson(buildFile);
  const verifyFailed = readJson(join(dir, 'verify.json'))?.ok === false;
  if (earlier?.sha === sha && !verifyFailed && existsSync(tarball) && existsSync(file) && earlier.sha256 === sha256Of(tarball)) {
    print(earlier);
    return;
  }
  if (viewRelease(version)) fail(`a GitHub release for ${tagFor(version)} exists; a new build would not match its assets`);

  requireCleanTree();
  fetchMain();
  git('switch', '--detach', sha);
  if (headSha() !== sha) fail(`HEAD is ${headSha()} after switching to ${sha}; pass the full commit id`);
  requireRelease(version, readWorktree, `commit ${sha}`);

  mustStream('pnpm', ['install', '--frozen-lockfile']);
  mustStream('pnpm', ['--filter', `./${CLI_DIR}`, 'build']);
  rmSync(tarball, { force: true });
  // pnpm pack, not npm pack: it writes the workspace's "workspace:*" ranges as versions and adds the repo's LICENSE.
  must('pnpm', ['pack', '--pack-destination', dir], { cwd: inRoot(CLI_DIR) });
  if (!existsSync(tarball)) fail(`pnpm pack wrote no ${cliTarball(version)} in ${dir}`);
  copyFileSync(inRoot(`${CLI_DIR}/dist/${CLI_FILE}`), file);

  const record = {
    version, sha, dirty: !treeIsClean(), tarball: cliTarball(version), file: CLI_FILE, bytes: statSync(tarball).size,
    sha256: sha256Of(tarball), integrity: sha512Of(tarball), fileSha256: sha256Of(file), builtAt: new Date().toISOString(),
  };
  rmSync(join(dir, 'verify.json'), { force: true });
  writeFileSync(join(dir, CHECKSUMS_NAME), cliChecksums(record));
  writeJson(buildFile, record);
  print(record);
}

// Temporary until https://github.com/airshiplabs/plaintask/issues/196 — the CLI may list only this pinned native lock addon.
const CLI_ALLOWED_RUNTIME_DEPENDENCIES = Object.freeze({ '@deepseek-ai/node-addon-system': '0.1.2' });

/** The first dependency that is missing, wrong version, or not on the allowlist; null when `dependencies` matches exactly. */
export function offendingCliDependency(dependencies) {
  const deps = dependencies ?? {};
  for (const [name, expected] of Object.entries(CLI_ALLOWED_RUNTIME_DEPENDENCIES)) {
    if (deps[name] !== expected) return name;
  }
  for (const name of Object.keys(deps)) {
    if (!Object.hasOwn(CLI_ALLOWED_RUNTIME_DEPENDENCIES, name)) return name;
  }
  return null;
}

/** Installs the tarball into an empty prefix, as "npm install --global" would, and runs the installed command. */
function gatherCliChecks(record, tarball, version) {
  const prefix = mkdtempSync(join(tmpdir(), 'plaintask-cli-verify-'));
  try {
    const installed = run('npm', ['install', '--global', '--prefix', prefix, '--ignore-scripts', '--no-audit', '--no-fund', tarball]);
    const bin = join(prefix, 'bin', 'plaintask');
    const packageDir = join(prefix, 'lib', 'node_modules', CLI_PACKAGE);
    const manifest = readJson(join(packageDir, 'package.json')) ?? {};
    const tasks = join(prefix, 'tasks');
    mkdirSync(tasks);
    // A home of its own: the run reads and writes no real ~/.config/plaintask.
    const env = { PATH: process.env.PATH, HOME: prefix, XDG_CONFIG_HOME: join(prefix, 'config') };
    const cli = (...args) => run(bin, args, { env });
    const listed = run('tar', ['-tzf', tarball]).stdout.split('\n').filter(Boolean).sort();
    const printedVersion = cli('--version');
    const added = cli('--folder', tasks, 'capture', 'Release check');
    const list = cli('--folder', tasks, 'view', 'inbox', '--json');
    const check = (id, ok, detail) => ({ id, ok, detail });
    const badDependency = offendingCliDependency(manifest.dependencies);
    return [
      check('tarball-sha256', sha256Of(tarball) === record.sha256, sha256Of(tarball)),
      check('tarball-files', JSON.stringify(listed) === JSON.stringify(CLI_TARBALL_FILES), listed.join(', ')),
      check('install', installed.status === 0, installed.status === 0 ? 'npm install --global' : installed.stderr.trim()),
      check('package', manifest.name === CLI_PACKAGE && manifest.version === version && manifest.private !== true && badDependency === null && manifest.mcpName === 'io.github.airshiplabs/plaintask',
        badDependency ?? `${manifest.name}@${manifest.version}`),
      check('file-sha256', existsSync(join(packageDir, 'dist', CLI_FILE)) && sha256Of(join(packageDir, 'dist', CLI_FILE)) === record.fileSha256, record.fileSha256),
      check('version', printedVersion.status === 0 && printedVersion.stdout === `${version}\n`, printedVersion.stdout.trim() || printedVersion.stderr.trim()),
      check('help', cli('--help').status === 0, 'plaintask --help'),
      check('add-and-list', added.status === 0 && list.status === 0 && /"title": "Release check"/.test(list.stdout), (added.stdout || added.stderr).trim()),
    ];
  } finally {
    rmSync(prefix, { recursive: true, force: true });
  }
}

function verifyCli({ version }) {
  const dir = outDir(version);
  const tarball = join(dir, cliTarball(version));
  const record = readJson(join(dir, 'build.json'));
  if (!record?.sha256 || !existsSync(tarball)) missing(`no finished build in ${dir}: run build first`, SEE.skill);
  const checks = gatherCliChecks(record, tarball, version);
  const result = { version, sha256: record.sha256, ok: checks.every((item) => item.ok), checks, verifiedAt: new Date().toISOString() };
  writeJson(join(dir, 'verify.json'), result);
  print(result);
  if (!result.ok) fail(`${checks.filter((item) => !item.ok).map((item) => item.id).join(', ')} failed for ${record.tarball}`);
}

/** The finished, verified CLI build of a version, or a stop that says what is missing. */
function requireVerifiedCliBuild(version) {
  const dir = outDir(version);
  const record = readJson(join(dir, 'build.json'));
  const verdict = readJson(join(dir, 'verify.json'));
  const tarball = join(dir, cliTarball(version));
  const file = join(dir, CLI_FILE);
  if (!record?.sha256 || !existsSync(tarball) || !existsSync(file)) missing(`no finished build in ${dir}: run build first`, SEE.skill);
  if (record.dirty) fail(`the build in ${dir} was made from a checkout with uncommitted changes`);
  if (!verdict?.ok || verdict.sha256 !== record.sha256) fail(`the build in ${dir} has no passing verify.json for sha256 ${record.sha256}: run verify`);
  if (sha256Of(tarball) !== record.sha256 || sha256Of(file) !== record.fileSha256) fail(`${record.tarball} or ${record.file} changed after it was built and verified`);
  return { dir, record, verdict, tarball, file, checksums: join(dir, CHECKSUMS_NAME) };
}

function requireCliAssets(release, record) {
  const names = release.assets.map(({ name }) => name).sort();
  const expected = [record.tarball, record.file, CHECKSUMS_NAME].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected)) fail(`release ${release.tagName} has assets [${names.join(', ')}], expected [${expected.join(', ')}]`);
  const size = release.assets.find(({ name }) => name === record.tarball).size;
  if (size !== record.bytes) fail(`release asset ${record.tarball} is ${size} bytes; the verified build is ${record.bytes} bytes`);
}

// The app reads its updates from the repository's latest release, so a CLI release is created and published with this flag.
const NOT_LATEST = '--latest=false';

function stageCli({ version }) {
  const { dir, record, tarball, file, checksums } = requireVerifiedCliBuild(version);
  requireNoOpenBugs();
  const tag = tagFor(version);
  const { sha } = record;
  fetchMain();
  if (run('git', ['merge-base', '--is-ancestor', sha, BASE]).status !== 0) fail(`commit ${sha} is not on ${BASE}`);
  requireGreen(sha, 'release commit');
  let release = viewRelease(version);
  if (release && !release.isDraft) fail(`${tag} is already published at ${release.url}`);
  pushSignedTag(tag, sha, version);

  const section = releaseBody(showAt(sha, CHANGELOG) ?? '', version);
  if (section === null) fail(`${CHANGELOG} at ${sha} has no "## [${version}]" release`, SEE.rules);
  const notes = join(dir, 'release-notes.md');
  if (!dryRun) {
    writeFileSync(notes, render(asset('release-notes-cli.md'), {
      changelogSection: section, version, package: CLI_PACKAGE, tag, repo: REPO, fileName: record.file, tarball: record.tarball, checksumsName: CHECKSUMS_NAME, checksums: cliChecksums(record).trimEnd(),
    }));
  }
  if (!release) change('gh', ['release', 'create', tag, tarball, file, checksums, '--draft', NOT_LATEST, '--verify-tag', '--title', titleFor(version), '--notes-file', notes]);
  if (dryRun) return;

  release = viewRelease(version);
  if (!release?.isDraft) fail(`no draft release for ${tag} after "gh release create"`);
  requireCliAssets(release, record);
  print({ tag, sha, url: release.url, isDraft: true, assets: release.assets.map(({ name, size }) => ({ name, size })) });
}

/** The integrity npm holds for `spec`, or '' when npm has no such version. */
function npmIntegrity(spec) {
  const viewed = run('npm', ['view', spec, 'dist.integrity']);
  if (viewed.notFound) missing(viewed.stderr);
  if (viewed.status !== 0 && !/E404/.test(viewed.stderr)) fail(`npm view ${spec}: exit ${viewed.status}\n${viewed.stderr.trim()}`);
  return viewed.status === 0 ? viewed.stdout.trim() : '';
}

/** The newest run of the publish workflow for `tag`, or null. */
function latestPublishRun(tag) {
  const runs = ghJson(['run', 'list', '--repo', REPO, '--workflow', PUBLISH_WORKFLOW, '--branch', tag, '--limit', '1', '--json', 'databaseId,status,conclusion,url']);
  return runs[0] ?? null;
}

/**
 * Has GitHub Actions publish the tarball on the draft release to npm through trusted publishing, then the MCP Registry
 * listing. Matching npm bytes still start or wait for that workflow, because a skip would leave the registry unpublished.
 * A version on npm is never replaced.
 */
function publishToNpm(record, tag) {
  const spec = `${CLI_PACKAGE}@${record.version}`;
  const onNpm = npmIntegrity(spec);
  if (onNpm !== '' && onNpm !== record.integrity) fail(`npm already has ${spec} with integrity ${onNpm}; the verified build has ${record.integrity}. A version on npm cannot be replaced: release the next version`);
  const earlier = dryRun ? null : latestPublishRun(tag);
  if (earlier?.status === 'completed' && earlier.conclusion !== 'success') {
    fail(`the ${PUBLISH_WORKFLOW} run for ${tag} ended ${earlier.conclusion}: ${earlier.url}. Fix the cause, run "gh run rerun ${earlier.databaseId}", then this command again`, SEE.setup);
  }
  if (!earlier) change('gh', ['workflow', 'run', PUBLISH_WORKFLOW, '--repo', REPO, '--ref', tag, '--raw-field', `sha256=${record.sha256}`]);
  if (dryRun) return;
  waitFor(`Publish CLI for ${tag}`, PUBLISH_LIMIT_MS, () => {
    const latest = latestPublishRun(tag);
    if (latest?.status === 'completed' && latest.conclusion === 'success') return latest;
    if (latest?.status === 'completed' && latest.conclusion !== 'success') fail(`the ${PUBLISH_WORKFLOW} run for ${tag} ended ${latest.conclusion}: ${latest.url}`, SEE.setup);
    return undefined;
  });
  const published = npmIntegrity(spec);
  if (published !== record.integrity) fail(`npm has ${spec} with integrity ${published}; the verified build has ${record.integrity}`);
}

function publishCli({ version }) {
  const { dir, record, verdict } = requireVerifiedCliBuild(version);
  requireNoOpenBugs();
  const tag = tagFor(version);
  let release = viewRelease(version);
  if (!release) fail(`no GitHub release for ${tag}: run stage first`, SEE.skill);
  if (remoteTagSha(tag) !== record.sha) fail(`tag ${tag} on origin does not point at the built commit ${record.sha}`);
  requireCliAssets(release, record);
  // npm first: it is the step that cannot be undone, and the draft stays a draft if it fails.
  publishToNpm(record, tag);
  if (release.isDraft) change('gh', ['release', 'edit', tag, '--draft=false', NOT_LATEST]);
  if (dryRun) return;

  release = viewRelease(version);
  if (release.isDraft) fail(`release ${tag} is still a draft after "gh release edit"`);
  const downloads = mkdtempSync(join(tmpdir(), 'plaintask-release-'));
  try {
    const latest = ghJson(['release', 'view', '--json', 'tagName']).tagName;
    if (latest === tag) fail(`GitHub marks ${tag} as the latest release, so the desktop app's update check reads it and finds no appcast.xml: mark the newest desktop release latest again`);
    must('gh', ['release', 'download', tag, '--dir', downloads, '--pattern', record.tarball, '--pattern', record.file, '--pattern', CHECKSUMS_NAME]);
    for (const [name, expected] of [[record.tarball, record.sha256], [record.file, record.fileSha256]]) {
      const downloaded = sha256Of(join(downloads, name));
      if (downloaded !== expected) fail(`the published ${name} has sha256 ${downloaded}; the verified build has ${expected}`);
    }
    if (readFileSync(join(downloads, CHECKSUMS_NAME), 'utf8') !== cliChecksums(record)) fail(`the published ${CHECKSUMS_NAME} does not list the verified build`);
  } finally {
    rmSync(downloads, { recursive: true, force: true });
  }

  const feedCheck = requireSparkleFeed();
  const report = join(dir, 'release-report.md');
  writeFileSync(report, render(asset('release-report-cli.md'), {
    version, tag, sha: record.sha, releaseUrl: release.url, prUrl: findPr(version)?.url ?? 'none', publishedAt: release.publishedAt, package: CLI_PACKAGE,
    tarball: record.tarball, bytes: String(record.bytes), sha256: record.sha256, integrity: record.integrity, fileName: record.file, fileSha256: record.fileSha256,
    checks: verdict.checks.map((item) => `| ${item.id} | ${item.ok ? 'pass' : 'FAIL'} | ${item.detail} |`).join('\n'),
    feedCheck,
  }));
  print({ url: release.url, publishedAt: release.publishedAt, npm: `${CLI_PACKAGE}@${version}`, sha256: record.sha256, report });
}

/** Runs the CLI's own step for the CLI component, and the desktop step otherwise. */
const forComponent = (desktopStep, cliStep) => (options) => (isCli() ? cliStep : desktopStep)(options);
const noCliQa = () => missing('the CLI has no qa step: verify runs the installed command, and stage follows it', SEE.skill);

// ---- command line ----

const COMMANDS = Object.freeze({
  survey: { run: survey, allowed: [], anyComponent: true },
  status: { run: status, allowed: ['version'] },
  preflight: { run: preflight, allowed: [] },
  plan: { run: plan, allowed: ['version', 'entries'] },
  cut: { run: cut, required: ['version', 'entries'], allowed: ['date', 'dryRun'] },
  check: { run: check, required: ['version'], allowed: [] },
  pr: { run: pr, required: ['version', 'entries'], allowed: ['date', 'dryRun'] },
  build: { run: forComponent(build, buildCli), required: ['version'], allowed: ['sha', 'adhoc', 'identity'] },
  verify: { run: forComponent(verify, verifyCli), required: ['version'], allowed: ['adhoc'] },
  qa: { run: forComponent(qa, noCliQa), required: ['version', 'verdict', 'report'], allowed: ['blockers', 'issues'] },
  stage: { run: forComponent(stage, stageCli), required: ['version'], allowed: ['dryRun'] },
  publish: { run: forComponent(publish, publishCli), required: ['version'], allowed: ['dryRun'] },
});
const VALUE_FLAGS = Object.freeze({
  '--version': 'version', '--entries': 'entries', '--sha': 'sha', '--date': 'date', '--identity': 'identity',
  '--verdict': 'verdict', '--report': 'report', '--blockers': 'blockers', '--issues': 'issues', '--component': 'component',
});
const SWITCHES = Object.freeze({ '--adhoc': 'adhoc', '--dry-run': 'dryRun' });

/** Returns { command, options }, or null on a usage error. A value flag takes "--flag value" or "--flag=value". */
function parseArgs(args) {
  const [name, ...rest] = args;
  const command = Object.hasOwn(COMMANDS, name ?? '') ? COMMANDS[name] : null;
  if (!command) return null;
  const options = {};
  for (let i = 0; i < rest.length; i++) {
    const [flag, inline] = rest[i].split(/=(.*)/s, 2);
    if (Object.hasOwn(SWITCHES, flag) && inline === undefined) options[SWITCHES[flag]] = true;
    else if (Object.hasOwn(VALUE_FLAGS, flag)) {
      const value = inline ?? rest[++i];
      if (value === undefined || value === '') return null;
      options[VALUE_FLAGS[flag]] = value;
    } else return null;
  }
  const { component: id = COMPONENTS.desktop.id, ...named } = options;
  if (!Object.hasOwn(COMPONENTS, id) || (command.anyComponent && options.component !== undefined)) return null;
  const required = command.required ?? [];
  const known = [...required, ...command.allowed];
  if (Object.keys(named).some((key) => !known.includes(key)) || required.some((key) => named[key] === undefined)) return null;
  if (named.version !== undefined && !parseVersion(named.version)) return null;
  const cli = id === COMPONENTS.cli.id;
  if (name === 'build' && !cli && Boolean(named.sha) === Boolean(named.adhoc)) return null;
  // A CLI build is always of a commit, and nothing signs it: no rehearsal build, no identity.
  if (cli && (named.adhoc || named.identity !== undefined || (name === 'build' && !named.sha))) return null;
  return { command, options: named, component: id };
}

// Sets process.exitCode instead of calling process.exit(): output to a pipe is asynchronous on macOS,
// and process.exit() can cut it short before the caller reads it.
async function main(args) {
  const parsed = parseArgs(args);
  if (!parsed) {
    console.error(USAGE);
    process.exitCode = EXIT.usage;
    return;
  }
  try {
    const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    if (top.status !== 0) missing('release.mjs must run inside the plaintask git checkout', SEE.skill);
    root = top.stdout.trim();
    dryRun = Boolean(parsed.options.dryRun);
    useComponent(parsed.component);
    await parsed.command.run(parsed.options);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(`release.mjs: ${error.message}`);
    process.exitCode = error.code;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2));
}
