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

const IGNORE: &str = ".plaintask/ignore";
const CONFLICTS: &str = ".plaintask/conflicts/";

/// A task file, a detected conflict-copy name, `.plaintask/ignore`, or one file under `.plaintask/conflicts/`.
fn allowed(rel: &str) -> bool {
    if rel == IGNORE {
        return true;
    }
    if let Some(name) = rel.strip_prefix(CONFLICTS) {
        return !name.is_empty() && !name.contains('/') && name != "." && name != "..";
    }
    if rel.contains('/') {
        return false;
    }
    rel == FILE_NAME || rel == TASKS_FILE_NAME || rel == TRASH_FILE_NAME || conflict_copy_name(rel)
}

/// The relative path is one the commands may use: not absolute, and no empty, `.` or `..` component.
fn shaped(rel: &str) -> bool {
    !rel.is_empty()
        && !rel.starts_with('/')
        && !rel.contains('\\')
        && !rel.contains('\0')
        && !rel.split('/').any(|part| part.is_empty() || part == "." || part == "..")
}

fn outside(rel: &str) -> String {
    format!("{rel} is outside the task folder.")
}

fn digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
}

/// A file name one of the four sync tools writes for a conflict copy. The same shapes as `conflictOf` in
/// packages/core/src/conflicts.ts. The original does not have to be present: the name itself is what is allowed.
fn conflict_copy_name(name: &str) -> bool {
    if name.starts_with('.') || name.len() < 4 || !name.to_ascii_lowercase().ends_with(".md") {
        return false;
    }
    let stem = &name[..name.len() - 3];
    let lower = stem.to_ascii_lowercase();
    if let Some(at) = lower.rfind(".sync-conflict-") {
        let rest = &stem[at + ".sync-conflict-".len()..];
        if at > 0
            && rest.len() >= 17
            && rest.as_bytes().get(8) == Some(&b'-')
            && rest.as_bytes().get(15) == Some(&b'-')
            && digits(&rest[..8])
            && digits(&rest[9..15])
            && rest[16..].bytes().all(|byte| byte.is_ascii_alphanumeric())
        {
            return true;
        }
    }
    if lower.ends_with(')') {
        if let Some(marker) = lower.rfind("conflicted copy") {
            if let Some(open) = lower[..marker].rfind(" (") {
                if open > 0 {
                    return true;
                }
            }
        }
        if let Some(open) = lower.rfind(" (") {
            if open > 0 {
                let inside = &stem[open + 2..stem.len() - 1];
                if digits(inside) && !inside.starts_with('0') {
                    return true;
                }
            }
        }
    }
    if let Some(space) = stem.rfind(' ') {
        let num = &stem[space + 1..];
        if space > 0 && digits(num) && !num.starts_with('0') && num.parse::<u32>().unwrap_or(0) >= 2 {
            return true;
        }
    }
    false
}

/// The path `rel` names, after the deepest existing ancestor is canonicalized. A symlink ancestor whose target
/// leaves the task folder is refused, and so is a symlink at the leaf: a write must not follow it.
fn resolve_inside(folder: &Path, rel: &str) -> Result<std::path::PathBuf, String> {
    if !shaped(rel) {
        return Err(outside(rel));
    }
    if !allowed(rel) {
        return Err(format!("{rel} is not a task file or a sync conflict copy."));
    }
    let root = fs::canonicalize(folder).map_err(|e| format!("Could not read {}: {e}", folder.display()))?;
    let mut base = root.clone();
    let parts: Vec<&str> = rel.split('/').collect();
    for (i, part) in parts.iter().enumerate() {
        let next = base.join(part);
        let leaf = i + 1 == parts.len();
        match fs::symlink_metadata(&next) {
            Ok(meta) if meta.file_type().is_symlink() => {
                let canon = fs::canonicalize(&next).map_err(|_| outside(rel))?;
                if !canon.starts_with(&root) || leaf {
                    return Err(if leaf { format!("{rel} is a symlink, so Plaintask will not use it.") } else { outside(rel) });
                }
                base = canon;
            }
            Ok(_) => base = next,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let mut rest = next;
                for extra in &parts[i + 1..] {
                    rest.push(extra);
                }
                if !rest.starts_with(&root) {
                    return Err(outside(rel));
                }
                return Ok(rest);
            }
            Err(e) => return Err(format!("Could not read {rel}: {e}")),
        }
    }
    if !base.starts_with(&root) {
        return Err(outside(rel));
    }
    Ok(base)
}

