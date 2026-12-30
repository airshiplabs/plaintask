//! The folder's write lock: an exclusive `flock` on a file outside the task folder, so a sync copy never carries it.
//! The file is never deleted. The same path as `writeLockPath` in apps/cli/src/storage.ts. docs/task-claims.md.
//! `File::try_lock` is `flock` on macOS and Linux (stable since Rust 1.89). The desktop CI toolchain is newer than that.

use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{Seek, SeekFrom, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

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
pub fn acquire_at(path: &Path, agent: &str, give_up_ms: u128) -> Result<Held, String> {
    let agent = if agent_ok(agent) { agent } else { "app" };
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not lock tasks.md: {e}"))?;
    }
    // Keep whatever the file already says until this process holds the lock. The name is overwritten after that.
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
        .map_err(|e| format!("Could not lock tasks.md: {e}"))?;
    let start = Instant::now();
    loop {
        match file.try_lock() {
            Ok(()) => break,
            Err(TryLockError::WouldBlock) => {
                if start.elapsed().as_millis() >= give_up_ms {
                    let who = holder(path);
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

/// Release the current lock on webview teardown or background expiration. Safe to repeat.
pub fn release_held(slot: &Mutex<Option<Held>>) {
    if let Some(held) = slot.lock().unwrap_or_else(|e| e.into_inner()).take() {
        release(held);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expiration_releases_the_app_group_lock_and_waiters_report_the_holder() {
        let dir = std::env::temp_dir().join(format!("plaintask-shared-lock-{}", std::process::id()));
        let path = dir.join("Locks/write.lock");
        let slot = Mutex::new(Some(acquire_at(&path, "app", 0).unwrap()));
        assert!(acquire_at(&path, "share", 0).is_err_and(|why| why.contains("held by app")));
        release_held(&slot);
        release_held(&slot);
        release(acquire_at(&path, "share", 0).unwrap());
        let link = dir.join("alias");
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(acquire_at(&link, "app", 0).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "v1 share\n");
        fs::remove_dir_all(dir).unwrap();
    }
}
