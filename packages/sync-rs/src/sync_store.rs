//! The two records Pro sync keeps outside the task folder, in the app's data folder: `device.json` (the token, the
//! device id and the account key) and `state.json` (each file's base and the last upload seen). Only this device's
//! user can read them. Also the status file, `sync-status` in the command's config folder, which the CLI and MCP read.
//! Every sync read and write goes through the `SyncGate`, which refuses one from before this device last signed out or
//! changed its task folder.

use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::sync_files;

const RECORDS: [&str; 2] = ["device.json", "state.json"];
const STATUS_FILE: &str = "sync-status";
const PRIVATE_FILE: u32 = 0o600;
const PRIVATE_DIR: u32 = 0o700;
const REVOKED: &str = "This device was signed out of Pro sync. Sign in again.";
const OLD_ROUND: &str = "This device signed out of Pro sync or chose another task folder after this sync round began, so Plaintask did not use this round's read or write.";

fn record_path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if RECORDS.contains(&name) {
        Ok(dir.join(name))
    } else {
        Err(format!("{name:?} is not a Pro sync record."))
    }
}

/// The record's text, or None when it has not been written.
pub fn read_record(dir: &Path, name: &str) -> Result<Option<String>, String> {
    let path = record_path(dir, name)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// Replaces the record in one step, through a temporary file only this device's user can read.
pub fn write_record(dir: &Path, name: &str, text: &str) -> Result<(), String> {
    let path = record_path(dir, name)?;
    fs::DirBuilder::new().recursive(true).mode(PRIVATE_DIR).create(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    if dir.is_symlink() {
        return Err(format!("{} is a symbolic link.", dir.display()));
    }
    fs::set_permissions(dir, fs::Permissions::from_mode(PRIVATE_DIR)).map_err(|e| format!("Could not protect {}: {e}", dir.display()))?;
    write_private(&path, text)
}

fn write_private(path: &Path, text: &str) -> Result<(), String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let temp = path.with_file_name(format!(".{name}.{}.tmp", std::process::id()));
    let replace = || -> io::Result<()> {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).mode(PRIVATE_FILE).open(&temp)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        fs::rename(&temp, path)
    };
    replace().map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("Could not save {}: {e}", path.display())
    })
}