/// Makes `.plaintask/conflicts` and nothing else. A `.plaintask` that is a symlink is refused, so the new directory
/// cannot land outside the task folder.
fn ensure_conflicts_dir(root: &Path) -> Result<(), String> {
    let parent = root.join(".plaintask");
    if fs::symlink_metadata(&parent).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(".plaintask is a symlink, so Plaintask will not use it.".to_string());
    }
    let dir = parent.join("conflicts");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    let canon = fs::canonicalize(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    if !canon.starts_with(root) {
        return Err(".plaintask/conflicts is outside the task folder.".to_string());
    }
    Ok(())
}

fn ensure_ignore_dir(root: &Path) -> Result<(), String> {
    let dir = root.join(".plaintask");
    if fs::symlink_metadata(&dir).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(".plaintask is a symlink, so Plaintask will not use it.".to_string());
    }
    if !dir.exists() {
        fs::create_dir(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    }
    Ok(())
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
    if !shaped(rel) {
        return Err(outside(rel));
    }
    if !allowed(rel) {
        return Err(format!("{rel} is not a task file or a sync conflict copy."));
    }
    if !folder.is_dir() {
        return match fs::metadata(folder) {
            Ok(_) => Err(format!("Could not read {}: not a folder", folder.display())),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read {}: {e}", folder.display())),
        };
    }
    let path = resolve_inside(folder, rel)?;
    match fs::read(&path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| format!("{} is not UTF-8 text, so Plaintask will not change it.", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Some(String::new())),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

fn hold_lock(folder: &Path) -> Result<crate::write_lock::Held, String> {
    crate::write_lock::acquire(folder, "app")
}

/// Replaces an allowed file. A symlink leaf and a hard-linked file are refused. `.plaintask/conflicts/` is the only
/// directory this creates. The task files keep the metadata `write_named` preserves.
pub fn write_path(folder: &Path, rel: &str, text: &str) -> Result<bool, String> {
    if !shaped(rel) {
        return Err(outside(rel));
    }
    if !allowed(rel) {
        return Err(format!("{rel} is not a task file or a sync conflict copy."));
    }
    let _held = hold_lock(folder)?;
    write_path_unlocked(folder, rel, text)
}

fn write_path_unlocked(folder: &Path, rel: &str, text: &str) -> Result<bool, String> {
    let target = resolve_inside(folder, rel)?;
    if fs::symlink_metadata(&target).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(format!("{rel} is a symlink, so Plaintask will not use it."));
    }
    if rel == FILE_NAME || rel == TASKS_FILE_NAME || rel == TRASH_FILE_NAME {
        return write_named(folder, rel, text);
    }
    let root = fs::canonicalize(folder).map_err(|e| format!("Could not read {}: {e}", folder.display()))?;
    if rel.starts_with(CONFLICTS) {
        ensure_conflicts_dir(&root)?;
    } else if rel == IGNORE {
        ensure_ignore_dir(&root)?;
    }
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
    if !shaped(from) {
        return Err(outside(from));
    }
    if !shaped(to) {
        return Err(outside(to));
    }
    if !allowed(from) {
        return Err(format!("{from} is not a task file or a sync conflict copy."));
    }
    if !allowed(to) {
        return Err(format!("{to} is not a task file or a sync conflict copy."));
    }
    let _held = hold_lock(folder)?;
    move_path_unlocked(folder, from, to)
}

/// Why this move must not happen. Nothing is created: a hard link, a symlink, or a destination outside the folder
/// is refused before a merge writes the original.
fn refuse_unmovable(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    let src = resolve_inside(folder, from)?;
    let meta = fs::symlink_metadata(&src).map_err(|e| format!("Could not move {from}: {e}"))?;
    if meta.file_type().is_symlink() {
        return Err(format!("{from} is a symlink, so Plaintask will not use it."));
    }
    if meta.nlink() > 1 {
        return Err(format!("{from} has a hard link, so Plaintask will not move it."));
    }
    let dest = resolve_inside(folder, to)?;
    if fs::symlink_metadata(&dest).is_ok() {
        return Err(format!("{to} is already there, so the copy was not moved."));
    }
    Ok(())
}

fn move_path_unlocked(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    refuse_unmovable(folder, from, to)?;
    let src = resolve_inside(folder, from)?;
    let dest = resolve_inside(folder, to)?;
    if to.starts_with(CONFLICTS) {
        let root = fs::canonicalize(folder).map_err(|e| format!("Could not move {from}: {e}"))?;
        ensure_conflicts_dir(&root)?;
    }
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

/// Writes `original` from a merge, under the folder's write lock, after reading it again. A file that no longer
/// matches `basis` is left as it is, so a save that landed during the merge is not overwritten. The copy is then
/// moved to `to`.
pub fn commit_merge(folder: &Path, original: &str, basis: &str, merged: &str, from: &str, to: &str) -> Result<(), String> {
    let _held = hold_lock(folder)?;
    refuse_unmovable(folder, from, to)?;
    let current = read_path(folder, original)?.ok_or_else(|| "The task folder is gone.".to_string())?;
    if current != basis {
        return Err(format!("{original} changed while it was being merged, so it was not overwritten."));
    }
    if merged != current {
        write_path_unlocked(folder, original, merged)?;
    }
    move_path_unlocked(folder, from, to)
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

    #[test]
    fn a_dotdot_or_an_absolute_path_is_refused() {
        let folder = Folder::new();
        for rel in ["../outside.md", "/etc/passwd", ".plaintask/conflicts/../../outside.md", ""] {
            let error = write_path(&folder.0, rel, "x").unwrap_err();
            assert!(error.contains("outside"), "{rel}: {error}");
            let error = read_path(&folder.0, rel).unwrap_err();
            assert!(error.contains("outside"), "{rel}: {error}");
        }
    }

    #[test]
    fn a_symlinked_parent_cannot_leave_the_task_folder() {
        let folder = Folder::new();
        let outside = Folder::new();
        std::os::unix::fs::symlink(&outside.0, folder.0.join(".plaintask")).unwrap();
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
        let error = write_path(&folder.0, IGNORE, "!keep Inbox 2.md\n").unwrap_err();
        assert!(error.contains("outside") || error.contains("symlink"), "{error}");
        assert!(!outside.0.join("ignore").exists(), "the write must not follow the symlink");
        let error = move_path(&folder.0, "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap_err();
        assert!(error.contains("outside") || error.contains("symlink"), "{error}");
        assert!(folder.0.join("Inbox 2.md").is_file(), "a refused move leaves the copy");
        assert!(outside.0.read_dir().unwrap().next().is_none(), "nothing is written outside");
    }

    #[test]
    fn a_name_that_is_not_a_task_file_or_a_conflict_copy_is_refused() {
        let folder = Folder::new();
        let error = write_path(&folder.0, "Notes.md", "secret").unwrap_err();
        assert!(error.contains("Notes.md"), "{error}");
        assert!(!folder.0.join("Notes.md").exists());
        let error = read_path(&folder.0, ".plaintask/secret").unwrap_err();
        assert!(error.contains("secret"), "{error}");
    }

    #[test]
    fn moving_a_copy_makes_the_conflicts_directory() {
        let folder = Folder::new();
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
        move_path(&folder.0, "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap();
        assert!(folder.0.join(".plaintask/conflicts").is_dir());
        assert_eq!(fs::read_to_string(folder.0.join(".plaintask/conflicts/Inbox 2.md")).unwrap(), "- [ ] From the other phone\n");
    }

    #[test]
    fn a_merge_rereads_the_original_under_the_lock_and_keeps_a_newer_save() {
        let folder = Folder::new();
        fs::write(folder.0.join(FILE_NAME), "- [ ] Buy milk\n").unwrap();
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
        let stale = commit_merge(&folder.0, FILE_NAME, "- [ ] stale\n", "- [ ] stale\n- [ ] From the other phone\n", "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md");
        let error = stale.unwrap_err();
        assert!(error.contains("changed while it was being merged"), "{error}");
        assert_eq!(fs::read_to_string(folder.0.join(FILE_NAME)).unwrap(), "- [ ] Buy milk\n");
        assert!(folder.0.join("Inbox 2.md").is_file(), "a refused merge leaves the copy");
        commit_merge(&folder.0, FILE_NAME, "- [ ] Buy milk\n", "- [ ] Buy milk\n- [ ] From the other phone\n", "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap();
        assert_eq!(fs::read_to_string(folder.0.join(FILE_NAME)).unwrap(), "- [ ] Buy milk\n- [ ] From the other phone\n");
        assert!(!folder.0.join("Inbox 2.md").exists());
    }

    fn copy_and_original(folder: &Folder) {
        fs::write(folder.0.join(FILE_NAME), "- [ ] Buy milk\n").unwrap();
        fs::write(folder.0.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
    }

    #[test]
    fn a_symlinked_plaintask_is_not_followed_by_a_merge() {
        let folder = Folder::new();
        let outside = Folder::new();
        std::os::unix::fs::symlink(&outside.0, folder.0.join(".plaintask")).unwrap();
        copy_and_original(&folder);
        let error = commit_merge(&folder.0, FILE_NAME, "- [ ] Buy milk\n", "- [ ] Buy milk\n- [ ] From the other phone\n", "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap_err();
        assert!(error.contains("outside") || error.contains("symlink"), "{error}");
        assert_eq!(fs::read_to_string(folder.0.join(FILE_NAME)).unwrap(), "- [ ] Buy milk\n");
        assert!(outside.0.read_dir().unwrap().next().is_none());
    }

    #[test]
    fn a_symlinked_conflicts_directory_is_not_followed_by_a_merge() {
        let folder = Folder::new();
        let outside = Folder::new();
        fs::create_dir(folder.0.join(".plaintask")).unwrap();
        std::os::unix::fs::symlink(&outside.0, folder.0.join(".plaintask/conflicts")).unwrap();
        copy_and_original(&folder);
        let error = commit_merge(&folder.0, FILE_NAME, "- [ ] Buy milk\n", "- [ ] Buy milk\n- [ ] From the other phone\n", "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap_err();
        assert!(error.contains("outside") || error.contains("symlink"), "{error}");
        assert_eq!(fs::read_to_string(folder.0.join(FILE_NAME)).unwrap(), "- [ ] Buy milk\n");
        assert!(outside.0.read_dir().unwrap().next().is_none());
    }

    #[test]
    fn a_hard_linked_copy_is_not_merged() {
        let folder = Folder::new();
        let outside = Folder::new();
        fs::write(folder.0.join(FILE_NAME), "- [ ] Buy milk\n").unwrap();
        fs::write(outside.0.join("shared.md"), "- [ ] From the other phone\n").unwrap();
        fs::hard_link(outside.0.join("shared.md"), folder.0.join("Inbox 2.md")).unwrap();
        let error = commit_merge(&folder.0, FILE_NAME, "- [ ] Buy milk\n", "- [ ] Buy milk\n- [ ] From the other phone\n", "Inbox 2.md", ".plaintask/conflicts/Inbox 2.md").unwrap_err();
        assert!(error.contains("hard link"), "{error}");
        assert_eq!(fs::read_to_string(folder.0.join(FILE_NAME)).unwrap(), "- [ ] Buy milk\n");
        assert_eq!(fs::read_to_string(outside.0.join("shared.md")).unwrap(), "- [ ] From the other phone\n");
    }
}
