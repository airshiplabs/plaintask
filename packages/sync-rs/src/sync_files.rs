//! The files Pro sync reads and writes in the task folder, by paths relative to it. Each command takes only a path
//! that packages/core/src/sync.ts would sync and that passes through no symbolic link, so a box from the server cannot
//! reach outside the folder.

use std::fs;
use std::io;
use std::os::unix::fs::MetadataExt;
use std::path::{Component, Path, PathBuf};

/// The largest file Pro sync keeps. A larger one stays on this device and is marked `too-large`.
pub const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024;

const PLAINTASK_DIR: &str = ".plaintask";

/// One file in the task folder. `skipped` says why Pro sync leaves it out: `symlink`, `too-large` or `not-utf8`.
/// A `symlink` entry is a symbolic link at a path Pro sync keeps or could keep files under, whatever its target:
/// Pro sync leaves out that path and every path under it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct SyncEntry {
    pub path: String,
    pub size: u64,
    pub modified: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<&'static str>,
}

/// Refuses a path Pro sync does not keep, naming it: outside the folder, in a hidden folder, or not a task file.
pub fn check_path(rel: &str) -> Result<(), String> {
    let parts: Vec<&str> = rel.split('/').collect();
    let outside = rel.starts_with('/') || Path::new(rel).components().any(|c| !matches!(c, Component::Normal(_))) || parts.contains(&"..") || parts.contains(&".");
    if outside {
        return Err(format!("{rel} is not inside the task folder."));
    }
    if parts.iter().any(|part| part.is_empty()) {
        return Err(format!("{rel} is not a file name."));
    }
    let plaintask = parts[0] == PLAINTASK_DIR;
    if parts.iter().enumerate().any(|(i, part)| part.starts_with('.') && !(plaintask && i == 0)) {
        return Err(format!("{rel} is in a hidden folder."));
    }
    let kept = if plaintask { parts.len() == 2 } else { is_markdown(rel) };
    if !kept {
        return Err(format!("{rel} is not a file Pro sync keeps."));
    }
    Ok(())
}

fn synced_file(folder: &Path, rel: &str) -> Result<PathBuf, String> {
    check_path(rel)?;
    if folder.is_symlink() {
        return Err(format!("{} is a symbolic link.", folder.display()));
    }
    let mut path = folder.to_path_buf();
    for part in rel.split('/') {
        path.push(part);
        match fs::symlink_metadata(&path) {
            Ok(found) if found.file_type().is_symlink() => return Err(format!("{rel} is a symbolic link or in one, so Pro sync leaves it out.")),
            Ok(_) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => break,
            Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
        }
    }
    Ok(folder.join(rel))
}

fn holds_synced_files(rel: &str) -> bool {
    let parts: Vec<&str> = rel.split('/').collect();
    if parts[0] == PLAINTASK_DIR {
        return parts.len() == 1;
    }
    !parts.iter().any(|part| part.starts_with('.'))
}

fn is_markdown(name: &str) -> bool {
    name.len() > 3 && name.is_char_boundary(name.len() - 3) && name[name.len() - 3..].eq_ignore_ascii_case(".md")
}

/// Every file Pro sync keeps in the folder, or None when the folder is gone.
pub fn scan(folder: &Path) -> Result<Option<Vec<SyncEntry>>, String> {
    match fs::symlink_metadata(folder) {
        Ok(found) if found.is_dir() => {}
        Ok(_) => return Ok(None),
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read {}: {e}", folder.display())),
    }
    let mut entries = Vec::new();
    walk(folder, "", &mut entries)?;
    Ok(Some(entries))
}

