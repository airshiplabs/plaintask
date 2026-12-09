use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager, State, WindowEvent};

const INBOX: &str = "Inbox.md";
const TASKS: &str = "Tasks.md";
const TRASH: &str = "Trash.md";
const TASK_FOLDER: &str = "Tasks";
const CAME_TO_FRONT: &str = "window.dispatchEvent(new Event('focus'))";

#[derive(Default)]
struct TaskFolder(Mutex<Option<PathBuf>>);

impl TaskFolder {
    fn set(&self, folder: PathBuf) {
        *self.0.lock().expect("the task folder lock was poisoned") = Some(folder);
    }
    fn get(&self) -> Result<PathBuf, String> {
        self.0.lock().expect("the task folder lock was poisoned").clone().ok_or_else(|| "The task folder is not open.".to_string())
    }
}

#[derive(Default)]
struct Away(AtomicBool);

impl Away {
    fn came_back(&self, focused: bool) -> bool {
        if focused {
            self.0.swap(false, Ordering::SeqCst)
        } else {
            self.0.store(true, Ordering::SeqCst);
            false
        }
    }
}

fn app_group(identifier: &str) -> String {
    format!("group.{identifier}")
}

#[cfg(target_os = "ios")]
fn shared_container(group: &str) -> Option<PathBuf> {
    use objc2_foundation::{NSFileManager, NSString};
    NSFileManager::defaultManager().containerURLForSecurityApplicationGroupIdentifier(&NSString::from_str(group))?.to_file_path()
}

#[cfg(not(target_os = "ios"))]
fn shared_container(_group: &str) -> Option<PathBuf> {
    None
}

fn open_task_folder(group: &str, container: Option<PathBuf>) -> Result<PathBuf, String> {
    let container = container.ok_or_else(|| format!("iOS gave Plaintask no shared storage for {group}, so it cannot keep tasks on this device."))?;
    let folder = container.join(TASK_FOLDER);
    fs::create_dir_all(&folder).map_err(|e| format!("Could not make {}: {e}", folder.display()))?;
    Ok(folder)
}

fn read_file(folder: &Path, name: &str) -> Result<Option<String>, String> {
    if !folder.is_dir() {
        return Ok(None);
    }
    match fs::read_to_string(folder.join(name)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Some(String::new())),
        Err(e) => Err(format!("Could not open {name}: {e}")),
    }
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
fn rooted(folder: &Path, rel: &str) -> Result<PathBuf, String> {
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

fn write_file(folder: &Path, name: &str, text: &str) -> Result<bool, String> {
    write_path(folder, name, text)
}

fn write_path(folder: &Path, rel: &str, text: &str) -> Result<bool, String> {
    let target = rooted(folder, rel)?;
    if escapes(folder, &target) {
        return Err(format!("{} is outside the task folder.", target.display()));
    }
    let parent = target.parent().unwrap_or(folder);
    if parent != folder {
        fs::create_dir_all(parent).map_err(|e| format!("Could not save {}: {e}", target.display()))?;
    }
    let name = target.file_name().and_then(|item| item.to_str()).unwrap_or(rel);
    let existed = target.exists();
    if existed {
        refuse_unless_writable(&target, name)?;
    }
    let temp = parent.join(format!(".{name}.plaintask-tmp"));
    let replace = || -> io::Result<()> {
        let mut file = fs::File::create(&temp)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        fs::rename(&temp, &target)
    };
    replace().map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("Could not save {name}: {e}")
    })?;
    Ok(!existed)
}

fn read_path(folder: &Path, rel: &str) -> Result<Option<String>, String> {
    if !folder.is_dir() {
        return Ok(None);
    }
    let path = rooted(folder, rel)?;
    if escapes(folder, &path) {
        return Err(format!("{} is outside the task folder.", path.display()));
    }
    let name = path.file_name().and_then(|item| item.to_str()).unwrap_or(rel);
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Some(String::new())),
        Err(e) => Err(format!("Could not open {name}: {e}")),
    }
}

