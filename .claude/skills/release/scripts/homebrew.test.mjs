// homebrew.test.mjs - unit and bare-repo integration tests for homebrew.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bumpCask,
  bumpFormula,
  checkHomebrewTapAccess,
  defaultRun,
  formatHomebrewLine,
  tapMatches,
  updateHomebrewTap,
} from './homebrew.mjs';

const CLI_PATH = fileURLToPath(new URL('./homebrew.mjs', import.meta.url));
const OLD_DESKTOP_SHA = 'a09b81eabce9c3e1959cdac0601d6bb93dbc91fcf8e0c6161acc5f395cbbc714';
const NEW_DESKTOP_SHA = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
const OLD_CLI_SHA = '669a0e8b5927999f74f5beb4af19d85f8144e1e6fac0b021a12e865ffe606799';
const NEW_CLI_SHA = '2222222222222222222222222222222222222222222222222222222222222222';

const CASK_FIXTURE = `cask "plaintask" do
  version "0.10.0"
  sha256 "${OLD_DESKTOP_SHA}"

  url "https://github.com/airshiplabs/plaintask/releases/download/desktop-v#{version}/Plaintask_#{version}_aarch64.dmg"
  name "Plaintask"
  desc "Task manager that stores tasks in Markdown files"
  homepage "https://plaintask.app/"

  livecheck do
    url "https://github.com/airshiplabs/plaintask/releases/latest/download/appcast.xml"
    strategy :sparkle
  end

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :monterey

  app "Plaintask.app"

  zap trash: [
    "~/Library/Application Scripts/com.airshiplabs.plaintask",
    "~/Library/Caches/com.airshiplabs.plaintask",
    "~/Library/HTTPStorages/com.airshiplabs.plaintask",
    "~/Library/Preferences/com.airshiplabs.plaintask.plist",
    "~/Library/WebKit/com.airshiplabs.plaintask",
  ]
end
`;

const FORMULA_FIXTURE = `class PlaintaskCli < Formula
  desc "Command-line tool and MCP server for managing tasks in Markdown files"
  homepage "https://plaintask.app/"
  url "https://github.com/airshiplabs/plaintask/releases/download/cli-v0.8.0/plaintask-0.8.0.tgz"
  sha256 "${OLD_CLI_SHA}"
  license "MIT"

  livecheck do
    url :stable
    regex(/^cli-v(\\d+(?:\\.\\d+)+)$/i)
    strategy :git
  end

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/plaintask --version")
    assert_path_exists bin/"plaintask-mcp"
    system bin/"plaintask", "--folder", testpath, "capture", "Brew check"
    assert_match "Brew check", shell_output("#{bin}/plaintask --folder #{testpath} view inbox --json")
  end
end
`;

function makeTapRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'plaintask-tap-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bare = join(dir, 'tap.git');
  const seed = join(dir, 'seed');
  const env = {
    ...process.env,
    HOME: dir,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const git = (cwd, ...args) => {
    const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout.trim();
  };
  git(dir, 'init', '--quiet', '--bare', '--initial-branch', 'main', bare);
  git(dir, 'init', '--quiet', '--initial-branch', 'main', seed);
  mkdirSync(join(seed, 'Casks'));
  mkdirSync(join(seed, 'Formula'));
  writeFileSync(join(seed, 'Casks/plaintask.rb'), CASK_FIXTURE);
  writeFileSync(join(seed, 'Formula/plaintask-cli.rb'), FORMULA_FIXTURE);
  git(seed, 'add', '--all');
  git(seed, 'commit', '--quiet', '--message', 'chore: seed tap');
  git(seed, 'remote', 'add', 'origin', bare);
  git(seed, 'push', '--quiet', 'origin', 'main');
  const showFile = (path) => git(bare, 'show', `main:${path}`);
  const head = () => git(bare, 'rev-parse', 'main');
  return { dir, bare, env, git, showFile, head };
}

