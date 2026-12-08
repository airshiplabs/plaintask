//! The folder's write lock: an O_EXCL file outside the task folder, so a sync copy never carries it.
//! The same path and file bytes as apps/cli/src/storage.ts. docs/task-claims.md.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const STALE_MS: u128 = 30_000;
/// A lock whose process is gone is stale after this. It is shorter than the command's 4s give-up.
const DEAD_MS: u128 = 1_000;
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

/// The lock file for `folder`. Same place as `writeLockPath` in storage.ts: `{home}/.config/plaintask/locks/{fnv1a}/write.lock`,
/// where `fnv1a` is the FNV-1a 64 hex of the folder's canonical path. `home` is the real home from the user database.
/// In the sandbox `$HOME` is the container, and the command uses the real home, so `$HOME` would be a different lock.
pub fn lock_path(folder: &Path) -> Result<PathBuf, String> {
    let canonical = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    let hex = fnv1a(canonical.as_os_str().as_encoded_bytes());
    Ok(crate::link::home()?.join(".config").join("plaintask").join("locks").join(hex).join("write.lock"))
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

fn parse_lock(text: &str) -> Option<LockInfo> {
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

fn read_lock(path: &Path) -> Option<LockInfo> {
    parse_lock(&fs::read_to_string(path).unwrap_or_default())
}

/// Takes the lock, clearing a stale one on the way. The caller keeps `Held` until `release`.
pub fn acquire(folder: &Path, agent: &str) -> Result<Held, String> {
    let agent = if agent_ok(agent) { agent } else { "app" };
    let path = lock_path(folder)?;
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

fn guard_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".clean");
    path.with_file_name(name)
}

/// Who a stale lock names, from the bytes just read. A live process is never stale. A dead one is stale after
/// `DEAD_MS`. A line that is not a lock is stale when the file's mtime is older than `STALE_MS`.
fn stale_owner(path: &Path, bytes: &[u8], now: u128) -> Option<(String, String)> {
    let text = String::from_utf8_lossy(bytes);
    if let Some(info) = parse_lock(&text) {
        if pid_gone(info.pid) && now.saturating_sub(info.at) >= DEAD_MS {
            return Some((info.agent, info.pid.to_string()));
        }
        return None;
    }
    let old = fs::metadata(path).and_then(|meta| meta.modified()).ok().is_some_and(|at| {
        at.duration_since(UNIX_EPOCH).map(|age| now.saturating_sub(age.as_millis()) >= STALE_MS).unwrap_or(false)
    });
    old.then(|| ("unknown".to_string(), "?".to_string()))
}

fn guard_mtime_ms(path: &Path) -> u128 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .map(|age| age.as_millis())
        .unwrap_or(0)
}

/// A guard line `v1 {pid} {ms}` is stale when that process is gone and the line is at least a second old.
/// Any other bytes are stale when the file itself is at least a second old.
fn guard_is_stale(bytes: &[u8], mtime_ms: u128, now: u128) -> bool {
    let text = String::from_utf8_lossy(bytes);
    let mut parts = text.trim_end_matches('\n').split(' ');
    if parts.next() == Some("v1") {
        if let (Some(pid), Some(at)) = (parts.next(), parts.next()) {
            if parts.next().is_none() {
                if let (Ok(pid), Ok(at)) = (pid.parse::<u32>(), at.parse::<u128>()) {
                    return pid_gone(pid) && now.saturating_sub(at) >= DEAD_MS;
                }
            }
        }
    }
    now.saturating_sub(mtime_ms) >= DEAD_MS
}

/// Renames a stale guard aside and deletes it only when the renamed bytes are the ones just read.
/// A guard that changed is put back, so a live cleaner is not removed.
fn take_stale_guard(guard: &Path, now: u128) -> bool {
    let before = match fs::read(guard) {
        Ok(bytes) => bytes,
        Err(_) => return false,
    };
    if !guard_is_stale(&before, guard_mtime_ms(guard), now) {
        return false;
    }
    let mine = guard.with_file_name(format!(
        "{}.{}",
        guard.file_name().and_then(|name| name.to_str()).unwrap_or("write.lock.clean"),
        std::process::id()
    ));
    if fs::rename(guard, &mine).is_err() {
        return false;
    }
    let got = fs::read(&mine).unwrap_or_default();
    if got != before {
        let _ = fs::rename(&mine, guard);
        return false;
    }
    let _ = fs::remove_file(&mine);
    true
}

/// Deletes the lock only while this process holds the guard file and the bytes are still the same stale lock.
/// A second cleaner loses the guard and leaves the lock alone, so a slow cleaner cannot delete a fresh lock.
fn clear_if_stale(path: &Path) -> Option<(String, String)> {
    let now = now_ms();
    let guard = guard_path(path);
    let mut held_guard = None;
    for _ in 0..2 {
        match OpenOptions::new().write(true).create_new(true).open(&guard) {
            Ok(mut file) => {
                let line = format!("v1 {} {now}\n", std::process::id());
                let _ = file.write_all(line.as_bytes());
                held_guard = Some((file, line));
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                if take_stale_guard(&guard, now) {
                    continue;
                }
                return None;
            }
            Err(_) => return None,
        }
    }
    let (file, line) = held_guard?;
    let cleared = (|| {
        let before = fs::read(path).ok()?;
        let who = stale_owner(path, &before, now)?;
        let after = fs::read(path).ok()?;
        if after != before {
            return None;
        }
        fs::remove_file(path).ok()?;
        Some(who)
    })();
    drop(file);
    if fs::read(&guard).ok().as_deref() == Some(line.as_bytes()) {
        let _ = fs::remove_file(&guard);
    }
    cleared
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
}
