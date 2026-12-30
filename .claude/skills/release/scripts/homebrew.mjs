#!/usr/bin/env node
// homebrew.mjs - deterministic Homebrew tap updates for airshiplabs/homebrew-tap.
//   node homebrew.mjs --component desktop|cli --version X.Y.Z --sha256 <64-hex> [--tap-repo owner/repo] [--dry-run]
// Pure helpers (bumpCask, bumpFormula, tapMatches) run with no I/O.
// updateHomebrewTap clones the tap into a temp dir, bumps if needed, verifies the signed commit, pushes to main,
// and confirms origin/main matches the pushed SHA.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseVersion } from './plan.mjs';

export const HOMEBREW_TAP_REPO = 'airshiplabs/homebrew-tap';
export const HOMEBREW_TAP_FIX = `grant push access to ${HOMEBREW_TAP_REPO} and run "gh auth setup-git" (see .claude/skills/release/references/setup.md)`;
export const HOMEBREW_TAP_FILES = Object.freeze({
  desktop: 'Casks/plaintask.rb',
  cli: 'Formula/plaintask-cli.rb',
});
export const HOMEBREW_PACKAGES = Object.freeze({
  desktop: 'plaintask',
  cli: 'plaintask-cli',
});

const RELEASE_BASE = 'https://github.com/airshiplabs/plaintask/releases/download';
const SHA256_RE = /^[0-9a-f]{64}$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DESKTOP_URL_TEMPLATE = `${RELEASE_BASE}/desktop-v#{version}/Plaintask_#{version}_aarch64.dmg`;
const CLI_URL_RE =
  /^https:\/\/github\.com\/airshiplabs\/plaintask\/releases\/download\/cli-v[^/"\s]+\/plaintask-[^/"\s]+\.tgz$/;