test('bumpCask updates version and sha256 while ignoring livecheck url and validating inputs', () => {
  const updated = bumpCask(CASK_FIXTURE, { version: '0.11.0', sha256: NEW_DESKTOP_SHA });
  assert.match(updated, /^ {2}version "0\.11\.0"$/m);
  assert.match(updated, new RegExp(`^ {2}sha256 "${NEW_DESKTOP_SHA}"$`, 'm'));
  assert.match(
    updated,
    /url "https:\/\/github\.com\/airshiplabs\/plaintask\/releases\/latest\/download\/appcast\.xml"/,
  );
  assert.equal(tapMatches(CASK_FIXTURE, { component: 'desktop', version: '0.10.0', sha256: OLD_DESKTOP_SHA }), true);
  assert.equal(tapMatches(updated, { component: 'desktop', version: '0.11.0', sha256: NEW_DESKTOP_SHA }), true);
  assert.equal(tapMatches(updated, { component: 'desktop', version: '0.10.0', sha256: OLD_DESKTOP_SHA }), false);

  assert.throws(() => bumpCask(CASK_FIXTURE, { version: 'v0.11.0', sha256: NEW_DESKTOP_SHA }), RangeError);
  assert.throws(() => bumpCask(CASK_FIXTURE, { version: '0.11.0', sha256: NEW_DESKTOP_SHA.toUpperCase() }), RangeError);
  assert.throws(() => bumpCask(CASK_FIXTURE, { version: '0.11.0', sha256: 'abc' }), RangeError);
  assert.throws(
    () =>
      bumpCask(CASK_FIXTURE.replace('airshiplabs/plaintask', 'evil/repo'), {
        version: '0.11.0',
        sha256: NEW_DESKTOP_SHA,
      }),
    /cask url is/,
  );
  assert.throws(
    () => bumpCask(CASK_FIXTURE.replace(`  version "0.10.0"\n`, ''), { version: '0.11.0', sha256: NEW_DESKTOP_SHA }),
    /cask version line is missing/,
  );
  assert.throws(
    () =>
      bumpCask(CASK_FIXTURE.replace(`  version "0.10.0"\n`, `  version "0.10.0"\n  version "0.9.0"\n`), {
        version: '0.11.0',
        sha256: NEW_DESKTOP_SHA,
      }),
    /cask version line is ambiguous/,
  );
  assert.throws(
    () =>
      bumpCask(CASK_FIXTURE.replace(`  sha256 "${OLD_DESKTOP_SHA}"\n`, '  sha256 :no_check\n'), {
        version: '0.11.0',
        sha256: NEW_DESKTOP_SHA,
      }),
    /cask sha256 line is missing/,
  );
});

test('bumpFormula updates url and sha256 while ignoring livecheck and validating inputs', () => {
  const updated = bumpFormula(FORMULA_FIXTURE, { version: '0.9.0', sha256: NEW_CLI_SHA });
  assert.match(
    updated,
    /^ {2}url "https:\/\/github\.com\/airshiplabs\/plaintask\/releases\/download\/cli-v0\.9\.0\/plaintask-0\.9\.0\.tgz"$/m,
  );
  assert.match(updated, new RegExp(`^ {2}sha256 "${NEW_CLI_SHA}"$`, 'm'));
  assert.match(updated, /url :stable/);
  assert.equal(tapMatches(FORMULA_FIXTURE, { component: 'cli', version: '0.8.0', sha256: OLD_CLI_SHA }), true);
  assert.equal(tapMatches(updated, { component: 'cli', version: '0.9.0', sha256: NEW_CLI_SHA }), true);
  assert.equal(tapMatches(updated, { component: 'cli', version: '0.8.0', sha256: OLD_CLI_SHA }), false);
  assert.equal(tapMatches('not a formula', { component: 'cli', version: '0.9.0', sha256: NEW_CLI_SHA }), false);

  assert.throws(
    () =>
      bumpFormula(FORMULA_FIXTURE.replace('cli-v0.8.0', 'desktop-v0.8.0'), { version: '0.9.0', sha256: NEW_CLI_SHA }),
    /does not match cli-v release tarball/,
  );
  assert.throws(
    () =>
      bumpFormula(FORMULA_FIXTURE.replace(`  sha256 "${OLD_CLI_SHA}"\n`, ''), {
        version: '0.9.0',
        sha256: NEW_CLI_SHA,
      }),
    /formula sha256 line is missing/,
  );
  assert.throws(
    () =>
      bumpFormula(
        FORMULA_FIXTURE.replace(
          `  url "https://github.com/airshiplabs/plaintask/releases/download/cli-v0.8.0/plaintask-0.8.0.tgz"\n`,
          `  url "https://a.test/1.tgz"\n  url "https://b.test/2.tgz"\n`,
        ),
        { version: '0.9.0', sha256: NEW_CLI_SHA },
      ),
    /formula url line is ambiguous/,
  );
});

test('checkHomebrewTapAccess verifies gh push permission and rejects bad repo names', () => {
  assert.equal(
    checkHomebrewTapAccess('airshiplabs/homebrew-tap', () => ({ status: 0, stdout: 'true\n', stderr: '' })),
    null,
  );
  assert.match(
    checkHomebrewTapAccess('airshiplabs/homebrew-tap', () => ({ status: 0, stdout: 'false\n', stderr: '' })),
    /lacks push access/,
  );
  assert.match(
    checkHomebrewTapAccess('airshiplabs/homebrew-tap', () => ({ status: 1, stdout: '', stderr: 'HTTP 404' })),
    /HTTP 404/,
  );
  assert.throws(
    () => checkHomebrewTapAccess('bad/../repo', () => ({ status: 0, stdout: 'true', stderr: '' })),
    RangeError,
  );
});

