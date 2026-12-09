//! The folder's write lock: an exclusive `flock` on a file outside the task folder, so a sync copy never carries it.
//! The file is never deleted. The same path as `writeLockPath` in apps/cli/src/storage.ts. docs/task-claims.md.
//! `File::try_lock` is `flock` on macOS and Linux (stable since Rust 1.89). The desktop CI toolchain is newer than that.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn agent_ok(agent: &str) -> bool {
    let mut chars = agent.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    agent.len() <= 64 && chars.all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

fn jitter_ms() -> u64 {
    static STEP: AtomicU64 = AtomicU64::new(1);
    20 + STEP.fetch_add(1, Ordering::Relaxed) % 40
}

/// The lock file for `folder`. Same place as `writeLockPath` in storage.ts: `{home}/.config/plaintask/locks/{fnv1a}/write.lock`,
/// where `fnv1a` is the FNV-1a 64 hex of the folder's canonical path. `home` is the real home from the user database.
/// In the sandbox `$HOME` is the container, and the command uses the real home, so `$HOME` would be a different lock.
pub fn lock_path(folder: &Path) -> Result<PathBuf, String> {
    let canonical = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    let hex = fnv1a(canonical.as_os_str().as_encoded_bytes());
    Ok(crate::link::home()?.join(".config").join("plaintask").join("locks").join(hex).join("write.lock"))
}

/// The open lock file. Closing it, or `release`, drops the `flock`. The file stays on disk.
pub struct Held {
    file: File,
}

/// The agent named in the lock file, for the busy line only. The lock itself does not depend on this text.
fn holder(path: &Path) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let mut parts = text.trim_end_matches('\n').split(' ');
    if parts.next() == Some("v1") {
        if let Some(agent) = parts.next() {
            if parts.next().is_none() && agent_ok(agent) {
                return agent.to_string();
            }
        }
    }
    "unknown".to_string()
}

/// Takes an exclusive `flock` and keeps it until `release`. A non-blocking try, then a short sleep, until the wait is up.
pub fn acquire(folder: &Path, agent: &str) -> Result<Held, String> {
    let agent = if agent_ok(agent) { agent } else { "app" };
    let path = lock_path(folder)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not lock tasks.md: {e}"))?;
    }
    // Keep whatever the file already says until this process holds the lock. The name is overwritten after that.
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&path)
        .map_err(|e| format!("Could not lock tasks.md: {e}"))?;
    let start = now_ms();
    loop {
        match file.try_lock() {
            Ok(()) => break,
            Err(TryLockError::WouldBlock) => {
                if now_ms().saturating_sub(start) >= GIVE_UP_MS {
                    let who = holder(&path);
                    return Err(format!("tasks.md is busy (held by {who}). Try again."));
                }
                thread::sleep(Duration::from_millis(jitter_ms()));
            }
            Err(TryLockError::Error(e)) => return Err(format!("Could not lock tasks.md: {e}")),
        }
    }
    if let Err(e) = (|| -> std::io::Result<()> {
        file.seek(SeekFrom::Start(0))?;
        file.set_len(0)?;
        file.write_all(format!("v1 {agent}\n").as_bytes())?;
        Ok(())
    })() {
        let _ = file.unlock();
        return Err(format!("Could not lock tasks.md: {e}"));
    }
    Ok(Held { file })
}

/// Drops the `flock`. The lock file stays.
pub fn release(held: Held) {
    let _ = held.file.unlock();
}

#[cfg(test)]
mod tests {
    use super::*;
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
