//! The folder's write lock: an O_EXCL file outside the task folder, so a sync copy never carries it.
//! The same path and file bytes as apps/cli/src/storage.ts. docs/task-claims.md.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const STALE_MS: u128 = 30_000;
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

fn pid_gone(pid: u32) -> bool {
    if pid == 0 {
        return true;
    }
    // SAFETY: kill with signal 0 does not send a signal; it only reports whether the process exists.
    let alive = unsafe { libc::kill(pid as i32, 0) } == 0;
    !alive && std::io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH)
}

fn agent_ok(agent: &str) -> bool {
    let mut chars = agent.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphanumeric() => {}
        _ => return false,
    }
    agent.len() <= 64 && chars.all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

/// The lock file for `folder`. Same place as `writeLockPath` in storage.ts: `~/.config/plaintask/locks`, which the
/// sandboxed app may write and which sync does not copy. The canonical path is hashed so the name fits in one segment.
pub fn lock_path(folder: &Path) -> PathBuf {
    let canonical = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    let hex = fnv1a(canonical.as_os_str().as_encoded_bytes());
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    home.join(".config").join("plaintask").join("locks").join(hex).join("write.lock")
}

pub struct Held {
    path: PathBuf,
    pid: u32,
}

struct LockInfo {
    agent: String,
    pid: u32,
    at: u128,
}

fn read_lock(path: &Path) -> Option<LockInfo> {
    let text = fs::read_to_string(path).unwrap_or_default();
    let mut parts = text.trim_end_matches('\n').split(' ');
    if parts.next() != Some("v1") {
        return None;
    }
    let agent = parts.next()?.to_string();
    let pid: u32 = parts.next()?.parse().ok()?;
    let at: u128 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !agent_ok(&agent) {
        return None;
    }
    Some(LockInfo { agent, pid, at })
}

/// Takes the lock, clearing a stale one on the way. The caller keeps `Held` until `release`.
pub fn acquire(folder: &Path, agent: &str) -> Result<Held, String> {
    let agent = if agent_ok(agent) { agent } else { "app" };
    let path = lock_path(folder);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not lock tasks.md: {e}"))?;
    }
    let start = now_ms();
    let pid = std::process::id();
    loop {
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                let line = format!("v1 {agent} {pid} {}\n", now_ms());
                if let Err(e) = file.write_all(line.as_bytes()) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(format!("Could not lock tasks.md: {e}"));
                }
                return Ok(Held { path, pid });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                if let Some((who, gone)) = clear_if_stale(&path) {
                    eprintln!("plaintask: cleared a stale lock on tasks.md (held by {who}, pid {gone} is gone).");
                    continue;
                }
                if now_ms() - start >= GIVE_UP_MS {
                    let who = read_lock(&path).map(|info| info.agent).unwrap_or_else(|| "unknown".to_string());
                    return Err(format!("tasks.md is busy (held by {who}). Try again."));
                }
                // The page shows Saving… from its own timer. This loop only waits the lock out.
                thread::sleep(Duration::from_millis(30));
            }
            Err(e) => return Err(format!("Could not lock tasks.md: {e}")),
        }
    }
}

/// Deletes the lock when it is old and its process is gone. Returns the agent and pid it named.
fn clear_if_stale(path: &Path) -> Option<(String, String)> {
    let now = now_ms();
    if let Some(info) = read_lock(path) {
        if now.saturating_sub(info.at) >= STALE_MS && pid_gone(info.pid) {
            let _ = fs::remove_file(path);
            return Some((info.agent, info.pid.to_string()));
        }
        return None;
    }
    let old = fs::metadata(path).and_then(|meta| meta.modified()).ok().is_some_and(|at| {
        at.duration_since(UNIX_EPOCH).map(|age| now.saturating_sub(age.as_millis()) >= STALE_MS).unwrap_or(false)
    });
    if old {
        let _ = fs::remove_file(path);
        return Some(("unknown".to_string(), "?".to_string()));
    }
    None
}

/// Drops the lock when this process still holds it. A lock already gone is not an error.
pub fn release(held: Held) {
    if read_lock(&held.path).is_some_and(|info| info.pid == held.pid) {
        let _ = fs::remove_file(&held.path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fnv1a_matches_the_cli() {
        assert_eq!(fnv1a(b"hello"), "a430d84680aabd0b");
        assert_eq!(fnv1a(b"/tmp/Tasks"), "5a8a25dc9c70020e");
    }
}