test('bumpFormula skips Ruby heredocs containing block keywords and directives', () => {
  const withHeredoc = FORMULA_FIXTURE.replace(
    '  test do\n',
    `  test do
    script = <<~JS
      class Fake
      if (true) {
      for (const x of []) {}
      while (false) {}
      end
      sha256 "0000000000000000000000000000000000000000000000000000000000000000"
    JS
`,
  );
  const updated = bumpFormula(withHeredoc, { version: '0.9.0', sha256: NEW_CLI_SHA });
  assert.match(
    updated,
    /^ {2}url "https:\/\/github\.com\/airshiplabs\/plaintask\/releases\/download\/cli-v0\.9\.0\/plaintask-0\.9\.0\.tgz"$/m,
  );
  assert.match(updated, new RegExp(`^ {2}sha256 "${NEW_CLI_SHA}"$`, 'm'));
  assert.match(updated, /sha256 "0000000000000000000000000000000000000000000000000000000000000000"/);
});

test('updateHomebrewTap handles idempotent match, dry-run, unsigned rejection, and verified push', (t) => {
  const tap = makeTapRepo(t);
  const startSha = tap.head();
  const seenEnvs = [];
  const runInTest = (cmd, args, opts) => {
    if (cmd === 'git') seenEnvs.push({ cmd: args[0], env: opts?.env });
    return defaultRun(cmd, args, opts);
  };

  const same = updateHomebrewTap({
    component: 'desktop',
    version: '0.10.0',
    sha256: OLD_DESKTOP_SHA,
    tapUrl: tap.bare,
    env: tap.env,
    run: runInTest,
  });
  assert.deepEqual(
    { updated: same.updated, alreadyCurrent: same.alreadyCurrent, sha: same.sha },
    { updated: false, alreadyCurrent: true, sha: startSha },
  );
  assert.match(formatHomebrewLine(same), /already matches 0\.10\.0/);

  const logs = [];
  const dry = updateHomebrewTap({
    component: 'cli',
    version: '0.9.0',
    sha256: NEW_CLI_SHA,
    dryRun: true,
    tapUrl: tap.bare,
    env: tap.env,
    run: runInTest,
    log: (line) => logs.push(line),
  });
  assert.equal(dry.updated, false);
  assert.equal(dry.wouldUpdate, true);
  assert.equal(tap.head(), startSha);
  assert.deepEqual(logs, [
    'would run: git commit --message chore(homebrew): bump plaintask-cli to 0.9.0',
    'would run: git push origin main',
  ]);

  // Without signing configured, verify-commit fails and nothing is pushed.
  assert.throws(
    () =>
      updateHomebrewTap({
        component: 'desktop',
        version: '0.11.0',
        sha256: NEW_DESKTOP_SHA,
        tapUrl: tap.bare,
        env: tap.env,
        run: runInTest,
      }),
    /no valid signature/,
  );
  assert.equal(tap.head(), startSha);

  // With verify-commit passing, commit pushes to origin main and remote HEAD matches.
  const calls = [];
  const signedRun = (cmd, args, opts) => {
    calls.push([cmd, ...args]);
    if (cmd === 'git' && args.includes('verify-commit')) return { status: 0, stdout: 'Good signature\n', stderr: '' };
    return runInTest(cmd, args, opts);
  };
  const bumped = updateHomebrewTap({
    component: 'cli',
    version: '0.9.0',
    sha256: NEW_CLI_SHA,
    tapUrl: tap.bare,
    env: tap.env,
    run: signedRun,
  });
  assert.equal(bumped.updated, true);
  assert.notEqual(bumped.sha, startSha);
  assert.ok(
    seenEnvs.length > 0 &&
      seenEnvs.every(({ env }) => env?.GIT_TERMINAL_PROMPT === '0' && env?.GCM_INTERACTIVE === 'never'),
  );
  assert.equal(tap.head(), bumped.sha);
  assert.equal(
    tapMatches(tap.showFile('Formula/plaintask-cli.rb'), { component: 'cli', version: '0.9.0', sha256: NEW_CLI_SHA }),
    true,
  );
  assert.ok(!calls.some((args) => args.includes('--no-gpg-sign')));
  assert.match(formatHomebrewLine(bumped), /bumped to 0\.9\.0/);
  assert.equal(
    tapMatches(readFileSync(join(tap.dir, 'seed/Casks/plaintask.rb'), 'utf8'), {
      component: 'desktop',
      version: '0.10.0',
      sha256: OLD_DESKTOP_SHA,
    }),
    true,
  );
});

test('standalone homebrew.mjs exits 2 on invalid arguments', () => {
  for (const args of [
    [],
    ['--component', 'mobile', '--version', '1.0.0', '--sha256', NEW_CLI_SHA],
    ['--component', 'cli', '--version', '1.0.0', '--sha256', 'bad'],
  ]) {
    const res = spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8' });
    assert.equal(res.status, 2, args.join(' '));
    assert.match(res.stderr, /^usage: homebrew\.mjs /);
  }
});