fn list_root(folder: &Path) -> Result<Option<Vec<String>>, String> {
    if !folder.is_dir() {
        return Ok(None);
    }
    let mut names = Vec::new();
    for entry in fs::read_dir(folder).map_err(|e| format!("Could not read {}: {e}", folder.display()))? {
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

/// Moves `from` to `to`. The destination is never replaced, and `from` stays if the move fails.
fn move_path(folder: &Path, from: &str, to: &str) -> Result<(), String> {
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
    match fs::OpenOptions::new().write(true).create_new(true).open(&dest) {
        Ok(_) => {}
        Err(e) if e.kind() == ErrorKind::AlreadyExists => return Err(format!("{to} is already there, so the copy was not moved.")),
        Err(e) => return Err(format!("Could not move {from}: {e}")),
    }
    fs::rename(&src, &dest).map_err(|e| {
        let _ = fs::remove_file(&dest);
        format!("Could not move {from}: {e}")
    })
}

fn remove_file(folder: &Path, name: &str) -> Result<(), String> {
    match fs::remove_file(folder.join(name)) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(format!("Could not remove {name}: {e}")),
        _ => Ok(()),
    }
}

fn refuse_unless_writable(target: &Path, name: &str) -> Result<(), String> {
    match fs::OpenOptions::new().write(true).open(target) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == ErrorKind::PermissionDenied => Err(format!("{name} is read-only or locked, so Plaintask will not change it.")),
        Err(e) => Err(format!("Could not save {name}: {e}")),
    }
}

#[tauri::command]
async fn folder(app: AppHandle, state: State<'_, TaskFolder>) -> Result<String, String> {
    let group = app_group(&app.config().identifier);
    let folder = open_task_folder(&group, shared_container(&group))?;
    state.set(folder.clone());
    Ok(folder.to_string_lossy().into_owned())
}

#[tauri::command]
async fn read_inbox(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(&state.get()?, INBOX)
}

#[tauri::command]
async fn write_inbox(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    write_file(&state.get()?, INBOX, &text)
}

#[tauri::command]
async fn remove_inbox(state: State<'_, TaskFolder>) -> Result<(), String> {
    remove_file(&state.get()?, INBOX)
}

#[tauri::command]
async fn read_tasks(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(&state.get()?, TASKS)
}

#[tauri::command]
async fn write_tasks(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    write_file(&state.get()?, TASKS, &text)
}

#[tauri::command]
async fn remove_tasks(state: State<'_, TaskFolder>) -> Result<(), String> {
    remove_file(&state.get()?, TASKS)
}

#[tauri::command]
async fn read_trash(state: State<'_, TaskFolder>) -> Result<Option<String>, String> {
    read_file(&state.get()?, TRASH)
}

#[tauri::command]
async fn write_trash(state: State<'_, TaskFolder>, text: String) -> Result<bool, String> {
    write_file(&state.get()?, TRASH, &text)
}

#[tauri::command]
async fn remove_trash(state: State<'_, TaskFolder>) -> Result<(), String> {
    remove_file(&state.get()?, TRASH)
}

#[tauri::command]
async fn list_names(state: State<'_, TaskFolder>) -> Result<Option<Vec<String>>, String> {
    list_root(&state.get()?)
}

#[tauri::command]
async fn read_named(state: State<'_, TaskFolder>, name: String) -> Result<Option<String>, String> {
    read_path(&state.get()?, &name)
}

#[tauri::command]
async fn write_named(state: State<'_, TaskFolder>, name: String, text: String) -> Result<bool, String> {
    write_path(&state.get()?, &name, &text)
}