fn walk(dir: &Path, prefix: &str, entries: &mut Vec<SyncEntry>) -> Result<(), String> {
    let listed = fs::read_dir(dir).map_err(|e| format!("Could not read {}: {e}", dir.display()))?;
    for item in listed {
        let item = item.map_err(|e| format!("Could not read {}: {e}", dir.display()))?;
        let Some(name) = item.file_name().to_str().map(str::to_string) else { continue };
        let rel = format!("{prefix}{name}");
        let kind = item.file_type().map_err(|e| format!("Could not read {}: {e}", item.path().display()))?;
        if kind.is_symlink() {
            if check_path(&rel).is_ok() || holds_synced_files(&rel) {
                entries.push(SyncEntry { path: rel, size: 0, modified: 0, skipped: Some("symlink") });
            }
            continue;
        }
        if kind.is_dir() {
            if holds_synced_files(&rel) {
                walk(&item.path(), &format!("{rel}/"), entries)?;
            }
            continue;
        }
        if check_path(&rel).is_err() || !kind.is_file() {
            continue;
        }
        let meta = item.metadata().map_err(|e| format!("Could not read {}: {e}", item.path().display()))?;
        let modified = u64::try_from(meta.mtime()).unwrap_or(0) * 1000 + u64::try_from(meta.mtime_nsec()).unwrap_or(0) / 1_000_000;
        let skipped = if meta.len() > MAX_FILE_BYTES {
            Some("too-large")
        } else {
            let bytes = fs::read(item.path()).map_err(|e| format!("Could not read {}: {e}", item.path().display()))?;
            std::str::from_utf8(&bytes).is_err().then_some("not-utf8")
        };
        entries.push(SyncEntry { path: rel, size: meta.len(), modified, skipped });
    }
    Ok(())
}