/// The status file's text, or None when the app has never written one.
pub fn read_status(config_dir: &Path) -> Result<Option<String>, String> {
    let path = config_dir.join(STATUS_FILE);
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// Replaces the status file in one step.
pub fn publish_status(config_dir: &Path, text: &str) -> Result<(), String> {
    fs::create_dir_all(config_dir).map_err(|e| format!("Could not make {}: {e}", config_dir.display()))?;
    write_private(&config_dir.join(STATUS_FILE), text)
}

/// The sync generation: one number that `sign_out` and a new task folder move on. Each write names the generation its
/// sync engine started with, and runs only while that is still the generation, holding the lock so a sign out or a new
/// folder cannot come between. A read is answered only when the generation did not move while it ran.
#[derive(Default)]
pub struct SyncGate(Mutex<u64>);

impl SyncGate {
    fn lock(&self) -> MutexGuard<'_, u64> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn current(&self, generation: u64) -> Result<MutexGuard<'_, u64>, String> {
        let held = self.lock();
        if *held == generation {
            Ok(held)
        } else {
            Err(OLD_ROUND.to_string())
        }
    }

    pub fn generation(&self) -> u64 {
        *self.lock()
    }

    pub fn move_on_when(&self, change: impl FnOnce() -> bool) {
        let mut held = self.lock();
        if change() {
            *held += 1;
        }
    }

    pub fn read<T>(&self, generation: u64, read: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        let answer = read()?;
        self.current(generation).map(|_| answer)
    }

    pub fn write_file<T>(&self, generation: u64, folder: &Path, rel: &str, text: &str, writer: impl FnOnce(&Path, &str, &str) -> Result<T, String>) -> Result<(), String> {
        let _held = self.current(generation)?;
        sync_files::write_with(folder, rel, text, writer)
    }

    pub fn remove_file(&self, generation: u64, folder: &Path, rel: &str) -> Result<(), String> {
        let _held = self.current(generation)?;
        sync_files::remove(folder, rel)
    }

    pub fn write_record(&self, generation: u64, dir: &Path, name: &str, text: &str) -> Result<(), String> {
        let _held = self.current(generation)?;
        write_record(dir, name, text)
    }

    pub fn publish_status(&self, generation: u64, config_dir: &Path, text: &str) -> Result<(), String> {
        let _held = self.current(generation)?;
        publish_status(config_dir, text)
    }

    /// Moves the generation on, deletes both records and writes the status: off, or with `revoked` the signed-out error.
    pub fn sign_out(&self, dir: &Path, config_dir: &Path, reason: Option<&str>) -> Result<(), String> {
        self.sign_out_unless_moved_on(dir, config_dir, reason, None)
    }

    /// Signs out as `sign_out` does, but only while the generation is still `generation`; once it has moved on, does nothing.
    pub fn sign_out_from(&self, dir: &Path, config_dir: &Path, reason: Option<&str>, generation: u64) -> Result<(), String> {
        self.sign_out_unless_moved_on(dir, config_dir, reason, Some(generation))
    }

    fn sign_out_unless_moved_on(&self, dir: &Path, config_dir: &Path, reason: Option<&str>, generation: Option<u64>) -> Result<(), String> {
        let (state, message) = match reason {
            None => ("off", ""),
            Some("revoked") => ("error", REVOKED),
            Some(other) => return Err(format!("{other:?} is not a reason to sign out of Pro sync.")),
        };
        let mut held = self.lock();
        if generation.is_some_and(|asked| asked != *held) {
            return Ok(());
        }
        *held += 1;
        let folder = read_record(dir, "device.json")
            .ok()
            .flatten()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            .and_then(|device| device["folder"].as_str().map(str::to_string))
            .unwrap_or_default();
        for name in RECORDS {
            match fs::remove_file(dir.join(name)) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(format!("Could not delete {}: {e}", dir.join(name).display())),
                _ => {}
            }
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or_default();
        let status = serde_json::json!({ "v": 1, "state": state, "message": message, "folder": folder, "since": now, "synced": 0, "updated": now });
        publish_status(config_dir, &status.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let path = std::env::temp_dir().join(format!("plaintask-sync-store-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&path).unwrap();
            Folder(path)
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            names.sort();
            names
        }
        fn text(&self, name: &str) -> Option<String> {
            fs::read_to_string(self.0.join(name)).ok()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const DEVICE: &str = r#"{"token":"pt1.cus_test.secret","device":"dev-a","accountKey":"test-record","folder":"/Users/test/Tasks"}"#;
    const SYNCED: &str = r#"{"v":1,"state":"synced","message":"","folder":"/Users/test/Tasks","since":1765375320000,"synced":1765375320000,"updated":1765375380000}"#;

    fn status_of(config: &Folder) -> (String, String) {
        let text = read_status(&config.0).ok().flatten().unwrap_or_default();
        let status: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
        assert_eq!(status["v"], 1, "the status file is not version 1: {text}");
        (status["state"].as_str().unwrap_or_default().to_string(), status["message"].as_str().unwrap_or_default().to_string())
    }

    #[test]
    fn a_sync_write_with_an_old_generation_is_refused_after_sign_out_sync() {
        let (tasks, data, config) = (Folder::new(), Folder::new(), Folder::new());
        let gate = SyncGate::default();
        let old = gate.generation();

        assert_eq!(gate.write_file(old, &tasks.0, "Inbox.md", "- [ ] One\n", crate::write_text), Ok(()));
        assert_eq!(gate.write_record(old, &data.0, "device.json", DEVICE), Ok(()));
        assert_eq!(gate.write_record(old, &data.0, "state.json", r#"{"seq":3}"#), Ok(()));
        assert_eq!(gate.publish_status(old, &config.0, SYNCED), Ok(()));
        assert_eq!(read_record(&data.0, "device.json"), Ok(Some(DEVICE.to_string())));
        assert_eq!(read_status(&config.0), Ok(Some(SYNCED.to_string())));
        assert_eq!(fs::metadata(&data.0).unwrap().permissions().mode() & 0o777, 0o700);
        for name in ["device.json", "state.json"] {
            let mode = fs::metadata(data.0.join(name)).map(|m| m.permissions().mode() & 0o777).ok();
            assert_eq!(mode, Some(0o600), "{name} is readable by others");
        }

        for name in ["status.json", "../device.json", "sync/device.json", "sync-status", ""] {
            assert!(read_record(&data.0, name).is_err(), "read_sync_record accepted {name:?}");
            assert!(write_record(&data.0, name, "{}").is_err(), "write_sync_record accepted {name:?}");
            assert!(gate.write_record(old, &data.0, name, "{}").is_err(), "write_sync_record accepted {name:?}");
        }
        assert_eq!(data.names(), ["device.json", "state.json"], "a refused record name left a file");

        assert_eq!(gate.sign_out(&data.0, &config.0, None), Ok(()));
        assert!(gate.generation() > old, "sign_out_sync did not move the generation on");
        assert_eq!(read_record(&data.0, "device.json"), Ok(None));
        assert_eq!(read_record(&data.0, "state.json"), Ok(None));
        assert_eq!(status_of(&config).0, "off");

        let late = [
            ("sync_write", gate.write_file(old, &tasks.0, "Inbox.md", "- [ ] Old round\n", crate::write_text)),
            ("sync_remove", gate.remove_file(old, &tasks.0, "Inbox.md")),
            ("write_sync_record", gate.write_record(old, &data.0, "state.json", r#"{"seq":9}"#)),
            ("publish_sync_status", gate.publish_status(old, &config.0, SYNCED)),
        ];
        for (command, result) in late {
            assert!(result.is_err(), "{command} with the generation from before sign out was not refused");
        }
        assert_eq!(tasks.text("Inbox.md").as_deref(), Some("- [ ] One\n"), "a late round changed the task folder");
        assert!(data.names().is_empty(), "a late round wrote a record back: {:?}", data.names());
        assert_eq!(status_of(&config).0, "off", "a late round wrote its status over off");

        let now = gate.generation();
        assert_eq!(gate.write_record(now, &data.0, "state.json", "{}"), Ok(()), "a write with the new generation was refused");
        assert_eq!(gate.sign_out(&data.0, &config.0, Some("revoked")), Ok(()));
        assert_eq!(status_of(&config), ("error".to_string(), "This device was signed out of Pro sync. Sign in again.".to_string()));
        assert!(data.names().is_empty());
    }

    #[test]
    fn a_revoked_sign_out_from_before_the_person_signed_out_leaves_the_status_off() {
        let (data, config) = (Folder::new(), Folder::new());
        let gate = SyncGate::default();
        let engine = gate.generation();
        assert_eq!(gate.write_record(engine, &data.0, "device.json", DEVICE), Ok(()));

        assert_eq!(gate.sign_out(&data.0, &config.0, None), Ok(()));
        let after = gate.generation();
        assert_eq!(gate.sign_out_from(&data.0, &config.0, Some("revoked"), engine), Ok(()));

        assert_eq!(status_of(&config).0, "off", "the engine's late revoked sign-out wrote over the person's own sign-out");
        assert_eq!(gate.generation(), after, "a revoked sign-out from an older generation moved the generation on");
    }

    #[test]
    fn a_sign_out_by_the_person_after_a_revoked_one_leaves_the_status_off() {
        let (data, config) = (Folder::new(), Folder::new());
        let gate = SyncGate::default();
        let engine = gate.generation();

        assert_eq!(gate.sign_out_from(&data.0, &config.0, Some("revoked"), engine), Ok(()));
        assert_eq!(gate.sign_out(&data.0, &config.0, None), Ok(()));

        assert_eq!(status_of(&config).0, "off");
    }

    #[test]
    fn another_task_folder_refuses_what_an_older_round_reads_writes_or_publishes_sync() {
        let (tasks, data, config) = (Folder::new(), Folder::new(), Folder::new());
        let gate = SyncGate::default();
        let old = gate.generation();

        gate.move_on_when(|| false);
        assert_eq!(gate.generation(), old, "choosing the same task folder again moved the generation on");
        assert_eq!(gate.read(old, || Ok("- [ ] One\n")), Ok("- [ ] One\n"));

        let outlived = gate.read(old, || {
            gate.move_on_when(|| true);
            Ok("- [ ] In the folder before\n")
        });
        assert!(outlived.is_err(), "a read that another task folder outlived was answered");
        assert!(gate.generation() > old, "another task folder did not move the generation on");

        let late = [
            ("sync_scan", gate.read(old, || Ok(()))),
            ("sync_write", gate.write_file(old, &tasks.0, "Inbox.md", "- [ ] Old round\n", crate::write_text)),
            ("sync_remove", gate.remove_file(old, &tasks.0, "Inbox.md")),
            ("write_sync_record", gate.write_record(old, &data.0, "state.json", r#"{"seq":9}"#)),
            ("publish_sync_status", gate.publish_status(old, &config.0, SYNCED)),
        ];
        for (command, result) in late {
            assert!(result.is_err(), "{command} with the generation from before the folder changed was not refused");
        }
        assert!(tasks.names().is_empty(), "a late round wrote to the task folder: {:?}", tasks.names());
        assert!(data.names().is_empty(), "a late round wrote a record: {:?}", data.names());
        assert_eq!(read_status(&config.0), Ok(None), "a late round published its status");

        let now = gate.generation();
        assert_eq!(gate.write_file(now, &tasks.0, "Inbox.md", "- [ ] New round\n", crate::write_text), Ok(()), "a write with the new generation was refused");
    }
}