#[tauri::command]
async fn move_named(state: State<'_, TaskFolder>, from: String, to: String) -> Result<(), String> {
    move_path(&state.get()?, &from, &to)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let away = Away::default();
    tauri::Builder::default()
        .manage(TaskFolder::default())
        .on_window_event(move |window, event| {
            if let WindowEvent::Focused(focused) = event {
                if away.came_back(*focused) {
                    if let Some(page) = window.get_webview_window(window.label()) {
                        let _ = page.eval(CAME_TO_FRONT);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![folder, read_inbox, write_inbox, remove_inbox, read_tasks, write_tasks, remove_tasks, read_trash, write_trash, remove_trash, list_names, read_named, write_named, move_named])
        .run(tauri::generate_context!())
        .expect("Plaintask could not start");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("plaintask-mobile-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).expect("the scratch folder could not be made");
            Scratch(path)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn names(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(folder).expect("the folder could not be listed").map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    fn rereads(events: &[bool]) -> usize {
        let away = Away::default();
        events.iter().filter(|&&focused| away.came_back(focused)).count()
    }

    #[test]
    fn the_window_becoming_key_at_launch_and_at_the_first_touch_rereads_nothing() {
        assert_eq!(rereads(&[true]), 0);
        assert_eq!(rereads(&[true, true]), 0);
    }

    #[test]
    fn coming_back_after_the_window_lost_focus_rereads_once() {
        assert_eq!(rereads(&[true, false, true]), 1);
        assert_eq!(rereads(&[true, false, true, true]), 1);
        assert_eq!(rereads(&[true, false, false, true]), 1);
        assert_eq!(rereads(&[true, false, true, false, true]), 2);
    }

    #[test]
    fn the_app_group_is_the_bundle_identifier_after_group() {
        assert_eq!(app_group("com.example.tasks"), "group.com.example.tasks");
    }

    #[test]
    fn the_task_folder_is_made_inside_the_shared_container() {
        let container = Scratch::new("container");
        let folder = open_task_folder("group.com.example.tasks", Some(container.0.clone())).unwrap();
        assert_eq!(folder, container.0.join("Tasks"));
        assert!(folder.is_dir());
        assert_eq!(names(&folder), Vec::<String>::new(), "opening the folder writes no file");
        assert_eq!(read_file(&folder, INBOX), Ok(Some(String::new())), "a new folder is an empty Inbox");
    }

    #[test]
    fn a_conflict_copy_is_moved_into_plaintask_and_a_path_outside_the_folder_is_refused() {
        let scratch = Scratch::new("conflict");
        let folder = &scratch.0;
        fs::write(folder.join("Inbox 2.md"), "- [ ] From the other phone\n").unwrap();
        assert_eq!(list_root(folder).unwrap().unwrap(), ["Inbox 2.md"]);
        move_path(folder, "Inbox 2.md", ".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md").unwrap();
        assert_eq!(fs::read_to_string(folder.join(".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md")).unwrap(), "- [ ] From the other phone\n");
        assert!(!folder.join("Inbox 2.md").exists());
        assert!(move_path(folder, "../outside.md", ".plaintask/conflicts/outside.md").is_err());
        fs::write(folder.join("Inbox 2.md"), "- [ ] Again\n").unwrap();
        assert!(move_path(folder, "Inbox 2.md", ".plaintask/conflicts/Inbox 2 2026-12-09T164455Z.md").is_err());
        assert_eq!(fs::read_to_string(folder.join("Inbox 2.md")).unwrap(), "- [ ] Again\n", "a blocked move does not delete the copy");
    }

    #[test]
    fn opening_the_task_folder_again_keeps_its_files() {
        let container = Scratch::new("reopen");
        let folder = open_task_folder("group.com.example.tasks", Some(container.0.clone())).unwrap();
        fs::write(folder.join(INBOX), "- [ ] Buy milk\n").unwrap();
        assert_eq!(open_task_folder("group.com.example.tasks", Some(container.0.clone())), Ok(folder.clone()));
        assert_eq!(fs::read(folder.join(INBOX)).unwrap(), b"- [ ] Buy milk\n");
    }

    #[test]
    fn no_shared_container_is_an_error_that_names_the_group_and_no_other_folder_is_used() {
        let error = open_task_folder("group.com.example.tasks", None).unwrap_err();
        assert!(error.contains("group.com.example.tasks"), "{error}");
        assert!(TaskFolder::default().get().is_err(), "with no folder open, a read or a write is refused");
    }

    #[test]
    fn a_container_that_cannot_hold_the_folder_is_an_error() {
        let container = Scratch::new("blocked");
        let file = container.0.join("not-a-folder");
        fs::write(&file, "").unwrap();
        let error = open_task_folder("group.com.example.tasks", Some(file.clone())).unwrap_err();
        assert!(error.starts_with(&format!("Could not make {}", file.join("Tasks").display())), "{error}");
    }

    #[test]
    fn the_three_files_have_the_desktop_names() {
        assert_eq!([INBOX, TASKS, TRASH], ["Inbox.md", "Tasks.md", "Trash.md"]);
    }

    #[test]
    fn a_write_puts_the_exact_bytes_in_the_named_file_and_leaves_no_other_file() {
        let folder = Scratch::new("write");
        let text = "# Inbox\r\n\n- [ ] Café ☕ when:2026-12-02 #home\n  a note\n- [x] Done done:2026-12-01";
        write_file(&folder.0, TASKS, text).unwrap();
        assert_eq!(fs::read(folder.0.join("Tasks.md")).unwrap(), text.as_bytes());
        assert_eq!(names(&folder.0), ["Tasks.md"]);
        assert_eq!(read_file(&folder.0, TASKS), Ok(Some(text.to_string())));
        write_file(&folder.0, TASKS, "").unwrap();
        assert_eq!(fs::read(folder.0.join("Tasks.md")).unwrap(), b"");
    }

    #[test]
    fn a_write_says_whether_it_made_the_file_and_a_removed_file_reads_as_empty() {
        let folder = Scratch::new("made");
        write_file(&folder.0, INBOX, "- [ ] Buy milk\n").unwrap();
        assert_eq!(write_file(&folder.0, TRASH, ""), Ok(true), "the first write makes Trash.md");
        assert_eq!(write_file(&folder.0, TRASH, "- [ ] Old\n"), Ok(false), "a second write replaces it");
        remove_file(&folder.0, TRASH).unwrap();
        assert_eq!(names(&folder.0), ["Inbox.md"]);
        assert_eq!(read_file(&folder.0, TRASH), Ok(Some(String::new())));
        assert_eq!(remove_file(&folder.0, TRASH), Ok(()), "a file that is not there is no error");
    }

    #[test]
    fn a_read_only_file_is_refused_by_name_and_keeps_its_bytes_and_its_mode() {
        let folder = Scratch::new("read-only-file");
        let path = folder.0.join(INBOX);
        fs::write(&path, "- [ ] Buy milk\n").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o444)).unwrap();
        let refused = write_file(&folder.0, INBOX, "- [ ] Buy milk\n- [ ] Call the tiler\n");
        assert_eq!(refused, Err("Inbox.md is read-only or locked, so Plaintask will not change it.".to_string()));
        assert_eq!(fs::read(&path).unwrap(), b"- [ ] Buy milk\n");
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o444);
        assert_eq!(names(&folder.0), ["Inbox.md"]);
    }

    #[test]
    fn a_write_to_a_read_only_folder_fails_and_leaves_the_file_and_the_folder_as_they_were() {
        let folder = Scratch::new("read-only-folder");
        let path = folder.0.join(INBOX);
        fs::write(&path, "- [ ] Buy milk\n").unwrap();
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o555)).unwrap();
        let refused = write_file(&folder.0, INBOX, "- [ ] Buy milk\n- [ ] Call the tiler\n");
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o755)).unwrap();
        let error = refused.unwrap_err();
        assert!(error.starts_with("Could not save Inbox.md: "), "{error}");
        assert_eq!(fs::read(&path).unwrap(), b"- [ ] Buy milk\n");
        assert_eq!(names(&folder.0), ["Inbox.md"]);
    }

    #[test]
    fn a_missing_file_reads_as_empty_and_a_missing_container_as_gone() {
        let folder = Scratch::new("read");
        assert_eq!(read_file(&folder.0, TRASH), Ok(Some(String::new())));
        let in_missing_container = folder.0.join("Container").join("Tasks");
        assert_eq!(read_file(&in_missing_container, TRASH), Ok(None));
        assert!(!folder.0.join("Container").exists());
    }

    #[test]
    fn a_task_folder_deleted_while_the_app_runs_reads_as_gone_and_is_not_made_again_until_the_next_launch() {
        let container = Scratch::new("deleted");
        let folder = open_task_folder("group.com.example.tasks", Some(container.0.clone())).unwrap();
        fs::write(folder.join(INBOX), "- [ ] Buy milk\n").unwrap();
        fs::remove_dir_all(&folder).unwrap();
        for name in [INBOX, TASKS, TRASH] {
            assert_eq!(read_file(&folder, name), Ok(None), "{name}");
        }
        assert!(write_file(&folder, INBOX, "- [ ] Call the tiler\n").is_err());
        assert_eq!(names(&container.0), Vec::<String>::new(), "a read or a write should not make the folder again");
        assert_eq!(open_task_folder("group.com.example.tasks", Some(container.0.clone())), Ok(folder.clone()));
        assert_eq!(read_file(&folder, INBOX), Ok(Some(String::new())), "the next launch makes the folder again, empty");
        assert_eq!(names(&folder), Vec::<String>::new());
    }

    #[test]
    fn a_file_that_is_not_text_is_refused_with_its_name() {
        let folder = Scratch::new("not-text");
        fs::write(folder.0.join(INBOX), [0xff, 0xfe, b'-']).unwrap();
        let error = read_file(&folder.0, INBOX).unwrap_err();
        assert!(error.starts_with("Could not open Inbox.md: "), "{error}");
    }

    #[test]
    fn a_write_to_a_missing_folder_fails_and_makes_nothing() {
        let container = Scratch::new("missing");
        let folder = container.0.join("Tasks");
        let error = write_file(&folder, INBOX, "- [ ] Buy milk\n").unwrap_err();
        assert!(error.starts_with("Could not save Inbox.md: "), "{error}");
        assert!(!folder.exists());
    }
}