const DIRECTIVE_RE = /^([ \t]+)(url|version|sha256)([ \t]+")([^"]+)(".*)$/;
const OPEN_BLOCK_RE = /\bdo(?:\s+\|[^|]*\|)?\s*(?:#.*)?$/;
const OPEN_STMT_RE = /^\s*(?:class|module|def|if|unless|case|while|until|for|begin)\b/;
const CLOSE_END_RE = /^\s*end\b(?:\s*(?:#.*)?)$/;
const HEREDOC_OPEN_RE = /<<([-~]?)(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/g;

const USAGE =
  'usage: homebrew.mjs --component desktop|cli --version X.Y.Z --sha256 <64-hex> [--tap-repo owner/repo] [--dry-run]';

export const expectedCliUrl = (version) => `${RELEASE_BASE}/cli-v${version}/plaintask-${version}.tgz`;

function assertValidComponent(component) {
  if (!Object.hasOwn(HOMEBREW_TAP_FILES, component)) {
    throw new RangeError(`unknown component (expected desktop or cli): ${JSON.stringify(component)}`);
  }
}

function assertValidVersion(version) {
  if (typeof version !== 'string' || !parseVersion(version)) {
    throw new RangeError(`not a version (expected X.Y.Z): ${JSON.stringify(version)}`);
  }
}

function assertValidSha256(sha256) {
  if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
    throw new RangeError(`not a lowercase 64-hex sha256: ${JSON.stringify(sha256)}`);
  }
}

function assertValidTapRepo(tapRepo) {
  if (typeof tapRepo !== 'string' || !REPO_RE.test(tapRepo) || tapRepo.includes('..')) {
    throw new RangeError(`invalid tap repo (expected owner/repo): ${JSON.stringify(tapRepo)}`);
  }
}

/** Returns top-level directives inside the cask/formula body (block depth 1, ignoring nested blocks and heredocs). */
function topLevelDirectives(source, key) {
  const lines = source.split('\n');
  const found = [];
  const heredocs = [];
  let depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (heredocs.length > 0) {
      const { tag, indented } = heredocs[0];
      const matches = indented ? line.trim() === tag : line.replace(/\r$/, '') === tag;
      if (matches) heredocs.shift();
      continue;
    }
    if (CLOSE_END_RE.test(line)) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 1) {
      const m = DIRECTIVE_RE.exec(line);
      if (m && m[2] === key) found.push({ index: i, pre: `${m[1]}${m[2]}${m[3]}`, value: m[4], post: m[5] });
    }
    if (OPEN_BLOCK_RE.test(line) || OPEN_STMT_RE.test(line)) depth++;
    for (const h of line.matchAll(HEREDOC_OPEN_RE)) {
      heredocs.push({ tag: h[3], indented: h[1] !== '' });
    }
  }
  return found;
}

function findUniqueDirective(source, key, label) {
  const matches = topLevelDirectives(source, key);
  if (matches.length !== 1) {
    const detail = matches.length === 0 ? 'missing' : `ambiguous (${matches.length} matches)`;
    throw new Error(`${label} line is ${detail}`);
  }
  return matches[0];
}

function replaceDirective(source, entry, nextValue) {
  const lines = source.split('\n');
  lines[entry.index] = `${entry.pre}${nextValue}${entry.post}`;
  return lines.join('\n');
}

/** Bumps Casks/plaintask.rb version and sha256, enforcing the exact GitHub release DMG URL template. */
export function bumpCask(source, { version, sha256 }) {
  assertValidVersion(version);
  assertValidSha256(sha256);
  const url = findUniqueDirective(source, 'url', 'cask url');
  if (url.value !== DESKTOP_URL_TEMPLATE) {
    throw new Error(`cask url is ${JSON.stringify(url.value)}, expected ${JSON.stringify(DESKTOP_URL_TEMPLATE)}`);
  }
  const versionEntry = findUniqueDirective(source, 'version', 'cask version');
  const shaEntry = findUniqueDirective(source, 'sha256', 'cask sha256');
  return replaceDirective(replaceDirective(source, versionEntry, version), shaEntry, sha256);
}

/** Bumps Formula/plaintask-cli.rb url and sha256, rejecting unexpected or duplicate top-level url/sha256 lines. */
export function bumpFormula(source, { version, sha256 }) {
  assertValidVersion(version);
  assertValidSha256(sha256);
  const url = findUniqueDirective(source, 'url', 'formula url');
  if (!CLI_URL_RE.test(url.value)) {
    throw new Error(`formula url ${JSON.stringify(url.value)} does not match cli-v release tarball`);
  }
  const shaEntry = findUniqueDirective(source, 'sha256', 'formula sha256');
  return replaceDirective(replaceDirective(source, url, expectedCliUrl(version)), shaEntry, sha256);
}

function bumpFor(component, source, target) {
  assertValidComponent(component);
  return component === 'desktop' ? bumpCask(source, target) : bumpFormula(source, target);
}

/** True iff `source` already matches `{ component, version, sha256 }` and its expected release URL. */
export function tapMatches(source, { component, version, sha256 }) {
  assertValidComponent(component);
  assertValidVersion(version);
  assertValidSha256(sha256);
  try {
    return bumpFor(component, source, { version, sha256 }) === source;
  } catch {
    return false;
  }
}

export const gitEnv = (base = process.env) => ({ ...base, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' });

export function defaultRun(command, args, options = {}) {
  const env = command === 'git' ? gitEnv(options.env ?? process.env) : options.env;
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
    ...(env ? { env } : {}),
  });
  if (result.error) {
    return { status: 127, stdout: '', stderr: `cannot run ${command}: ${result.error.code}`, notFound: true };
  }
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

function mustRun(run, command, args, options) {
  const result = run(command, args, options);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')}: exit ${result.status}\n${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

/** Returns null when `gh` confirms push access to `tapRepo`, or a one-line failure reason otherwise. */
export function checkHomebrewTapAccess(tapRepo = HOMEBREW_TAP_REPO, run = defaultRun) {
  assertValidTapRepo(tapRepo);
  const result = run('gh', ['api', `repos/${tapRepo}`, '--jq', '.permissions.push']);
  if (result.status === 0 && result.stdout.trim() === 'true') return null;
  if (result.status === 0) return `gh user lacks push access to ${tapRepo}`;
  const detail = (result.stderr || result.stdout).trim();
  return detail ? `cannot push to ${tapRepo}: ${detail}` : `gh user lacks push access to ${tapRepo}`;
}

/** Clones `tapRepo`, checks idempotence, writes and signs the bump commit, pushes to main, and verifies origin/main. */
export function updateHomebrewTap({
  component,
  version,
  sha256,
  dryRun = false,
  tapRepo = HOMEBREW_TAP_REPO,
  tapUrl,
  env = process.env,
  run = defaultRun,
  log = (line) => console.error(line),
}) {
  assertValidComponent(component);
  assertValidVersion(version);
  assertValidSha256(sha256);
  assertValidTapRepo(tapRepo);

  const file = HOMEBREW_TAP_FILES[component];
  const pkg = HOMEBREW_PACKAGES[component];
  const remote = tapUrl ?? `https://github.com/${tapRepo}.git`;
  const gitOpts = { env: gitEnv(env) };
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-tap-'));
  try {
    mustRun(run, 'git', ['clone', '--depth', '1', '--branch', 'main', remote, dir], gitOpts);
    const head = mustRun(run, 'git', ['-C', dir, 'rev-parse', 'HEAD'], gitOpts);
    const targetPath = join(dir, file);
    const current = readFileSync(targetPath, 'utf8');
    const next = bumpFor(component, current, { version, sha256 });
    if (next === current) {
      return {
        updated: false,
        alreadyCurrent: true,
        dryRun: Boolean(dryRun),
        repo: tapRepo,
        file,
        version,
        sha256,
        sha: head,
      };
    }
    if (!tapMatches(next, { component, version, sha256 })) {
      throw new Error(`${file} did not match ${version} (${sha256}) after bump`);
    }
    const message = `chore(homebrew): bump ${pkg} to ${version}`;
    if (dryRun) {
      log(`would run: git commit --message ${message}`);
      log('would run: git push origin main');
      return {
        updated: false,
        alreadyCurrent: false,
        wouldUpdate: true,
        dryRun: true,
        repo: tapRepo,
        file,
        version,
        sha256,
        sha: head,
      };
    }
    writeFileSync(targetPath, next);
    if (!tapMatches(readFileSync(targetPath, 'utf8'), { component, version, sha256 })) {
      throw new Error(`written ${file} failed verification for ${version} (${sha256})`);
    }
    mustRun(run, 'git', ['-C', dir, 'add', '--', file], gitOpts);
    mustRun(run, 'git', ['-C', dir, 'commit', '--message', message], gitOpts);
    const verified = run('git', ['-C', dir, 'verify-commit', 'HEAD'], gitOpts);
    if (verified.status !== 0) {
      throw new Error(`the homebrew tap commit has no valid signature: ${(verified.stderr || verified.stdout).trim()}`);
    }
    const newSha = mustRun(run, 'git', ['-C', dir, 'rev-parse', 'HEAD'], gitOpts);
    mustRun(run, 'git', ['-C', dir, 'push', 'origin', 'HEAD:main'], gitOpts);
    const remoteLine = mustRun(run, 'git', ['-C', dir, 'ls-remote', 'origin', 'refs/heads/main'], gitOpts);
    const remoteSha = remoteLine.split(/\s+/)[0];
    if (remoteSha !== newSha) {
      throw new Error(`origin main on ${tapRepo} points at ${remoteSha || 'nothing'}, expected ${newSha}`);
    }
    return { updated: true, alreadyCurrent: false, dryRun: false, repo: tapRepo, file, version, sha256, sha: newSha };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function formatHomebrewLine(tap) {
  if (tap.alreadyCurrent)
    return `${tap.repo} \`${tap.file}\` already matches ${tap.version} (\`${tap.sha256}\`) at \`${tap.sha}\``;
  if (tap.updated) return `${tap.repo} \`${tap.file}\` bumped to ${tap.version} (\`${tap.sha256}\`) at \`${tap.sha}\``;
  return `${tap.repo} \`${tap.file}\` would bump to ${tap.version} (\`${tap.sha256}\`) (dry-run)`;
}

function parseCliArgs(args) {
  const options = { tapRepo: HOMEBREW_TAP_REPO, dryRun: false };
  const valueFlags = {
    '--component': 'component',
    '--version': 'version',
    '--sha256': 'sha256',
    '--tap-repo': 'tapRepo',
  };
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i].split(/=(.*)/s, 2);
    if (flag === '--dry-run' && inline === undefined) options.dryRun = true;
    else if (Object.hasOwn(valueFlags, flag)) {
      const value = inline ?? args[++i];
      if (!value) return null;
      options[valueFlags[flag]] = value;
    } else return null;
  }
  if (!options.component || !options.version || !options.sha256) return null;
  try {
    assertValidComponent(options.component);
    assertValidVersion(options.version);
    assertValidSha256(options.sha256);
    assertValidTapRepo(options.tapRepo);
  } catch {
    return null;
  }
  return options;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const options = parseCliArgs(process.argv.slice(2));
  if (!options) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(updateHomebrewTap(options), null, 2));
    } catch (error) {
      console.error(`homebrew.mjs: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
