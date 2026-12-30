// Gather facts from the mounted disk image for assessArtifact.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT_NAME, SPARKLE_INSTALLER, VERIFY_CHANNEL_MARK } from './artifact.mjs';

const APP_BINARY = 'Contents/MacOS/plaintask';
const LAUNCH_LIMIT_MS = 15000;

export function bundleVersions(plist, run) {
  const value = (key) => {
    if (!plist) return null;
    const result = run('plutil', ['-extract', key, 'raw', '-o', '-', plist]);
    return result.status === 0 ? result.stdout.trim() : null;
  };
  return {
    bundleVersion: value('CFBundleShortVersionString'),
    bundleBuild: value('CFBundleVersion'),
    minimumSystemVersion: value('LSMinimumSystemVersion'),
  };
}

/** Where a symbolic link points, or null when the path is not one. */
function linkTarget(path) {
  try {
    return readlinkSync(path);
  } catch {
    return null;
  }
}

/**
 * The launch probe's verdict on one event, or null while it must keep waiting.
 * After the probe has `settled` every event gives null and `logs` is not read: settling deletes the log files,
 * and `open` exits after that.
 * @param {boolean} settled
 * @param {{ type: 'poll', elapsedMs: number } | { type: 'exit', code: number | null, elapsedMs: number } | { type: 'timeout', limitMs: number } | { type: 'error', code: string }} event
 * @param {{ stdout: () => string, stderr: () => string }} logs reads the app's output files
 * @returns {{ ready: boolean, detail: string } | null}
 */
export function launchVerdict(settled, event, logs) {
  if (settled) return null;
  if (event.type === 'error') return { ready: false, detail: `open did not start: ${event.code}` };
  if (event.type === 'timeout')
    return { ready: false, detail: `no "ready" within ${event.limitMs} ms; stderr: ${logs.stderr()}` };
  if (logs.stdout().includes('ready')) {
    // update::start can report a configuration error before the window signals readiness.
    const failure = logs
      .stderr()
      .split('\n')
      .find((line) => line.includes('plaintask: updates are off:'));
    if (failure) return { ready: false, detail: failure };
    return { ready: true, detail: `"ready" after ${event.elapsedMs} ms` };
  }
  if (event.type === 'exit')
    return { ready: false, detail: `the app exited (open: ${event.code}) before "ready"; stderr: ${logs.stderr()}` };
  return null;
}

/**
 * Opens the app through Launch Services with PLAINTASK_MEASURE_LAUNCH=1 and waits for it to report "ready".
 * Launch Services, not a direct exec of the binary: a Developer ID signed, sandboxed build started by exec
 * runs but never draws its page, while the same build opened with `open` does.
 */
function launchProbe(app, run) {
  return new Promise((done) => {
    const started = Date.now();
    const logs = mkdtempSync(join(tmpdir(), 'plaintask-launch-'));
    const outFile = join(logs, 'stdout.txt');
    const errFile = join(logs, 'stderr.txt');
    writeFileSync(outFile, '');
    writeFileSync(errFile, '');
    const read = (file) => readFileSync(file, 'utf8').trim();
    const child = spawn(
      'open',
      ['-g', '-W', '-n', '--env', 'PLAINTASK_MEASURE_LAUNCH=1', '--stdout', outFile, '--stderr', errFile, app],
      { stdio: 'ignore' },
    );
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

export async function gatherFacts(dir, dmg, adhoc, { run, must, readJson, sha256Of, codesignDisplay, plistToJson }) {
  const succeeds = (command, args) => run(command, args).status === 0;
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
      dmgGatekeeper:
        !adhoc && succeeds('spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', '-vv', dmg]),
      volume: { hasApp, applicationsLink: linkTarget(join(mount, 'Applications')) },
      appSignature: {
        verified: hasApp && succeeds('codesign', ['--verify', '--deep', '--strict', app]),
        display: codesignDisplay(app),
      },
      appNotarized: !adhoc && succeeds('codesign', ['-vvvv', '-R=notarized', '--check-notarization', app]),
      appDistribution: !adhoc && succeeds('syspolicy_check', ['distribution', app]),
      entitlements: hasApp ? plistToJson(run('codesign', ['-d', '--entitlements', '-', '--xml', app]).stdout) : {},
      ...bundleVersions(hasApp ? join(app, 'Contents/Info.plist') : null, run),
      archs: hasApp ? run('lipo', ['-archs', join(app, APP_BINARY)]).stdout.trim() : null,
      installerEntitlements:
        hasApp && existsSync(join(app, SPARKLE_INSTALLER))
          ? plistToJson(run('codesign', ['-d', '--entitlements', '-', '--xml', join(app, SPARKLE_INSTALLER)]).stdout)
          : null,
      verifyChannel: hasApp && readFileSync(join(app, APP_BINARY)).includes(VERIFY_CHANNEL_MARK),
      launch: hasApp ? await launchProbe(app, run) : { ready: false, detail: 'no app to launch' },
      appNotaryLog: appNotaryLog && { status: appNotaryLog.status, issues: appNotaryLog.issues ?? null },
      notaryLog: notaryLog && { status: notaryLog.status, issues: notaryLog.issues ?? null },
    };
  } finally {
    if (run('hdiutil', ['detach', mount]).status !== 0) run('hdiutil', ['detach', mount, '-force']);
    rmSync(mount, { recursive: true, force: true });
  }
}
