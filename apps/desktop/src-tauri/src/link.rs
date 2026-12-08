//! Links the app and the `plaintask` command to one task folder, through two one-line files in the command's config
//! folder, ~/.config/plaintask: `app-folder` is the folder the app uses, which `plaintask link` reads, and `folder`
//! is the command's own saved folder (apps/cli/src/config.ts). The sandbox lets the app write there through the
//! home-relative-path exception in Entitlements.plist.

use std::ffi::{CStr, OsStr};
use std::fs;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

const APP_FOLDER_FILE: &str = "app-folder";
const CLI_FOLDER_FILE: &str = "folder";
const IDENTIFIER_PREFIX: &str = "com.airshiplabs.";

/// The command's config folder: ~/.config/plaintask. A build under a test identifier gets its own, such as
/// ~/.config/plaintask.dev, so a check of it leaves the person's own link alone.
pub fn config_dir(identifier: &str) -> Result<PathBuf, String> {
    Ok(home()?.join(".config").join(identifier.strip_prefix(IDENTIFIER_PREFIX).unwrap_or(identifier)))
}

/// The person's home folder. In the sandbox $HOME is the app's container, so this asks the user database.
pub(crate) fn home() -> Result<PathBuf, String> {
    let mut record = std::mem::MaybeUninit::<libc::passwd>::uninit();
    let mut text = [0 as libc::c_char; 4096];
    let mut found = std::ptr::null_mut();
    // SAFETY: `record`, `text` and `found` are valid and writable for the length of the call, and `text` is as long as stated.
    let status = unsafe { libc::getpwuid_r(libc::getuid(), record.as_mut_ptr(), text.as_mut_ptr(), text.len(), &mut found) };
    if status != 0 || found.is_null() {
        return Err("macOS did not say where your home folder is.".to_string());
    }
    // SAFETY: the call succeeded and found the user, so it filled `record`.
    let record = unsafe { record.assume_init() };
    if record.pw_dir.is_null() {
        return Err("macOS did not say where your home folder is.".to_string());
    }
    // SAFETY: pw_dir is not null, and the call wrote it as a C string inside `text`, which is still alive.
    let dir = unsafe { CStr::from_ptr(record.pw_dir) };
    Ok(PathBuf::from(OsStr::from_bytes(dir.to_bytes())))
}

/// Records `folder` as the folder the app uses, for `plaintask link` to read.
pub fn publish(config_dir: &Path, folder: &Path) -> Result<(), String> {
    write(config_dir, APP_FOLDER_FILE, folder)
}

/// The `plaintask` command's saved folder, or None when it has none. The sandbox gives the app this path, not the
/// folder: the person still picks it in the folder panel.
pub fn cli_folder(config_dir: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(config_dir.join(CLI_FOLDER_FILE)).ok()?;
    let path = text.trim();
    (!path.is_empty()).then(|| PathBuf::from(path))
}

/// Makes `folder` the `plaintask` command's saved folder.
pub fn link_cli(config_dir: &Path, folder: &Path) -> Result<(), String> {
    write(config_dir, CLI_FOLDER_FILE, folder)
}

fn write(config_dir: &Path, name: &str, folder: &Path) -> Result<(), String> {
    let line = format!("{}\n", folder.display());
    fs::create_dir_all(config_dir).and_then(|()| fs::write(config_dir.join(name), line)).map_err(|e| {
        format!("Could not write in {}: {e}. In a terminal, run: plaintask folder '{}'", config_dir.display(), folder.display())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("plaintask-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        path
    }

    #[test]
    fn the_config_folder_is_named_for_the_build() {
        assert!(config_dir("com.airshiplabs.plaintask").unwrap().ends_with(".config/plaintask"));
        assert!(config_dir("com.airshiplabs.plaintask.dev").unwrap().ends_with(".config/plaintask.dev"));
    }

    #[test]
    fn publishing_writes_the_apps_folder_and_leaves_the_commands_alone() {
        let dir = temp("link-publish");
        publish(&dir, Path::new("/Users/you/Tasks")).unwrap();
        assert_eq!(fs::read_to_string(dir.join("app-folder")).unwrap(), "/Users/you/Tasks\n");
        assert!(!dir.join("folder").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn linking_writes_the_commands_folder_as_the_command_does() {
        let dir = temp("link-cli");
        link_cli(&dir, Path::new("/Users/you/My Tasks")).unwrap();
        link_cli(&dir, Path::new("/Users/you/My Tasks")).unwrap();
        assert_eq!(fs::read_to_string(dir.join("folder")).unwrap(), "/Users/you/My Tasks\n");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_commands_folder_is_read_back_and_none_when_it_has_none() {
        let dir = temp("link-read");
        assert_eq!(cli_folder(&dir), None);
        link_cli(&dir, Path::new("/Users/you/My Tasks")).unwrap();
        assert_eq!(cli_folder(&dir), Some(PathBuf::from("/Users/you/My Tasks")));
        fs::write(dir.join("folder"), "\n").unwrap();
        assert_eq!(cli_folder(&dir), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_config_folder_that_cannot_be_made_names_the_command_to_run() {
        let dir = temp("link-blocked");
        fs::write(&dir, "a file where the folder would go").unwrap();
        let said = link_cli(&dir, Path::new("/Users/you/Tasks")).unwrap_err();
        assert!(said.ends_with("In a terminal, run: plaintask folder '/Users/you/Tasks'"), "{said}");
        fs::remove_file(&dir).unwrap();
    }
}
