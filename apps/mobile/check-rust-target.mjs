import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const target = process.env.TAURI_ENV_TARGET_TRIPLE;

if (process.env.TAURI_ENV_PLATFORM === 'ios' && target) {
  const rustc = args => execFileSync('rustc', args, { encoding: 'utf8' }).trim();
  const libdir = rustc(['--print', 'target-libdir', '--target', target]);
  if (!existsSync(libdir)) {
    console.error(`The rustc first on PATH (sysroot ${rustc(['--print', 'sysroot'])}) has no ${target} target, so the iOS build would fail late with no std for it.
Put rustup's toolchain ahead of Homebrew's rust on PATH, as apps/mobile/README.md (Setup) says:
  export PATH=/opt/homebrew/opt/rustup/bin:$PATH
and add the target if rustup lacks it:
  rustup target add ${target}`);
    process.exit(1);
  }
}
