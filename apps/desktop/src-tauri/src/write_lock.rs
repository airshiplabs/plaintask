//! The folder's write lock: an exclusive `flock` on a file outside the task folder, so a sync copy never carries it.
//! The file is never deleted. The same path as `writeLockPath` in apps/cli/src/storage.ts. docs/task-claims.md.
//! `File::try_lock` is `flock` on macOS and Linux (stable since Rust 1.89). The desktop CI toolchain is newer than that.

pub use plaintask_sync::write_lock::{release, Held};
use std::fs;
use std::path::{Path, PathBuf};

/// How long the app waits for the lock. The page shows Saving… from its own timer.
const GIVE_UP_MS: u128 = 30_000;
const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;

/// FNV-1a 64 of `bytes`, as 16 hex characters. `fnv1a` in storage.ts is the same function.
pub fn fnv1a(bytes: &[u8]) -> String {
    let mut hash = FNV_OFFSET;
    for &byte in bytes {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    format!("{hash:016x}")
}

/// The lock file for `folder`. Same place as `writeLockPath` in storage.ts: `{home}/.config/plaintask/locks/{fnv1a}/write.lock`,
/// where `fnv1a` is the FNV-1a 64 hex of the folder's canonical path. `home` is the real home from the user database.
/// In the sandbox `$HOME` is the container, and the command uses the real home, so `$HOME` would be a different lock.
pub fn lock_path(folder: &Path) -> Result<PathBuf, String> {
    let canonical = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    let hex = fnv1a(canonical.as_os_str().as_encoded_bytes());
    Ok(crate::link::home()?.join(".config").join("plaintask").join("locks").join(hex).join("write.lock"))
}

pub fn acquire(folder: &Path, agent: &str) -> Result<Held, String> {
    plaintask_sync::write_lock::acquire_at(&lock_path(folder)?, agent, GIVE_UP_MS)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;
    use std::sync::{Arc, Mutex};

    #[test]
    fn fnv1a_matches_the_cli() {
        assert_eq!(fnv1a(b"hello"), "a430d84680aabd0b");
        assert_eq!(fnv1a(b"/tmp/Tasks"), "5a8a25dc9c70020e");
    }

    #[test]
    fn the_lock_path_uses_the_real_home_not_the_sandbox_home() {
        let dir = std::env::temp_dir().join(format!("plaintask-lock-home-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let previous = std::env::var_os("HOME");
        // SAFETY: this test is the only writer of HOME, and it puts the old value back before returning.
        unsafe { std::env::set_var("HOME", "/not/the/real/home") };
        let path = lock_path(&dir).unwrap();
        unsafe {
            match &previous {
                Some(value) => std::env::set_var("HOME", value),
                None => std::env::remove_var("HOME"),
            }
        }
        let home = crate::link::home().unwrap();
        let hex = fnv1a(fs::canonicalize(&dir).unwrap().as_os_str().as_encoded_bytes());
        assert_eq!(path, home.join(".config").join("plaintask").join("locks").join(hex).join("write.lock"));
        assert!(!path.starts_with("/not/the/real/home"));
        let _ = fs::remove_dir_all(&dir);
    }

    /// Forty writers, twenty rounds. The thousand-round run is scripts/lock-stress.mjs.
    #[test]
    fn forty_writers_lose_nothing() {
        let dir = std::env::temp_dir().join(format!("plaintask-flock-{}-rust", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let count = Arc::new(Mutex::new(0u32));
        for _ in 0..20 {
            let mut threads = Vec::new();
            for _ in 0..40 {
                let folder = dir.clone();
                let count = Arc::clone(&count);
                threads.push(thread::spawn(move || {
                    let held = acquire(&folder, "app").expect("acquire");
                    *count.lock().expect("count") += 1;
                    release(held);
                }));
            }
            for thread in threads {
                thread.join().unwrap();
            }
        }
        assert_eq!(*count.lock().unwrap(), 800);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_cli_cannot_take_a_lock_the_app_holds() {
        let dir = std::env::temp_dir().join(format!("plaintask-flock-cross-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let held = acquire(&dir, "app").unwrap();
        let lock = lock_path(&dir).unwrap();
        // src-tauri is apps/desktop/src-tauri, so the CLI package is three levels up.
        let cli_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../apps/cli");
        let cli = fs::canonicalize(&cli_path).unwrap_or_else(|e| panic!("{}: {e}", cli_path.display()));
        let script_path = cli.join(format!("flock-cross-{}.mjs", std::process::id()));
        fs::write(&script_path, "\
import { tryLockExclusive } from '@deepseek-ai/node-addon-system/flock';\n\
import { open } from 'node:fs/promises';\n\
const file = await open(process.argv[2], 'r+');\n\
const start = Date.now();\n\
try { await tryLockExclusive(file.fd); console.log('got ' + (Date.now() - start)); }\n\
catch (e) { console.log('busy ' + (Date.now() - start) + ' ' + (e.code || e.message)); }\n\
").expect("script");
        let node = std::env::var_os("NODE_BINARY").map(PathBuf::from).unwrap_or_else(|| {
            std::env::var_os("PATH").and_then(|path| {
                std::env::split_paths(&path).map(|dir| dir.join("node")).find(|bin| bin.is_file())
            }).unwrap_or_else(|| PathBuf::from("node"))
        });
        let lock_arg = lock.to_string_lossy().into_owned();
        let out = std::process::Command::new(&node)
            .arg(&script_path)
            .arg(&lock_arg)
            .output()
            .unwrap_or_else(|e| panic!("could not run {node:?}: {e}"));
        let _ = fs::remove_file(&script_path);
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.starts_with("busy"), "{text} {}", String::from_utf8_lossy(&out.stderr));
        assert!(text.split_whitespace().nth(1).unwrap_or("9999").parse::<u128>().unwrap_or(9999) < 500, "{text}");
        release(held);
        let _ = fs::remove_dir_all(&dir);
    }
}
