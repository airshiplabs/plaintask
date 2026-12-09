//! A task file in the task folder (Inbox.md, Tasks.md, Trash.md): read it whole, replace it whole. What the text means is the page's business (packages/core/src/inbox.ts).

use std::ffi::CString;
use std::fs;
use std::io::{self, Write};
use std::os::macos::fs::FileTimesExt;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::Path;

pub const FILE_NAME: &str = "Inbox.md";
/// The tasks that are in no project and no longer in the Inbox.
pub const TASKS_FILE_NAME: &str = "Tasks.md";
/// The deleted tasks.
pub const TRASH_FILE_NAME: &str = "Trash.md";

/// Inbox.md's text, as `read_named` gives it.
pub fn read(folder: &Path) -> Result<Option<String>, String> {
    read_named(folder, FILE_NAME)
}

/// Replaces Inbox.md's text, as `write_named` does.
pub fn write(folder: &Path, text: &str) -> Result<bool, String> {
    write_named(folder, FILE_NAME, text)
}

/// The file's text, an empty string when the folder has no such file yet, or None when the folder itself is gone
/// (moved, renamed, deleted or unmounted). Both give NotFound; only the first is an empty list.
pub fn read_named(folder: &Path, name: &str) -> Result<Option<String>, String> {
    let path = folder.join(name);
    match fs::read(&path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| {
            format!("{} is not UTF-8 text, so Plaintask will not change it.", path.display())
        }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => match fs::metadata(folder) {
            Ok(found) => Ok(found.is_dir().then(String::new)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read {}: {e}", path.display())),
        },
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// Replaces the file's text in one step: the new text goes to a temporary file beside it, which then takes its
/// place. A reader (an editor, a sync client) sees the old file or the new one, never half of either.
/// A symlinked file stays a symlink. An existing file keeps its permissions, and, where the volume allows, its
/// owner, ACL, extended attributes (Finder tags among them) and creation date. A read-only, locked or hard-linked
/// file is refused and left as it is. True when the folder had no such file and the write made it.
pub fn write_named(folder: &Path, name: &str, text: &str) -> Result<bool, String> {
    let named = folder.join(name);
    let target = fs::canonicalize(&named).unwrap_or(named);
    let dir = target.parent().ok_or_else(|| format!("{} has no folder", target.display()))?;
    let temp = dir.join(format!(".{name}.{}.tmp", std::process::id()));
    let existing = fs::metadata(&target).ok();
    if let Some(existing) = &existing {
        refuse_unless_replaceable(&target, existing)?;
    }

    let replace = || -> io::Result<()> {
        let mut file = fs::File::create(&temp)?;
        file.write_all(text.as_bytes())?;
        if let Some(existing) = &existing {
            for missed in keep_metadata(&target, &temp, &file, existing.created()) {
                eprintln!("plaintask: saved {} without its {missed}", target.display());
            }
            fs::set_permissions(&temp, existing.permissions())?;
        }
        file.sync_all()?;
        fs::rename(&temp, &target)?;
        fs::File::open(dir)?.sync_all()
    };
    replace().map_err(|e| {
        let _ = fs::remove_file(&temp); // may not exist; the write's own error is the one to report
        format!("Could not save {}: {e}", target.display())
    })?;
    Ok(existing.is_none())
}

/// A conflict copy lives in the folder itself. Merge also writes `.plaintask/ignore` and moves the copy under
/// `.plaintask/conflicts/`. Any other path is refused.
fn allowed(rel: &str) -> bool {
    if !rel.contains('/') {
        return !rel.is_empty() && rel != "." && rel != "..";
    }
    if rel == ".plaintask/ignore" {
        return true;
    }
    match rel.strip_prefix(".plaintask/conflicts/") {
        Some(name) if !name.is_empty() && !name.contains('/') => true,
        _ => false,
    }
}

/// A path relative to the task folder. `..` and an absolute path are outside it, so they are refused.
pub fn rooted(folder: &Path, rel: &str) -> Result<std::path::PathBuf, String> {
    if !allowed(rel)
        || rel.starts_with('/')
        || rel.contains('\\')
        || rel.contains('\0')
        || rel.split('/').any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(format!("{rel} is outside the task folder."));
    }
    Ok(folder.join(rel))
}

/// True when `path` is a symlink whose target is outside the task folder. A missing file is not.
fn escapes(folder: &Path, path: &Path) -> bool {
    let Ok(root) = fs::canonicalize(folder) else { return false };
    let Ok(target) = fs::canonicalize(path) else { return false };
    !target.starts_with(&root)
}

/// File names in the folder itself, or None when the folder is gone. A directory is not a file.
pub fn list_root(folder: &Path) -> Result<Option<Vec<String>>, String> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read {}: {e}", folder.display())),
    };
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("Could not read {}: {e}", folder.display()))?;
        if entry.file_type().map(|kind| kind.is_file()).unwrap_or(false) {
            if let Ok(name) = entry.file_name().into_string() {
                names.push(name);
            }
        }
    }
    names.sort();
    Ok(Some(names))
}

