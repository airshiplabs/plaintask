//! The two records Pro sync keeps outside the task folder, in the app's data folder: `device.json` (the token, the
//! device id and the account key) and `state.json` (each file's base and the last upload seen). Only this Mac's
//! user can read them. Also the status file, `sync-status` in the command's config folder, which the CLI and MCP read.

use std::fs;
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

const RECORDS: [&str; 2] = ["device.json", "state.json"];
const STATUS_FILE: &str = "sync-status";
const PRIVATE_FILE: u32 = 0o600;
const PRIVATE_DIR: u32 = 0o700;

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

/// Replaces the record in one step, through a temporary file only this Mac's user can read.
pub fn write_record(dir: &Path, name: &str, text: &str) -> Result<(), String> {
    let path = record_path(dir, name)?;
    fs::DirBuilder::new().recursive(true).mode(PRIVATE_DIR).create(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    write_private(&path, text)
}

fn write_private(path: &Path, text: &str) -> Result<(), String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let temp = path.with_file_name(format!(".{name}.{}.tmp", std::process::id()));
    let replace = || -> io::Result<()> {
        let mut file = fs::OpenOptions::new().write(true).create(true).truncate(true).mode(PRIVATE_FILE).open(&temp)?;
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
