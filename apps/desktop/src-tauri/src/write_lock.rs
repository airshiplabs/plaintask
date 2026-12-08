//! The folder's write lock: an O_EXCL file outside the task folder, so a sync copy never carries it.
//! The same path and file bytes as apps/cli/src/storage.ts. docs/task-claims.md.

use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::os::unix::fs::MetadataExt;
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

fn same_file(a: &fs::Metadata, b: &fs::Metadata) -> bool {
    a.ino() == b.ino() && a.dev() == b.dev()
}

fn holder_path(guard: &Path) -> PathBuf {
    let mut name = guard.file_name().unwrap_or_default().to_os_string();
    name.push(".holder");
    guard.with_file_name(name)
}

fn mtime_ms(meta: &fs::Metadata) -> u128 {
    meta.modified().ok().and_then(|modified| modified.duration_since(UNIX_EPOCH).ok()).map(|age| age.as_millis()).unwrap_or(0)
}

/// One cleaner may remove a stale guard. `hard_link` to `guard.holder` fails when that name exists, so only one
/// caller wins it, and the link is removed when it is not the inode just read. The guard name is removed only when
/// it still names that inode. Nothing is renamed back onto the path.
fn take_stale_guard(guard: &Path, now: u128) -> bool {
    let mut file = match fs::File::open(guard) {
        Ok(file) => file,
        Err(_) => return false,
    };
    let identity = match file.metadata() {
        Ok(meta) => meta,
        Err(_) => return false,
    };
    let mut before = Vec::new();
    if file.read_to_end(&mut before).is_err() || !guard_is_stale(&before, mtime_ms(&identity), now) {
        return false;
    }
    let holder = holder_path(guard);
    if fs::hard_link(guard, &holder).is_err() {
        let Ok(held) = fs::metadata(&holder) else { return false };
        if now.saturating_sub(mtime_ms(&held)) < DEAD_MS {
            return false;
        }
        let _ = fs::remove_file(&holder);
        if fs::hard_link(guard, &holder).is_err() {
            return false;
        }
    }
    let Ok(claimed) = fs::metadata(&holder) else { return false };
    if !same_file(&claimed, &identity) {
        let _ = fs::remove_file(&holder);
        return false;
    }
    let same = fs::metadata(guard).ok().is_some_and(|current| same_file(&current, &identity));
    if same {
        let _ = fs::remove_file(guard);
    }
    let _ = fs::remove_file(&holder);
    same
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
    let (file, _line) = held_guard?;
    let cleared = (|| {
        let mut lock = fs::File::open(path).ok()?;
        let identity = lock.metadata().ok()?;
        let mut before = Vec::new();
        lock.read_to_end(&mut before).ok()?;
        let who = stale_owner(path, &before, now)?;
        lock.seek(SeekFrom::Start(0)).ok()?;
        let mut after = Vec::new();
        lock.read_to_end(&mut after).ok()?;
        if after != before {
            return None;
        }
        let current = fs::metadata(path).ok()?;
        if !same_file(&current, &identity) {
            return None;
        }
        // The caller takes write.lock with O_EXCL after this returns. Clearing is not ownership.
        fs::remove_file(path).ok()?;
        Some(who)
    })();
    let ours = file.metadata().ok();
    drop(file);
    if let Some(ours) = ours {
        if fs::metadata(&guard).ok().is_some_and(|current| same_file(&current, &ours)) {
            let _ = fs::remove_file(&guard);
        }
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

    fn unused_pid() -> u32 {
        for pid in (2..1_000_000).rev() {
            if pid_gone(pid) {
                return pid;
            }
        }
        1_000_000
    }

    /// A dead lock and a leftover stale guard, then several writers. Each adds one to a counter while it holds the lock.
    #[test]
    fn a_leftover_stale_guard_does_not_lose_an_edit() {
        for &n in &[6usize, 20] {
            for round in 0..30 {
                let dir = std::env::temp_dir().join(format!("plaintask-stale-guard-{}-{n}-{round}", std::process::id()));
                let _ = fs::remove_dir_all(&dir);
                fs::create_dir_all(&dir).unwrap();
                fs::write(dir.join("count"), b"0").unwrap();
                let lock = lock_path(&dir).unwrap();
                if let Some(parent) = lock.parent() {
                    fs::create_dir_all(parent).unwrap();
                }
                let pid = unused_pid();
                fs::write(&lock, format!("v1 ada {pid} 0\n")).unwrap();
                let guard = guard_path(&lock);
                let old = now_ms().saturating_sub(2_000);
                fs::write(&guard, format!("v1 {pid} {old}\n")).unwrap();
                let mut threads = Vec::new();
                for _ in 0..n {
                    let folder = dir.clone();
                    threads.push(std::thread::spawn(move || {
                        let held = acquire(&folder, "app").expect("acquire");
                        let count_path = folder.join("count");
                        let value: u32 = fs::read_to_string(&count_path).unwrap().trim().parse().unwrap();
                        fs::write(&count_path, (value + 1).to_string()).unwrap();
                        release(held);
                    }));
                }
                for thread in threads {
                    thread.join().unwrap();
                }
                let got: u32 = fs::read_to_string(dir.join("count")).unwrap().trim().parse().unwrap();
                assert_eq!(got, n as u32, "n={n} round={round}");
                let _ = fs::remove_file(&lock);
                let _ = fs::remove_file(&guard);
                let _ = fs::remove_file(holder_path(&guard));
                let _ = fs::remove_dir_all(&dir);
            }
        }
    }
}