/// The file's text, an empty string when it is not there, or None when the folder itself is gone.
pub fn read_path(folder: &Path, rel: &str) -> Result<Option<String>, String> {
    let path = rooted(folder, rel)?;
    if escapes(folder, &path) {
        return Err(format!("{} is outside the task folder.", path.display()));
    }
    match fs::read(&path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| format!("{} is not UTF-8 text, so Plaintask will not change it.", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => match fs::metadata(folder) {
            Ok(found) if found.is_dir() => Ok(Some(String::new())),
            Ok(_) => Err(format!("Could not read {}: not a folder", folder.display())),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read {}: {e}", path.display())),
        },
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// Replaces the file's text, as `write_named` does, for any path inside the folder. A parent folder such as
/// `.plaintask/` is made. The task folder itself is not.
pub fn write_path(folder: &Path, rel: &str, text: &str) -> Result<bool, String> {
    // A save of the three task files follows a symlink, as write_named always has. Any other file stays in the folder:
    // a symlink that points out of it is refused, and the write does not resolve the path first.
    if rel == FILE_NAME || rel == TASKS_FILE_NAME || rel == TRASH_FILE_NAME {
        return write_named(folder, rel, text);
    }
    let named = rooted(folder, rel)?;
    if escapes(folder, &named) {
        return Err(format!("{} is outside the task folder.", named.display()));
    }
    if let Some(parent) = named.parent() {
        if parent != folder {
            fs::create_dir_all(parent).map_err(|e| format!("Could not save {}: {e}", named.display()))?;
        }
    }
    let target = named;
    let dir = target.parent().ok_or_else(|| format!("{} has no folder", target.display()))?;
    let file_name = target.file_name().and_then(|name| name.to_str()).unwrap_or("file");
    let temp = dir.join(format!(".{file_name}.{}.tmp", std::process::id()));
    let existing = fs::metadata(&target).ok();
    if let Some(existing) = &existing {
        refuse_unless_replaceable(&target, existing)?;
    }
    let replace = || -> io::Result<()> {
        let mut file = fs::File::create(&temp)?;
        file.write_all(text.as_bytes())?;
        if let Some(existing) = &existing {
            for missed in keep_metadata(&target, &temp, &file, existing.created()) {
                eprintln!("plaintask: saved {} without its {missed}", target.display());
            }
            fs::set_permissions(&temp, existing.permissions())?;
        }
        file.sync_all()?;
        fs::rename(&temp, &target)?;
        fs::File::open(dir)?.sync_all()
    };
    replace().map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("Could not save {}: {e}", target.display())
    })?;
    Ok(existing.is_none())
}

/// Moves `from` to `to` inside the folder. The destination is never replaced, and `from` stays if the move fails.
pub fn move_path(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    let src = rooted(folder, from)?;
    let dest = rooted(folder, to)?;
    if escapes(folder, &src) {
        return Err(format!("{} is outside the task folder.", src.display()));
    }
    if let Some(parent) = dest.parent() {
        if parent != folder {
            fs::create_dir_all(parent).map_err(|e| format!("Could not move {from}: {e}"))?;
        }
    }
    // Claim the destination before the rename, so a file that appears in between is not replaced.
    match fs::OpenOptions::new().write(true).create_new(true).open(&dest) {
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            return Err(format!("{to} is already there, so the copy was not moved."));
        }
        Err(e) => return Err(format!("Could not move {from}: {e}")),
    }
    fs::rename(&src, &dest).map_err(|e| {
        let _ = fs::remove_file(&dest);
        format!("Could not move {from}: {e}")
    })
}

/// Removes the file. A file that is not there is no error.
pub fn remove_named(folder: &Path, name: &str) -> Result<(), String> {
    let path = folder.join(name);
    match fs::remove_file(&path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(format!("Could not remove {}: {e}", path.display())),
        _ => Ok(()),
    }
}

