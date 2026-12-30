// homebrew-wiring.test.mjs - end-to-end tests of release.mjs <-> homebrew.mjs wiring.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CHANGELOG,
  EMPTY_CHANGELOG,
  fakeBuild,
  INFO_PLIST,
  MANIFESTS,
  release,
  STUB,
  STUBBED,
  TAG,
  VERSION,
} from './release-fixtures.mjs';

const RELEASE_CLI = fileURLToPath(new URL('./release.mjs', import.meta.url));
const REAL_GIT = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim();
const TAP_REMOTE = 'https://github.com/airshiplabs/homebrew-tap.git';
const TAP_PUSH = 'gh api repos/airshiplabs/homebrew-tap --jq .permissions.push';
const GREEN = { stdout: { check_runs: [{ name: 'test', status: 'completed', conclusion: 'success' }] } };
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const OLD_SHA = 'a09b81eabce9c3e1959cdac0601d6bb93dbc91fcf8e0c6161acc5f395cbbc714';
const CASK_TEXT = `cask "plaintask" do
  version "0.0.9"
  sha256 "${OLD_SHA}"
  url "https://github.com/airshiplabs/plaintask/releases/download/desktop-v#{version}/Plaintask_#{version}_aarch64.dmg"
  livecheck do
    url "https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml"
    strategy :sparkle
  end
  app "Plaintask.app"
end
`;
const FORMULA_TEXT = `class PlaintaskCli < Formula
  url "https://github.com/airshiplabs/plaintask/releases/download/cli-v0.0.9/plaintask-0.0.9.tgz"
  sha256 "${OLD_SHA}"
  livecheck do
    url :stable
  end
end
`;

function makeEnvRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-hb-wiring-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const work = join(dir, 'work');
  const bin = join(dir, 'bin');
  const tapBare = join(dir, 'tap.git');
  const tapSeed = join(dir, 'tap-seed');
  mkdirSync(bin);
  writeFileSync(join(dir, 'stub.mjs'), STUB);
  for (const tool of STUBBED) {
    if (tool === 'gh') continue;
    writeFileSync(join(bin, tool), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'stub.mjs')}" ${tool} "$@"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  // gh stub that also writes real downloaded assets when `gh release download` is invoked.
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/sh
if [ "$1" = "release" ] && [ "$2" = "download" ]; then
  exec "${process.execPath}" -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const args = process.argv.slice(1);
    const dir = args[args.indexOf("--dir") + 1];
    const src = process.env.DOWNLOAD_SRC;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--pattern") fs.copyFileSync(path.join(src, args[i + 1]), path.join(dir, args[i + 1]));
    }
  ' "$@"
fi
exec "${process.execPath}" "${join(dir, 'stub.mjs')}" gh "$@"
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  // git wrapper redirecting only the homebrew-tap clone URL to tapBare and accepting verify-commit when requested.
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh
if [ "$1" = "clone" ] && [ "$6" = "${TAP_REMOTE}" ]; then
  if [ "$FAIL_TAP_CLONE" = "1" ]; then
    echo "fatal: repository unavailable" >&2
    exit 128
  fi
  exec "${REAL_GIT}" clone --depth 1 --branch main "${tapBare}" "$7"
fi
if [ "$ALLOW_UNSIGNED_TAP" = "1" ] && [ "$1" = "-C" ] && [ "$3" = "verify-commit" ]; then
  exit 0