/// The file's text, or None when there is no such file.
pub fn read(folder: &Path, rel: &str) -> Result<Option<String>, String> {
    let path = synced_file(folder, rel)?;
    match fs::read(&path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| format!("{} is not UTF-8 text, so Plaintask will not sync it.", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// The names of the files directly in the task folder, and the text of `.plaintask/ignore`, empty when there is none.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
pub struct RootFiles {
    pub names: Vec<String>,
    pub ignore: String,
}

/// The folder's own files by name, or None when the folder is gone. Folders, and names that are not UTF-8, are left out.
/// Which names are conflict copies is the page's business (packages/core/src/catalog.ts).
pub fn read_root(folder: &Path) -> Result<Option<RootFiles>, String> {
    if folder.is_symlink() {
        return Err(format!("{} is a symbolic link.", folder.display()));
    }
    let metadata = folder.join(".plaintask");
    let entry = |path: &Path| match fs::symlink_metadata(path) {
        Ok(found) => Ok(Some(found)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    };
    let ignore = if entry(&metadata)?.is_some_and(|m| m.is_dir())
        && entry(&metadata.join("ignore"))?.is_some_and(|m| m.is_file())
    {
        read(folder, ".plaintask/ignore")?.unwrap_or_default()
    } else {
        String::new()
    };
    let unreadable = |e: io::Error| format!("Could not read {}: {e}", folder.display());
    let mut names = Vec::new();
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(unreadable(e)),
    };
    for item in entries {
        let item = item.map_err(unreadable)?;
        if !item.file_type().map_err(unreadable)?.is_file() {
            continue;
        }
        if let Ok(name) = item.file_name().into_string() {
            names.push(name);
        }
    }
    Ok(Some(RootFiles { names, ignore }))
}

/// Calls the app’s atomic writer after checking the path, making the folders above it. A folder that is gone
/// is refused, so a write never makes a task folder the person moved or deleted.
pub fn write_with<T>(folder: &Path, rel: &str, text: &str, write_fn: impl FnOnce(&Path, &str, &str) -> Result<T, String>) -> Result<(), String> {
    if !folder.is_dir() {
        return Err(format!("The task folder {} cannot be found.", folder.display()));
    }
    let path = synced_file(folder, rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not make {}: {e}", parent.display()))?;
    }
    write_fn(folder, rel, text).map(|_| ())
}

/// Removes the file. A file that is not there is no error.
pub fn remove(folder: &Path, rel: &str) -> Result<(), String> {
    let path = synced_file(folder, rel)?;
    match fs::remove_file(&path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(format!("Could not remove {}: {e}", path.display())),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn write(folder: &Path, rel: &str, text: &str) -> Result<(), String> {
        write_with(folder, rel, text, crate::write_text)
    }

    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let path = std::env::temp_dir().join(format!("plaintask-sync-files-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(path.join("Tasks")).unwrap();
            Folder(path)
        }
        fn tasks(&self) -> PathBuf {
            self.0.join("Tasks")
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o700));
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_link_in_place_of_the_task_folder_never_reaches_the_writer() {
        let folder = Folder::new();
        let link = folder.0.join("Link");
        std::os::unix::fs::symlink(folder.tasks(), &link).unwrap();
        assert_eq!(scan(&link), Ok(None));
        assert!(read_root(&link).is_err());
        assert!(write_with::<()>(&link, "Inbox.md", "", |_, _, _| panic!("called writer")).is_err());
        assert!(remove(&link, "Inbox.md").is_err());
    }

    #[test]
    fn sync_file_commands_touch_only_synced_paths_inside_the_task_folder() {
        let folder = Folder::new();
        let root = folder.tasks();

        for rel in ["Inbox.md", "Work/Clients/Acme.md", ".plaintask/order", "Café.md"] {
            assert_eq!(check_path(rel), Ok(()), "{rel} is a synced path");
        }
        assert_eq!(write(&root, "Work/Clients/Acme.md", "- [ ] Send the quote\n"), Ok(()), "a write makes the folders above the file");
        assert_eq!(fs::read_to_string(root.join("Work/Clients/Acme.md")).ok().as_deref(), Some("- [ ] Send the quote\n"));
        assert_eq!(read(&root, "Work/Clients/Acme.md"), Ok(Some("- [ ] Send the quote\n".to_string())));
        assert_eq!(write(&root, ".plaintask/order", "Work/\n"), Ok(()));
        assert_eq!(read(&root, "Missing.md"), Ok(None), "a file that is not there reads as none");

        for rel in ["/etc/hosts.md", "../outside.md", "Work/../../outside.md", ".git/config.md", "Work/.drafts/a.md", ".plaintask/../outside.md"] {
            let refused = check_path(rel);
            assert!(refused.as_ref().is_err_and(|why| why.contains(rel)), "{rel} should be refused with its path named, got {refused:?}");
            assert!(write(&root, rel, "- [ ] Escaped\n").is_err(), "sync_write accepted {rel}");
            assert!(read(&root, rel).is_err(), "sync_read accepted {rel}");
            assert!(remove(&root, rel).is_err(), "sync_remove accepted {rel}");
        }
        assert!(!folder.0.join("outside.md").exists(), "a write escaped the task folder");

        fs::write(root.join("notes.txt"), "call the bank").unwrap();
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::write(root.join(".hidden/a.md"), "- [ ] Hidden\n").unwrap();
        fs::write(root.join("Exact.md"), vec![b'a'; MAX_FILE_BYTES as usize]).unwrap();
        fs::write(root.join("Big.md"), vec![b'a'; MAX_FILE_BYTES as usize + 1]).unwrap();
        fs::write(root.join("Latin1.md"), [b'-', b' ', 0xe9]).unwrap();
        fs::write(root.join("Upper.MD"), "- [ ] Shouty\n").unwrap();
        std::os::unix::fs::symlink(root.join("Exact.md"), root.join("Link.md")).unwrap();

        let scanned = scan(&root);
        let mut entries = scanned.clone().ok().flatten().unwrap_or_default();
        entries.sort_by(|a, b| a.path.cmp(&b.path));
        let seen: Vec<(&str, Option<&str>)> = entries.iter().map(|e| (e.path.as_str(), e.skipped)).collect();
        assert_eq!(seen, [
            (".plaintask/order", None),
            ("Big.md", Some("too-large")),
            ("Exact.md", None),
            ("Latin1.md", Some("not-utf8")),
            ("Link.md", Some("symlink")),
            ("Upper.MD", None),
            ("Work/Clients/Acme.md", None),
        ], "scan gave {scanned:?}");
        let sizes: Vec<(&str, u64)> = entries.iter().filter(|e| e.skipped.is_none()).map(|e| (e.path.as_str(), e.size)).collect();
        assert_eq!(sizes, [(".plaintask/order", 6), ("Exact.md", MAX_FILE_BYTES), ("Upper.MD", 13), ("Work/Clients/Acme.md", 21)]);
        assert!(entries.iter().filter(|e| e.skipped.is_none()).all(|e| e.modified > 0), "a synced file has no modified time");

        assert_eq!(remove(&root, "Work/Clients/Acme.md"), Ok(()));
        assert!(!root.join("Work/Clients/Acme.md").exists());
        assert_eq!(remove(&root, "Work/Clients/Acme.md"), Ok(()), "removing a file that is not there is no error");

        let gone = folder.0.join("Gone");
        assert_eq!(scan(&gone), Ok(None), "a folder that is gone scans as none");
        assert!(write(&gone, "Inbox.md", "- [ ] Lost\n").is_err(), "a write made a folder that is gone");
        assert!(!gone.exists());
    }

    #[test]
    fn every_link_the_scan_meets_is_named_whatever_its_target_and_no_command_goes_through_a_link() {
        let folder = Folder::new();
        let root = folder.tasks();
        let outside = folder.0.join("Elsewhere");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("Plan.md"), "- [ ] Outside\n").unwrap();
        let unreadable = folder.0.join("Private");
        fs::create_dir_all(unreadable.join("Work")).unwrap();
        fs::create_dir_all(root.join("Projects")).unwrap();
        fs::create_dir_all(root.join(".plaintask/Kept")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("Work")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join(".hidden")).unwrap();
        std::os::unix::fs::symlink(outside.join("Plan.md"), root.join("Link.md")).unwrap();
        std::os::unix::fs::symlink(folder.0.join("Unmounted"), root.join("Projects/Gone")).unwrap();
        std::os::unix::fs::symlink(unreadable.join("Work"), root.join("Locked")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join(".plaintask/Kept/Deeper")).unwrap();
        fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o000)).unwrap();

        let scanned = scan(&root);
        fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o700)).unwrap();
        let mut entries = scanned.clone().ok().flatten().unwrap_or_default();
        entries.sort_by(|a, b| a.path.cmp(&b.path));
        let seen: Vec<(&str, Option<&str>)> = entries.iter().map(|e| (e.path.as_str(), e.skipped)).collect();
        assert_eq!(seen, [
            ("Link.md", Some("symlink")),
            ("Locked", Some("symlink")),
            ("Projects/Gone", Some("symlink")),
            ("Work", Some("symlink")),
        ], "scan gave {scanned:?}");

        for rel in ["Work/Plan.md", "Work/New.md", "Work/Deeper/New.md", "Link.md", "Projects/Gone/Plan.md"] {
            let refused = write(&root, rel, "- [ ] Escaped\n");
            assert!(refused.as_ref().is_err_and(|why| why.contains(rel)), "sync_write accepted {rel}: {refused:?}");
            assert!(read(&root, rel).is_err(), "sync_read accepted {rel}");
            assert!(remove(&root, rel).is_err(), "sync_remove accepted {rel}");
        }
        assert_eq!(fs::read_to_string(outside.join("Plan.md")).ok().as_deref(), Some("- [ ] Outside\n"), "a command went through a link");
        assert!(!outside.join("New.md").exists() && !outside.join("Deeper").exists(), "a write went through a folder link");
        assert!(root.join("Link.md").is_symlink(), "sync_remove removed a file link");
    }
}