/// The rename gives the file a new inode, so a second name (a hard link) would keep the old text, and a file the
/// person cannot write to would be replaced anyway. Both are refused before anything is written.
fn refuse_unless_replaceable(target: &Path, existing: &fs::Metadata) -> Result<(), String> {
    if existing.nlink() > 1 {
        return Err(format!(
            "{} has a hard link, which a save would leave with the old text, so Plaintask will not change it. A symlink works.",
            target.display()
        ));
    }
    match fs::OpenOptions::new().write(true).open(target) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => {
            Err(format!("{} is read-only or locked, so Plaintask will not change it.", target.display()))
        }
        Err(e) => Err(format!("Could not save {}: {e}", target.display())),
    }
}

/// Carries the old file's owner, ACL, extended attributes and creation date onto the new one, as far as the volume
/// allows. A volume without creation dates, extended attributes or ACLs does not stop the save: each part not kept
/// is returned for the log. The mode is the caller's, and a failure there does stop the save.
fn keep_metadata(from: &Path, to: &Path, to_file: &fs::File, created: io::Result<std::time::SystemTime>) -> Vec<String> {
    let mut missed = Vec::new();
    if let Err(e) = copy_metadata(from, to) {
        missed.push(format!("owner, ACL and extended attributes: {e}"));
    }
    if let Err(e) = created.and_then(|created| to_file.set_times(fs::FileTimes::new().set_created(created))) {
        missed.push(format!("creation date: {e}"));
    }
    missed
}