fi
exec "${REAL_GIT}" "$@"
`,
  );
  chmodSync(join(bin, 'git'), 0o755);

  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    HOME: dir,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    STUB_FIXTURES: join(dir, 'fixtures.json'),
    STUB_LOG: join(dir, 'stub.log'),
    RELEASE_POLL_MS: '1',
    ALLOW_UNSIGNED_TAP: '1',
  };
  const git = (cwd, ...args) => {
    const res = spawnSync(REAL_GIT, args, { cwd, env, encoding: 'utf8' });
    assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout.trim();
  };
  const write = (rel, text) => {
    mkdirSync(dirname(join(work, rel)), { recursive: true });
    writeFileSync(join(work, rel), text);
  };

  git(dir, 'init', '--quiet', '--bare', '--initial-branch', 'main', 'origin.git');
  git(dir, 'init', '--quiet', '--initial-branch', 'main', 'work');
  git(work, 'remote', 'add', 'origin', join(dir, 'origin.git'));
  write('.gitignore', 'dist/\n');
  write('scripts/check-latest-release.mjs', 'console.log("latest release ok");\n');
  for (const [p, t] of Object.entries(MANIFESTS)) write(p, t);
  write(CHANGELOG, EMPTY_CHANGELOG);
  write('apps/desktop/src-tauri/Info.plist', INFO_PLIST);
  write('apps/cli/package.json', '{\n  "name": "plaintask",\n  "version": "0.0.0"\n}\n');
  write(
    'apps/cli/server.json',
    '{\n  "name": "io.github.airshiplabs/plaintask",\n  "version": "0.0.0",\n  "packages": [{ "identifier": "plaintask", "version": "0.0.0" }]\n}\n',
  );
  write('apps/cli/CHANGELOG.md', EMPTY_CHANGELOG.replace('apps/desktop', 'apps/cli'));
  git(work, 'add', '--all');
  git(work, 'commit', '--quiet', '--message', 'feat: initial');
  git(work, 'push', '--quiet', 'origin', 'HEAD:main');
  git(work, 'fetch', '--quiet', 'origin');

  git(dir, 'init', '--quiet', '--bare', '--initial-branch', 'main', tapBare);
  git(dir, 'init', '--quiet', '--initial-branch', 'main', tapSeed);
  mkdirSync(join(tapSeed, 'Casks'));
  mkdirSync(join(tapSeed, 'Formula'));
  writeFileSync(join(tapSeed, 'Casks/plaintask.rb'), CASK_TEXT);
  writeFileSync(join(tapSeed, 'Formula/plaintask-cli.rb'), FORMULA_TEXT);
  git(tapSeed, 'add', '--all');
  git(tapSeed, 'commit', '--quiet', '--message', 'chore: seed');
  git(tapSeed, 'remote', 'add', 'origin', tapBare);
  git(tapSeed, 'push', '--quiet', 'origin', 'main');

  const runCli = (args, fixtures, extraEnv = {}) => {
    writeFileSync(
      env.STUB_FIXTURES,
      JSON.stringify({ 'gh issue list': { stdout: [] }, 'gh pr list': { stdout: [] }, 'gh api': GREEN, ...fixtures }),
    );
    rmSync(env.STUB_LOG, { force: true });
    const res = spawnSync(process.execPath, [RELEASE_CLI, ...args], {
      cwd: work,
      env: { ...env, ...extraEnv },
      encoding: 'utf8',
    });
    return { ...res, json: res.stdout.trim() ? JSON.parse(res.stdout) : null };
  };
  return { dir, work, env, git, write, tapBare, runCli, sha: git(work, 'rev-parse', 'HEAD') };
}

test('preflight fails with exit 2 and skips gates when homebrew-tap push access is missing', (t) => {
  const repo = makeEnvRepo(t);
  for (const args of [['preflight'], ['preflight', '--component', 'cli']]) {
    const res = repo.runCli(args, { [TAP_PUSH]: { stdout: 'false\n' } });
    assert.equal(res.status, 2, args.join(' '));
    const check = res.json.checks.find((c) => c.id === 'homebrew-tap');
    assert.equal(check.ok, false);
    assert.match(check.detail, /lacks push access/);
    assert.match(check.fix, /gh auth setup-git/);
    assert.equal(res.json.checks.find((c) => c.id === 'gate-test').detail, 'not run: a setup check failed');
  }
  const err = repo.runCli(['preflight', '--component', 'cli'], { [TAP_PUSH]: { status: 1, stderr: 'HTTP 404' } });
  assert.equal(err.status, 2);
  assert.match(err.json.checks.find((c) => c.id === 'homebrew-tap').detail, /HTTP 404/);
});

test('publish updates homebrew-tap, writes release-report.md, and fails loudly before writing the report on tap error', (t) => {
  const repo = makeEnvRepo(t);
  const { bytes, sha256: dmgSha } = fakeBuild(repo, repo.sha);
  repo.write(`dist/release/${VERSION}/appcast.xml`, '<rss/>');
  repo.git(repo.work, 'tag', '--annotate', TAG, repo.sha, '--message', 'Plaintask macOS 0.1.0');
  repo.git(repo.work, 'push', '--quiet', 'origin', TAG);

  const fixtures = {
    'gh release view': [release(false, bytes), release(false, bytes), { stdout: { tagName: TAG } }],
    'xcrun stapler validate': {},
  };
  const failRes = repo.runCli(['publish', '--version', VERSION], fixtures, {
    DOWNLOAD_SRC: join(repo.work, `dist/release/${VERSION}`),
    FAIL_TAP_CLONE: '1',
  });
  assert.equal(failRes.status, 1);
  assert.match(failRes.stderr, /repository unavailable/);
  assert.match(failRes.stderr, /references\/recovery\.md/);
  assert.equal(existsSync(join(repo.work, `dist/release/${VERSION}/release-report.md`)), false);

  const okRes = repo.runCli(['publish', '--version', VERSION], fixtures, {
    DOWNLOAD_SRC: join(repo.work, `dist/release/${VERSION}`),
  });
  assert.equal(okRes.status, 0, okRes.stderr);
  assert.equal(okRes.json.homebrew.updated, true);
  assert.equal(okRes.json.homebrew.sha256, dmgSha);
  const report = readFileSync(join(repo.work, `dist/release/${VERSION}/release-report.md`), 'utf8');
  assert.match(report, /## Homebrew tap\n\nairshiplabs\/homebrew-tap `Casks\/plaintask\.rb` bumped to 0\.1\.0/);
  assert.match(repo.git(repo.tapBare, 'show', 'main:Casks/plaintask.rb'), new RegExp(`sha256 "${dmgSha}"`));
});

test('publishCli updates Formula/plaintask-cli.rb without marking latest and reports the tap bump', (t) => {
  const repo = makeEnvRepo(t);
  const out = `dist/release/cli-v${VERSION}`;
  const tgz = `plaintask-${VERSION}.tgz`;
  const tgzBytes = 'tarball';
  const fileBytes = '#!/usr/bin/env node\n';
  const tgzSha = sha256(tgzBytes);
  const integrity = `sha512-${createHash('sha512').update(tgzBytes).digest('base64')}`;
  repo.write(`${out}/${tgz}`, tgzBytes);
  repo.write(`${out}/plaintask.mjs`, fileBytes);
  repo.write(`${out}/SHA256SUMS.txt`, `${sha256(fileBytes)}  plaintask.mjs\n${tgzSha}  ${tgz}\n`);
  repo.write(
    `${out}/build.json`,
    JSON.stringify({
      version: VERSION,
      sha: repo.sha,
      dirty: false,
      tarball: tgz,
      file: 'plaintask.mjs',
      bytes: tgzBytes.length,
      sha256: tgzSha,
      integrity,
      fileSha256: sha256(fileBytes),
    }),
  );
  repo.write(
    `${out}/verify.json`,
    JSON.stringify({
      version: VERSION,
      ok: true,
      sha256: tgzSha,
      checks: [{ id: 'version', ok: true, detail: VERSION }],
    }),
  );
  repo.git(repo.work, 'tag', '--annotate', `cli-v${VERSION}`, repo.sha, '--message', 'Plaintask CLI 0.1.0');
  repo.git(repo.work, 'push', '--quiet', 'origin', `cli-v${VERSION}`);

  const cliRel = {
    stdout: {
      isDraft: false,
      url: `https://github.com/airshiplabs/plaintask/releases/tag/cli-v${VERSION}`,
      tagName: `cli-v${VERSION}`,
      publishedAt: '2026-12-01T10:00:00Z',
      assets: [
        { name: tgz, size: tgzBytes.length },
        { name: 'plaintask.mjs', size: fileBytes.length },
        { name: 'SHA256SUMS.txt', size: 180 },
      ],
    },
  };
  const res = repo.runCli(
    ['publish', '--component', 'cli', '--version', VERSION],
    {
      'gh release view': [cliRel, cliRel, { stdout: { tagName: TAG } }],
      'npm view': { stdout: `${integrity}\n` },
      'gh run list': {
        stdout: [{ databaseId: 9, status: 'completed', conclusion: 'success', url: 'https://example.test/9' }],
      },
    },
    { DOWNLOAD_SRC: join(repo.work, out) },
  );
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.homebrew.updated, true);
  assert.equal(res.json.homebrew.sha256, tgzSha);
  const report = readFileSync(join(repo.work, `${out}/release-report.md`), 'utf8');
  assert.match(report, /## Homebrew tap\n\nairshiplabs\/homebrew-tap `Formula\/plaintask-cli\.rb` bumped to 0\.1\.0/);
  assert.match(repo.git(repo.tapBare, 'show', 'main:Formula/plaintask-cli.rb'), new RegExp(`sha256 "${tgzSha}"`));
});