/// Copies the old file's mode, owner, ACL and extended attributes onto the new one (copyfile's COPYFILE_METADATA).
fn copy_metadata(from: &Path, to: &Path) -> io::Result<()> {
    let from = CString::new(from.as_os_str().as_bytes())?;
    let to = CString::new(to.as_os_str().as_bytes())?;
    // SAFETY: both pointers are NUL-terminated paths that outlive the call; a null state is allowed.
    match unsafe { libc::copyfile(from.as_ptr(), to.as_ptr(), std::ptr::null_mut(), libc::COPYFILE_METADATA) } {
        0 => Ok(()),
        _ => Err(io::Error::last_os_error()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A fresh folder under the system's temporary directory, removed when the test ends.
    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let path = std::env::temp_dir().join(format!("plaintask-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir_all(&path).unwrap();
            Folder(path)
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            names.sort();
            names
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o700));
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_folder_with_no_inbox_reads_as_empty_and_gets_no_file() {
        let folder = Folder::new();
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some(""));
        assert!(folder.names().is_empty(), "reading must not create Inbox.md");
    }

    #[test]
    fn tasks_md_is_read_and_written_beside_inbox_md_and_neither_changes_the_other() {
        let folder = Folder::new();
        assert_eq!(read_named(&folder.0, TASKS_FILE_NAME).unwrap().as_deref(), Some(""), "no Tasks.md yet reads as empty");
        write(&folder.0, "- [ ] In the Inbox\n").unwrap();
        write_named(&folder.0, TASKS_FILE_NAME, "- [ ] Planned when:2026-11-30\n").unwrap();
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [ ] In the Inbox\n"));
        assert_eq!(read_named(&folder.0, TASKS_FILE_NAME).unwrap().as_deref(), Some("- [ ] Planned when:2026-11-30\n"));
        assert_eq!(folder.names(), [FILE_NAME, TASKS_FILE_NAME], "no temporary file should be left behind");
    }

    #[test]
    fn trash_md_is_read_and_written_beside_the_other_files_and_changes_neither() {
        let folder = Folder::new();
        assert_eq!(read_named(&folder.0, TRASH_FILE_NAME).unwrap().as_deref(), Some(""), "no Trash.md yet reads as empty");
        assert!(folder.names().is_empty(), "reading must not create Trash.md");
        write(&folder.0, "- [ ] In the Inbox\n").unwrap();
        write_named(&folder.0, TRASH_FILE_NAME, "- [ ] Gone from:Inbox.md deleted:2026-12-01 ^abc123\n").unwrap();
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [ ] In the Inbox\n"));
        assert_eq!(read_named(&folder.0, TRASH_FILE_NAME).unwrap().as_deref(), Some("- [ ] Gone from:Inbox.md deleted:2026-12-01 ^abc123\n"));
        assert_eq!(folder.names(), [FILE_NAME, TRASH_FILE_NAME], "no temporary file should be left behind");
    }

    #[test]
    fn a_write_says_whether_it_made_the_file_and_a_removed_file_reads_as_empty() {
        let folder = Folder::new();
        write(&folder.0, "- [ ] One\n").unwrap();
        assert_eq!(write_named(&folder.0, TRASH_FILE_NAME, ""), Ok(true), "the first write makes Trash.md");
        assert_eq!(write_named(&folder.0, TRASH_FILE_NAME, "- [ ] Old\n"), Ok(false), "a second write replaces it");
        remove_named(&folder.0, TRASH_FILE_NAME).unwrap();
        assert_eq!(folder.names(), [FILE_NAME]);
        assert_eq!(read_named(&folder.0, TRASH_FILE_NAME).unwrap().as_deref(), Some(""));
        assert_eq!(remove_named(&folder.0, TRASH_FILE_NAME), Ok(()), "a file that is not there is no error");
    }

    #[test]
    fn a_folder_that_is_gone_does_not_read_as_an_empty_inbox() {
        let gone = Folder::new().0.clone(); // the Folder is dropped at the end of this line, so its folder is removed
        assert!(!gone.exists(), "precondition: the folder should be gone");
        assert_eq!(read(&gone), Ok(None));
    }

    #[test]
    fn a_write_to_a_folder_that_is_gone_fails_and_does_not_recreate_it() {
        let parent = Folder::new();
        let gone = parent.0.join("Tasks");
        fs::create_dir(&gone).unwrap();
        fs::remove_dir(&gone).unwrap(); // removed between the read and the write
        let error = write(&gone, "- [ ] One\n").unwrap_err();
        assert!(error.contains(FILE_NAME), "the error should name the file: {error}");
        assert!(!gone.exists(), "the write must not recreate the folder");
        assert!(parent.names().is_empty(), "nothing should be written beside it: {:?}", parent.names());
    }

    #[test]
    fn a_folder_that_cannot_be_searched_is_an_error_not_an_empty_inbox_or_a_missing_folder() {
        let parent = Folder::new();
        let folder = parent.0.join("Tasks");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join(FILE_NAME), "- [ ] One\n").unwrap();
        fs::set_permissions(&parent.0, fs::Permissions::from_mode(0o000)).unwrap();
        let result = read(&folder);
        fs::set_permissions(&parent.0, fs::Permissions::from_mode(0o700)).unwrap();
        let error = result.unwrap_err();
        assert!(error.contains("Permission denied"), "the error should give the cause: {error}");
    }

    #[test]
    fn what_is_written_is_what_is_read_byte_for_byte() {
        let folder = Folder::new();
        let text = "\u{FEFF}# Inbox\r\n\r\n- [ ] Café run\r\n- [x] Done\n- [ ] no newline at the end";
        write(&folder.0, text).unwrap();
        assert_eq!(fs::read(folder.0.join(FILE_NAME)).unwrap(), text.as_bytes());
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some(text));
    }

    #[test]
    fn a_write_leaves_only_inbox_md_in_the_folder() {
        let folder = Folder::new();
        write(&folder.0, "- [ ] One\n").unwrap();
        write(&folder.0, "- [x] One\n").unwrap();
        assert_eq!(folder.names(), [FILE_NAME], "no temporary file should be left behind");
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [x] One\n"));
    }

    #[test]
    fn a_file_that_is_not_utf8_is_refused_and_left_alone() {
        let folder = Folder::new();
        let bytes = [0xff, 0xfe, b'-', b' ', b'[', b' ', b']'];
        fs::write(folder.0.join(FILE_NAME), bytes).unwrap();
        let error = read(&folder.0).unwrap_err();
        assert!(error.contains("not UTF-8"), "the error should say why: {error}");
        assert_eq!(fs::read(folder.0.join(FILE_NAME)).unwrap(), bytes);
    }

    #[test]
    fn an_existing_file_keeps_its_permissions() {
        let folder = Folder::new();
        let path = folder.0.join(FILE_NAME);
        fs::write(&path, "- [ ] One\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        write(&folder.0, "- [x] One\n").unwrap();
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }

    fn xattr(args: &[&str], path: &Path) -> String {
        let out = std::process::Command::new("xattr").args(args).arg(path).output().unwrap();
        assert!(out.status.success(), "xattr {args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    }

    #[test]
    fn an_existing_file_keeps_its_extended_attributes() {
        let folder = Folder::new();
        let path = folder.0.join(FILE_NAME);
        fs::write(&path, "- [ ] One\n").unwrap();
        xattr(&["-w", "com.apple.metadata:_kMDItemUserTags", "(\"Important\")"], &path); // a Finder tag
        xattr(&["-w", "user.note", "keep"], &path);
        write(&folder.0, "- [x] One\n").unwrap();
        assert_eq!(xattr(&["-p", "com.apple.metadata:_kMDItemUserTags"], &path), "(\"Important\")\n");
        assert_eq!(xattr(&["-p", "user.note"], &path), "keep\n");
    }

    #[test]
    fn an_existing_file_keeps_its_creation_date() {
        let folder = Folder::new();
        let path = folder.0.join(FILE_NAME);
        fs::write(&path, "- [ ] One\n").unwrap();
        let created = fs::metadata(&path).unwrap().created().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        write(&folder.0, "- [x] One\n").unwrap();
        assert_eq!(fs::metadata(&path).unwrap().created().unwrap(), created);
    }

    #[test]
    fn metadata_the_volume_cannot_keep_is_reported_not_raised() {
        let folder = Folder::new();
        let to = folder.0.join("new.md");
        fs::write(&to, "- [x] One\n").unwrap();
        let file = fs::OpenOptions::new().write(true).open(&to).unwrap();
        let no_creation_dates = Err(io::Error::from(io::ErrorKind::Unsupported));
        let missed = keep_metadata(&folder.0.join("gone.md"), &to, &file, no_creation_dates);
        assert_eq!(missed.len(), 2, "both failures should be reported: {missed:?}");
        assert!(missed[0].starts_with("owner, ACL and extended attributes"), "{missed:?}");
        assert!(missed[1].starts_with("creation date"), "{missed:?}");
        assert_eq!(fs::read_to_string(&to).unwrap(), "- [x] One\n");
    }

    #[test]
    fn a_read_only_file_is_refused_and_left_alone() {
        let folder = Folder::new();
        let path = folder.0.join(FILE_NAME);
        fs::write(&path, "- [ ] One\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o444)).unwrap();
        let error = write(&folder.0, "- [x] One\n").unwrap_err();
        assert!(error.contains("read-only"), "the error should say why: {error}");
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [ ] One\n"));
        assert_eq!(folder.names(), [FILE_NAME], "no temporary file should be left behind");
    }

    #[test]
    fn a_hard_linked_file_is_refused_and_both_names_keep_the_text() {
        let folder = Folder::new();
        let path = folder.0.join(FILE_NAME);
        let other = folder.0.join("hardlink.md");
        fs::write(&path, "- [ ] One\n").unwrap();
        fs::hard_link(&path, &other).unwrap();
        let error = write(&folder.0, "- [x] One\n").unwrap_err();
        assert!(error.contains("hard link"), "the error should say why: {error}");
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [ ] One\n"));
        assert_eq!(fs::read_to_string(&other).unwrap(), "- [ ] One\n");
    }

    #[test]
    fn a_symlinked_inbox_stays_a_symlink_and_its_target_gets_the_text() {
        let folder = Folder::new();
        let elsewhere = Folder::new();
        let real = elsewhere.0.join("real.md");
        fs::write(&real, "- [ ] One\n").unwrap();
        std::os::unix::fs::symlink(&real, folder.0.join(FILE_NAME)).unwrap();
        write(&folder.0, "- [x] One\n").unwrap();
        assert!(fs::symlink_metadata(folder.0.join(FILE_NAME)).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "- [x] One\n");
    }

    #[test]
    fn a_folder_that_cannot_be_written_to_gives_an_error_that_names_the_file() {
        let folder = Folder::new();
        fs::write(folder.0.join(FILE_NAME), "- [ ] One\n").unwrap();
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o500)).unwrap();
        let error = write(&folder.0, "- [x] One\n").unwrap_err();
        assert!(error.contains(FILE_NAME), "the error should name the file: {error}");
        assert_eq!(read(&folder.0).unwrap().as_deref(), Some("- [ ] One\n"), "the file should be as it was");
    }

    #[test]
    fn a_conflict_copy_is_moved_into_plaintask_and_a_path_outside_the_folder_is_refused() {
        let folder = Folder::new();
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
        assert_eq!(list_root(&folder.0).unwrap().unwrap(), ["Inbox 2.md"]);
        move_path(&folder.0, "Inbox 2.md", ".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md").unwrap();
        assert_eq!(fs::read_to_string(folder.0.join(".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md")).unwrap(), "- [ ] From the other phone\n");
        assert!(!folder.0.join("Inbox 2.md").exists(), "the move takes the copy out of the folder");
        let refused = move_path(&folder.0, "../outside.md", ".plaintask/conflicts/outside.md").unwrap_err();
        assert!(refused.contains("outside"), "{refused}");
        let occupied = folder.0.join(".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md");
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] Again\n").unwrap();
        let blocked = move_path(&folder.0, "Inbox 2.md", ".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md").unwrap_err();
        assert!(blocked.contains("already there"), "{blocked}");
        assert_eq!(fs::read_to_string(folder.0.join("Inbox 2.md")).unwrap(), "- [ ] Again\n", "a blocked move does not delete the copy");
        assert_eq!(fs::read_to_string(&occupied).unwrap(), "- [ ] From the other phone\n");
    }
}
